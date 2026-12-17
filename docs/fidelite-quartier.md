# Fidélité, entreprises du quartier, commandes groupées, tour de contrôle

Objectif (Soulemane, 17/12/2026) : faire de MANGEZ VITE ! la tour de contrôle du restaurant
et l'aider à garder les gens qui travaillent autour de lui, sans passer par une plateforme
à commission.

## Ce qui est livré

| Brique | Où | Règle clé |
|---|---|---|
| Tour de contrôle (onglet par défaut du gérant) | `src/pages/manager/ControlTower.jsx`, `src/lib/dashboard.js` | Chiffres du jour en heure de Paris, charge cuisine par quart d'heure, alertes |
| Carte de fidélité à tampons | `src/lib/loyalty.js`, `src/pages/LoyaltyCard.jsx`, `/carte/:token` | Proposée après le paiement, sans compte ni mot de passe ; récompense au choix du restaurant (plat offert plafonné ou % de remise) |
| Codes entreprises voisines | onglet Fidélité, table `partner_companies` | Remise 0 à 50 %, appliquée avant la récompense |
| Commande groupée de bureau | `src/pages/GroupOrder.jsx`, `/r/:slug/groupe`, `/groupe/:token` | Paiement divisé (chacun sa part) ou organisateur qui paie tout ; créneau tenu 15 min |
| Rappel avant midi par courriel | `supabase/functions/send-lunch-reminders` | Jours ouvrés, une fois par jour, clients venus dans les 60 jours et qui l'ont accepté |

Base : migration `supabase/migrations/20261217180000_fidelite_quartier.sql`, scénario
de bout en bout `supabase/tests/fidelite_quartier_test.sql` (voir `supabase/tests/README.md`).

## Règles RGPD et prospection appliquées

- **Rôles** : le restaurant est responsable du traitement de son fichier clients, MANGEZ VITE !
  est son sous-traitant (RGPD art. 28,
  [EUR-Lex 2016/679](https://eur-lex.europa.eu/legal-content/FR/TXT/?uri=CELEX:32016R0679)).
  Un contrat de sous-traitance est à joindre aux conditions restaurant.
- **Consentements séparés, jamais pré-cochés** : carte de fidélité d'un côté, rappel par
  courriel de l'autre (RGPD art. 7 ; prospection électronique, art. L34-5 du code des postes et des
  communications électroniques, sur Légifrance). Le texte
  exact accepté est enregistré dans `consent_log` avec la date.
- **Désinscription en un clic** dans chaque courriel (lien + en-tête `List-Unsubscribe`),
  conformément aux règles CNIL sur la prospection par courrier électronique (cnil.fr).
- **Durée de conservation** : cartes effacées 3 ans après le dernier passage (cron
  `mv-purge-loyalty`), selon le
  [référentiel CNIL « gestion des activités commerciales »](https://www.cnil.fr/sites/cnil/files/atoms/files/referentiel_-_gestion_commerciale.pdf).
  Les membres de groupe sont effacés après 90 jours, sauf part à rembourser.
- **Minimisation** : prénom et, seulement si le client veut le rappel, une adresse
  électronique. Pas de téléphone, pas de date de naissance, pas de profilage.
- **Droit à l'effacement** (RGPD art. 17) : le client supprime sa carte lui-même depuis `/carte/:token`.

## Titres-restaurant

Plafond 25 € par jour, débit au montant exact (art. R3262-10 du Code du travail, sur Légifrance). Pour une
commande individuelle, le paiement titre-restaurant suit la PR 3 (Stripe). Pour une part de
groupe, seul le paiement par carte est branché : une carte Swile passe comme une carte
Mastercard ; Pluxee, Bimpli et Up (bêta privée Stripe) restent à faire.

Les liens Légifrance d'articles précis n'ont pas pu être vérifiés depuis l'environnement
de développement : citer l'article, pas une URL supposée.

## Limites connues

- Remboursement d'une part déjà payée quand le groupe est annulé : marqué `refund_due`,
  à faire à la main depuis le tableau de bord Stripe.
- Rappel par courriel : il faut une clé Brevo (ou autre prestataire UE) et un cron ; rien
  n'est programmé.
- Les codes entreprises sont courts et devinables : c'est une remise de quartier, pas un
  contrôle d'accès. Le restaurant peut désactiver un code à tout moment.

## Recherche (17/12/2026)

- Ifop pour Edenred, mars 2026 : pause déjeuner moyenne de 46 min ; 16 % des salariés
  achètent au restaurant ou en boulangerie, 25 % chez les détenteurs de titres-restaurant.
- Retours de terrain (Restaurant Business, éditeurs de caisse) : programme simple, première
  récompense rapide, expiration des tampons, récompense visible par l'équipe en cuisine.
- Forums français de restaurateurs : peu de matière exploitable.
