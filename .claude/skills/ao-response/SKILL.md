---
name: ao-response
description: Méthodologie MANGEZ VITE ! pour répondre à un appel d'offres ou une consultation publique (restauration collective, CROUS, universités, hôpitaux, administrations, cantines d'entreprise publiques) : structure du dossier, montage juridique, logique de prix, relecture. Utiliser dès qu'on cherche, prépare, remplit ou relit un dossier de candidature (DC1, DC2, AE, BPU/DPGF/DQE, mémoire technique).
---

# Répondre à un appel d'offres — MANGEZ VITE !

Adapté du retour d'expérience EchoBridge (plusieurs marchés publics en 2026). Les leçons de
méthode restent valables ; les références propres à EchoBridge ont été retirées.

## Où MANGEZ VITE ! peut candidater

La cible principale reste les restaurants indépendants (vente directe). Les marchés publics sont
une piste de croissance : commande à l'avance avec heure de retrait pour une cafétéria
universitaire, un restaurant administratif ou hospitalier, pour lisser les pics de midi.
Recherche : API open data BOAMP (voir plus bas). Textes : Code de la commande publique,
https://www.legifrance.gouv.fr/codes/id/LEGITEXT000037701019/ · guides de la DAJ de Bercy :
https://www.economie.gouv.fr/daj/commande-publique

## Pièces types

- **Candidature** : DC1 (lettre de candidature), DC2 (capacités), DC4 seulement en cas de sous-traitance.
- **Offre** : AE (acte d'engagement), BPU/DPGF/DQE (prix), mémoire technique ou cadre de réponse technique (valeur contractuelle).
- **Construire à neuf, pour chaque marché, le tableau des pièces exigées** à partir du règlement de consultation (colonnes : pièce / article du RC / obligatoire ou non / état / reste à faire). Ne jamais supposer que la liste d'un marché précédent s'applique : un RC peut exiger au dépôt un CCAP signé et ses annexes.

## Montage juridique : à trancher en premier

1. **Groupement conjoint** : les partenaires (ex. intégrateur de caisse, prestataire de paiement) signent l'AE et fournissent leurs pièces. Lourd.
2. **Candidat seul + prestataires payés par MANGEZ VITE !** : plus simple et plus rapide.

Dès que le montage change, rechercher dans **tous** les documents « groupement », « co-traitant », « mandataire » et le nom de tout partenaire retiré.

## Logique de prix

- Le prix soumis est un prix de vente, cohérent avec l'enveloppe annoncée (ni dumping, ni plafond).
- Commission par commande ou forfait : vérifier ce que le BPU permet ; un marché public paie rarement une commission sur le chiffre d'affaires d'un tiers, préférer un forfait ou un prix par point de vente.
- Avance forfaitaire : la prendre au taux maximum si le CCAP ne demande pas de garantie en contrepartie (chercher « avance » et « garantie »).
- En fin de dossier, vérifier qu'aucun ancien montant ne traîne dans une annexe.

## Ne jamais surclaimer

- Chaque certification, référence client, chiffre de performance (« attente < 3 min ») est vérifié sur pièce ou sur données réelles avant d'être écrit.
- Ne pas promettre plus que le CCTP ne demande ; chaque promesse du mémoire a un ancrage dans le CCTP.
- Pas de « aucune référence » si un pilote existe, pas de « déployé partout » si c'est un pilote : décrire exactement ce qui est vrai.
- DC2 : le chiffre d'affaires ne compte que les ventes, jamais un apport en trésorerie.
- Hébergement, paiement, données personnelles : ne citer que ce qui est vérifié (région réelle de l'hébergeur, statut réel du prestataire de paiement). Voir `mangezvite-paiement` et `mangezvite-conformite`.

## Relecture finale

- Relire chaque paragraphe rempli, pas seulement chercher les mots suspects.
- Scanner le `.docx` final par script (`python-docx`, regex large : `à retirer|brouillon|je propose|TODO|xxx|n'a pas été`) pour attraper les notes internes oubliées.
- Relire les questions-réponses officielles publiées pendant la consultation **avant** de figer prix et formulations : une réponse à un concurrent peut s'appliquer à votre dossier.

## Recherche de nouveaux AO

- Les plateformes de dépôt bloquent souvent la navigation automatisée. L'API open data BOAMP fonctionne en `curl` :
  `https://boamp-datadila.opendatasoft.com/api/records/1.0/search/?dataset=boamp&q=<mots-clés>&rows=<n>`
- Toujours vérifier la date limite de réponse avant de présenter un AO comme ouvert ; écarter les avis « Résultat de marché ».
- Mots-clés utiles : « click and collect », « commande en ligne restauration », « cafétéria », « vente à emporter », « gestion des flux restauration ».
