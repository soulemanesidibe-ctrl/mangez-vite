---
name: mangezvite-paiement
description: Paiement en ligne sur MANGEZ VITE ! (prestataire agréé « place de marché », comptes au nom des restaurants, KYC, authentification forte DSP2, commission et frais à la charge du restaurant, webhooks, remboursements, rapprochement des versements). Utiliser pour toute tâche qui touche à l'argent, au choix du prestataire ou au parcours de paiement.
---

# MANGEZ VITE ! — Paiement

## Principe décidé (17/12/2026)

Le client paie en ligne à la commande ; **les frais de paiement sont à la charge du restaurant** ;
le client paie exactement le prix affiché.

## Règle réglementaire n° 1 : ne jamais encaisser pour le compte des restaurants

Recevoir l'argent des clients pour le reverser aux restaurants est un encaissement pour compte de
tiers, réservé aux établissements agréés. ACPR : https://acpr.banque-france.fr/fr/professionnels/lacpr-vous-accompagne/parcours-fintech/contenus-pedagogiques/de-quel-statut-releve-mon-activite/jencaisse-des-fonds-et-les-reverse-une-tierce-personne

Donc :
- utiliser l'offre « place de marché » d'un prestataire agréé (établissement de paiement ou de monnaie électronique) ;
- chaque restaurant a **son propre compte** chez le prestataire et passe la vérification d'identité (KYC) **avant** de pouvoir encaisser : bloquer la mise en ligne de la carte tant que le KYC n'est pas validé ;
- la commission MANGEZ VITE ! et les frais du prestataire sont prélevés sur le paiement avant versement au restaurant ;
- aucun flux ne transite par un compte bancaire MANGEZ VITE !.

Critères de choix du prestataire (à présenter à Soulemane, pas à trancher seul) : agrément dans
l'UE (vérifiable sur le registre REGAFI de l'ACPR), offre place de marché, KYC intégré, prix par
transaction, délai de versement, remboursement partiel, support en français.

## Authentification forte (DSP2)

Paiements par carte en ligne soumis à l'authentification forte (directive (UE) 2015/2366 et
règlement délégué (UE) 2018/389) ; en pratique 3-D Secure, géré par le prestataire. Recommandations
de l'Observatoire de la sécurité des moyens de paiement (Banque de France) :
https://www.banque-france.fr/system/files/2026-12/202612_OSMP_Prevention-de-la-fraude-sur-les-paiements-a-distance-hors-3DS.pdf
Ne jamais désactiver 3-D Secure pour gagner en fluidité sans décision écrite.

## Données de carte

Aucune donnée de carte ne touche nos serveurs : formulaire hébergé ou composant du prestataire.
Objectif : périmètre PCI DSS minimal (questionnaire SAQ A), voir skill `implementing-pci-dss-compliance-controls`.
On stocke uniquement l'identifiant de paiement du prestataire, le statut, le montant, les frais.

## Règles d'implémentation

- Montants en **centimes entiers**, devise `EUR`, jamais de flottant.
- Le montant est recalculé **côté serveur** à partir des prix figés de la commande ; ne jamais faire confiance au montant envoyé par le navigateur (skill `testing-for-business-logic-vulnerabilities`).
- Clé d'idempotence sur chaque création de paiement et de remboursement.
- Le statut « payée » vient **uniquement** du webhook signé du prestataire, jamais de la page de retour.
- Webhook : vérifier la signature, dédoublonner par identifiant d'événement, journaliser.
- URL de retour : liste blanche, pas de redirection ouverte (skill `testing-for-open-redirect-vulnerabilities`).
- Hold de créneau de 5 min pendant le paiement ; paiement échoué ou expiré → libérer le créneau.

## Annulation et remboursement

- Règle par défaut proposée : annulation gratuite jusqu'au lancement en cuisine, remboursement intégral automatique ; après lancement, pas de remboursement sauf geste du restaurant. **À valider par Soulemane**, puis à afficher avant paiement (`mangezvite-conformite`, §5).
- Qui supporte les frais d'un remboursement ? À décider (par défaut : le restaurant, cohérent avec la décision sur les frais).
- Rupture d'un produit après paiement : remboursement partiel automatique de la ligne et message au client.

## Rapprochement et facturation

- Rapport par restaurant : ventes, frais prestataire, commission, montant versé, par jour.
- Facture de commission ou d'abonnement de MANGEZ VITE ! au restaurant : facture électronique obligatoire en émission pour les PME à partir du 1er septembre 2027 (service-public : https://entreprendre.service-public.gouv.fr/actualites/A18953). Choisir un outil de facturation compatible dès maintenant.

## Questions encore ouvertes

Modèle de revenu (abonnement, commission, mixte), prestataire, règle d'annulation, qui paie les
frais de remboursement, pourboire en ligne oui ou non.
