---
name: supabase
description: Aide sur les requêtes, RLS, migrations, Realtime et Edge Functions Supabase pour MANGEZ VITE !. Utiliser pour toute tâche touchant au schéma, aux policies multi-restaurants, à la réservation atomique d'un créneau ou aux webhooks de paiement.
---

# MANGEZ VITE ! — Supabase

Migrations dans `supabase/migrations/` : **toujours lister le dossier avant de conclure sur
l'état du schéma**. Nommer `YYYYMMDD_description.sql`. Modèle de données : `mangezvite-plateforme`.

## Règle absolue : isolation par restaurant

- RLS activé sur **toutes** les tables, dans la migration qui crée la table.
- Une seule fonction d'appartenance, réutilisée partout :
  ```sql
  create or replace function public.is_member(rid uuid, roles text[] default null)
  returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from restaurant_members m
                   where m.restaurant_id = rid and m.user_id = auth.uid()
                     and (roles is null or m.role = any(roles)));
  $$;
  ```
- Policies du type `using (public.is_member(restaurant_id))`. Jamais un filtre sur une valeur envoyée par le client.
- Le client final (qui commande) n'a pas de lien `restaurant_members` : il lit la carte publique (policy dédiée en lecture seule sur les plats publiés) et ses propres commandes (par `customer_id = auth.uid()` ou jeton de suivi aléatoire, jamais un identifiant séquentiel).
- Toute vue sur des tables protégées : `security_invoker = true` (piège déjà rencontré sur EchoBridge : une vue créée sans ce réglage contourne la RLS).

## Réservation de créneau

Toujours via une fonction SQL (RPC) qui verrouille ou met à jour sous condition, jamais en deux
appels client. Contrainte `CHECK (load <= capacity)` sur `slots` en dernier rempart.

## Géolocalisation

`trip_pings` : aucune policy de lecture pour les rôles restaurant ; seule une fonction renvoie
`eta_at`. Suppression à la remise (déclencheur sur `handed_over`/`cancelled`) et purge planifiée
des restes de plus de 24 h.

## Realtime

Abonnements filtrés par `restaurant_id` et soumis à la RLS. Tester qu'un compte du restaurant A
ne reçoit aucun événement du restaurant B (skill `testing-websocket-api-security`).

## Edge Functions

- Webhook du prestataire de paiement : **vérifier la signature**, traiter de façon **idempotente** (clé = identifiant d'événement), répondre vite, faire le travail lourd ensuite.
- Fonctions planifiées (passage « à lancer », expiration des holds, purge géoloc) : accepter uniquement la clé `service_role` ou un `CRON_SECRET`, jamais la clé anon.
- Aucun secret dans le code ni dans un fichier commité.

## Après écriture d'une migration

Préciser à l'utilisateur comment elle sera appliquée (CLI ou tableau de bord) ; ne jamais
l'appliquer en production sans son accord explicite pour ce tour.
