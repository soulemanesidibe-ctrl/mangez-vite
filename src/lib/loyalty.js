// Fidélité, remises entreprises et parts de commande groupée. Fonctions pures, miroir des
// fonctions SQL de supabase/migrations/20261217170000_fidelite_quartier.sql.

import { MIN } from './engine.js'

const DAY = 24 * 60 * MIN

// Recherche du 17/12/2026 : première récompense rapide, tampons qui expirent (voir docs/fidelite-quartier.md).
export const LOYALTY_DEFAULTS = {
  enabled: true,
  goal: 6,
  rewardType: 'free_item',
  rewardPct: 10,
  rewardMaxCents: 1500,
  expiryDays: 180,
}

export const REMINDER_DEFAULTS = {
  enabled: false,
  hour: '11:00',
  message: 'Commandez maintenant, votre déjeuner sera prêt à l\u2019heure choisie, sans attente.',
}

export const GROUP_HOLD_MIN = 15
// Montant minimal d'un paiement par carte (Stripe, euro).
export const MIN_CHARGE_CENTS = 50
// Titre-restaurant : 25 € maximum par jour (art. R3262-10 du Code du travail).
export const MEAL_VOUCHER_DAILY_CAP_CENTS = 2500

export function loyaltySettings(restaurant) {
  return { ...LOYALTY_DEFAULTS, ...(restaurant?.settings?.loyalty ?? {}) }
}

export function reminderSettings(restaurant) {
  return { ...REMINDER_DEFAULTS, ...(restaurant?.settings?.reminder ?? {}) }
}

export function rewardLabel(s) {
  return s.rewardType === 'percent' ? `${s.rewardPct} % de remise` : 'un plat offert'
}

// Tampons valides à un instant donné : à zéro après la date d'expiration.
export function cardStatus(card, settings, nowMs) {
  if (!card) return null
  const expired = card.stampsExpireAt && card.stampsExpireAt < nowMs
  const stamps = expired ? 0 : card.stamps ?? 0
  return { stamps, goal: settings.goal, rewardReady: settings.enabled && stamps >= settings.goal, expired: Boolean(expired) }
}

// Un passage payé : +1 tampon, la récompense utilisée retire un cycle complet.
export function creditCard(card, { rewardUsed }, settings, nowMs) {
  const { stamps } = cardStatus(card, settings, nowMs)
  const after = Math.max(0, stamps - (rewardUsed ? settings.goal : 0)) + 1
  return {
    ...card,
    stamps: after,
    stampsExpireAt: nowMs + settings.expiryDays * DAY,
    visits: (card.visits ?? 0) + 1,
    rewardsUsed: (card.rewardsUsed ?? 0) + (rewardUsed ? 1 : 0),
    lastVisitAt: nowMs,
  }
}

function rewardValue(lines, settings, base) {
  if (settings.rewardType === 'percent') return Math.round((base * settings.rewardPct) / 100)
  // Plat offert : le plat principal le plus cher de la commande, plafonné.
  const mains = lines.filter((l) => l.category === 'Plats')
  const pool = mains.length ? mains : lines
  const best = pool.reduce((m, l) => Math.max(m, l.priceCents), 0)
  return Math.min(best, settings.rewardMaxCents)
}

// Prix final d'une commande : remise entreprise d'abord, puis récompense de fidélité.
export function priceOrder({ lines, companyPct = 0, card = null, useReward = false, settings, nowMs }) {
  const subtotal = lines.reduce((s, l) => s + l.priceCents * l.qty, 0)
  const companyDiscount = Math.round((subtotal * Math.min(Math.max(companyPct, 0), 50)) / 100)
  let rewardDiscount = 0
  let reason = null
  const status = cardStatus(card, settings, nowMs)
  if (useReward) {
    if (!status?.rewardReady) reason = 'no_reward'
    else {
      const value = rewardValue(lines, settings, subtotal - companyDiscount)
      if (subtotal - companyDiscount - value < MIN_CHARGE_CENTS) reason = 'min_amount'
      else rewardDiscount = value
    }
  }
  const total = subtotal - companyDiscount - rewardDiscount
  return { subtotal, companyDiscount, rewardDiscount, discount: companyDiscount + rewardDiscount, total, rewardApplied: rewardDiscount > 0, reason }
}

// Part de chacun dans une commande groupée, remise entreprise répartie au prorata.
// Le dernier membre absorbe les centimes d'arrondi pour que la somme des parts égale le total.
export function groupShares({ members, total, payMode }) {
  const subtotals = members.map((m) => m.lines.reduce((s, l) => s + l.priceCents * l.qty, 0))
  const sum = subtotals.reduce((a, b) => a + b, 0)
  if (payMode === 'organizer') return members.map((m) => (m.isOrganizer ? total : 0))
  if (sum === 0) return members.map(() => 0)
  const shares = subtotals.map((s) => Math.floor((s * total) / sum))
  const rest = total - shares.reduce((a, b) => a + b, 0)
  const last = subtotals.reduce((idx, s, i) => (s > 0 ? i : idx), 0)
  shares[last] += rest
  return shares
}

// Partage d'un montant entre titre-restaurant (plafonné) et carte bancaire.
export function splitMealVoucher(amountCents, voucherCents) {
  const voucher = Math.max(0, Math.min(voucherCents, amountCents, MEAL_VOUCHER_DAILY_CAP_CENTS))
  return { voucher, card: amountCents - voucher }
}

export function normalizeCode(code) {
  return String(code ?? '').trim().toUpperCase().replace(/\s+/g, '')
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

// Textes de consentement : enregistrés mot pour mot avec chaque accord (preuve, art. 7.1 RGPD).
export const CONSENT_TEXTS = {
  loyalty: (name) =>
    `J'accepte que ${name} conserve mon prénom et mes passages pour ma carte de fidélité. Mes données sont effacées 3 ans après mon dernier passage ou dès que je supprime ma carte.`,
  reminder: (name) =>
    `J'accepte de recevoir de ${name} un courriel de rappel avant le déjeuner, les jours ouvrés. Je peux me désinscrire à tout moment depuis chaque courriel.`,
}
