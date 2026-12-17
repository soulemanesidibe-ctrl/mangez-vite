# MANGEZ VITE !

Commande en ligne à heure d'arrivée pour restaurants : la commande part en cuisine au bon
moment pour être prête quand le client arrive, et un autre horaire est proposé si le créneau
est plein.

## Lancer l'environnement local

Prérequis : [Node.js](https://nodejs.org) 20 ou plus.

```bash
git clone https://github.com/soulemanesidibe-ctrl/mangez-vite.git
cd mangez-vite
npm install
npm run dev
```

Puis ouvrir http://localhost:5173 :

| Page | Adresse | Pour qui |
|---|---|---|
| Accueil de la démo | `/` | liens vers les trois écrans |
| Commande client | `/r/chez-demo` | le client, sur mobile |
| Suivi de commande | `/suivi/<id>` | le client, après paiement |
| Écran cuisine et comptoir | `/cuisine/chez-demo` | la cuisine, sur tablette |
| Espace gérant | `/gerant/chez-demo` | carte, créneaux, réglages, ventes |

**Avec la vraie base (Paris)** : copier `.env.example` en `.env.local` avant `npm run dev`.
Les commandes passent alors d'un appareil à l'autre. L'écran cuisine et l'espace gérant demandent
un compte d'équipe : voir `docs/comptes-demo.md`.

**Mode démo local** : sans variables Supabase, les données restent dans le navigateur et les
onglets se synchronisent entre eux. Ouvrez la page client et l'écran cuisine dans deux onglets du
même navigateur. Le paiement est simulé, aucune carte n'est débitée.

Pour tester depuis un téléphone sur le même Wi-Fi, utiliser l'adresse « Network » affichée par
`npm run dev` (les données restent propres à chaque appareil tant que Supabase n'est pas branché).

## Tests

```bash
npm test
```

Le moteur (`src/lib/engine.js`) est couvert par les exemples chiffrés du cahier des charges.

## Structure

- `src/lib/engine.js` : moteur pur (heure de lancement, capacité par créneau, contre-proposition).
- `src/lib/api/` : deux adaptateurs au même contrat, `local.js` (navigateur) et `supabase.js` (base).
- `src/lib/store.js` : stockage du mode démo local.
- `src/pages/` : client, suivi, cuisine, gérant.
- `supabase/migrations/` : schéma multi-restaurants avec RLS, prêt à appliquer.

## Pas encore branché

Prestataire de paiement agréé, titres-restaurant, HubRise,
géolocalisation, SMS, impression du bon, comptes et connexion de l'équipe du restaurant.
