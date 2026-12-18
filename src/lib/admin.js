// Règles de l'administration MANGEZ VITE ! (abonnements, codes d'essai et de remise).
// Miroir de supabase/migrations/20261217160000_platform_admin.sql (redeem_promo_code).

export const DAY = 86400e3

export const STATUSES = {
  trial: { label: 'Essai', chip: '', hint: 'Période gratuite en cours' },
  trial_expired: { label: 'Essai terminé', chip: 'urgent', hint: 'À convertir ou à suspendre' },
  active: { label: 'Payant', chip: 'ready', hint: 'Abonnement réglé' },
  past_due: { label: 'Impayé', chip: 'urgent', hint: 'Échéance non réglée' },
  suspended: { label: 'Suspendu', chip: 'dark', hint: 'Commandes en ligne coupées' },
  cancelled: { label: 'Résilié', chip: 'off', hint: 'Commandes en ligne coupées' },
}

// Statuts qu'un membre de l'équipe peut poser à la main (trial_expired est calculé).
export const EDITABLE_STATUSES = ['trial', 'active', 'past_due', 'suspended', 'cancelled']
export const CUTS_ORDERING = new Set(['suspended', 'cancelled'])

export function effectiveStatus(row, now = Date.now()) {
  if (row.status === 'trial' && row.trialEndsAt && row.trialEndsAt < now) return 'trial_expired'
  return row.status
}

export function daysLeft(ms, now = Date.now()) {
  if (!ms) return null
  return Math.ceil((ms - now) / DAY)
}

export const normalizeCode = (s) => String(s ?? '').trim().toUpperCase()
export const isValidCode = (s) => /^[A-Z0-9-]{4,32}$/.test(normalizeCode(s))

// Sans 0/O ni 1/I/L : un code se dicte au téléphone sans erreur.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export function generateCode(prefix = 'MV', random = Math.random) {
  let tail = ''
  for (let i = 0; i < 6; i++) tail += ALPHABET[Math.floor(random() * ALPHABET.length)]
  const head = normalizeCode(prefix).replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'MV'
  return `${head}-${tail}`
}

export function describeBenefit(code) {
  if (code.kind === 'trial') return `${code.trialDays} jours d'essai offerts`
  return `−${code.discountPct} % pendant ${code.discountMonths} mois`
}

export function validateCodeDraft(d) {
  const errors = {}
  if (!isValidCode(d.code)) errors.code = '4 à 32 caractères : lettres, chiffres ou tirets.'
  if (d.kind === 'trial') {
    if (!(d.trialDays >= 1 && d.trialDays <= 365)) errors.trialDays = 'Entre 1 et 365 jours.'
  } else if (d.kind === 'discount') {
    if (!(d.discountPct >= 1 && d.discountPct <= 100)) errors.discountPct = 'Entre 1 et 100 %.'
    if (!(d.discountMonths >= 1 && d.discountMonths <= 36)) errors.discountMonths = 'Entre 1 et 36 mois.'
  } else {
    errors.kind = 'Choisissez un type de code.'
  }
  if (d.maxRedemptions != null && d.maxRedemptions !== '' && !(Number(d.maxRedemptions) >= 1)) {
    errors.maxRedemptions = 'Au moins 1, ou laisser vide pour illimité.'
  }
  return errors
}

export function codeState(code, now = Date.now()) {
  if (!code.active) return 'disabled'
  if (code.expiresAt && code.expiresAt < now) return 'expired'
  if (code.maxRedemptions && code.redeemedCount >= code.maxRedemptions) return 'exhausted'
  return 'usable'
}

export const CODE_STATES = {
  usable: { label: 'Utilisable', chip: 'ready' },
  expired: { label: 'Expiré', chip: 'off' },
  exhausted: { label: 'Épuisé', chip: 'off' },
  disabled: { label: 'Désactivé', chip: 'dark' },
}

export const REDEEM_ERRORS = {
  unknown: 'Ce code n’existe pas ou a été désactivé.',
  expired: 'Ce code a expiré.',
  exhausted: 'Ce code a déjà été utilisé le nombre de fois prévu.',
  already_used: 'Ce code a déjà été appliqué à ce restaurant.',
  not_in_trial: 'Un code d’essai ne s’applique que pendant la période d’essai.',
  not_active: 'Abonnement suspendu ou résilié : contactez MANGEZ VITE !.',
}

// Applique un code à un abonnement. Pur : renvoie le nouvel abonnement, ne modifie rien.
export function redeem({ subscription, code, alreadyUsed, now = Date.now() }) {
  if (!code || !code.active) return { ok: false, reason: 'unknown' }
  if (code.expiresAt && code.expiresAt < now) return { ok: false, reason: 'expired' }
  if (code.maxRedemptions && code.redeemedCount >= code.maxRedemptions) return { ok: false, reason: 'exhausted' }
  if (alreadyUsed) return { ok: false, reason: 'already_used' }
  if (code.kind === 'trial') {
    if (subscription.status !== 'trial') return { ok: false, reason: 'not_in_trial' }
    const base = Math.max(subscription.trialEndsAt ?? now, now)
    return { ok: true, subscription: { ...subscription, trialEndsAt: base + code.trialDays * DAY } }
  }
  if (CUTS_ORDERING.has(subscription.status)) return { ok: false, reason: 'not_active' }
  const until = new Date(now)
  until.setMonth(until.getMonth() + code.discountMonths)
  return { ok: true, subscription: { ...subscription, discountPct: code.discountPct, discountUntil: until.getTime() } }
}

