# Skills Claude Code adaptés pour MANGEZ VITE !

Kit tiré des skills du dépôt EchoBridge le 17/12/2026 : tous les skills sont repris.
Le dossier `.claude/` est à la racine du dépôt MANGEZ VITE !.

## Inventaire du dépôt EchoBridge

369 entrées dans `.claude/skills/` (dont `impeccable`, lien vers `.agents/`) et 5 sous-agents.
Aucune commande slash personnalisée. **Tous les skills sont repris** (demande de Soulemane du 17/12/2026).

| Famille | Nombre | Traitement |
|---|---|---|
| Skills propres à EchoBridge | 9 | 8 réécrits pour MANGEZ VITE ! + `responsive-mobile-first-react` repris tel quel |
| Nouveaux, propres à MANGEZ VITE ! | 2 | `mangezvite-conformite`, `mangezvite-paiement` |
| Design et produit (tiers) | 10 + impeccable | copiés tels quels, `impeccable` complet avec ses scripts |
| Juridique RGPD et contrats (tiers) | 11 | copiés ; playbooks EchoBridge **non** repris, à refaire |
| GEO / SEO pour moteurs IA (tiers) | 16 + 5 agents | copiés, URL d'exemple neutralisée |
| Cybersécurité (tiers) | 322 | tous copiés ; les plus utiles au démarrage sont listés plus bas |

## Correspondance des skills propres à EchoBridge

| Skill EchoBridge | Skill MANGEZ VITE ! |
|---|---|
| `echobridge-context` | `mangezvite-context` |
| `echobridge-plateforme` | `mangezvite-plateforme` (réécrit à partir du cahier des charges) |
| `echobridge-vitrine` | `mangezvite-vitrine` (squelette, site à créer) |
| `plan-task` | `plan-task` (adapté) |
| `supabase` | `supabase` (isolation par restaurant, créneaux atomiques, webhooks) |
| `ui-ux-pro-max` | `ui-ux-pro-max` (adapté : client mobile, écran cuisine, gérant ; charte à définir) |
| `ad-creative` | `ad-creative` (adapté : restaurateurs et mangeurs) |
| `ao-response` | `ao-response` (méthode conservée, cibles restauration collective publique) |
| `responsive-mobile-first-react` | identique |

## Copiés tels quels

- Design et produit : accessibility-review, competitive-brief, design-critique, design-taste-frontend, impeccable, seo-audit, user-research, write-spec, ux-review, ui-ux-audit.
- Juridique : commercial-legal-setup, privacy-legal-setup, contract-review, nda-review, saas-msa-review, vendor-agreement-review, dpa-review, dsar-response, pia-generation, use-case-triage, policy-monitor. **Lancer d'abord `/commercial-legal-setup` et `/privacy-legal-setup`** : les playbooks d'EchoBridge décrivent une autre entreprise et n'ont pas été copiés.
- GEO : geo et ses 15 sous-skills + 5 agents.
- Cybersécurité : les 322 skills.

## Cybersécurité : par où commencer

Paiement et logique métier : implementing-pci-dss-compliance-controls, testing-for-business-logic-vulnerabilities, exploiting-race-condition-vulnerabilities (dernière place d'un créneau), exploiting-mass-assignment-in-rest-apis.
Isolation entre restaurants : testing-for-broken-access-control, testing-api-for-broken-object-level-authorization, exploiting-idor-vulnerabilities, testing-websocket-api-security (écran cuisine temps réel).
API et web : testing-api-security-with-owasp-top-10, testing-api-authentication-weaknesses, implementing-api-rate-limiting-and-throttling, implementing-api-abuse-detection-with-rate-limiting, testing-for-xss-vulnerabilities, performing-security-headers-audit, testing-cors-misconfiguration, testing-jwt-token-security, testing-oauth2-implementation-flaws, performing-csrf-attack-simulation, testing-for-sensitive-data-exposure, testing-for-open-redirect-vulnerabilities (retour de paiement), testing-for-email-header-injection, performing-serverless-function-security-review, performing-web-application-penetration-test, performing-threat-modeling-with-owasp-threat-dragon.
RGPD : implementing-gdpr-data-protection-controls, conducting-gdpr-compliance-assessment, implementing-gdpr-data-subject-access-request, performing-privacy-impact-assessment.
Chaîne de développement : implementing-secret-scanning-with-gitleaks, performing-sca-dependency-scanning-with-snyk, detecting-malicious-npm-packages, detecting-typosquatting-packages, securing-github-actions-workflows, integrating-sast-into-github-actions-pipeline.
Continuité : building-incident-response-playbook, validating-backup-integrity-for-recovery.

Les 286 autres (Active Directory, Azure/AWS/GCP avancé, Kubernetes, forensic, SOC, malware, réseau) sont présents mais serviront plus tard. Règle reprise d'EchoBridge : skills offensifs uniquement sur des comptes de test et un environnement de recette, jamais sur des données réelles.

## Licences

Skills tiers sous licence MIT ou Apache 2.0, licences dans `.claude/skills/_third-party-licenses/` et les fichiers NOTICE.

## À faire ensuite

1. Choisir où ranger ce kit (nouveau dépôt MANGEZ VITE !, ou autre).
2. Écrire le `CLAUDE.md` du dépôt (les skills y renvoient).
3. Valider la charte graphique, puis la recopier dans `ui-ux-pro-max`.
4. Lancer les deux interviews juridiques.
