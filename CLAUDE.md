# MANGEZ VITE ! — Guide Claude Code

Lu automatiquement à chaque session. Point d'entrée détaillé : skill `mangezvite-context`.

## Produit

SaaS vendu à plusieurs restaurants : le client commande et paie en ligne pour une heure d'arrivée
précise, la commande s'affiche en cuisine au bon moment (préparation + charge + marge, et position
du client s'il l'accepte), un autre créneau est proposé si la cuisine est saturée.
Cahier des charges : https://claude.ai/artifact/L1kpmhvc3s6aFdvRNbEqL1

## Décisions prises

- Multi-restaurants dès la V1, données isolées par établissement.
- Paiement en ligne à la commande, frais de paiement à la charge du restaurant.
- S'intégrer aux outils existants des restaurants (caisse, imprimante, fiche Google) plutôt que les remplacer.

## Pas encore décidé

Sur place / à emporter · modèle de revenu · prestataire de paiement · stack (proposée : React + Vite
en PWA, Supabase hébergé dans l'UE, Vercel) · charte graphique · règle d'annulation.

## Règles absolues

1. Toute donnée métier porte `restaurant_id`, RLS sur toutes les tables.
2. Aucune donnée de carte bancaire chez nous ; aucun argent ne transite par un compte MANGEZ VITE ! (skill `mangezvite-paiement`).
3. Géolocalisation facultative, consentie, limitée au trajet ; le restaurant ne voit qu'une durée, jamais une position ; points effacés à la remise.
4. Réservation d'un créneau atomique en base, capacité jamais dépassée.
5. Allergènes affichés avant l'achat et à la remise ; prix TTC affiché = prix payé.
6. Montants en centimes entiers ; heures en UTC en base, `Europe/Paris` à l'affichage, horloge serveur comme référence.
7. Une commande lancée en cuisine n'est plus recalculée.
8. UI en français d'abord.
9. Toute affirmation réglementaire cite une source officielle FR ou UE (skill `mangezvite-conformite`).

## Skills

Projet : `mangezvite-context` · `mangezvite-plateforme` · `mangezvite-vitrine` · `plan-task` · `supabase`
· `ui-ux-pro-max` · `ad-creative` · `ao-response` · `mangezvite-conformite` · `mangezvite-paiement`.
Tous les autres skills d'EchoBridge sont repris (design, accessibilité, juridique, GEO, 322 cybersécurité) : inventaire dans `docs/skills-inventaire.md`.
Avant tout skill juridique de revue : lancer `/commercial-legal-setup` et `/privacy-legal-setup`.
Skills offensifs de cybersécurité : uniquement sur des comptes de test et un environnement de recette.

## Workflow

Branche de travail, `npm run build && npm run test` au vert avant tout push, commits conventionnels,
jamais de déploiement en production sans accord explicite.
