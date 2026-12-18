-- Paiement en ligne via Stripe Connect, en charges directes : le paiement est créé sur le compte
-- Stripe du restaurant, qui reçoit les fonds et supporte les frais. La plateforme ne détient jamais l'argent.

alter table public.restaurants add column if not exists psp_charges_enabled boolean not null default false;
-- Paiement simulé : réservé aux restaurants de démonstration, sinon n'importe qui commanderait sans payer.
alter table public.restaurants add column if not exists allow_test_payments boolean not null default false;
update public.restaurants set allow_test_payments = true where slug = 'chez-demo';

alter table public.orders add column if not exists payment_intent_id text;
create unique index if not exists orders_payment_intent on public.orders (payment_intent_id) where payment_intent_id is not null;

-- Le gérant peut modifier sa fiche, mais pas son statut de paiement : seules les fonctions serveur
-- (clé de service) écrivent le compte Stripe et l'autorisation de paiement simulé.
create or replace function public.mv_guard_restaurant_psp() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated') and (
       new.psp_account_id is distinct from old.psp_account_id
    or new.psp_kyc_status is distinct from old.psp_kyc_status
    or new.psp_charges_enabled is distinct from old.psp_charges_enabled
    or new.allow_test_payments is distinct from old.allow_test_payments) then
    raise exception 'psp fields are managed by the server';
  end if;
  return new;
end $$;
create or replace trigger restaurants_guard_psp before update on public.restaurants
  for each row execute function public.mv_guard_restaurant_psp();

-- pay_test : refusé hors démonstration.
create or replace function public.pay_test(p_token uuid, p_first_name text, p_phone text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  if coalesce(trim(p_first_name), '') = '' then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into o from public.orders where public_token = p_token for update;
  if o.id is null or o.status <> 'held' then return jsonb_build_object('ok', false, 'reason', 'not_held'); end if;
  if not (select allow_test_payments from public.restaurants where id = o.restaurant_id) then
    return jsonb_build_object('ok', false, 'reason', 'test_payments_disabled');
  end if;
  if o.hold_until < now() then
    update public.orders set status = 'cancelled' where id = o.id;
    insert into public.order_events (order_id, type) values (o.id, 'hold_expired');
    return jsonb_build_object('ok', false, 'reason', 'hold_expired');
  end if;
  update public.orders
     set status = 'scheduled', paid_at = now(),
         customer_first_name = left(trim(p_first_name), 60),
         customer_phone = nullif(left(trim(p_phone), 30), '')
   where id = o.id;
  insert into public.order_events (order_id, type) values (o.id, 'paid');
  return jsonb_build_object('ok', true);
end $$;

-- Appelée par la fonction create-payment (clé de service) avant de créer le paiement Stripe :
-- vérifie la réservation, enregistre le client et prolonge la réservation le temps de payer.
create or replace function public.prepare_payment(p_token uuid, p_first_name text, p_phone text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.orders; r public.restaurants;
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
  update public.orders
     set customer_first_name = left(trim(p_first_name), 60),
         customer_phone = nullif(left(trim(p_phone), 30), ''),
         hold_until = greatest(hold_until, now() + interval '10 minutes')
   where id = o.id;
  return jsonb_build_object('ok', true, 'orderId', o.id, 'amountCents', o.total_cents,
                            'account', r.psp_account_id, 'restaurantName', r.name,
                            'paymentIntentId', o.payment_intent_id);
end $$;

create or replace function public.set_payment_intent(p_order uuid, p_intent text) returns void
language sql security definer set search_path = public as $$
  update public.orders set payment_intent_id = p_intent where id = p_order and status = 'held'
$$;

-- Appelée par le webhook Stripe (signature vérifiée) : seule preuve de paiement acceptée.
-- Un paiement réussi après expiration de la réservation est tout de même honoré : le client a payé.
create or replace function public.confirm_payment(p_intent text, p_account text, p_amount int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.orders; r public.restaurants;
begin
  select * into o from public.orders where payment_intent_id = p_intent for update;
  if o.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown_intent'); end if;
  select * into r from public.restaurants where id = o.restaurant_id;
  if r.psp_account_id is distinct from p_account or p_amount <> o.total_cents then
    insert into public.order_events (order_id, type) values (o.id, 'payment_mismatch');
    return jsonb_build_object('ok', false, 'reason', 'mismatch');
  end if;
  if o.paid_at is not null then return jsonb_build_object('ok', true, 'already', true); end if;
  update public.orders set status = 'scheduled', paid_at = now(), hold_until = null
   where id = o.id and status in ('held', 'cancelled');
  insert into public.payments (order_id, psp_reference, status, amount_cents)
  values (o.id, p_intent, 'succeeded', p_amount)
  on conflict (order_id) do update set status = 'succeeded', psp_reference = excluded.psp_reference;
  insert into public.order_events (order_id, type) values (o.id, case when o.status = 'cancelled' then 'paid_after_expiry' else 'paid' end);
  return jsonb_build_object('ok', true);
end $$;

-- Pendant le paiement, la page de suivi doit savoir que la commande attend la confirmation de la banque.
create or replace function public.order_by_token(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'token', o.public_token, 'restaurantSlug', r.slug, 'restaurantName', r.name,
    'status', o.status, 'mode', o.mode, 'customer', jsonb_build_object('firstName', o.customer_first_name),
    'readyMs', extract(epoch from o.ready_at) * 1000, 'etaMs', extract(epoch from o.eta_at) * 1000,
    'launchAt', extract(epoch from o.launch_at) * 1000, 'arrivedAt', extract(epoch from o.arrived_at) * 1000,
    'totalCents', o.total_cents, 'paid', o.paid_at is not null, 'paidOnline', o.payment_intent_id is not null,
    'lines', (select jsonb_agg(jsonb_build_object('itemId', i.menu_item_id, 'name', i.name, 'qty', i.qty,
                                                 'priceCents', i.unit_price_cents, 'allergens', i.allergens))
                from public.order_items i where i.order_id = o.id))
  from public.orders o join public.restaurants r on r.id = o.restaurant_id
  where o.public_token = p_token
$$;

-- Les réservations en cours de paiement ne doivent pas être annulées par le cron avant la fin du délai prolongé :
-- tick_orders ne regarde que hold_until, qui a été prolongé par prepare_payment.

revoke execute on function public.prepare_payment(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.set_payment_intent(uuid, text) from public, anon, authenticated;
revoke execute on function public.confirm_payment(text, text, int) from public, anon, authenticated;
revoke execute on function public.mv_guard_restaurant_psp() from public, anon, authenticated;
grant execute on function public.prepare_payment(uuid, text, text) to service_role;
grant execute on function public.set_payment_intent(uuid, text) to service_role;
grant execute on function public.confirm_payment(text, text, int) to service_role;
revoke execute on function public.order_by_token(uuid) from public;
grant execute on function public.order_by_token(uuid) to anon, authenticated;
revoke execute on function public.pay_test(uuid, text, text) from public;
grant execute on function public.pay_test(uuid, text, text) to anon, authenticated;

-- Journal des événements Stripe reçus : dédoublonnage par identifiant d'événement.
create table if not exists public.psp_events (
  id text primary key,
  type text not null,
  account text,
  received_at timestamptz not null default now()
);
alter table public.psp_events enable row level security;
-- Aucune policy : lecture et écriture réservées à la clé de service.
