-- Administration MANGEZ VITE ! : équipe interne (super-admin), abonnements des restaurants,
-- codes d'essai et de remise, journal des actions.
-- Aucune table de ce fichier n'est lisible par anon. Les écritures passent par des fonctions
-- SECURITY DEFINER qui revérifient le rôle en base et journalisent l'action.
-- Règles miroir de src/lib/admin.js (testées dans admin.test.js).

-- Équipe MANGEZ VITE ! : un compte n'y entre que par le SQL Editor (clé de service), jamais par l'app.
create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
create policy platform_admins_self_read on public.platform_admins for select using (user_id = auth.uid());

create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid())
$$;
-- Appelée par les policies : anon doit pouvoir l'exécuter (elle répond faux sans session).
grant execute on function public.is_platform_admin() to anon, authenticated;

-- Coupure des commandes en ligne d'un restaurant suspendu. Lisible publiquement (la page client
-- doit l'afficher), modifiable seulement par l'équipe MANGEZ VITE !.
alter table public.restaurants add column if not exists ordering_suspended boolean not null default false;

create or replace function public.guard_restaurant_admin_columns()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.ordering_suspended is distinct from old.ordering_suspended
     and auth.uid() is not null and not public.is_platform_admin() then
    raise exception 'forbidden';
  end if;
  return new;
end $$;
create trigger restaurants_guard_admin_columns before update on public.restaurants
  for each row execute function public.guard_restaurant_admin_columns();

create or replace function public.guard_order_restaurant_open()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select ordering_suspended from public.restaurants where id = new.restaurant_id) then
    raise exception 'restaurant_suspended';
  end if;
  return new;
end $$;
create trigger orders_guard_restaurant_open before insert on public.orders
  for each row execute function public.guard_order_restaurant_open();

-- Abonnement : une ligne par restaurant.
create table public.subscriptions (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  status text not null default 'trial' check (status in ('trial','active','past_due','suspended','cancelled')),
  plan text,
  monthly_price_cents integer check (monthly_price_cents >= 0),
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  discount_pct smallint not null default 0 check (discount_pct between 0 and 100),
  discount_until timestamptz,
  billing_reference text,
  past_due_since timestamptz,
  cancel_reason text check (cancel_reason in ('prix','peu_de_commandes','usage_difficile','fonction_manquante','fermeture','concurrent','autre')),
  note text,
  updated_at timestamptz not null default now()
);
alter table public.subscriptions enable row level security;
create policy subscriptions_admin_read on public.subscriptions for select using (public.is_platform_admin());
create policy subscriptions_manager_read on public.subscriptions for select using (public.member_role(restaurant_id) = 'manager');

insert into public.subscriptions (restaurant_id, trial_ends_at)
select id, now() + interval '30 days' from public.restaurants
on conflict do nothing;

create or replace function public.create_default_subscription()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.subscriptions (restaurant_id, trial_ends_at)
  values (new.id, now() + interval '30 days') on conflict do nothing;
  return new;
end $$;
create trigger restaurants_default_subscription after insert on public.restaurants
  for each row execute function public.create_default_subscription();

-- Codes d'essai (jours offerts) et de remise (pourcentage pendant N mois).
create table public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (code ~ '^[A-Z0-9-]{4,32}$'),
  kind text not null check (kind in ('trial','discount')),
  trial_days smallint check (trial_days between 1 and 365),
  discount_pct smallint check (discount_pct between 1 and 100),
  discount_months smallint check (discount_months between 1 and 36),
  max_redemptions integer check (max_redemptions > 0),
  redeemed_count integer not null default 0,
  expires_at timestamptz,
  active boolean not null default true,
  note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint promo_shape check (
    (kind = 'trial' and trial_days is not null and discount_pct is null and discount_months is null) or
    (kind = 'discount' and trial_days is null and discount_pct is not null and discount_months is not null)
  ),
  constraint promo_quota check (max_redemptions is null or redeemed_count <= max_redemptions)
);
alter table public.promo_codes enable row level security;
create policy promo_codes_admin_read on public.promo_codes for select using (public.is_platform_admin());

