// Indicateurs de la tour de contrôle du gérant. Fonctions pures, testées seules.

import { MIN, SLOT_MIN, isLate, parisParts, slotCapacity, slotLoads, slotStart } from './engine.js'

const DAY = 24 * 60 * MIN
const LIVE = ['scheduled', 'to_launch', 'preparing', 'ready']

// Minuit à Paris pour l'instant donné.
export function parisDayStart(ms) {
  const { minutes } = parisParts(ms)
  return ms - (ms % MIN) - minutes * MIN
}

export function dayMetrics(orders, restaurant, nowMs) {
  const start = parisDayStart(nowMs)
  const today = orders.filter((o) => o.paidAt && o.paidAt >= start && o.paidAt < start + DAY)
  const sold = today.filter((o) => !['cancelled', 'refunded'].includes(o.status))
  const revenue = sold.reduce((s, o) => s + o.totalCents, 0)
  const discounts = sold.reduce((s, o) => s + (o.discountCents ?? 0), 0)
  const by = (mode) => sold.filter((o) => o.mode === mode)
  const late = orders.filter(
    (o) =>
      isLate(o, restaurant, nowMs) ||
      (['to_launch', 'preparing'].includes(o.status) && (o.etaMs ?? o.readyMs) < nowMs),
  )
  return {
    revenue,
    orders: sold.length,
    basket: sold.length ? Math.round(revenue / sold.length) : 0,
    discounts,
    takeaway: { count: by('emporter').length, revenue: by('emporter').reduce((s, o) => s + o.totalCents, 0) },
    onsite: { count: by('sur_place').length, revenue: by('sur_place').reduce((s, o) => s + o.totalCents, 0) },
    loyal: sold.filter((o) => o.cardId).length,
    companies: sold.filter((o) => o.companyId).length,
    groups: sold.filter((o) => o.groupId).length,
    cancelled: today.filter((o) => ['cancelled', 'refunded'].includes(o.status)).length,
    noShow: today.filter((o) => o.status === 'no_show').length,
    live: {
      upcoming: orders.filter((o) => o.status === 'scheduled').length,
      toLaunch: orders.filter((o) => o.status === 'to_launch').length,
      preparing: orders.filter((o) => o.status === 'preparing').length,
      ready: orders.filter((o) => o.status === 'ready').length,
    },
    late: late.length,
    toCash: orders.filter((o) => o.paidAt && LIVE.concat('handed_over').includes(o.status) && !o.cashedInRegister).length,
  }
}

// Charge des prochains créneaux de lancement, pour repérer la saturation d'un coup d'œil.
export function loadTimeline(orders, restaurant, nowMs, count = 12) {
  const loads = slotLoads(orders, nowMs)
  const start = slotStart(nowMs)
  return Array.from({ length: count }, (_, i) => {
    const slot = start + i * SLOT_MIN * MIN
    const capacity = slotCapacity(restaurant, slot)
    const load = loads.get(slot) ?? 0
    const ratio = capacity ? load / capacity : 1
    return { slot, load, capacity, ratio, level: ratio >= 1 ? 'full' : ratio >= 0.75 ? 'busy' : 'ok' }
  })
}

export function customerMetrics(cards, settings, nowMs) {
  const week = nowMs - 7 * DAY
  const active = cards.filter((c) => c.lastVisitAt && c.lastVisitAt >= nowMs - 30 * DAY)
  return {
    total: cards.length,
    newThisWeek: cards.filter((c) => c.createdAt >= week).length,
    returningThisWeek: cards.filter((c) => c.lastVisitAt >= week && c.visits > 1).length,
    active30: active.length,
    rewardsReady: cards.filter((c) => (!c.stampsExpireAt || c.stampsExpireAt >= nowMs) && c.stamps >= settings.goal).length,
    reminderOptIn: cards.filter((c) => c.reminderOptIn).length,
    // Habitués : ceux qui ne sont pas revenus depuis 14 jours alors qu'ils venaient souvent.
    drifting: cards.filter((c) => c.visits >= 3 && c.lastVisitAt < nowMs - 14 * DAY).length,
    top: [...cards].sort((a, b) => b.visits - a.visits || b.lastVisitAt - a.lastVisitAt).slice(0, 8),
  }
}
