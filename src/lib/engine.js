// Moteur de créneaux et de lancement en cuisine. Fonctions pures : aucune dépendance
// au stockage, pour être testées seules et réutilisées côté serveur.

export const SLOT_MIN = 15
export const MIN = 60_000

export const DEFAULT_SETTINGS = {
  marginMin: 2,
  chargePerOrders: 3,
  defaultCapacity: 30,
  onsiteReservePct: 15,
  searchWindowMin: 60,
  holdMin: 5,
  lateAlertMin: 15,
}

export function orderUnits(lines, menu) {
  return lines.reduce((sum, l) => sum + (itemById(menu, l.itemId)?.units ?? 0) * l.qty, 0)
}

// Hypothèse H8 du cahier des charges : les plats se préparent en parallèle.
export function prepMinutes(lines, menu) {
  return lines.reduce((m, l) => Math.max(m, itemById(menu, l.itemId)?.prepMin ?? 0), 0)
}

export function chargeMinutes(preparingCount, perOrders = DEFAULT_SETTINGS.chargePerOrders) {
  return Math.floor(preparingCount / perOrders)
}

export function leadMinutes({ prepMin, chargeMin, marginMin }) {
  return prepMin + chargeMin + marginMin
}

// Heure de lancement = arrivée estimée − (préparation + charge + marge), jamais dans le passé.
export function launchAt({ etaMs, prepMin, chargeMin, marginMin, nowMs }) {
  const t = etaMs - leadMinutes({ prepMin, chargeMin, marginMin }) * MIN
  return Math.max(t, nowMs)
}

export function slotStart(ms) {
  return Math.floor(ms / (SLOT_MIN * MIN)) * SLOT_MIN * MIN
}

export function slotCapacity(restaurant, slotMs) {
  const s = { ...DEFAULT_SETTINGS, ...restaurant.settings }
  if (restaurant.closedSlots?.includes(slotMs)) return 0
  const base = capacityRuleFor(restaurant, slotMs) ?? s.defaultCapacity
  return Math.floor(base * (1 - s.onsiteReservePct / 100))
}

function capacityRuleFor(restaurant, slotMs) {
  const { weekday, minutes } = parisParts(slotMs)
  const rule = (restaurant.capacityRules ?? []).find(
    (r) => r.weekday === weekday && minutes >= r.fromMin && minutes < r.toMin,
  )
  return rule?.capacity
}

export const ACTIVE_STATUSES = ['held', 'scheduled', 'to_launch', 'preparing', 'ready']

// La charge d'une commande est imputée au créneau de lancement, pas à celui d'arrivée.
export function slotLoads(orders, nowMs) {
  const loads = new Map()
  for (const o of orders) {
    if (!ACTIVE_STATUSES.includes(o.status)) continue
    if (o.status === 'held' && o.holdUntil < nowMs) continue
    const k = slotStart(o.launchAt)
    loads.set(k, (loads.get(k) ?? 0) + o.units)
  }
  return loads
}

export function isOpenAt(restaurant, ms) {
  const { weekday, minutes } = parisParts(ms)
  return (restaurant.openingHours ?? []).some(
    (h) => h.weekdays.includes(weekday) && minutes >= h.fromMin && minutes <= h.toMin,
  )
}

// Évalue une heure « prêt à » demandée pour une commande donnée.
export function evaluate({ restaurant, orders, lines, readyMs, nowMs, excludeOrderId }) {
  const s = { ...DEFAULT_SETTINGS, ...restaurant.settings }
  const menu = restaurant.menu
  const units = orderUnits(lines, menu)
  const prepMin = prepMinutes(lines, menu)
  const preparing = orders.filter((o) => o.status === 'preparing').length
  const chargeMin = chargeMinutes(preparing, s.chargePerOrders)
  const lead = leadMinutes({ prepMin, chargeMin, marginMin: s.marginMin })
  if (readyMs < nowMs + lead * MIN) return { ok: false, reason: 'too_soon', units, lead }
  if (!isOpenAt(restaurant, readyMs)) return { ok: false, reason: 'closed', units, lead }
  const launch = launchAt({ etaMs: readyMs, prepMin, chargeMin, marginMin: s.marginMin, nowMs })
  const slot = slotStart(launch)
  const others = orders.filter((o) => o.id !== excludeOrderId)
  const load = slotLoads(others, nowMs).get(slot) ?? 0
  const capacity = slotCapacity(restaurant, slot)
  const ok = load + units <= capacity
  return { ok, reason: ok ? null : 'full', units, lead, launchAt: launch, slot, load, capacity }
}

