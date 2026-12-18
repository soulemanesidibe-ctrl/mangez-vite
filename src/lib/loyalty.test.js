import { describe, expect, it } from 'vitest'
import { MIN } from './engine.js'
import { LOYALTY_DEFAULTS, cardStatus, creditCard, groupShares, priceOrder, splitMealVoucher } from './loyalty.js'
import { customerMetrics, dayMetrics, loadTimeline, parisDayStart } from './dashboard.js'

const DAY = 24 * 60 * MIN
const now = Date.parse('2027-01-12T11:00:00Z')
const s = LOYALTY_DEFAULTS
const lines = [
  { priceCents: 1350, qty: 1, category: 'Plats' },
  { priceCents: 400, qty: 1, category: 'Accompagnements' },
  { priceCents: 350, qty: 1, category: 'Boissons' },
]

describe('carte de fidélité', () => {
  it('ajoute un tampon par passage et repousse l’expiration', () => {
    const c = creditCard({ stamps: 2, visits: 2 }, { rewardUsed: false }, s, now)
    expect(c.stamps).toBe(3)
    expect(c.visits).toBe(3)
    expect(c.stampsExpireAt).toBe(now + 180 * DAY)
  })
  it('remet les tampons à zéro après expiration', () => {
    const card = { stamps: 5, stampsExpireAt: now - 1 }
    expect(cardStatus(card, s, now).stamps).toBe(0)
    expect(creditCard(card, { rewardUsed: false }, s, now).stamps).toBe(1)
  })
  it('consomme un cycle quand la récompense est utilisée, et compte le passage', () => {
    const c = creditCard({ stamps: 7 }, { rewardUsed: true }, s, now)
    expect(c.stamps).toBe(2)
    expect(c.rewardsUsed).toBe(1)
  })
})

describe('prix de la commande', () => {
  it('applique la remise entreprise sur le sous-total', () => {
    const p = priceOrder({ lines, companyPct: 10, settings: s, nowMs: now })
    expect(p.subtotal).toBe(2100)
    expect(p.companyDiscount).toBe(210)
    expect(p.total).toBe(1890)
  })
  it('offre le plat principal le plus cher, plafonné', () => {
    const card = { stamps: 6 }
    const p = priceOrder({ lines, card, useReward: true, settings: s, nowMs: now })
    expect(p.rewardDiscount).toBe(1350)
    const capped = priceOrder({ lines, card, useReward: true, settings: { ...s, rewardMaxCents: 1000 }, nowMs: now })
    expect(capped.rewardDiscount).toBe(1000)
  })
  it('applique une remise en pourcentage si le restaurant la choisit', () => {
    const p = priceOrder({ lines, card: { stamps: 6 }, useReward: true, settings: { ...s, rewardType: 'percent', rewardPct: 10 }, nowMs: now })
    expect(p.rewardDiscount).toBe(210)
  })
  it('refuse la récompense sans assez de tampons', () => {
    const p = priceOrder({ lines, card: { stamps: 5 }, useReward: true, settings: s, nowMs: now })
    expect(p.rewardApplied).toBe(false)
    expect(p.reason).toBe('no_reward')
  })
  it('refuse une récompense qui ramènerait le paiement sous le minimum', () => {
    const p = priceOrder({ lines: [lines[0]], card: { stamps: 6 }, useReward: true, settings: s, nowMs: now })
    expect(p.reason).toBe('min_amount')
    expect(p.total).toBe(1350)
  })
})

describe('commande groupée', () => {
  const members = [
    { isOrganizer: true, lines: [{ priceCents: 1000, qty: 1 }] },
    { lines: [{ priceCents: 1000, qty: 1 }] },
    { lines: [{ priceCents: 1000, qty: 1 }] },
  ]
  it('répartit la remise au prorata sans perdre un centime', () => {
    const shares = groupShares({ members, total: 2700, payMode: 'split' })
    expect(shares).toEqual([900, 900, 900])
    const odd = groupShares({ members, total: 2701, payMode: 'split' })
    expect(odd.reduce((a, b) => a + b, 0)).toBe(2701)
  })
  it('met tout sur l’organisateur s’il paie pour tous', () => {
    expect(groupShares({ members, total: 3000, payMode: 'organizer' })).toEqual([3000, 0, 0])
  })
})

describe('titre-restaurant', () => {
  it('plafonne la part titre-restaurant à 25 € par jour', () => {
    expect(splitMealVoucher(3200, 3200)).toEqual({ voucher: 2500, card: 700 })
    expect(splitMealVoucher(1200, 2500)).toEqual({ voucher: 1200, card: 0 })
  })
})

describe('tour de contrôle', () => {
  const restaurant = { settings: { defaultCapacity: 20, onsiteReservePct: 0, lateAlertMin: 15 }, capacityRules: [], closedSlots: [] }
  const o = (p) => ({ id: Math.random().toString(), status: 'scheduled', mode: 'emporter', totalCents: 1000, paidAt: now - MIN, readyMs: now + 30 * MIN, launchAt: now, units: 2, ...p })

  it('calcule la journée à l’heure de Paris', () => {
    expect(new Date(parisDayStart(now)).toISOString()).toBe('2027-01-11T23:00:00.000Z')
  })
  it('compte le chiffre du jour sans les annulations ni la veille', () => {
    const orders = [
      o({}),
      o({ mode: 'sur_place', totalCents: 2000, cardId: 'c1', discountCents: 100 }),
      o({ status: 'cancelled' }),
      o({ paidAt: now - DAY }),
    ]
    const m = dayMetrics(orders, restaurant, now)
    expect(m.revenue).toBe(3000)
    expect(m.orders).toBe(2)
    expect(m.basket).toBe(1500)
    expect(m.onsite.count).toBe(1)
    expect(m.loyal).toBe(1)
    expect(m.discounts).toBe(100)
    expect(m.cancelled).toBe(1)
  })
  it('signale une commande en préparation après l’heure prévue', () => {
    const m = dayMetrics([o({ status: 'preparing', readyMs: now - 5 * MIN })], restaurant, now)
    expect(m.late).toBe(1)
  })
  it('repère les créneaux saturés', () => {
    const orders = Array.from({ length: 10 }, () => o({ launchAt: now }))
    const t = loadTimeline(orders, restaurant, now, 2)
    expect(t[0].level).toBe('full')
    expect(t[1].level).toBe('ok')
  })
  it('résume les clients fidèles', () => {
    const cards = [
      { visits: 5, lastVisitAt: now - 20 * DAY, createdAt: now - 60 * DAY, stamps: 6, stampsExpireAt: now + DAY, reminderOptIn: true },
      { visits: 1, lastVisitAt: now - DAY, createdAt: now - DAY, stamps: 1 },
    ]
    const m = customerMetrics(cards, s, now)
    expect(m.newThisWeek).toBe(1)
    expect(m.rewardsReady).toBe(1)
    expect(m.drifting).toBe(1)
    expect(m.reminderOptIn).toBe(1)
  })
})
