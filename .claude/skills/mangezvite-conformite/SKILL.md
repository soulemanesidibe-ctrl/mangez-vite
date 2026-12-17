---
name: mangezvite-conformite
description: Réglementation applicable à MANGEZ VITE ! et aux restaurants clients (allergènes et information du consommateur, affichage des prix, TVA restauration, droit de rétractation et annulation, géolocalisation et RGPD, hygiène et maintien en température, caisse sécurisée, accessibilité). Utiliser avant tout écran, texte légal, fonctionnalité ou visuel qui touche à l'un de ces sujets. Donne les sources institutionnelles FR/UE à citer.
---

# MANGEZ VITE ! — Conformité

**Ce skill aide, il ne remplace pas un juriste ni un expert-comptable.** Toute conclusion qui engage
(CGV, politique de confidentialité, taux de TVA d'un produit) se termine par « à faire valider ».
Sources vérifiées le 17/12/2026 ; avant de citer, rouvrir le lien : les textes évoluent.

Règle de citation : toujours un lien vers la source officielle (Légifrance, EUR-Lex, CNIL, DGCCRF,
BOFiP, ACPR/Banque de France, service-public), jamais un blog en source principale.

## 1. Allergènes et information sur les denrées

- Vente à distance de denrées **non préemballées** : les allergènes doivent être fournis **avant la conclusion de l'achat** (sur la page de vente, sans frais) **et au moment de la remise** (règlement (UE) n° 1169/2011, art. 14 et 44). Commission européenne : https://food.ec.europa.eu/food-safety/labelling-and-nutrition/food-information-consumers-legislation/distance-selling_en · texte : https://eur-lex.europa.eu/legal-content/FR/TXT/?uri=CELEX%3A32011R1169
- En France, pour les denrées non préemballées, l'information sur les allergènes est donnée **par écrit** et de façon accessible (décret n° 2015-447 du 17 avril 2015, articles R. 412-12 et suivants du Code de la consommation). À vérifier sur Légifrance au moment de rédiger.
- **Conséquences produit** : fiche allergènes obligatoire avant publication d'un plat (les 14 de l'annexe II), affichée sur la page du plat, reprise sur le ticket ou le récapitulatif de remise ; un changement de recette impose de remettre la fiche à jour.
- Origine des viandes bovines, porcines, ovines et de volaille à indiquer (fiche DGCCRF ci-dessous, décret n° 2002-1465).

## 2. Affichage des prix et note

Fiche DGCCRF « Restaurants » (mise à jour 10/02/2025) : https://www.economie.gouv.fr/dgccrf/Publications/Vie-pratique/Fiches-pratiques/restaurants
- Prix **TTC, service compris** ; préciser si la boisson est comprise dans un menu. Arrêté du 27 mars 1987.
- Carte identique dedans et dehors ; **un QR code ne suffit pas** pour l'affichage obligatoire.
- Note remise : date, nom et adresse de l'établissement, prix TTC de chaque prestation.
- **Conséquences produit** : le prix affiché sur MANGEZ VITE ! est le prix payé (les frais de paiement sont à la charge du restaurant, aucun frais ajouté au client) ; le récapitulatif de commande sert de note et porte ces mentions.
- Mentions valorisantes (« maison », « fermier », « du chef ») : ne les permettre que si le restaurant les déclare, c'est une infraction fréquente.

## 3. TVA (pour le paramétrage des plats, à valider par l'expert-comptable)

- Taux réduit de 10 % pour les ventes à consommer sur place et les ventes à emporter ou à livrer de produits destinés à une consommation immédiate ; 5,5 % pour certains produits conservables ; 20 % pour les boissons alcooliques. BOFiP BOI-TVA-LIQ-30-20-10 : https://bofip.impots.gouv.fr/bofip/1381-PGP.html/identifiant%3DBOI-TVA-LIQ-30-20-10-20170607 (CGI, art. 278-0 bis et 279).
- **Conséquences produit** : taux de TVA par plat **et** par mode (sur place / à emporter) ; ne jamais coder un taux en dur.

## 4. Caisse sécurisée et facturation électronique