export function firstPossibleReady(restaurant, lines, orders, nowMs) {
  const s = { ...DEFAULT_SETTINGS, ...restaurant.settings }
  const prepMin = prepMinutes(lines, restaurant.menu)
  const preparing = orders.filter((o) => o.status === 'preparing').length
  const lead = leadMinutes({ prepMin, chargeMin: chargeMinutes(preparing, s.chargePerOrders), marginMin: s.marginMin })
  return slotStart(nowMs + lead * MIN) + SLOT_MIN * MIN
}

// Heures « prêt à » proposées au client, par pas de 15 min, sur les prochaines heures.
export function readyOptions({ restaurant, orders, lines, nowMs, hours = 6 }) {
  const start = firstPossibleReady(restaurant, lines, orders, nowMs)
  const out = []
  for (let t = start; t <= nowMs + hours * 60 * MIN; t += SLOT_MIN * MIN) {
    const ev = evaluate({ restaurant, orders, lines, readyMs: t, nowMs })
    if (ev.reason === 'closed' || ev.reason === 'too_soon') continue
    out.push({ readyMs: t, ok: ev.ok })
  }
  return out
}

// Créneau plein : le premier horaire libre avant et le premier après, dans la fenêtre.
export function counterProposal({ restaurant, orders, lines, readyMs, nowMs }) {
  const s = { ...DEFAULT_SETTINGS, ...restaurant.settings }
  const step = SLOT_MIN * MIN
  let before = null
  let after = null
  for (let d = step; d <= s.searchWindowMin * MIN; d += step) {
    if (!before) {
      const ev = evaluate({ restaurant, orders, lines, readyMs: readyMs - d, nowMs })
      if (ev.ok) before = readyMs - d
    }
    if (!after) {
      const ev = evaluate({ restaurant, orders, lines, readyMs: readyMs + d, nowMs })
      if (ev.ok) after = readyMs + d
    }
  }
  return { before, after }
}

// Recalcul d'une commande programmée (toutes les 30 s). Une commande lancée n'est plus recalculée.
export function recompute(order, restaurant, orders, nowMs) {
  if (order.status !== 'scheduled') return order
  const s = { ...DEFAULT_SETTINGS, ...restaurant.settings }
  const etaMs = order.etaMs ?? order.readyMs
  const preparing = orders.filter((o) => o.status === 'preparing').length
  const launch = launchAt({
    etaMs,
    prepMin: order.prepMin,
    chargeMin: chargeMinutes(preparing, s.chargePerOrders),
    marginMin: s.marginMin,
    nowMs,
  })
  const next = { ...order, launchAt: launch }
  if (launch <= nowMs) next.status = 'to_launch'
  return next
}

export function isLate(order, restaurant, nowMs) {
  const s = { ...DEFAULT_SETTINGS, ...restaurant.settings }
  return order.status === 'ready' && !order.arrivedAt && nowMs > (order.etaMs ?? order.readyMs) + s.lateAlertMin * MIN
}

function itemById(menu, id) {
  return menu.find((m) => m.id === id)
}

const WEEKDAYS = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 0 }
const parisFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function parisParts(ms) {
  const parts = Object.fromEntries(parisFmt.formatToParts(ms).map((p) => [p.type, p.value]))
  return { weekday: WEEKDAYS[parts.weekday], minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}
