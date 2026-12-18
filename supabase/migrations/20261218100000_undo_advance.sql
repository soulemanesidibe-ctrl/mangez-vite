-- Écran cuisine : annuler une étape dans les secondes qui suivent (doigt mouillé, mauvais ticket).
-- Seule la dernière étape peut être défaite, et seulement 15 s après (10 s affichées + délai réseau).
create or replace function public.undo_advance(p_order uuid)
returns public.orders language plpgsql security definer set search_path = public as $$
declare o public.orders; stamp timestamptz;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or public.member_role(o.restaurant_id) is null then
    raise exception 'forbidden';
  end if;
  stamp := case o.status when 'preparing' then o.started_at when 'ready' then o.ready_at_actual when 'handed_over' then o.handed_at end;
  if stamp is null or stamp < now() - interval '15 seconds' then
    raise exception 'undo_expired';
  end if;
  update public.orders
     set status = case o.status
                    when 'preparing' then (case when o.launch_at <= now() then 'to_launch' else 'scheduled' end)::public.order_status
                    when 'ready' then 'preparing'::public.order_status
                    else 'ready'::public.order_status end,
         started_at = case when o.status = 'preparing' then null else started_at end,
         ready_at_actual = case when o.status = 'ready' then null else ready_at_actual end,
         handed_at = case when o.status = 'handed_over' then null else handed_at end
   where id = p_order returning * into o;
  insert into public.order_events (order_id, type) values (p_order, 'undo');
  return o;
end $$;

revoke execute on function public.undo_advance(uuid) from public, anon;
grant execute on function public.undo_advance(uuid) to authenticated;