export function statusCounts(rows, now = Date.now()) {
  const counts = { all: rows.length }
  for (const r of rows) {
    const s = effectiveStatus(r, now)
    counts[s] = (counts[s] ?? 0) + 1
  }
  return counts
}

export function filterRows(rows, { status = 'all', query = '' } = {}, now = Date.now()) {
  const q = query.trim().toLowerCase()
  return rows.filter((r) => {
    if (status !== 'all' && effectiveStatus(r, now) !== status) return false
    if (!q) return true
    return [r.name, r.slug, r.address, ...(r.codes ?? [])].some((v) => v && v.toLowerCase().includes(q))
  })
}

// Revenu mensuel récurrent estimé : abonnements payants, remise en cours déduite. En centimes.
export function monthlyRecurring(rows, now = Date.now()) {
  return rows.reduce((sum, r) => {
    if (r.status !== 'active' || !r.monthlyPriceCents) return sum
    const pct = r.discountUntil && r.discountUntil > now ? r.discountPct ?? 0 : 0
    return sum + Math.round((r.monthlyPriceCents * (100 - pct)) / 100)
  }, 0)
}

export const CANCEL_REASONS = {
  prix: 'Trop cher',
  peu_de_commandes: 'Pas assez de commandes',
  usage_difficile: 'Trop difficile à utiliser',
  fonction_manquante: 'Fonction manquante',
  fermeture: 'Fermeture ou cession du restaurant',
  concurrent: 'Parti chez un concurrent',
  autre: 'Autre',
}

// Après ce délai, un impayé appelle une décision (relance finale ou suspension). Jamais automatique.
export const GRACE_DAYS = 14

// Signaux de la tour de contrôle : ce qui demande une action de l'équipe aujourd'hui.
// level « urgent » = argent ou service en jeu, « watch » = risque de départ à surveiller.
export function healthSignals(row, now = Date.now()) {
  const status = effectiveStatus(row, now)
  const out = []
  const since = (ms) => Math.max(0, Math.floor((now - ms) / DAY))
  const activated = (row.orders30d ?? 0) > 0 || !!row.lastOrderAt

  if (status === 'cancelled') return out
  if (status === 'past_due') {
    const d = row.pastDueSince ? since(row.pastDueSince) : 0
    out.push(
      d >= GRACE_DAYS
        ? { level: 'urgent', code: 'grace_over', text: `Impayé depuis ${d} j : délai de grâce dépassé, relance finale ou suspension` }
        : { level: 'urgent', code: 'past_due', text: `Impayé depuis ${d} j : vérifier le moyen de paiement avec le gérant` },
    )
  }
  if (status === 'trial_expired') {
    out.push({ level: 'urgent', code: 'trial_over', text: `Essai terminé depuis ${since(row.trialEndsAt)} j : convertir ou suspendre` })
  }
  if (status === 'trial') {
    const left = daysLeft(row.trialEndsAt, now)
    if (left != null && left <= 7) {
      out.push(
        activated
          ? { level: 'watch', code: 'trial_ending', text: `Fin d'essai dans ${left} j : proposer le passage payant` }
          : { level: 'urgent', code: 'trial_ending_idle', text: `Fin d'essai dans ${left} j sans aucune commande : appeler pour aider au démarrage` },
      )
    }
  }
  if (status === 'suspended') return out
  if (!row.menuReady) out.push({ level: 'watch', code: 'no_menu', text: 'Aucun plat en vente : carte à finir avec le gérant' })
  if (activated && row.lastOrderAt && since(row.lastOrderAt) >= 7) {
    out.push({ level: 'watch', code: 'idle', text: `Aucune commande depuis ${since(row.lastOrderAt)} j` })
  }
  const prev = row.ordersPrev30d ?? 0
  if (prev >= 10 && (row.orders30d ?? 0) < prev / 2) {
    const drop = Math.round((1 - (row.orders30d ?? 0) / prev) * 100)
    out.push({ level: 'watch', code: 'drop', text: `Commandes en baisse de ${drop} % sur 30 jours` })
  }
  return out
}

const worst = (signals) => (signals.some((s) => s.level === 'urgent') ? 0 : 1)
export function todoQueue(rows, now = Date.now()) {
  return rows
    .map((r) => ({ row: r, signals: healthSignals(r, now) }))
    .filter((x) => x.signals.length)
    .sort((a, b) => worst(a.signals) - worst(b.signals))
}
