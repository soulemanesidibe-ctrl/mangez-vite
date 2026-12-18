-- Plusieurs paiements par commande : titre-restaurant + carte bancaire pour le complément
-- (et, côté commandes groupées, une part par participant via confirm_group_payment).
-- Titres-restaurant : 25 € maximum par jour et par salarié (art. R3262-10 du code du travail),
-- débités à la somme exacte, non remboursables chez Stripe : on autorise à la commande et on
-- encaisse au lancement en cuisine (moment où l'annulation gratuite prend fin).

alter table public.restaurants add column if not exists siret text check (siret is null or siret ~ '^[0-9]{14}$');
-- Le gérant l'active une fois son établissement agréé CNTR et son SIRET provisionné chez Stripe.
alter table public.restaurants add column if not exists meal_vouchers_enabled boolean not null default false;

create table if not exists public.order_payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  payment_intent_id text unique,
  kind text not null check (kind in ('card', 'meal_voucher')),
  amount_cents integer not null check (amount_cents > 0),
  capture_manual boolean not null default false,
  -- pending : formulaire ouvert · authorized : fonds réservés, à encaisser · succeeded : encaissé
  status text not null default 'pending' check (status in ('pending', 'authorized', 'succeeded', 'canceled')),
  created_at timestamptz not null default now()
);
create index if not exists order_payments_order on public.order_payments (order_id);
alter table public.order_payments enable row level security;
create policy order_payments_staff_read on public.order_payments for select
  using (public.member_role(restaurant_id) is not null);

