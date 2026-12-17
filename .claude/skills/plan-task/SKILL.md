---
name: plan-task
description: Planifie une tâche complexe sur MANGEZ VITE ! avant implémentation. Utiliser pour toute demande touchant plusieurs écrans (client, cuisine, comptoir, gérant), le schéma BDD, le calcul de lancement ou de capacité, ou le paiement, pour lister l'impact avant d'écrire du code.
---

# MANGEZ VITE ! — Planifier avant d'implémenter

Checklist de cadrage rapide, pas un substitut à un vrai mode plan.

## 1. Cadrer l'impact

- Surfaces touchées : client (PWA), écran cuisine, écran comptoir, back-office gérant, console super-admin, Edge Functions, webhooks du prestataire de paiement ?
- Nouvelle donnée persistée ? Porte-t-elle `restaurant_id` ? Est-elle personnelle (nom, téléphone, e-mail, position) ? Durée de conservation ?
- Touche-t-elle au **temps** (heure de lancement, créneau, retard) ? Alors : fuseau `Europe/Paris`, changement d'heure, horloge serveur comme référence, jamais l'horloge du téléphone.
- Touche-t-elle à l'**argent** (prix, remise, remboursement, commission) ? Alors montants en centimes entiers, jamais en flottant, et `mangezvite-paiement`.

## 2. Vérifier avant de coder

- [ ] Le composant existe-t-il déjà dans le design system ? (`ui-ux-pro-max`)
- [ ] Migration nécessaire ? (`supabase`) Si oui, RLS par `restaurant_id` dans la même migration.
- [ ] Concurrence : deux clients peuvent-ils prendre la dernière place du même créneau ? (verrou, contrainte, test de course)
- [ ] Le texte UI est-il en français d'abord ?
- [ ] Impact réglementaire ? (prix affiché, allergènes, géolocalisation, annulation, données) → `mangezvite-conformite`.

## 3. Ordre de travail

1. Branche dédiée (ou celle imposée par la session).
2. Écrire d'abord les tests du calcul métier (lancement, capacité, contre-proposition) avec des heures fixes.
3. Implémenter.
4. `npm run build && npm run test` au vert avant tout push.
5. Commit conventionnel (`feat:`, `fix:`, `chore:`…).
6. Jamais de push sur la branche de production ni de déploiement sans accord explicite pour ce tour précis.

## 4. Signaux d'alerte

- Une demande qui exposerait la position d'un client au restaurant, ou garderait les points GPS après la remise → s'arrêter et demander.
- Une demande qui ferait transiter l'argent par un compte MANGEZ VITE ! → s'arrêter, voir `mangezvite-paiement`.
- Une demande qui stockerait un numéro de carte, même partiel au-delà des 4 derniers chiffres → refuser.
- Modification des CGV, de la politique de confidentialité ou des mentions légales → ce sont des documents de conformité, relecture humaine obligatoire.