create table public.promo_redemptions (
  code_id uuid not null references public.promo_codes(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  primary key (code_id, restaurant_id)
);
alter table public.promo_redemptions enable row level security;
create policy promo_redemptions_admin_read on public.promo_redemptions for select using (public.is_platform_admin());
create policy promo_redemptions_manager_read on public.promo_redemptions for select using (public.member_role(restaurant_id) = 'manager');

-- Journal des actions d'administration : ajout seul.
create table public.admin_audit (
  id bigserial primary key,
  actor uuid,
  action text not null,
  restaurant_id uuid references public.restaurants(id) on delete set null,
  details jsonb not null default '{}',
  at timestamptz not null default now()
);
alter table public.admin_audit enable row level security;
create policy admin_audit_admin_read on public.admin_audit for select using (public.is_platform_admin());

create or replace function public.refuse_audit_change()
returns trigger language plpgsql as $$ begin raise exception 'admin_audit est en ajout seul'; end $$;
create trigger admin_audit_append_only before update or delete on public.admin_audit
  for each row execute function public.refuse_audit_change();

-- Vue d'ensemble pour l'écran d'administration.
create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'slug', r.slug, 'name', r.name, 'address', r.address,
      'createdAt', extract(epoch from r.created_at) * 1000,
      'orderingSuspended', r.ordering_suspended,
      'cashRegister', r.cash_register, 'kycStatus', r.psp_kyc_status,
      'status', s.status, 'plan', s.plan, 'monthlyPriceCents', s.monthly_price_cents,
      'trialEndsAt', extract(epoch from s.trial_ends_at) * 1000,
      'currentPeriodEnd', extract(epoch from s.current_period_end) * 1000,
      'discountPct', s.discount_pct, 'discountUntil', extract(epoch from s.discount_until) * 1000,
      'note', s.note, 'cancelReason', s.cancel_reason,
      'pastDueSince', extract(epoch from s.past_due_since) * 1000,
      'orders30d', (select count(*) from public.orders o where o.restaurant_id = r.id
                      and o.paid_at > now() - interval '30 days'),
      'ordersPrev30d', (select count(*) from public.orders o where o.restaurant_id = r.id
                          and o.paid_at between now() - interval '60 days' and now() - interval '30 days'),
      'lastOrderAt', (select extract(epoch from max(o.paid_at)) * 1000 from public.orders o where o.restaurant_id = r.id),
      'menuReady', (select count(*) from public.menu_items m where m.restaurant_id = r.id and m.available),
      'staffCount', (select count(*) from public.restaurant_members rm where rm.restaurant_id = r.id),
      'codes', (select coalesce(jsonb_agg(c.code order by pr.redeemed_at), '[]') from public.promo_redemptions pr
                  join public.promo_codes c on c.id = pr.code_id where pr.restaurant_id = r.id)
    ) order by r.name)
    from public.restaurants r left join public.subscriptions s on s.restaurant_id = r.id
  ), '[]'::jsonb);
end $$;

-- Changement d'abonnement par l'équipe, journalisé. Suspendu ou résilié coupe les commandes.
create or replace function public.admin_set_subscription(
  p_restaurant uuid, p_status text, p_trial_ends_at timestamptz, p_current_period_end timestamptz,
  p_plan text, p_monthly_price_cents integer, p_note text, p_cancel_reason text
) returns void language plpgsql security definer set search_path = public as $$
declare before_row public.subscriptions;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  select * into before_row from public.subscriptions where restaurant_id = p_restaurant for update;
  if before_row.restaurant_id is null then raise exception 'not_found'; end if;
  if p_status = 'cancelled' and p_cancel_reason is null then raise exception 'cancel_reason_required'; end if;

  update public.subscriptions set
    status = p_status, trial_ends_at = p_trial_ends_at, current_period_end = p_current_period_end,
    plan = nullif(trim(p_plan), ''), monthly_price_cents = p_monthly_price_cents,
    note = nullif(trim(p_note), ''),
    -- Motif de départ obligatoire à la résiliation : c'est ce qui permet de comprendre le churn.
    cancel_reason = case when p_status = 'cancelled' then p_cancel_reason end,
    past_due_since = case when p_status = 'past_due' then coalesce(before_row.past_due_since, now()) end,
    updated_at = now()
  where restaurant_id = p_restaurant;
  update public.restaurants set ordering_suspended = p_status in ('suspended','cancelled') where id = p_restaurant;

  insert into public.admin_audit (actor, action, restaurant_id, details)
  values (auth.uid(), 'subscription.update', p_restaurant,
          jsonb_build_object('from', before_row.status, 'to', p_status,
                             'trialEndsAt', p_trial_ends_at, 'plan', p_plan, 'cancelReason', p_cancel_reason));
end $$;