- Les assujettis à la TVA qui encaissent des particuliers doivent utiliser un logiciel ou système de caisse sécurisé (BOFiP BOI-TVA-DECLA-30-10-30) : https://bofip.impots.gouv.fr/bofip/10691-PGP.html/identifiant=BOI-TVA-DECLA-30-10-30-20251001 . Recommandation V1 : MANGEZ VITE ! reste un outil de commande relié à la caisse du restaurant ; si un jour il enregistre lui-même les encaissements, prévoir la certification.
- Facturation électronique entre entreprises (concerne les factures d'abonnement ou de commission que MANGEZ VITE ! adresse aux restaurants) : réception obligatoire pour toutes les entreprises depuis le 1er septembre 2026, émission obligatoire pour les PME et microentreprises à partir du 1er septembre 2027 (service-public) : https://entreprendre.service-public.gouv.fr/actualites/A18953 . E-reporting des ventes aux particuliers : date à vérifier.

## 5. Annulation et droit de rétractation

- Le Code de la consommation exclut le droit de rétractation pour les biens susceptibles de se détériorer rapidement (art. L221-28, 4°) et pour les prestations de restauration fournies à une date ou une période déterminée (art. L221-28, 12°). Texte : https://www.legifrance.gouv.fr/codes/id/LEGITEXT000006069565/ (rechercher L221-28).
- **Ce n'est pas une raison pour ne rien prévoir** : fixer une règle d'annulation lisible (proposition du cahier des charges : gratuite jusqu'au lancement en cuisine), l'afficher **avant** le paiement, la reprendre dans les CGV. À faire valider.
- Informer le client avant l'achat de l'exclusion du droit de rétractation.

## 6. Géolocalisation et données personnelles

- Consentement libre, spécifique, retirable (RGPD, art. 6 et 7) ; minimisation (art. 5) : https://eur-lex.europa.eu/legal-content/FR/TXT/?uri=CELEX%3A32016R0679
- CNIL, géolocalisation et applications mobiles : https://www.cnil.fr/fr/geolocalisation-applications-mobiles-quelles-regles · recommandation applications mobiles : https://www.cnil.fr/sites/default/files/2025-04/recommandation-applications-mobiles-modifiee.pdf
- Rôles (hypothèse à valider) : chaque restaurant responsable de traitement de ses commandes, MANGEZ VITE ! sous-traitant (contrat art. 28, skill `dpa-review`) ; MANGEZ VITE ! responsable pour le compte client commun.
- Nouvelle fonctionnalité qui traite des données : passer par `use-case-triage`, puis `pia-generation` si nécessaire. Demande d'accès ou d'effacement : `dsar-response`.

## 7. Hygiène : temps entre « prête » et « remise »

- Plats remis chauds : au moins **+63 °C** ; arrêté du 21 décembre 2009 pour les denrées d'origine animale (rappel sante.fr : https://www.sante.fr/node/1268397). Hygiène générale : règlement (CE) n° 852/2004.
- **Conséquences produit** : l'indicateur « prête → remise < 5 min » du cahier des charges est aussi un indicateur sanitaire ; alerte comptoir si une commande attend trop, et règle claire pour un client qui ne vient pas (`no_show`).

## 8. Accessibilité

RGAA : https://accessibilite.numerique.gouv.fr/ · directive (UE) 2019/882 : https://eur-lex.europa.eu/eli/dir/2019/882/oj?locale=fr . Champ d'application pour MANGEZ VITE ! et pour les restaurants à faire vérifier.

## 9. Plateforme en ligne (si un annuaire commun de restaurants est créé)

Si MANGEZ VITE ! classe ou référence plusieurs restaurants pour le consommateur, des obligations
d'information loyale des opérateurs de plateforme s'appliquent (Code de la consommation, art. L111-7).
Tant que chaque restaurant a sa propre page sans classement, le point reste à vérifier.

## Checklist rapide avant mise en ligne d'une fonctionnalité

- [ ] Prix TTC affiché = prix payé, mention boisson comprise ou non
- [ ] Allergènes visibles avant l'achat et sur le récapitulatif de remise
- [ ] Règle d'annulation affichée avant paiement
- [ ] Géolocalisation : écran de consentement propre, refus sans pénalité, durée limitée, aucune position côté restaurant
- [ ] Données : finalité, durée de conservation, mention dans la politique de confidentialité
- [ ] Source officielle citée pour toute affirmation réglementaire dans la doc ou l'UI
