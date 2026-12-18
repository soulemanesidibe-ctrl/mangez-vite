# Administration MANGEZ VITE !

Espace réservé à l'équipe MANGEZ VITE ! : `/admin`.

## Écrans

- **Tour de contrôle** : file « À traiter » (impayés, essais qui finissent, restaurants inactifs ou en baisse,
  carte vide) et ticket Z (restaurants par statut, commandes 30 j, revenu mensuel estimé).
- **Restaurants** : statut d'abonnement (essai, payant, impayé, suspendu, résilié), fin d'essai, échéance,
  formule, note interne, application d'un code. Suspendre ou résilier coupe la commande en ligne
  (`restaurants.ordering_suspended`, refus posé en base par déclencheur). Résilier exige un motif de départ.
- **Codes** : codes d'essai (jours offerts) et de remise (% pendant N mois), quota, date limite, désactivation.
- **Journal** : `admin_audit`, en ajout seul.

Le gérant voit son abonnement et saisit un code dans l'onglet **Abonnement** de son espace.

## Sécurité

- Rôle : table `platform_admins`. Aucun écran ne permet d'y entrer ; ajout par le SQL Editor :
  `insert into public.platform_admins (user_id) select id from auth.users where email = '…';`
- Toutes les tables d'administration ont la RLS active, lecture réservée à `is_platform_admin()`
  (le gérant lit seulement l'abonnement de son restaurant). Écritures uniquement par fonctions
  `SECURITY DEFINER` qui revérifient le rôle et journalisent.
- Un gérant ne peut pas modifier `ordering_suspended` (déclencheur `restaurants_guard_admin_columns`).

## Règles

Logique pure et testée dans `src/lib/admin.js` (miroir de `redeem_promo_code`). Délai de grâce
d'un impayé : 14 jours, puis décision humaine (relance finale ou suspension), jamais automatique.
Le prélèvement réel et les relances de paiement relèvent du prestataire de paiement (fil Stripe).

## Tester la migration sans Supabase

PostgreSQL 16 local : appliquer `supabase/tests/stub_supabase.sql`, les migrations (sans les deux
dernières lignes pg_cron de `20261217140000_order_functions.sql`), `seed_demo.sql`, puis
`supabase/tests/platform_admin_scenario.sql`.