create or replace function public.admin_create_code(
  p_code text, p_kind text, p_trial_days int, p_discount_pct int, p_discount_months int,
  p_max_redemptions int, p_expires_at timestamptz, p_note text
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  insert into public.promo_codes (code, kind, trial_days, discount_pct, discount_months,
                                  max_redemptions, expires_at, note, created_by)
  values (upper(trim(p_code)), p_kind,
          case when p_kind = 'trial' then p_trial_days end,
          case when p_kind = 'discount' then p_discount_pct end,
          case when p_kind = 'discount' then p_discount_months end,
          p_max_redemptions, p_expires_at, nullif(trim(p_note), ''), auth.uid())
  returning id into v_id;
  insert into public.admin_audit (actor, action, details)
  values (auth.uid(), 'code.create', jsonb_build_object('code', upper(trim(p_code)), 'kind', p_kind));
  return v_id;
end $$;

create or replace function public.admin_set_code_active(p_code uuid, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  update public.promo_codes set active = p_active where id = p_code;
  insert into public.admin_audit (actor, action, details)
  values (auth.uid(), case when p_active then 'code.enable' else 'code.disable' end,
          jsonb_build_object('code', (select code from public.promo_codes where id = p_code)));
end $$;

-- Saisie d'un code par le gérant (ou appliquée par l'équipe). Verrou sur le code : le quota
-- ne peut pas être dépassé par deux saisies simultanées.
create or replace function public.redeem_promo_code(p_restaurant uuid, p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.promo_codes; s public.subscriptions; v_base timestamptz;
begin
  if public.member_role(p_restaurant) is distinct from 'manager' and not public.is_platform_admin() then
    raise exception 'forbidden';
  end if;
  select * into c from public.promo_codes where code = upper(trim(p_code)) for update;
  if c.id is null or not c.active then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  if c.expires_at is not null and c.expires_at < now() then return jsonb_build_object('ok', false, 'reason', 'expired'); end if;
  if c.max_redemptions is not null and c.redeemed_count >= c.max_redemptions then
    return jsonb_build_object('ok', false, 'reason', 'exhausted');
  end if;
  if exists (select 1 from public.promo_redemptions where code_id = c.id and restaurant_id = p_restaurant) then
    return jsonb_build_object('ok', false, 'reason', 'already_used');
  end if;

  select * into s from public.subscriptions where restaurant_id = p_restaurant for update;
  if c.kind = 'trial' then
    if s.status not in ('trial') then return jsonb_build_object('ok', false, 'reason', 'not_in_trial'); end if;
    v_base := greatest(coalesce(s.trial_ends_at, now()), now());
    update public.subscriptions set trial_ends_at = v_base + make_interval(days => c.trial_days), updated_at = now()
     where restaurant_id = p_restaurant;
  else
    if s.status in ('suspended','cancelled') then return jsonb_build_object('ok', false, 'reason', 'not_active'); end if;
    update public.subscriptions set discount_pct = c.discount_pct,
           discount_until = now() + make_interval(months => c.discount_months), updated_at = now()
     where restaurant_id = p_restaurant;
  end if;

  update public.promo_codes set redeemed_count = redeemed_count + 1 where id = c.id;
  insert into public.promo_redemptions (code_id, restaurant_id) values (c.id, p_restaurant);
  insert into public.admin_audit (actor, action, restaurant_id, details)
  values (auth.uid(), 'code.redeem', p_restaurant, jsonb_build_object('code', c.code));
  return jsonb_build_object('ok', true, 'kind', c.kind);
end $$;

revoke execute on function public.admin_overview() from public, anon;
revoke execute on function public.admin_set_subscription(uuid, text, timestamptz, timestamptz, text, integer, text, text) from public, anon;
revoke execute on function public.admin_create_code(text, text, int, int, int, int, timestamptz, text) from public, anon;
revoke execute on function public.admin_set_code_active(uuid, boolean) from public, anon;
revoke execute on function public.redeem_promo_code(uuid, text) from public, anon;
revoke execute on function public.guard_restaurant_admin_columns() from public, anon, authenticated;
revoke execute on function public.guard_order_restaurant_open() from public, anon, authenticated;
revoke execute on function public.create_default_subscription() from public, anon, authenticated;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_set_subscription(uuid, text, timestamptz, timestamptz, text, integer, text, text) to authenticated;
grant execute on function public.admin_create_code(text, text, int, int, int, int, timestamptz, text) to authenticated;
grant execute on function public.admin_set_code_active(uuid, boolean) to authenticated;
grant execute on function public.redeem_promo_code(uuid, text) to authenticated;
