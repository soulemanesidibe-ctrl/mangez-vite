---
name: mangezvite-plateforme
description: Contexte détaillé de l'application MANGEZ VITE ! (modèle de données, calcul de l'heure de lancement en cuisine, capacité par créneau, contre-proposition d'horaire, suivi de trajet, états d'une commande, temps réel). Utiliser pour toute tâche de code sur l'app, en complément de mangezvite-context.
---

# MANGEZ VITE ! — Plateforme

État : **aucun code n'existe encore** (décembre 2026). Ce skill fixe le modèle et les règles
issus du cahier des charges pour que le premier code parte sur de bonnes bases. Le mettre à jour
à chaque décision ; ne jamais laisser le code et ce skill se contredire.

## Stack proposée (à confirmer par Soulemane)

Reprise de la stack éprouvée sur EchoBridge : React + Vite en PWA, Supabase (PostgreSQL, RLS,
Auth, Realtime, Edge Functions), Vercel. Région Supabase à choisir **dans l'UE, Paris de
préférence** (à vérifier au moment de créer le projet), conformément à l'exigence d'hébergement
UE du cahier des charges.

## Modèle de données (proposition)

| Table | Rôle | Points d'attention |
|---|---|---|
| `restaurants` | établissement, fuseau, statut KYC du prestataire, réglages (marge M, réserve sur place) | racine de l'isolation |
| `restaurant_members` | lien utilisateur ↔ restaurant + rôle (`manager`, `kitchen`, `counter`) | base des policies RLS |
| `menu_items` | plat : prix TTC en centimes, taux de TVA, temps de préparation `prep_min`, poids `units`, poste (V2) | publication refusée sans allergènes |
| `menu_item_allergens` | les 14 allergènes de l'annexe II INCO, présence oui/non/traces | obligatoire avant publication |
| `capacity_rules` | capacité en unités par jour de semaine et tranche horaire | défaut 30 unités / 15 min |
| `slots` | créneau cuisine de 15 min matérialisé : `capacity`, `load` | `CHECK (load <= capacity)` |
| `orders` | commande : `arrival_at` annoncée, `eta_at` estimée, `launch_at`, `slot_id`, statut, montant | fuseau `Europe/Paris` à l'affichage, UTC en base |
| `order_items` | lignes, prix figé au moment de l'achat | jamais recalculé depuis la carte |
| `order_events` | journal append-only des transitions | sert au tableau de bord (V2) |
| `slot_holds` | réservation temporaire de 5 min pendant le paiement | expirée par tâche planifiée |
| `trip_pings` | dernier point ou dernière durée de trajet | **effacé à la remise**, jamais lisible par le restaurant |
| `payments` | référence chez le prestataire, statut, frais, commission | aucune donnée de carte |

## États d'une commande

`pending_payment → scheduled (à venir) → to_launch (à lancer) → preparing → ready → handed_over`,
plus `cancelled`, `refunded`, `no_show`. Toute transition passe par une fonction en base qui écrit
`order_events` ; l'UI ne met jamais à jour `status` directement.

## Calcul de l'heure de lancement

```
launch_at = eta_at − ( max(prep_min des plats) + C_charge + M )
```

- `max` : les plats se préparent en parallèle (hypothèse H8, à valider ; si postes successifs en V2, remplacer par le chemin critique).
- `C_charge` : +1 min par tranche de 3 commandes déjà en préparation (paramétrable).
- `M` : marge, 2 min par défaut, réglable par le gérant.
- `eta_at` : heure annoncée si pas de géolocalisation ; sinon maintenant + durée de trajet.
- Recalcul toutes les 30 s tant que `status = scheduled`. **Une commande lancée n'est plus recalculée.**
- Pas de signal de position depuis 3 min → retour à l'heure annoncée.

Cas de test obligatoires (repris du cahier des charges, burger 9 min, frites 6 min, charge 2, marge 2) :

| Situation | eta_at | launch_at attendu |
|---|---|---|
| sans géoloc, arrivée 12:30 | 12:30 | 12:17 |
| géoloc, à 12:10 client à 25 min | 12:35 | 12:22 |
| géoloc, à 12:10 client à 12 min | 12:22 | 12:10 (immédiat) |

Ajouter : passage à l'heure d'été/d'hiver, commande passée après minuit pour le service du soir, client en retard de plus de 15 min.

## Capacité et contre-proposition

1. Poids de la commande = somme des `units` ; imputé au créneau **de lancement**, pas d'arrivée.
2. Capacité disponible en ligne = capacité × (1 − réserve sur place, 15 % par défaut).
3. Réservation atomique : `UPDATE slots SET load = load + :w WHERE id = :id AND load + :w <= :cap` puis vérifier qu'une ligne a été modifiée (ou fonction SQL avec `SELECT … FOR UPDATE`). Jamais lire la charge côté client puis écrire.
4. Créneau plein : chercher le premier créneau libre avant et le premier après, fenêtre ±60 min, et proposer les deux.
5. Rien de libre : inviter à choisir un autre service.
6. Hold de 5 min pendant le paiement, libéré si le paiement échoue ou expire.

Tester la course : 20 requêtes simultanées sur la dernière place d'un créneau, une seule doit passer
(skill `exploiting-race-condition-vulnerabilities` pour la méthode).

## Temps réel

- Écran cuisine abonné aux commandes de **son** restaurant uniquement (filtre `restaurant_id` + RLS).
- Objectif : moins de 2 s entre le passage à « à lancer » et l'affichage.
- Perte de connexion : l'écran garde les commandes déjà reçues, affiche un bandeau et sonne ; à la reconnexion, il recharge l'état complet (ne pas se fier aux seuls événements manqués).
- Le passage `scheduled → to_launch` est fait **par le serveur** (tâche planifiée ou fonction), jamais par l'horloge de la tablette.

## Pièges à ne pas introduire

- Calculer une heure avec l'horloge du téléphone client.
- Stocker des prix en flottant ou recalculer un prix depuis la carte après l'achat.
- Exposer `trip_pings` ou une coordonnée au rôle cuisine/comptoir/gérant.
- Une policy RLS qui filtre sur un `restaurant_id` passé par le client au lieu de l'appartenance réelle (`restaurant_members`).
