# Paiement en ligne (Stripe Connect)

## Principe

- Chaque restaurant ouvre **son propre compte Stripe** depuis l'espace gérant (Réglages → « Activer le paiement en ligne »).
  Stripe vérifie l'établissement (KYC) ; tant que ce n'est pas validé, la page client ne propose pas de payer.
- Le paiement est une **charge directe** sur le compte du restaurant : il est le vendeur, il reçoit l'argent et
  supporte les frais Stripe. Aucun fonds ne transite par MANGEZ VITE ! (pas d'encaissement pour compte de tiers, voir
  [ACPR](https://acpr.banque-france.fr/fr/professionnels/lacpr-vous-accompagne/parcours-fintech/contenus-pedagogiques/de-quel-statut-releve-mon-activite/jencaisse-des-fonds-et-les-reverse-une-tierce-personne)).
- Le montant est relu en base (`prepare_payment`), jamais pris du navigateur.
- La commande passe « payée » **uniquement** via le webhook signé (`payment_intent.succeeded` → `confirm_payment`),
  qui vérifie le compte Stripe et le montant, et dédoublonne par identifiant d'événement (`psp_events`).
- 3-D Secure est géré par Stripe (authentification forte DSP2), jamais désactivé.
- Le paiement simulé (`pay_test`) n'est accepté que pour un restaurant marqué `allow_test_payments` (la démo).
  Le gérant ne peut modifier ni ce drapeau ni son statut Stripe (déclencheur `restaurants_guard_psp`).
- Commission plateforme : `PLATFORM_FEE_CENTS` (0 par défaut, modèle d'abonnement).

## Fichiers

| Élément | Emplacement |
|---|---|
| Base | `supabase/migrations/20261217160000_stripe_connect.sql` |
| Ouverture du compte restaurant | `supabase/functions/stripe-connect` |
| Création du paiement | `supabase/functions/create-payment` |
| Webhook | `supabase/functions/stripe-webhook` |
| Formulaire de carte | `src/components/StripePay.jsx` (Stripe Payment Element) |

## Secrets (Supabase → Edge Functions → Secrets) — jamais dans le code

| Nom | Valeur |
|---|---|
| `STRIPE_SECRET_KEY` | `sk_test_…` puis `sk_live_…` |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` du point de terminaison ci-dessous |
| `APP_ORIGINS` (facultatif) | adresses autorisées pour le retour Stripe, séparées par des virgules |
| `PLATFORM_FEE_CENTS` (facultatif) | commission par commande, en centimes |

Vercel : `VITE_STRIPE_PUBLISHABLE_KEY` = `pk_test_…` puis `pk_live_…`, puis redéployer.

## Webhook à créer dans Stripe

Tableau de bord Stripe → Développeurs → Webhooks → Ajouter une destination :
- événements des **comptes connectés** (« Connected accounts ») ;
- URL : `https://pjhwktlrnltvqfsrkgtu.supabase.co/functions/v1/stripe-webhook` ;
- événements : `payment_intent.succeeded`, `account.updated`.

## Cartes de test

`4242 4242 4242 4242` (accepté), `4000 0025 0000 3155` (3-D Secure), `4000 0000 0000 9995` (refusé),
date future quelconque, CVC quelconque. Source : https://docs.stripe.com/connect/direct-charges
