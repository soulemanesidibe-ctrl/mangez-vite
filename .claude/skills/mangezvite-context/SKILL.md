---
name: mangezvite-context
description: Point d'entrée pour toute session de travail sur MANGEZ VITE ! (SaaS de commande à heure d'arrivée pour restaurants). Utiliser en début de tâche pour se repérer (produit, acteurs, règles absolues, stack) avant de plonger dans le code. Route vers mangezvite-plateforme, supabase, ui-ux-pro-max, mangezvite-paiement, mangezvite-conformite et plan-task.
---

# MANGEZ VITE ! — Contexte général

Source de vérité : `CLAUDE.md` à la racine du dépôt (quand il existera) et le cahier des charges
« Commande à heure d'arrivée » (Claude Doc du projet). Ce skill n'en est qu'un résumé opérationnel :
s'il contredit l'un des deux, ce sont eux qui ont raison.

## Produit en une phrase

Plateforme SaaS vendue à plusieurs restaurants : le client commande et paie en ligne pour une
**heure d'arrivée précise** ; la commande ne s'affiche en cuisine qu'au bon moment (temps de
préparation + charge + marge, et position du client s'il l'accepte) ; si le créneau est saturé,
le système propose aussitôt un autre horaire. Objectif : le plat est prêt quand le client passe la porte.

## Décisions déjà prises (17/12/2026)

- SaaS multi-restaurants dès la V1 (un espace isolé par établissement).
- Paiement en ligne sur la plateforme, **frais de paiement à la charge du restaurant** (le client paie le prix affiché).
- Pas encore tranché : sur place, à emporter ou les deux ; modèle de revenu (abonnement, commission, mixte) ; stack.

## Acteurs et surfaces

| Acteur | Surface | Usage |
|---|---|---|
| Client | page web mobile (PWA), sans compte obligatoire | carte, panier, créneau, paiement, suivi de trajet, « je suis là » |
| Cuisine | écran cuisine (tablette ou écran fixe) | colonnes à venir · à lancer · en préparation · prêtes, signal sonore |
| Comptoir / salle | écran comptoir | clients en approche, remise |
| Gérant | back-office desktop | carte, temps de préparation, poids en unités, capacité, versements |
| Super-admin MANGEZ VITE ! | console interne | restaurants, abonnements, support |

## Règles absolues (ne jamais casser)

1. **Isolation des restaurants** : chaque ligne métier porte `restaurant_id`, RLS partout ; un restaurant ne voit jamais les données d'un autre.
2. **Jamais de donnée de carte chez nous** : tout passe par le prestataire de paiement agréé (formulaire hébergé ou composant du prestataire). Voir `mangezvite-paiement`.
3. **Jamais d'encaissement pour compte de tiers par MANGEZ VITE !** : l'argent va sur le compte du restaurant chez le prestataire, la commission est prélevée au passage (ACPR, voir `mangezvite-paiement`).
4. **Géolocalisation minimale** : consentement explicite propre à l'app, facultative, limitée au trajet (au plus tôt 45 min avant), le restaurant ne voit qu'une **durée** (« arrivée dans 8 min »), jamais une position ; points effacés à la remise. Voir `mangezvite-conformite`.
5. **Capacité jamais dépassée** : la réservation d'un créneau est atomique (verrou ou contrainte en base), jamais un simple « lire puis écrire » côté client. Voir `mangezvite-plateforme`.
6. **Allergènes visibles avant l'achat et à la remise** (règlement INCO, art. 14 et 44). Aucun plat publiable sans sa fiche allergènes renseignée.
7. **Une commande lancée en cuisine n'est plus recalculée.**
8. **Langue UI : français d'abord.**

## Avant de coder

1. Lire `CLAUDE.md` en entier au premier passage.
2. Identifier la surface (client, cuisine, comptoir, gérant, Edge Functions) et charger le skill correspondant.
3. Tâche multi-étapes : `plan-task`. Schéma ou RLS : `supabase`. Écran : `ui-ux-pro-max`.
4. Tout ce qui touche à l'argent : `mangezvite-paiement`. Tout ce qui touche à un texte légal, un prix affiché, un allergène, une donnée personnelle : `mangezvite-conformite`.

## Sources

Préférer les sources institutionnelles françaises puis européennes (Légifrance, CNIL, DGCCRF,
ACPR/Banque de France, BOFiP, EUR-Lex, Commission européenne) et toujours donner le lien.
