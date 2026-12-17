-- Restaurant de démonstration « Chez Démo » (appliqué sur le projet mangez-vite le 17/12/2026).
with r as (
  insert into public.restaurants (slug, name, address, opening_hours)
  values ('chez-demo', 'Chez Démo', '12 rue de la Paix, 75002 Paris', '[{"weekdays":[0,1,2,3,4,5,6],"fromMin":0,"toMin":1439}]')
  returning id
)
insert into public.menu_items (restaurant_id, name, category, price_cents, prep_min, units, allergens, allergens_checked, meat_origin, available)
select r.id, v.name, v.category, v.price, v.prep, v.units, v.allergens, true, v.origin, true from r, (values
  ('Burger maison','Plats',1350,9,2,array['gluten','lait','oeufs','moutarde','sesame'],'Bœuf né, élevé et abattu en France'),
  ('Burger végétarien','Plats',1250,8,2,array['gluten','lait','soja','sesame'],null),
  ('Salade César','Plats',1100,5,1,array['gluten','lait','oeufs','poissons','moutarde'],'Poulet né, élevé et abattu en France'),
  ('Frites fraîches','Accompagnements',400,6,1,array[]::text[],null),
  ('Cookie chocolat','Desserts',350,0,0,array['gluten','lait','oeufs','fruits_coque'],null),
  ('Limonade artisanale','Boissons',350,0,0,array[]::text[],null)
) as v(name, category, price, prep, units, allergens, origin);
