-- Scénario de bout en bout des fonctions fidélité / entreprises / groupes, sur un Postgres local
-- (voir supabase/tests/README.md). Chaque assertion lève une exception si elle échoue.
\set ON_ERROR_STOP 1
do $$
declare
  rid uuid; burger uuid; frites uuid; res jsonb; tok uuid; card uuid; c public.loyalty_cards;
  g jsonb; gt uuid; org uuid; m2 uuid; v jsonb; mid uuid; o public.orders; ready timestamptz;
begin
  insert into public.restaurants (slug, name, allow_test_payments, opening_hours, settings)
  values ('test-resto', 'Test', true, '[]',
          '{"marginMin":2,"chargePerOrders":3,"defaultCapacity":30,"onsiteReservePct":15,"holdMin":5,"loyalty":{"goal":2}}')
  returning id into rid;
  insert into public.menu_items (restaurant_id, name, category, price_cents, prep_min, units, allergens_checked, available)
  values (rid, 'Burger', 'Plats', 1350, 9, 2, true, true) returning id into burger;
  insert into public.menu_items (restaurant_id, name, category, price_cents, prep_min, units, allergens_checked, available)
  values (rid, 'Frites', 'Accompagnements', 400, 6, 1, true, true) returning id into frites;
  insert into public.partner_companies (restaurant_id, name, code, discount_pct) values (rid, 'Voisin', 'VOISIN10', 10);
  ready := date_bin('15 minutes', now() + interval '2 hours', timestamptz '2000-01-01');

  -- 1. Commande seule avec code entreprise, paiement, adhésion à la carte (le passage compte).
  res := public.place_order('test-resto', jsonb_build_array(jsonb_build_object('itemId', burger, 'qty', 1), jsonb_build_object('itemId', frites, 'qty', 1)), ready, 'emporter', 'Ana', null);
  assert (res->>'ok')::boolean, 'place_order ' || res;
  tok := (res->>'token')::uuid;
  res := public.apply_benefits(tok, null, ' voisin10 ', false);
  assert (res->>'total')::int = 1575, 'remise entreprise ' || res;
  res := public.apply_benefits(tok, null, 'INCONNU', false);
  assert res->>'reason' = 'unknown_code', 'code inconnu';
  res := public.pay_test(tok, 'Ana', '');
  assert (res->>'ok')::boolean, 'pay_test';
  res := public.loyalty_join(tok, 'Ana', 'ana@exemple.test', true, 'texte carte', 'texte rappel');
  assert (res->>'ok')::boolean, 'join ' || res;
  card := (select id from public.loyalty_cards where token = (res->>'token')::uuid);
  select * into c from public.loyalty_cards where id = card;
  assert c.stamps = 1 and c.visits = 1, 'premier tampon';
  assert (select count(*) from public.consent_log where card_id = card) = 2, 'consentements journalisés';
  res := public.loyalty_join(tok, 'Ana', '', false, 'x', '');
  assert res->>'reason' = 'already', 'pas deux cartes pour une commande';

  -- 2. Deuxième commande avec la carte : le déclencheur crédite au paiement (goal = 2).
  res := public.place_order('test-resto', jsonb_build_array(jsonb_build_object('itemId', burger, 'qty', 1)), ready, 'emporter', 'Ana', null);
  tok := (res->>'token')::uuid;
  res := public.apply_benefits(tok, c.token, '', true);
  assert res->>'reason' = 'no_reward', 'pas encore de récompense ' || res;
  perform public.pay_test(tok, 'Ana', '');
  select * into c from public.loyalty_cards where id = card;
  assert c.stamps = 2, 'deuxième tampon ' || c.stamps;

  -- 3. Récompense : plat offert, le minimum de paiement est respecté.
  res := public.place_order('test-resto', jsonb_build_array(jsonb_build_object('itemId', burger, 'qty', 1)), ready, 'emporter', 'Ana', null);
  tok := (res->>'token')::uuid;
  res := public.apply_benefits(tok, c.token, '', true);
  assert res->>'reason' = 'min_amount', 'plat seul : minimum ' || res;
  perform public.cancel_held(tok);
  res := public.place_order('test-resto', jsonb_build_array(jsonb_build_object('itemId', burger, 'qty', 1), jsonb_build_object('itemId', frites, 'qty', 1)), ready, 'sur_place', 'Ana', null);
  tok := (res->>'token')::uuid;
  res := public.apply_benefits(tok, c.token, '', true);
  assert (res->>'rewardDiscount')::int = 1350 and (res->>'total')::int = 400, 'plat offert ' || res;
  perform public.pay_test(tok, 'Ana', '');
  select * into c from public.loyalty_cards where id = card;
  assert c.stamps = 1 and c.rewards_used = 1, 'cycle consommé ' || c.stamps;

  -- 4. Commande groupée, paiement divisé.
  g := public.group_create('test-resto', 'Orga', 'split');
  gt := (g->>'groupToken')::uuid; org := (g->>'memberToken')::uuid;
  v := public.group_join(gt, 'Bob'); m2 := (v->>'memberToken')::uuid;
  perform public.group_set_lines(org, jsonb_build_array(jsonb_build_object('itemId', burger, 'qty', 1)), null);
  perform public.group_set_lines(m2, jsonb_build_array(jsonb_build_object('itemId', frites, 'qty', 2)), c.token);
  res := public.group_lock(m2, ready, 'emporter', '');
  assert res->>'reason' = 'forbidden', 'seul l''organisateur réserve';
  res := public.group_lock(org, ready, 'emporter', 'VOISIN10');
  assert (res->>'ok')::boolean, 'group_lock ' || res;
  select * into o from public.orders where public_token = (res->>'orderToken')::uuid;
  assert o.total_cents = 1935 and o.group_id is not null, 'total groupe ' || o.total_cents;
  assert (select count(*) from public.order_items where order_id = o.id and for_name = 'Bob') = 1, 'bon nominatif';
  assert (select sum(share_cents) from public.group_members m join public.order_groups x on x.id = m.group_id where x.token = gt) = 1935, 'somme des parts';
  v := public.group_view(gt, m2);
  assert jsonb_array_length(v->'members') = 2, 'vue groupe';
  assert public.group_view(gt, gen_random_uuid()) is null, 'vue réservée aux membres';
  for mid in select m.id from public.group_members m join public.order_groups x on x.id = m.group_id where x.token = gt loop
    res := public.group_pay_test(gt, mid);
    assert (res->>'ok')::boolean, 'part payée ' || res;
  end loop;
  select * into o from public.orders where id = o.id;
  assert o.status = 'scheduled' and o.paid_at is not null, 'groupe en cuisine';
  select * into c from public.loyalty_cards where id = card;
  assert c.stamps = 2, 'tampon du membre du groupe ' || c.stamps;

  -- 5. Groupe par Stripe : la part passe par order_payments et confirm_payment.
  update public.restaurants set psp_account_id = 'acct_test', psp_charges_enabled = true where id = rid;
  g := public.group_create('test-resto', 'Orga2', 'organizer');
  gt := (g->>'groupToken')::uuid; org := (g->>'memberToken')::uuid;
  perform public.group_set_lines(org, jsonb_build_array(jsonb_build_object('itemId', burger, 'qty', 2)), null);
  res := public.group_lock(org, ready, 'emporter', '');
  mid := (select m.id from public.group_members m join public.order_groups x on x.id = m.group_id where x.token = gt);
  res := public.prepare_group_payment(gt, mid);
  assert (res->>'amountCents')::int = 2700, 'prépa ' || res;
  perform public.set_group_intent(mid, 'pi_test_1');
  res := public.confirm_group_payment('pi_test_1', 'acct_test', 2700);
  assert (res->>'ok')::boolean, 'confirm ' || res;
  assert (select o2.status from public.orders o2 join public.order_groups x on x.order_id = o2.id where x.token = gt) = 'scheduled', 'groupe payé par Stripe';

  -- 6. Rappel, désinscription, effacement.
  update public.restaurants set settings = settings || '{"reminder":{"enabled":true,"hour":"00:00"}}' where id = rid;
  -- (lot vide le week-end : on vérifie seulement que la fonction s'exécute)
  perform public.reminder_batch();
  res := public.loyalty_update(c.token, '', false, '');
  assert (select not reminder_opt_in from public.loyalty_cards where id = card), 'désinscription';
  perform public.loyalty_forget(c.token);
  assert not exists (select 1 from public.loyalty_cards where id = card), 'carte effacée';
  assert not exists (select 1 from public.consent_log where card_id = card), 'journal effacé';
  raise notice 'OK : scénario fidélité / entreprises / groupes';
end $$;