-- Prépare le paiement d'une commande réservée, éventuellement en deux parts.
-- p_meal_cents : part payée en titre-restaurant (0 = tout en carte). Plafonnée à 25 € et au total.
create or replace function public.prepare_payment(p_token uuid, p_first_name text, p_phone text, p_meal_cents int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orders; r public.restaurants; v_meal int := coalesce(p_meal_cents, 0); v_parts jsonb;
begin
  if coalesce(trim(p_first_name), '') = '' then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into o from public.orders where public_token = p_token for update;
  if o.id is null or o.status <> 'held' then return jsonb_build_object('ok', false, 'reason', 'not_held'); end if;
  if o.hold_until < now() then
    update public.orders set status = 'cancelled' where id = o.id;
    insert into public.order_events (order_id, type) values (o.id, 'hold_expired');
    return jsonb_build_object('ok', false, 'reason', 'hold_expired');
  end if;
  select * into r from public.restaurants where id = o.restaurant_id;
  if r.psp_account_id is null or not r.psp_charges_enabled then
    return jsonb_build_object('ok', false, 'reason', 'payments_disabled');
  end if;
  if v_meal < 0 or v_meal > least(2500, o.total_cents) then
    return jsonb_build_object('ok', false, 'reason', 'meal_amount');
  end if;
  if v_meal > 0 and (not r.meal_vouchers_enabled or r.siret is null) then
    return jsonb_build_object('ok', false, 'reason', 'meal_vouchers_disabled');
  end if;

  update public.orders
     set customer_first_name = left(trim(p_first_name), 60),
         customer_phone = nullif(left(trim(p_phone), 30), ''),
         hold_until = greatest(hold_until, now() + interval '10 minutes')
   where id = o.id;

  -- Une nouvelle répartition remplace les parts encore en attente (le client a changé le montant).
  if exists (select 1 from public.order_payments where order_id = o.id and status in ('authorized', 'succeeded')) then
    return jsonb_build_object('ok', false, 'reason', 'already_paying');
  end if;
  select coalesce(jsonb_agg(payment_intent_id), '[]') into v_parts
    from public.order_payments where order_id = o.id and status = 'pending' and payment_intent_id is not null;
  update public.order_payments set status = 'canceled' where order_id = o.id and status = 'pending';

  return jsonb_build_object('ok', true, 'orderId', o.id, 'amountCents', o.total_cents, 'mealCents', v_meal,
                            'account', r.psp_account_id, 'restaurantName', r.name, 'siret', r.siret,
                            'staleIntents', v_parts);
end $$;

create or replace function public.record_payment_part(p_order uuid, p_intent text, p_kind text, p_amount int, p_manual boolean)
returns void language sql security definer set search_path = public as $$
  insert into public.order_payments (order_id, restaurant_id, payment_intent_id, kind, amount_cents, capture_manual)
  select o.id, o.restaurant_id, p_intent, p_kind, p_amount, p_manual from public.orders o where o.id = p_order and o.status = 'held'
$$;

-- Webhook : une part est autorisée (capture manuelle) ou encaissée. La commande passe « payée »
-- quand toutes ses parts actives sont au moins autorisées. Appel avec un intent inconnu des parts :
-- ancien circuit à paiement unique (orders.payment_intent_id).
create or replace function public.confirm_payment(p_intent text, p_account text, p_amount int, p_status text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.order_payments; o public.orders; r public.restaurants; v_secured int;
begin
  if p_status not in ('authorized', 'succeeded') then return jsonb_build_object('ok', false, 'reason', 'status'); end if;
  select * into p from public.order_payments where payment_intent_id = p_intent for update;
  if p.id is null then
    if p_status = 'succeeded' then return public.confirm_payment(p_intent, p_account, p_amount); end if;
    return jsonb_build_object('ok', false, 'reason', 'unknown_intent');
  end if;
  select * into o from public.orders where id = p.order_id for update;
  select * into r from public.restaurants where id = o.restaurant_id;
  if r.psp_account_id is distinct from p_account or p_amount <> p.amount_cents then
    insert into public.order_events (order_id, type) values (o.id, 'payment_mismatch');
    return jsonb_build_object('ok', false, 'reason', 'mismatch');
  end if;
  if p.status = 'canceled' then
    insert into public.order_events (order_id, type) values (o.id, 'payment_on_canceled_part');
    return jsonb_build_object('ok', false, 'reason', 'canceled_part');
  end if;
  -- Une part encaissée ne redevient jamais « autorisée » si les événements arrivent dans le désordre.
  update public.order_payments set status = case when status = 'succeeded' then 'succeeded' else p_status end where id = p.id;

  select coalesce(sum(amount_cents), 0) into v_secured from public.order_payments
   where order_id = o.id and status in ('authorized', 'succeeded');
  if v_secured >= o.total_cents and o.paid_at is null then
    update public.orders set status = 'scheduled', paid_at = now(), hold_until = null,
           payment_intent_id = coalesce(payment_intent_id, p_intent)
     where id = o.id and status in ('held', 'cancelled');
    insert into public.payments (order_id, psp_reference, status, amount_cents)
    values (o.id, p_intent, 'succeeded', o.total_cents)
    on conflict (order_id) do nothing;
    insert into public.order_events (order_id, type) values (o.id, case when o.status = 'cancelled' then 'paid_after_expiry' else 'paid' end);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Parts autorisées à encaisser (appelée par capture-payments, clé de service).
create or replace function public.parts_to_capture(p_order uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'account', r.psp_account_id,
    'intents', coalesce((select jsonb_agg(p.payment_intent_id) from public.order_payments p
                          where p.order_id = o.id and p.status = 'authorized' and p.capture_manual), '[]'),
    'restaurantId', o.restaurant_id, 'status', o.status)
  from public.orders o join public.restaurants r on r.id = o.restaurant_id where o.id = p_order
$$;

-- Le client voit si son paiement attend encore une deuxième part.
create or replace function public.order_by_token(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'token', o.public_token, 'restaurantSlug', r.slug, 'restaurantName', r.name,
    'status', o.status, 'mode', o.mode, 'customer', jsonb_build_object('firstName', o.customer_first_name),
    'readyMs', extract(epoch from o.ready_at) * 1000, 'etaMs', extract(epoch from o.eta_at) * 1000,
    'launchAt', extract(epoch from o.launch_at) * 1000, 'arrivedAt', extract(epoch from o.arrived_at) * 1000,
    'totalCents', o.total_cents, 'paid', o.paid_at is not null,
    'paidOnline', o.payment_intent_id is not null or exists (select 1 from public.order_payments p where p.order_id = o.id),
    'mealVoucherCents', (select coalesce(sum(p.amount_cents), 0) from public.order_payments p
                          where p.order_id = o.id and p.kind = 'meal_voucher' and p.status in ('authorized', 'succeeded')),
    'lines', (select jsonb_agg(jsonb_build_object('itemId', i.menu_item_id, 'name', i.name, 'qty', i.qty,
                                                 'priceCents', i.unit_price_cents, 'allergens', i.allergens))
                from public.order_items i where i.order_id = o.id))
  from public.orders o join public.restaurants r on r.id = o.restaurant_id
  where o.public_token = p_token
$$;

-- Parts annulées par le client (retour arrière) ou par le serveur.
create or replace function public.cancel_payment_parts(p_order uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  select coalesce(jsonb_agg(payment_intent_id), '[]') into v from public.order_payments
   where order_id = p_order and status in ('pending', 'authorized') and payment_intent_id is not null;
  update public.order_payments set status = 'canceled' where order_id = p_order and status in ('pending', 'authorized');
  return v;
end $$;

revoke execute on function public.prepare_payment(uuid, text, text, int) from public, anon, authenticated;
revoke execute on function public.record_payment_part(uuid, text, text, int, boolean) from public, anon, authenticated;
revoke execute on function public.confirm_payment(text, text, int, text) from public, anon, authenticated;
revoke execute on function public.parts_to_capture(uuid) from public, anon, authenticated;
revoke execute on function public.cancel_payment_parts(uuid) from public, anon, authenticated;
grant execute on function public.prepare_payment(uuid, text, text, int) to service_role;
grant execute on function public.record_payment_part(uuid, text, text, int, boolean) to service_role;
grant execute on function public.confirm_payment(text, text, int, text) to service_role;
grant execute on function public.parts_to_capture(uuid) to service_role;
grant execute on function public.cancel_payment_parts(uuid) to service_role;
revoke execute on function public.order_by_token(uuid) from public;
grant execute on function public.order_by_token(uuid) to anon, authenticated;
