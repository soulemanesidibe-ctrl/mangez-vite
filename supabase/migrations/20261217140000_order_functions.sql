-- Fonctions serveur du parcours de commande. Le client (anon) ne lit ni n'écrit aucune table
-- directement : il passe par ces fonctions, qui recalculent tout à partir des données en base
-- (prix, temps, unités), jamais à partir de ce que le navigateur envoie.
-- Les règles miroir de src/lib/engine.js : lancement = arrivée − (préparation + charge + marge),
-- charge imputée au créneau de 15 min du lancement, réserve sur place, créneaux fermés.

alter table public.restaurants add column if not exists closed_slots timestamptz[] not null default '{}';
alter table public.orders add column if not exists paid_at timestamptz;
alter table public.orders add column if not exists started_at timestamptz;
alter table public.orders add column if not exists ready_at_actual timestamptz;
alter table public.orders add column if not exists handed_at timestamptz;

create or replace function public.mv_slot(t timestamptz) returns timestamptz
language sql immutable as $$ select date_bin('15 minutes', t, timestamptz '2000-01-01 00:00:00+00') $$;

create or replace function public.mv_setting(r public.restaurants, k text, d numeric) returns numeric
language sql immutable as $$ select coalesce((r.settings ->> k)::numeric, d) $$;

create or replace function public.mv_active(o public.orders) returns boolean
language sql stable as $$
  select o.status in ('scheduled','to_launch','preparing','ready')
      or (o.status = 'held' and o.hold_until > now())
$$;

-- Charge par créneau et nombre de commandes en préparation : de quoi afficher les horaires
-- disponibles côté client, sans exposer aucune commande.
create or replace function public.public_load(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'loads', coalesce((
      select jsonb_agg(jsonb_build_object('slot', extract(epoch from s) * 1000, 'units', u))
      from (select public.mv_slot(o.launch_at) s, sum(o.units) u
              from public.orders o join public.restaurants r on r.id = o.restaurant_id
             where r.slug = p_slug and public.mv_active(o) and o.launch_at > now() - interval '3 hours'
             group by 1) x), '[]'::jsonb),
    'preparing', (select count(*) from public.orders o join public.restaurants r on r.id = o.restaurant_id
                   where r.slug = p_slug and o.status = 'preparing'))
$$;

