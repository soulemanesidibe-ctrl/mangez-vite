-- Fidélité des actifs du quartier : carte à tampons, remises entreprises voisines, commandes
-- groupées de bureau (paiement divisé ou payé par l'organisateur), rappel par courriel avant midi.
-- Logique miroir de src/lib/loyalty.js.
--
-- RGPD : le restaurant est responsable de traitement, MANGEZ VITE ! sous-traitant (art. 28).
-- Carte et rappel reposent chacun sur un consentement distinct, jamais pré-coché, journalisé
-- mot pour mot (art. 7.1 RGPD ; art. L34-5 CPCE pour le courriel commercial). Données effacées
-- 3 ans après le dernier passage (référentiel CNIL « gestion des activités commerciales »).

-- ── Cartes de fidélité ────────────────────────────────────────────────────────────────
-- La carte est identifiée par un jeton secret gardé dans le navigateur du client : personne ne
-- peut utiliser la récompense d'un autre en tapant son numéro, et aucun téléphone n'est requis.
create table public.loyalty_cards (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  first_name text not null check (length(first_name) between 1 and 60),
  email text check (email is null or email ~* '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$'),
  reminder_opt_in boolean not null default false,
  reminder_sent_on date,
  stamps integer not null default 0 check (stamps >= 0),
  stamps_expire_at timestamptz,
  visits integer not null default 0,
  rewards_used integer not null default 0,
  last_visit_at timestamptz,
  created_at timestamptz not null default now(),
  -- Le rappel exige une adresse.
  check (not reminder_opt_in or email is not null)
);
create index loyalty_cards_restaurant on public.loyalty_cards (restaurant_id, last_visit_at desc);

-- Preuve du consentement : texte exact accepté ou retiré, horodaté.
create table public.consent_log (
  id bigserial primary key,
  card_id uuid not null references public.loyalty_cards(id) on delete cascade,
  purpose text not null check (purpose in ('loyalty', 'reminder_email')),
  granted boolean not null,
  wording text not null,
  at timestamptz not null default now()
);

-- ── Entreprises voisines ──────────────────────────────────────────────────────────────
create table public.partner_companies (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  code text not null check (code ~ '^[A-Z0-9-]{3,20}$'),
  discount_pct integer not null default 10 check (discount_pct between 0 and 50),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (restaurant_id, code)
);

-- ── Commandes groupées ────────────────────────────────────────────────────────────────
create table public.order_groups (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  pay_mode text not null default 'split' check (pay_mode in ('split', 'organizer')),
  status text not null default 'open' check (status in ('open', 'locked', 'paid', 'cancelled')),
  order_id uuid references public.orders(id) on delete set null,
  company_id uuid references public.partner_companies(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.order_groups(id) on delete cascade,
  member_token uuid not null unique default gen_random_uuid(),
  first_name text not null check (length(first_name) between 1 and 60),
  is_organizer boolean not null default false,
  lines jsonb not null default '[]',
  card_id uuid references public.loyalty_cards(id) on delete set null,
  share_cents integer not null default 0 check (share_cents >= 0),
  payment_intent_id text unique,
  paid_at timestamptz,
  -- Part payée alors que la commande a été annulée : à rembourser par le restaurant.
  refund_due boolean not null default false,
  created_at timestamptz not null default now()
);
create index group_members_group on public.group_members (group_id);

-- ── Commandes : remises, fidélité, groupe ─────────────────────────────────────────────
alter table public.orders add column if not exists subtotal_cents integer;
alter table public.orders add column if not exists discount_cents integer not null default 0;
alter table public.orders add column if not exists card_id uuid references public.loyalty_cards(id) on delete set null;
alter table public.orders add column if not exists company_id uuid references public.partner_companies(id) on delete set null;
alter table public.orders add column if not exists reward_applied boolean not null default false;
alter table public.orders add column if not exists group_id uuid references public.order_groups(id) on delete set null;
alter table public.order_items add column if not exists for_name text;
-- Une part de commande groupée est une ligne de order_payments (migration 20261217170000).
alter table public.order_payments add column if not exists group_member_id uuid references public.group_members(id) on delete set null;

-- ── Sécurité d'accès ──────────────────────────────────────────────────────────────────
alter table public.loyalty_cards enable row level security;
alter table public.consent_log enable row level security;
alter table public.partner_companies enable row level security;
alter table public.order_groups enable row level security;
alter table public.group_members enable row level security;

-- Le client n'accède à rien directement : tout passe par les fonctions ci-dessous (jeton secret).
create policy cards_manager_read on public.loyalty_cards for select using (public.member_role(restaurant_id) = 'manager');
create policy consent_manager_read on public.consent_log for select
  using (exists (select 1 from public.loyalty_cards c where c.id = card_id and public.member_role(c.restaurant_id) = 'manager'));
create policy companies_staff_read on public.partner_companies for select using (public.member_role(restaurant_id) is not null);
create policy companies_manager_write on public.partner_companies for all
  using (public.member_role(restaurant_id) = 'manager') with check (public.member_role(restaurant_id) = 'manager');
create policy groups_staff_read on public.order_groups for select using (public.member_role(restaurant_id) is not null);
create policy group_members_staff_read on public.group_members for select
  using (exists (select 1 from public.order_groups g where g.id = group_id and public.member_role(g.restaurant_id) is not null));

-- ── Réglages fidélité (miroir de LOYALTY_DEFAULTS) ────────────────────────────────────
create or replace function public.mv_loyalty(r public.restaurants) returns jsonb
language sql immutable as $$
  select '{"enabled":true,"goal":6,"rewardType":"free_item","rewardPct":10,"rewardMaxCents":1500,"expiryDays":180}'::jsonb
         || coalesce(r.settings -> 'loyalty', '{}'::jsonb)
$$;

create or replace function public.mv_card_stamps(c public.loyalty_cards) returns int
language sql stable as $$
  select case when c.stamps_expire_at is not null and c.stamps_expire_at < now() then 0 else c.stamps end
$$;

-- Un passage payé : +1 tampon ; la récompense utilisée retire un cycle complet.
create or replace function public.mv_credit_card(p_card uuid, p_reward_used boolean) returns void
language plpgsql security definer set search_path = public as $$
declare c public.loyalty_cards; l jsonb;
begin
  select * into c from public.loyalty_cards where id = p_card for update;
  if c.id is null then return; end if;
  select public.mv_loyalty(r) into l from public.restaurants r where r.id = c.restaurant_id;
  update public.loyalty_cards
     set stamps = greatest(0, public.mv_card_stamps(c) - case when p_reward_used then (l->>'goal')::int else 0 end) + 1,
         stamps_expire_at = now() + make_interval(days => (l->>'expiryDays')::int),
         visits = visits + 1,
         rewards_used = rewards_used + case when p_reward_used then 1 else 0 end,
         last_visit_at = now()
   where id = p_card;
end $$;

-- Crédit automatique au paiement, quel que soit le circuit (paiement simulé, Stripe, groupe).
-- Ne réagit qu'au passage de paid_at de null à une valeur : un seul crédit par commande.
create or replace function public.mv_orders_on_paid() returns trigger
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  if old.paid_at is null and new.paid_at is not null then
    if new.card_id is not null then
      perform public.mv_credit_card(new.card_id, new.reward_applied);
    end if;
    if new.group_id is not null then
      for m in select distinct card_id from public.group_members
                where group_id = new.group_id and card_id is not null loop
        perform public.mv_credit_card(m.card_id, false);
      end loop;
      update public.order_groups set status = 'paid' where id = new.group_id;
    end if;
  end if;
  -- Commande de groupe annulée après des paiements partiels : parts à rembourser.
  if new.status = 'cancelled' and old.status <> 'cancelled' and new.group_id is not null and new.paid_at is null then
    update public.group_members set refund_due = true where group_id = new.group_id and paid_at is not null;
    update public.order_groups set status = 'cancelled' where id = new.group_id;
  end if;
  return new;
end $$;
create trigger orders_on_paid after update on public.orders
  for each row execute function public.mv_orders_on_paid();

-- ── Remises appliquées à une commande réservée, avant paiement ────────────────────────
-- Refusé dès qu'un paiement a été créé chez Stripe : le montant ne change plus.
create or replace function public.apply_benefits(
  p_token uuid, p_card_token uuid, p_company_code text, p_use_reward boolean
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders; r public.restaurants; c public.loyalty_cards; co public.partner_companies;
  l jsonb; v_sub int; v_company int := 0; v_reward int := 0; v_best int; v_stamps int := 0;
  v_reason text;
begin
  select * into o from public.orders where public_token = p_token for update;
  if o.id is null or o.status <> 'held' or o.hold_until < now() then
    return jsonb_build_object('ok', false, 'reason', 'not_held');
  end if;
  if o.payment_intent_id is not null or o.group_id is not null
     or exists (select 1 from public.order_payments p where p.order_id = o.id and p.status <> 'canceled') then
    return jsonb_build_object('ok', false, 'reason', 'locked');
  end if;
  select * into r from public.restaurants where id = o.restaurant_id;
  l := public.mv_loyalty(r);
  select coalesce(sum(qty * unit_price_cents), 0) into v_sub from public.order_items where order_id = o.id;

  if coalesce(trim(p_company_code), '') <> '' then
    select * into co from public.partner_companies
     where restaurant_id = r.id and active and code = upper(regexp_replace(p_company_code, '\s', '', 'g'));
    if co.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown_code'); end if;
    v_company := round(v_sub * co.discount_pct / 100.0);
  end if;

  if p_card_token is not null then
    select * into c from public.loyalty_cards where token = p_card_token and restaurant_id = r.id;
    v_stamps := coalesce(public.mv_card_stamps(c), 0);
  end if;
  if coalesce(p_use_reward, false) then
    if c.id is null or not (l->>'enabled')::boolean or v_stamps < (l->>'goal')::int then
      v_reason := 'no_reward';
    else
      if l->>'rewardType' = 'percent' then
        v_reward := round((v_sub - v_company) * (l->>'rewardPct')::int / 100.0);
      else
        select max(i.unit_price_cents) into v_best from public.order_items i
          left join public.menu_items m on m.id = i.menu_item_id
         where i.order_id = o.id and m.category = 'Plats';
        if v_best is null then select max(unit_price_cents) into v_best from public.order_items where order_id = o.id; end if;
        v_reward := least(v_best, (l->>'rewardMaxCents')::int);
      end if;
      if v_sub - v_company - v_reward < 50 then v_reward := 0; v_reason := 'min_amount'; end if;
    end if;
  end if;

  update public.orders
     set subtotal_cents = v_sub, discount_cents = v_company + v_reward, total_cents = v_sub - v_company - v_reward,
         card_id = c.id, company_id = co.id, reward_applied = v_reward > 0
   where id = o.id;
  return jsonb_build_object('ok', true, 'subtotal', v_sub, 'companyDiscount', v_company, 'rewardDiscount', v_reward,
                            'total', v_sub - v_company - v_reward, 'companyName', co.name, 'reason', v_reason,
                            'stamps', v_stamps, 'goal', (l->>'goal')::int);
end $$;

-- ── Carte de fidélité côté client ─────────────────────────────────────────────────────
create or replace function public.loyalty_card(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'token', c.token, 'firstName', c.first_name, 'email', c.email, 'reminderOptIn', c.reminder_opt_in,
    'stamps', public.mv_card_stamps(c), 'stampsExpireAt', extract(epoch from c.stamps_expire_at) * 1000,
    'visits', c.visits, 'restaurantSlug', r.slug, 'restaurantName', r.name, 'loyalty', public.mv_loyalty(r))
  from public.loyalty_cards c join public.restaurants r on r.id = c.restaurant_id
  where c.token = p_token
$$;

-- Adhésion après une commande payée : ce passage compte déjà.
create or replace function public.loyalty_join(
  p_order_token uuid, p_first_name text, p_email text, p_reminder boolean, p_loyalty_wording text, p_reminder_wording text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orders; c public.loyalty_cards; v_email text := nullif(lower(trim(p_email)), '');
begin
  if coalesce(trim(p_first_name), '') = '' or coalesce(trim(p_loyalty_wording), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if coalesce(p_reminder, false) and (v_email is null or coalesce(trim(p_reminder_wording), '') = '') then
    return jsonb_build_object('ok', false, 'reason', 'email_required');
  end if;
  select * into o from public.orders where public_token = p_order_token for update;
  if o.id is null or o.paid_at is null then return jsonb_build_object('ok', false, 'reason', 'not_paid'); end if;
  if o.card_id is not null then
    return jsonb_build_object('ok', false, 'reason', 'already');
  end if;
  insert into public.loyalty_cards (restaurant_id, first_name, email, reminder_opt_in)
  values (o.restaurant_id, left(trim(p_first_name), 60), v_email, coalesce(p_reminder, false))
  returning * into c;
  insert into public.consent_log (card_id, purpose, granted, wording) values (c.id, 'loyalty', true, left(p_loyalty_wording, 600));
  if coalesce(p_reminder, false) then
    insert into public.consent_log (card_id, purpose, granted, wording) values (c.id, 'reminder_email', true, left(p_reminder_wording, 600));
  end if;
  update public.orders set card_id = c.id where id = o.id;
  perform public.mv_credit_card(c.id, false);
  return jsonb_build_object('ok', true, 'token', c.token);
end $$;

create or replace function public.loyalty_update(p_token uuid, p_email text, p_reminder boolean, p_wording text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.loyalty_cards; v_email text := nullif(lower(trim(p_email)), '');
begin
  select * into c from public.loyalty_cards where token = p_token for update;
  if c.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if coalesce(p_reminder, false) and v_email is null then return jsonb_build_object('ok', false, 'reason', 'email_required'); end if;
  update public.loyalty_cards set email = v_email, reminder_opt_in = coalesce(p_reminder, false) where id = c.id;
  if coalesce(p_reminder, false) is distinct from c.reminder_opt_in then
    insert into public.consent_log (card_id, purpose, granted, wording)
    values (c.id, 'reminder_email', coalesce(p_reminder, false), left(coalesce(nullif(p_wording, ''), 'Désinscription'), 600));
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Droit à l'effacement (art. 17 RGPD) : la carte et son journal disparaissent, les ventes restent.
create or replace function public.loyalty_forget(p_token uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.loyalty_cards where token = p_token
$$;

-- ── Commandes groupées ────────────────────────────────────────────────────────────────
create or replace function public.mv_group_lines(p_restaurant uuid, p_lines jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('itemId', m.id, 'qty', (l->>'qty')::int)), '[]'::jsonb)
    from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) l
    join public.menu_items m on m.id = (l->>'itemId')::uuid and m.restaurant_id = p_restaurant and m.available
   where (l->>'qty')::int between 1 and 20
$$;

create or replace function public.group_create(p_slug text, p_first_name text, p_pay_mode text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.restaurants; g public.order_groups; m public.group_members;
begin
  select * into r from public.restaurants where slug = p_slug;
  if r.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if coalesce(trim(p_first_name), '') = '' or p_pay_mode not in ('split', 'organizer') then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  insert into public.order_groups (restaurant_id, pay_mode) values (r.id, p_pay_mode) returning * into g;
  insert into public.group_members (group_id, first_name, is_organizer) values (g.id, left(trim(p_first_name), 60), true) returning * into m;
  return jsonb_build_object('ok', true, 'groupToken', g.token, 'memberToken', m.member_token);
end $$;

create or replace function public.group_join(p_group_token uuid, p_first_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g public.order_groups; m public.group_members;
begin
  select * into g from public.order_groups where token = p_group_token;
  if g.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if g.status <> 'open' then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;
  if coalesce(trim(p_first_name), '') = '' then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if (select count(*) from public.group_members where group_id = g.id) >= 30 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;
  insert into public.group_members (group_id, first_name) values (g.id, left(trim(p_first_name), 60)) returning * into m;
  return jsonb_build_object('ok', true, 'memberToken', m.member_token);
end $$;

create or replace function public.group_set_lines(p_member_token uuid, p_lines jsonb, p_card_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.group_members; g public.order_groups; v_card uuid;
begin
  select * into m from public.group_members where member_token = p_member_token for update;
  if m.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  select * into g from public.order_groups where id = m.group_id;
  if g.status <> 'open' then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;
  select id into v_card from public.loyalty_cards where token = p_card_token and restaurant_id = g.restaurant_id;
  update public.group_members set lines = public.mv_group_lines(g.restaurant_id, p_lines), card_id = v_card where id = m.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.group_leave(p_member_token uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.group_members m using public.order_groups g
   where m.member_token = p_member_token and g.id = m.group_id and g.status = 'open' and not m.is_organizer
$$;

create or replace function public.group_view(p_group_token uuid, p_member_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'token', g.token, 'status', g.status, 'payMode', g.pay_mode,
    'restaurantSlug', r.slug, 'restaurantName', r.name,
    'orderToken', o.public_token, 'orderStatus', o.status,
    'readyMs', extract(epoch from o.ready_at) * 1000, 'mode', o.mode,
    'holdUntil', extract(epoch from o.hold_until) * 1000,
    'subtotal', o.subtotal_cents, 'discount', o.discount_cents, 'total', o.total_cents,
    'company', case when co.id is null then null else jsonb_build_object('name', co.name, 'pct', co.discount_pct) end,
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'firstName', m.first_name, 'isOrganizer', m.is_organizer,
        'isMe', m.member_token = p_member_token, 'shareCents', m.share_cents,
        'paid', m.paid_at is not null, 'refundDue', m.refund_due, 'hasCard', m.card_id is not null,
        'lines', (select coalesce(jsonb_agg(jsonb_build_object(
                    'itemId', mi.id, 'name', mi.name, 'qty', (l->>'qty')::int, 'priceCents', mi.price_cents,
                    'allergens', mi.allergens)), '[]'::jsonb)
                    from jsonb_array_elements(m.lines) l join public.menu_items mi on mi.id = (l->>'itemId')::uuid)
      ) order by m.is_organizer desc, m.created_at), '[]'::jsonb)
      from public.group_members m where m.group_id = g.id))
  from public.order_groups g
  join public.restaurants r on r.id = g.restaurant_id
  left join public.orders o on o.id = g.order_id
  left join public.partner_companies co on co.id = g.company_id
  where g.token = p_group_token
    and exists (select 1 from public.group_members x where x.group_id = g.id and x.member_token = p_member_token)
$$;

-- L'organisateur réserve le créneau pour tout le groupe, puis chacun paie sa part.
create or replace function public.group_lock(
  p_member_token uuid, p_ready timestamptz, p_mode text, p_company_code text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  m public.group_members; g public.order_groups; r public.restaurants; co public.partner_companies;
  v_lines jsonb; v_res jsonb; o public.orders; v_sub int; v_total int; v_sum int; v_alloc int := 0;
  v_last uuid; x record;
begin
  select * into m from public.group_members where member_token = p_member_token;
  if m.id is null or not m.is_organizer then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into g from public.order_groups where id = m.group_id for update;
  if g.status <> 'open' then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;
  select * into r from public.restaurants where id = g.restaurant_id;

  if coalesce(trim(p_company_code), '') <> '' then
    select * into co from public.partner_companies
     where restaurant_id = r.id and active and code = upper(regexp_replace(p_company_code, '\s', '', 'g'));
    if co.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown_code'); end if;
  end if;

  select coalesce(jsonb_agg(l), '[]'::jsonb) into v_lines
    from public.group_members gm, jsonb_array_elements(gm.lines) l where gm.group_id = g.id;
  if jsonb_array_length(v_lines) = 0 then return jsonb_build_object('ok', false, 'reason', 'empty'); end if;

  v_res := public.place_order(r.slug, v_lines, p_ready, p_mode, m.first_name, null);
  if not (v_res->>'ok')::boolean then return v_res; end if;
  select * into o from public.orders where public_token = (v_res->>'token')::uuid for update;

  -- Bon de cuisine nominatif : une ligne par personne.
  delete from public.order_items where order_id = o.id;
  insert into public.order_items (order_id, menu_item_id, name, qty, unit_price_cents, allergens, for_name)
  select o.id, mi.id, mi.name, (l->>'qty')::int, mi.price_cents, mi.allergens, gm.first_name
    from public.group_members gm, jsonb_array_elements(gm.lines) l
    join public.menu_items mi on mi.id = (l->>'itemId')::uuid
   where gm.group_id = g.id;

  select coalesce(sum(qty * unit_price_cents), 0) into v_sub from public.order_items where order_id = o.id;
  v_total := v_sub - case when co.id is null then 0 else round(v_sub * co.discount_pct / 100.0)::int end;
  update public.orders
     set subtotal_cents = v_sub, discount_cents = v_sub - v_total, total_cents = v_total,
         company_id = co.id, group_id = g.id,
         hold_until = now() + make_interval(mins => coalesce((r.settings->>'groupHoldMin')::int, 15))
   where id = o.id;

  -- Parts : au prorata du panier de chacun (remise comprise) ou tout pour l'organisateur.
  update public.group_members set share_cents = 0 where group_id = g.id;
  if g.pay_mode = 'organizer' then
    update public.group_members set share_cents = v_total where id = m.id;
  else
    for x in select gm.id, coalesce(sum((l->>'qty')::int * mi.price_cents), 0) sub
               from public.group_members gm
               left join lateral jsonb_array_elements(gm.lines) l on true
               left join public.menu_items mi on mi.id = (l->>'itemId')::uuid
              where gm.group_id = g.id group by gm.id, gm.created_at order by gm.created_at loop
      if x.sub > 0 then
        update public.group_members set share_cents = floor(x.sub::numeric * v_total / v_sub) where id = x.id;
        v_alloc := v_alloc + floor(x.sub::numeric * v_total / v_sub);
        v_last := x.id;
      end if;
    end loop;
    update public.group_members set share_cents = share_cents + (v_total - v_alloc) where id = v_last;
  end if;

  update public.order_groups set status = 'locked', order_id = o.id, company_id = co.id where id = g.id;
  return jsonb_build_object('ok', true, 'orderToken', o.public_token);
end $$;

-- Changer d'horaire tant que personne n'a payé.
create or replace function public.group_unlock(p_member_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.group_members; g public.order_groups;
begin
  select * into m from public.group_members where member_token = p_member_token;
  if m.id is null or not m.is_organizer then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into g from public.order_groups where id = m.group_id for update;
  if g.status <> 'locked' then return jsonb_build_object('ok', false, 'reason', 'not_locked'); end if;
  if exists (select 1 from public.group_members where group_id = g.id and (paid_at is not null or payment_intent_id is not null)) then
    return jsonb_build_object('ok', false, 'reason', 'payment_started');
  end if;
  update public.orders set status = 'cancelled' where id = g.order_id and status = 'held';
  update public.group_members set share_cents = 0 where group_id = g.id;
  update public.order_groups set status = 'open', order_id = null where id = g.id;
  return jsonb_build_object('ok', true);
end $$;

-- L'organisateur reprend les parts que personne n'a commencé à payer.
create or replace function public.group_cover_rest(p_member_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.group_members; v_sum int;
begin
  select * into m from public.group_members where member_token = p_member_token for update;
  if m.id is null or not m.is_organizer then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if m.paid_at is not null or m.payment_intent_id is not null then
    return jsonb_build_object('ok', false, 'reason', 'own_share_started');
  end if;
  select coalesce(sum(share_cents), 0) into v_sum from public.group_members
   where group_id = m.group_id and id <> m.id and paid_at is null and payment_intent_id is null;
  update public.group_members set share_cents = 0
   where group_id = m.group_id and id <> m.id and paid_at is null and payment_intent_id is null;
  update public.group_members set share_cents = share_cents + v_sum where id = m.id;
  return jsonb_build_object('ok', true, 'covered', v_sum);
end $$;

-- Une part payée ; quand toutes le sont, la commande part en cuisine.
create or replace function public.mv_group_share_paid(p_member uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.group_members; g public.order_groups; o public.orders;
begin
  select * into m from public.group_members where id = p_member for update;
  if m.paid_at is not null then return jsonb_build_object('ok', true, 'already', true); end if;
  select * into g from public.order_groups where id = m.group_id for update;
  select * into o from public.orders where id = g.order_id for update;
  update public.group_members set paid_at = now(), refund_due = (o.status = 'cancelled' and o.paid_at is null) where id = m.id;
  if not exists (select 1 from public.group_members where group_id = g.id and share_cents > 0 and paid_at is null) then
    -- Comme pour une commande seule : un paiement complet arrivé après expiration est honoré.
    update public.orders set status = 'scheduled', paid_at = now(), hold_until = null
     where id = o.id and paid_at is null and status in ('held', 'cancelled');
    update public.group_members set refund_due = false where group_id = g.id;
    insert into public.order_events (order_id, type) values (o.id, 'paid');
  else
    -- Le temps que les autres paient.
    update public.orders set hold_until = greatest(hold_until, now() + interval '10 minutes') where id = o.id and status = 'held';
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Paiement simulé d'une part : restaurants de démonstration seulement.
create or replace function public.group_pay_test(p_group_token uuid, p_member uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g public.order_groups; m public.group_members;
begin
  select * into g from public.order_groups where token = p_group_token;
  select * into m from public.group_members where id = p_member and group_id = g.id;
  if m.id is null or g.status <> 'locked' or m.share_cents = 0 then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if not (select allow_test_payments from public.restaurants where id = g.restaurant_id) then
    return jsonb_build_object('ok', false, 'reason', 'test_payments_disabled');
  end if;
  if (select status from public.orders where id = g.order_id) <> 'held' then
    return jsonb_build_object('ok', false, 'reason', 'hold_expired');
  end if;
  return public.mv_group_share_paid(m.id);
end $$;

-- Appelée par la fonction create-group-payment (clé de service) avant de créer le paiement Stripe d'une part.
create or replace function public.prepare_group_payment(p_group_token uuid, p_member uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g public.order_groups; m public.group_members; o public.orders; r public.restaurants;
begin
  select * into g from public.order_groups where token = p_group_token;
  select * into m from public.group_members where id = p_member and group_id = g.id for update;
  if m.id is null or g.status <> 'locked' or m.share_cents < 50 then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if m.paid_at is not null then return jsonb_build_object('ok', false, 'reason', 'already_paid'); end if;
  select * into o from public.orders where id = g.order_id for update;
  if o.status <> 'held' or o.hold_until < now() then return jsonb_build_object('ok', false, 'reason', 'hold_expired'); end if;
  select * into r from public.restaurants where id = g.restaurant_id;
  if r.psp_account_id is null or not r.psp_charges_enabled then return jsonb_build_object('ok', false, 'reason', 'payments_disabled'); end if;
  update public.orders set hold_until = greatest(hold_until, now() + interval '10 minutes') where id = o.id;
  return jsonb_build_object('ok', true, 'memberId', m.id, 'orderId', o.id, 'amountCents', m.share_cents,
                            'firstName', m.first_name, 'account', r.psp_account_id, 'restaurantName', r.name,
                            'paymentIntentId', m.payment_intent_id);
end $$;

create or replace function public.set_group_intent(p_member uuid, p_intent text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.group_members; g public.order_groups;
begin
  select * into m from public.group_members where id = p_member and paid_at is null for update;
  if m.id is null then return; end if;
  select * into g from public.order_groups where id = m.group_id;
  update public.order_payments set status = 'canceled'
   where group_member_id = m.id and status = 'pending' and payment_intent_id is distinct from p_intent;
  update public.group_members set payment_intent_id = p_intent where id = m.id;
  insert into public.order_payments (order_id, restaurant_id, payment_intent_id, kind, amount_cents, capture_manual, group_member_id)
  select o.id, o.restaurant_id, p_intent, 'card', m.share_cents, false, m.id
    from public.orders o where o.id = g.order_id and o.status = 'held'
  on conflict (payment_intent_id) do nothing;
end $$;

-- Appelée par le webhook Stripe (metadata.kind = 'group_share'), signature vérifiée en amont.
create or replace function public.confirm_group_payment(p_intent text, p_account text, p_amount int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.group_members; r public.restaurants; o public.orders;
begin
  select * into m from public.group_members where payment_intent_id = p_intent for update;
  if m.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown_intent'); end if;
  select r2.* into r from public.restaurants r2 join public.order_groups g on g.restaurant_id = r2.id where g.id = m.group_id;
  if r.psp_account_id is distinct from p_account or p_amount <> m.share_cents then
    return jsonb_build_object('ok', false, 'reason', 'mismatch');
  end if;
  select o2.* into o from public.orders o2 join public.order_groups g on g.order_id = o2.id where g.id = m.group_id;
  update public.group_members
     set paid_at = coalesce(paid_at, now()), refund_due = (o.status = 'cancelled' and o.paid_at is null)
   where id = m.id;
  update public.orders set hold_until = greatest(hold_until, now() + interval '10 minutes') where id = o.id and status = 'held';
  -- La règle commune (somme des parts ≥ total) fait passer la commande en cuisine.
  return public.confirm_payment(p_intent, p_account, p_amount, 'succeeded');
end $$;

-- ── Rappel avant midi ─────────────────────────────────────────────────────────────────
-- Lot à envoyer (fonction send-lunch-reminders, clé de service) : jours ouvrés, une fois par jour,
-- seulement les cartes qui l'ont accepté et sont venues dans les 60 derniers jours.
create or replace function public.reminder_batch() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  with due as (
    select c.id, c.token, c.email, c.first_name, r.name restaurant_name, r.slug,
           coalesce(r.settings #>> '{reminder,message}', 'Commandez maintenant, votre déjeuner sera prêt à l''heure choisie, sans attente.') message
      from public.loyalty_cards c join public.restaurants r on r.id = c.restaurant_id
     where c.reminder_opt_in and c.email is not null
       and coalesce((r.settings #>> '{reminder,enabled}')::boolean, false)
       and extract(isodow from now() at time zone 'Europe/Paris') between 1 and 5
       and to_char(now() at time zone 'Europe/Paris', 'HH24:MI') >= coalesce(r.settings #>> '{reminder,hour}', '11:00')
       and (c.reminder_sent_on is null or c.reminder_sent_on < (now() at time zone 'Europe/Paris')::date)
       and c.last_visit_at > now() - interval '60 days'
     for update of c skip locked
  ), marked as (
    update public.loyalty_cards c set reminder_sent_on = (now() at time zone 'Europe/Paris')::date
      from due where c.id = due.id returning due.*
  )
  select coalesce(jsonb_agg(to_jsonb(marked)), '[]'::jsonb) into v from marked;
  return v;
end $$;

-- ── Durées de conservation ────────────────────────────────────────────────────────────
create or replace function public.mv_purge_loyalty() returns void
language sql security definer set search_path = public as $$
  delete from public.loyalty_cards where coalesce(last_visit_at, created_at) < now() - interval '3 years';
  delete from public.group_members gm using public.order_groups g
   where g.id = gm.group_id and g.created_at < now() - interval '90 days' and not gm.refund_due;
$$;
select cron.schedule('mv-purge-loyalty', '17 3 * * *', $$select public.mv_purge_loyalty()$$);

-- ── Droits d'exécution ────────────────────────────────────────────────────────────────
-- Les fonctions SECURITY DEFINER sont exécutables par PUBLIC par défaut : on ferme tout, puis on ouvre.
revoke execute on function
  public.mv_loyalty(public.restaurants), public.mv_card_stamps(public.loyalty_cards), public.mv_credit_card(uuid, boolean),
  public.mv_orders_on_paid(), public.apply_benefits(uuid, uuid, text, boolean), public.loyalty_card(uuid),
  public.loyalty_join(uuid, text, text, boolean, text, text), public.loyalty_update(uuid, text, boolean, text),
  public.loyalty_forget(uuid), public.mv_group_lines(uuid, jsonb), public.group_create(text, text, text),
  public.group_join(uuid, text), public.group_set_lines(uuid, jsonb, uuid), public.group_leave(uuid),
  public.group_view(uuid, uuid), public.group_lock(uuid, timestamptz, text, text), public.group_unlock(uuid),
  public.group_cover_rest(uuid), public.mv_group_share_paid(uuid), public.group_pay_test(uuid, uuid),
  public.prepare_group_payment(uuid, uuid), public.set_group_intent(uuid, text),
  public.confirm_group_payment(text, text, int), public.reminder_batch(), public.mv_purge_loyalty()
from public, anon, authenticated;

grant execute on function public.mv_loyalty(public.restaurants) to anon, authenticated;
grant execute on function public.mv_card_stamps(public.loyalty_cards) to anon, authenticated;
grant execute on function public.apply_benefits(uuid, uuid, text, boolean) to anon, authenticated;
grant execute on function public.loyalty_card(uuid) to anon, authenticated;
grant execute on function public.loyalty_join(uuid, text, text, boolean, text, text) to anon, authenticated;
grant execute on function public.loyalty_update(uuid, text, boolean, text) to anon, authenticated;
grant execute on function public.loyalty_forget(uuid) to anon, authenticated;
grant execute on function public.group_create(text, text, text) to anon, authenticated;
grant execute on function public.group_join(uuid, text) to anon, authenticated;
grant execute on function public.group_set_lines(uuid, jsonb, uuid) to anon, authenticated;
grant execute on function public.group_leave(uuid) to anon, authenticated;
grant execute on function public.group_view(uuid, uuid) to anon, authenticated;
grant execute on function public.group_lock(uuid, timestamptz, text, text) to anon, authenticated;
grant execute on function public.group_unlock(uuid) to anon, authenticated;
grant execute on function public.group_cover_rest(uuid) to anon, authenticated;
grant execute on function public.group_pay_test(uuid, uuid) to anon, authenticated;
grant execute on function public.prepare_group_payment(uuid, uuid) to service_role;
grant execute on function public.set_group_intent(uuid, text) to service_role;
grant execute on function public.confirm_group_payment(text, text, int) to service_role;
grant execute on function public.reminder_batch() to service_role;
