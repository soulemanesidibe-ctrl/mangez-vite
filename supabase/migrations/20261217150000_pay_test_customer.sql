-- Le prénom et le téléphone sont saisis à l'étape de paiement, après la réservation du créneau.
-- L'ancienne version sans prénom n'est plus appelable par le public.
revoke execute on function public.pay_test(uuid) from public, anon, authenticated;
create or replace function public.pay_test(p_token uuid, p_first_name text, p_phone text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  if coalesce(trim(p_first_name), '') = '' then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into o from public.orders where public_token = p_token for update;
  if o.id is null or o.status <> 'held' then return jsonb_build_object('ok', false, 'reason', 'not_held'); end if;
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
revoke execute on function public.pay_test(uuid, text, text) from public;
grant execute on function public.pay_test(uuid, text, text) to anon, authenticated;
