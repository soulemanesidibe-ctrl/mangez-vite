-- MANGEZ VITE ! — schéma initial multi-restaurants.
-- Isolation par restaurant via RLS ; la charge des créneaux n'est modifiée que par des fonctions
-- SECURITY DEFINER qui verrouillent la ligne (aucune lecture-puis-écriture côté client).

create extension if not exists pgcrypto;

create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]{3,60}$'),
  name text not null,
  address text,
  timezone text not null default 'Europe/Paris',
  settings jsonb not null default '{"marginMin":2,"chargePerOrders":3,"defaultCapacity":30,"onsiteReservePct":15,"searchWindowMin":60,"holdMin":5,"lateAlertMin":15}',
  opening_hours jsonb not null default '[]',
  cash_register text not null default 'manual' check (cash_register in ('manual','hubrise')),
  psp_account_id text,
  psp_kyc_status text not null default 'pending' check (psp_kyc_status in ('pending','verified','rejected')),
  created_at timestamptz not null default now()
);

create table public.restaurant_members (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('manager','kitchen','counter')),
  primary key (restaurant_id, user_id)
);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null,
  category text not null default 'Plats',
  price_cents integer not null check (price_cents >= 0),
  vat_rate numeric(4,2) not null default 10.00,
  prep_min integer not null default 0 check (prep_min between 0 and 240),
  units integer not null default 1 check (units between 0 and 100),
  allergens text[] not null default '{}',
  allergens_checked boolean not null default false,
  meat_origin text,
  available boolean not null default false,
  -- Information allergènes obligatoire avant toute vente à distance (règlement (UE) 1169/2011).
  constraint allergens_before_sale check (not available or allergens_checked)
);

create table public.capacity_rules (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  from_min smallint not null,
  to_min smallint not null,
  capacity integer not null check (capacity >= 0)
);

create table public.slots (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  starts_at timestamptz not null,
  capacity integer not null check (capacity >= 0),
  load integer not null default 0,
  closed boolean not null default false,
  primary key (restaurant_id, starts_at),
  check (load >= 0)
);

create type public.order_status as enum
  ('held','scheduled','to_launch','preparing','ready','handed_over','cancelled','refunded','no_show');

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  public_token uuid not null default gen_random_uuid(),
  mode text not null check (mode in ('emporter','sur_place')),
  customer_first_name text not null,
  customer_phone text,
  ready_at timestamptz not null,
  eta_at timestamptz,
  launch_at timestamptz not null,
  slot_starts_at timestamptz not null,
  prep_min integer not null,
  units integer not null,
  status public.order_status not null default 'held',
  hold_until timestamptz,
  total_cents integer not null,
  cashed_in_register boolean not null default false,
  arrived_at timestamptz,
  created_at timestamptz not null default now()
);
create index orders_restaurant_status on public.orders (restaurant_id, status, launch_at);

create table public.order_items (
  order_id uuid not null references public.orders(id) on delete cascade,
  menu_item_id uuid references public.menu_items(id) on delete set null,
  name text not null,
  qty integer not null check (qty > 0),
  unit_price_cents integer not null,
  allergens text[] not null default '{}'
);

create table public.order_events (
  id bigserial primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  type text not null,
  at timestamptz not null default now()
);

create table public.payments (
  order_id uuid primary key references public.orders(id) on delete cascade,
  psp_reference text not null,
  status text not null,
  amount_cents integer not null,
  fee_cents integer,
  platform_fee_cents integer,
  created_at timestamptz not null default now()
);

-- Rôle de l'utilisateur courant dans un restaurant.
create or replace function public.member_role(rid uuid)
returns text language sql stable security definer set search_path = public as $$
  select role from public.restaurant_members where restaurant_id = rid and user_id = auth.uid()
$$;

alter table public.restaurants enable row level security;
alter table public.restaurant_members enable row level security;
alter table public.menu_items enable row level security;
alter table public.capacity_rules enable row level security;
alter table public.slots enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_events enable row level security;
alter table public.payments enable row level security;

-- Lecture publique de la vitrine (nom, carte en vente) ; écriture réservée au gérant.
create policy restaurants_public_read on public.restaurants for select using (true);
create policy restaurants_manager_update on public.restaurants for update using (public.member_role(id) = 'manager');
create policy members_self_read on public.restaurant_members for select using (user_id = auth.uid() or public.member_role(restaurant_id) = 'manager');
create policy menu_public_read on public.menu_items for select using (available or public.member_role(restaurant_id) is not null);
create policy menu_manager_write on public.menu_items for all using (public.member_role(restaurant_id) = 'manager') with check (public.member_role(restaurant_id) = 'manager');
create policy capacity_manager_all on public.capacity_rules for all using (public.member_role(restaurant_id) = 'manager') with check (public.member_role(restaurant_id) = 'manager');
create policy slots_staff_read on public.slots for select using (public.member_role(restaurant_id) is not null);
create policy orders_staff_read on public.orders for select using (public.member_role(restaurant_id) is not null);
create policy order_items_staff_read on public.order_items for select using (exists (select 1 from public.orders o where o.id = order_id and public.member_role(o.restaurant_id) is not null));
create policy order_events_staff_read on public.order_events for select using (exists (select 1 from public.orders o where o.id = order_id and public.member_role(o.restaurant_id) is not null));
create policy payments_manager_read on public.payments for select using (exists (select 1 from public.orders o where o.id = order_id and public.member_role(o.restaurant_id) = 'manager'));
-- Aucune policy d'écriture sur orders, slots, events, payments : tout passe par les fonctions ci-dessous.

-- Réservation atomique d'une place dans le créneau de lancement (hold de paiement).
-- Le calcul de launch_at est fait par le moteur (Edge Function) ; ici on garantit la capacité.
create or replace function public.reserve_slot(
  p_restaurant uuid, p_slot timestamptz, p_capacity integer, p_units integer
) returns boolean language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  insert into public.slots (restaurant_id, starts_at, capacity)
  values (p_restaurant, p_slot, p_capacity)
  on conflict (restaurant_id, starts_at) do nothing;

  update public.slots
     set load = load + p_units
   where restaurant_id = p_restaurant and starts_at = p_slot
     and not closed and load + p_units <= capacity
  returning true into ok;
  return coalesce(ok, false);
end $$;
revoke all on function public.reserve_slot(uuid, timestamptz, integer, integer) from public, anon, authenticated;

-- Transition d'état par l'équipe du restaurant, journalisée.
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
  update public.orders set status = p_to where id = p_order returning * into o;
  insert into public.order_events (order_id, type) values (p_order, p_to::text);
  return o;
end $$;
grant execute on function public.advance_order(uuid, public.order_status) to authenticated;

alter publication supabase_realtime add table public.orders;

-- Les fonctions SECURITY DEFINER sont exécutables par PUBLIC par défaut : on retire anon.
revoke execute on function public.advance_order(uuid, public.order_status) from public, anon;
grant execute on function public.advance_order(uuid, public.order_status) to authenticated;
