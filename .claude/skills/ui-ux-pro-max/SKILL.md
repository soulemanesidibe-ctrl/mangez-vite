---
name: ui-ux-pro-max
description: Design UI/UX de MANGEZ VITE ! (charte, design system, contraintes des trois surfaces : parcours client mobile, écran cuisine, back-office gérant), accessibilité RGAA/WCAG, anti-patterns bannis. Utiliser pour toute tâche visuelle avant d'écrire du style. Complète impeccable, ux-review et accessibility-review avec les contraintes propres au projet.
---

# MANGEZ VITE ! — Design

Pour l'exécution méthodique (audit, critique, polish), utiliser `impeccable`, `ux-review`,
`design-critique` ou `accessibility-review` en complément.

## Charte graphique : piste B « Bon de cuisine » (choisie le 17/12/2026)

Source unique : les variables de `src/styles.css`. N'utiliser que ces valeurs.

| Jeton | Valeur | Usage |
|---|---|---|
| `--ink` | `#141414` | texte, boutons d'action, bordures |
| `--paper` | `#FFFFFF` | tickets (fond des contenus) |
| `--inox` / `--inox-deep` | `#E7E6E2` / `#D6D5D0` | fond de page, états désactivés, rails |
| `--urgent` | `#D7261E` | **réservé à l'urgence** : commande à lancer, retard, créneau fermé ou complet, erreur |
| `--ready` | `#1E7A46` | « Prête », remise possible |
| `--muted` | `#5B5A56` | texte secondaire (6,9:1 sur blanc) |

- Polices : Schibsted Grotesk pour tout le texte ; Martian Mono **seulement** pour heures, prix, numéros (classe `.mono`, insécable, `word-spacing` resserré).
- Heures via `fmtTime()` (espaces insécables, jamais coupées). Montants via `fmtPrice()`.
- Composants : `.ticket` (bord dentelé), `.cut` (pointillé), `.btn` (+ `ghost`, `ready`, `urgent`, `sm`, `lg`, `block`), `.chip`, `.alert`, `.notice`, `.check` (case + libellé, 44 px), squelette `TicketSkeleton` (`src/components/Loading.jsx`).
- Logo : « MANGEZ VITE! » avec le « ! » rouge ; il ne se coupe jamais.

## Trois surfaces, trois contraintes

| Surface | Contexte réel | Contraintes |
|---|---|---|
| Parcours client (mobile) | une main, en marchant, réseau moyen | 3 écrans max avant paiement, créneau en gros, prix TTC toujours visible, allergènes accessibles en un geste depuis chaque plat |
| Écran cuisine | lu à 1,5-2 m, mains mouillées ou gantées, bruit | chiffres ≥ 32 px, cibles ≥ 64 px, compte à rebours très visible, signal sonore + visuel (jamais le son seul), aucune action destructrice sans annulation possible |
| Comptoir / gérant | debout ou bureau | « arrivée dans 8 min », jamais de carte ni de position du client |

## Contraintes non négociables

- **Contraste** : texte ≥ 4,5:1, grand texte ≥ 3:1 ; **la couleur ne porte jamais seule une information** (statut = libellé ou icône + couleur).
- **Cibles tactiles** ≥ 44 px (≥ 64 px en cuisine).
- **Focus visible** jamais retiré.
- **Motion** 150-300 ms, `transform`/`opacity` uniquement, `prefers-reduced-motion` respecté.
- **Écran de consentement géolocalisation** : le nôtre, avant la demande du téléphone, avec « Non merci » aussi visible que « Oui ». Le service doit fonctionner sans.
- **Pas de dark pattern** : pas de créneau « presque complet » inventé, pas de case pré-cochée, pas de compte à rebours factice pour presser l'achat.
- **Pas de bordure d'accent latérale** sur les cartes (anti-pattern repris d'EchoBridge).

## Accessibilité : référentiels

- RGAA, référentiel français : https://accessibilite.numerique.gouv.fr/
- Directive (UE) 2019/882 (« European Accessibility Act »), applicable depuis le 28 juin 2025, qui vise notamment les services de commerce électronique : https://eur-lex.europa.eu/eli/dir/2019/882/oj?locale=fr . **À faire vérifier** : MANGEZ VITE ! et chaque restaurant (exemption des microentreprises de services) sont-ils concernés, et qui porte l'obligation.

## Textes UI

Français d'abord, voix active, phrases courtes. Heures au format « 12 h 30 ». Montants « 12,50 € ».