create or replace function public.place_order(
  p_slug text, p_lines jsonb, p_ready timestamptz, p_mode text, p_first_name text, p_phone text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.restaurants;
  v_units int; v_prep int; v_total int; v_count int; v_lines int;
  v_preparing int; v_lead int; v_launch timestamptz; v_slot timestamptz;
  v_cap int; v_load int; o public.orders;
begin
  select * into r from public.restaurants where slug = p_slug;
  if r.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if coalesce(trim(p_first_name), '') = '' or p_mode not in ('emporter','sur_place') then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  -- Un seul calcul de capacité à la fois par restaurant : pas de survente sur la dernière place.
  perform pg_advisory_xact_lock(hashtext(r.id::text));

  select count(*) into v_lines from jsonb_array_elements(p_lines);
  select coalesce(sum(m.units * (l->>'qty')::int), 0), coalesce(max(m.prep_min), 0),
         coalesce(sum(m.price_cents * (l->>'qty')::int), 0), count(*)
    into v_units, v_prep, v_total, v_count
    from jsonb_array_elements(p_lines) l
    join public.menu_items m on m.id = (l->>'itemId')::uuid and m.restaurant_id = r.id and m.available
   where (l->>'qty')::int between 1 and 50;
  if v_lines = 0 or v_count <> v_lines then
    return jsonb_build_object('ok', false, 'reason', 'menu_changed');
  end if;

  select count(*) into v_preparing from public.orders where restaurant_id = r.id and status = 'preparing';
  v_lead := v_prep + floor(v_preparing / greatest(public.mv_setting(r, 'chargePerOrders', 3), 1))::int
            + public.mv_setting(r, 'marginMin', 2)::int;
  if p_ready < now() + make_interval(mins => v_lead) then
    return jsonb_build_object('ok', false, 'reason', 'too_soon');
  end if;

  v_launch := greatest(now(), p_ready - make_interval(mins => v_lead));
  v_slot := public.mv_slot(v_launch);
  v_cap := case when v_slot = any(r.closed_slots) then 0
                else floor(public.mv_setting(r, 'defaultCapacity', 30)
                           * (1 - public.mv_setting(r, 'onsiteReservePct', 15) / 100))::int end;
  select coalesce(sum(units), 0) into v_load from public.orders x
   where x.restaurant_id = r.id and public.mv_active(x) and public.mv_slot(x.launch_at) = v_slot;
  if v_load + v_units > v_cap then
    return jsonb_build_object('ok', false, 'reason', 'full');
  end if;

  insert into public.orders (restaurant_id, mode, customer_first_name, customer_phone, ready_at,
                             launch_at, slot_starts_at, prep_min, units, status, hold_until, total_cents)
  values (r.id, p_mode, left(trim(p_first_name), 60), nullif(left(trim(p_phone), 30), ''), p_ready,
          v_launch, v_slot, v_prep, v_units, 'held',
          now() + make_interval(mins => public.mv_setting(r, 'holdMin', 5)::int), v_total)
  returning * into o;

  insert into public.order_items (order_id, menu_item_id, name, qty, unit_price_cents, allergens)
  select o.id, m.id, m.name, (l->>'qty')::int, m.price_cents, m.allergens
    from jsonb_array_elements(p_lines) l join public.menu_items m on m.id = (l->>'itemId')::uuid;
  insert into public.order_events (order_id, type) values (o.id, 'held');

  return jsonb_build_object('ok', true, 'token', o.public_token, 'holdUntil', extract(epoch from o.hold_until) * 1000);
end $$;

-- Paiement de TEST : remplacé en production par la confirmation (webhook) du prestataire agréé.
create or replace function public.pay_test(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where public_token = p_token for update;
  if o.id is null or o.status <> 'held' then return jsonb_build_object('ok', false, 'reason', 'not_held'); end if;
  if o.hold_until < now() then
    update public.orders set status = 'cancelled' where id = o.id;
    insert into public.order_events (order_id, type) values (o.id, 'hold_expired');
    return jsonb_build_object('ok', false, 'reason', 'hold_expired');
  end if;
  update public.orders set status = 'scheduled', paid_at = now() where id = o.id;
  insert into public.order_events (order_id, type) values (o.id, 'paid');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.cancel_held(p_token uuid) returns void
language sql security definer set search_path = public as $$
  update public.orders set status = 'cancelled' where public_token = p_token and status = 'held'
$$;

-- Vue client d'une commande, par son jeton secret (le lien de suivi).
create or replace function public.order_by_token(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'token', o.public_token, 'restaurantSlug', r.slug, 'restaurantName', r.name,
    'status', o.status, 'mode', o.mode, 'customer', jsonb_build_object('firstName', o.customer_first_name),
    'readyMs', extract(epoch from o.ready_at) * 1000, 'etaMs', extract(epoch from o.eta_at) * 1000,
    'launchAt', extract(epoch from o.launch_at) * 1000, 'arrivedAt', extract(epoch from o.arrived_at) * 1000,
    'totalCents', o.total_cents,
    'lines', (select jsonb_agg(jsonb_build_object('itemId', i.menu_item_id, 'name', i.name, 'qty', i.qty,
                                                 'priceCents', i.unit_price_cents, 'allergens', i.allergens))
                from public.order_items i where i.order_id = o.id))
  from public.orders o join public.restaurants r on r.id = o.restaurant_id
  where o.public_token = p_token
$$;

-- « J'arrive dans N min » (p_minutes) ou « en retard de N min » (p_shift).
create or replace function public.client_eta(p_token uuid, p_minutes int, p_shift int) returns void
language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where public_token = p_token and status = 'scheduled' for update;
  if o.id is null then return; end if;
  update public.orders
     set eta_at = case when p_minutes is not null then now() + make_interval(mins => least(greatest(p_minutes, 0), 120))
                       else coalesce(eta_at, ready_at) + make_interval(mins => least(greatest(p_shift, 0), 60)) end
   where id = o.id;
  insert into public.order_events (order_id, type)
  values (o.id, coalesce('eta_' || p_minutes, 'shift_' || p_shift));
end $$;

create or replace function public.client_arrived(p_token uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  update public.orders set arrived_at = now()
   where public_token = p_token and arrived_at is null and status in ('scheduled','to_launch','preparing','ready')
  returning id into v_id;
  if v_id is not null then insert into public.order_events (order_id, type) values (v_id, 'arrived'); end if;
end $$;

-- Recalcul des commandes programmées et expiration des réservations non payées.
create or replace function public.tick_orders(p_restaurant uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  -- Sans restaurant : réservé au cron (aucun JWT). Avec : réservé à l'équipe du restaurant.
  if coalesce(auth.role(), '') in ('anon', 'authenticated')
     and (p_restaurant is null or public.member_role(p_restaurant) is null) then
    raise exception 'forbidden';
  end if;
  update public.orders set status = 'cancelled'
   where status = 'held' and hold_until < now() and (p_restaurant is null or restaurant_id = p_restaurant);

  with prep as (
    select restaurant_id, count(*) c from public.orders where status = 'preparing' group by 1
  ), calc as (
    select o.id, greatest(now(), coalesce(o.eta_at, o.ready_at) - make_interval(mins =>
             o.prep_min + floor(coalesce(p.c, 0) / greatest(public.mv_setting(r, 'chargePerOrders', 3), 1))::int
             + public.mv_setting(r, 'marginMin', 2)::int)) launch
      from public.orders o join public.restaurants r on r.id = o.restaurant_id
      left join prep p on p.restaurant_id = o.restaurant_id
     where o.status = 'scheduled' and (p_restaurant is null or o.restaurant_id = p_restaurant)
  )
  update public.orders o
     set launch_at = c.launch, slot_starts_at = public.mv_slot(c.launch),
         status = case when c.launch <= now() then 'to_launch'::public.order_status else o.status end
    from calc c where c.id = o.id;
  get diagnostics n = row_count;

  insert into public.order_events (order_id, type)
  select id, 'to_launch' from public.orders o
   where status = 'to_launch' and not exists (select 1 from public.order_events e where e.order_id = o.id and e.type = 'to_launch')
     and (p_restaurant is null or restaurant_id = p_restaurant);
  return n;
end $$;

create or replace function public.set_cashed(p_order uuid, p_value boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.orders set cashed_in_register = p_value
   where id = p_order and public.member_role(restaurant_id) is not null;
end $$;

-- Horodatage des transitions faites par l'équipe.
create or replace function public.advance_order(p_order uuid, p_to public.order_status)
returns public.orders language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or public.member_role(o.restaurant_id) is null then
    raise exception 'forbidden';
  end if;
  if not (
    (o.status in ('scheduled','to_launch') and p_to = 'preparing') or
    (o.status = 'preparing' and p_to = 'ready') or
    (o.status = 'ready' and p_to = 'handed_over' and (o.cashed_in_register or (select cash_register from public.restaurants where id = o.restaurant_id) <> 'manual'))
  ) then
    raise exception 'invalid transition % -> %', o.status, p_to;
  end if;
  update public.orders
     set status = p_to,
         started_at = case when p_to = 'preparing' then now() else started_at end,
         ready_at_actual = case when p_to = 'ready' then now() else ready_at_actual end,
         handed_at = case when p_to = 'handed_over' then now() else handed_at end
   where id = p_order returning * into o;
  insert into public.order_events (order_id, type) values (p_order, p_to::text);
  return o;
end $$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.member_role(uuid) to anon, authenticated;
grant execute on function public.mv_slot(timestamptz) to anon, authenticated;
grant execute on function public.mv_setting(public.restaurants, text, numeric) to anon, authenticated;
grant execute on function public.mv_active(public.orders) to anon, authenticated;
grant execute on function public.public_load(text) to anon, authenticated;
grant execute on function public.place_order(text, jsonb, timestamptz, text, text, text) to anon, authenticated;
grant execute on function public.pay_test(uuid) to anon, authenticated;
grant execute on function public.cancel_held(uuid) to anon, authenticated;
grant execute on function public.order_by_token(uuid) to anon, authenticated;
grant execute on function public.client_eta(uuid, int, int) to anon, authenticated;
grant execute on function public.client_arrived(uuid) to anon, authenticated;
grant execute on function public.tick_orders(uuid) to authenticated;
grant execute on function public.set_cashed(uuid, boolean) to authenticated;
grant execute on function public.advance_order(uuid, public.order_status) to authenticated;

-- Recalcul serveur toutes les 30 s, même quand aucun écran cuisine n'est ouvert.
create extension if not exists pg_cron;
select cron.schedule('mv-tick-orders', '30 seconds', $$select public.tick_orders(null)$$);
