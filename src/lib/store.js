// Mode démo local : les données vivent dans le navigateur (localStorage) et les onglets
// se synchronisent entre eux. Le même contrat sera implémenté sur Supabase.
import { DEFAULT_SETTINGS, MIN, counterProposal, evaluate, orderUnits, prepMinutes, recompute } from './engine.js'
import { demoRestaurant } from './demoData.js'

const KEY = 'mv-demo-v1'
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('mv-demo') : null
const listeners = new Set()

function load() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw)
  } catch {
    /* données corrompues : on repart de la démo */
  }
  return seed()
}

function seed() {
  const r = demoRestaurant()
  return { restaurants: { [r.slug]: r }, orders: [] }
}

let state = load()

function commit(next) {
  state = next
  localStorage.setItem(KEY, JSON.stringify(state))
  channel?.postMessage('changed')
  listeners.forEach((l) => l())
}

function refreshFromStorage() {
  state = load()
  listeners.forEach((l) => l())
}
channel?.addEventListener('message', refreshFromStorage)
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => e.key === KEY && refreshFromStorage())

export function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export const getState = () => state

export function getRestaurant(slug) {
  return state.restaurants[slug] ?? null
}

export function restaurantOrders(restaurantId) {
  return state.orders.filter((o) => o.restaurantId === restaurantId)
}

export function getOrder(id) {
  return state.orders.find((o) => o.id === id) ?? null
}

export function saveRestaurant(r) {
  commit({ ...state, restaurants: { ...state.restaurants, [r.slug]: r } })
}

function patchOrder(id, fn) {
  commit({ ...state, orders: state.orders.map((o) => (o.id === id ? fn(o) : o)) })
}

function event(o, type, now = Date.now()) {
  return [...(o.events ?? []), { type, at: now }]
}

// Réserve le créneau pendant le paiement (5 min). Re-vérifie la capacité au dernier moment.
export function createOrder({ restaurant, lines, readyMs, mode, customer, now = Date.now() }) {
  const orders = restaurantOrders(restaurant.id)
  const ev = evaluate({ restaurant, orders, lines, readyMs, nowMs: now })
  if (!ev.ok) {
    const proposal = ev.reason === 'full' ? counterProposal({ restaurant, orders, lines, readyMs, nowMs: now }) : null
    return { ok: false, reason: ev.reason, proposal }
  }
  const s = { ...DEFAULT_SETTINGS, ...restaurant.settings }
  const totalCents = lines.reduce((sum, l) => sum + l.priceCents * l.qty, 0)
  const order = {
    id: crypto.randomUUID(),
    restaurantId: restaurant.id,
    restaurantSlug: restaurant.slug,
    lines,
    mode,
    customer,
    readyMs,
    etaMs: null,
    prepMin: prepMinutes(lines, restaurant.menu),
    units: orderUnits(lines, restaurant.menu),
    launchAt: ev.launchAt,
    status: 'held',
    holdUntil: now + s.holdMin * MIN,
    totalCents,
    cashedInRegister: false,
    createdAt: now,
    events: [{ type: 'held', at: now }],
  }
  commit({ ...state, orders: [...state.orders, order] })
  return { ok: true, order }
}

// Paiement de test : en production, cette étape est confirmée par le webhook du prestataire.
export function confirmPayment(id, customer, now = Date.now()) {
  const o = getOrder(id)
  if (!o || o.status !== 'held') return { ok: false, reason: 'not_held' }
  if (o.holdUntil < now) {
    patchOrder(id, (x) => ({ ...x, status: 'cancelled', events: event(x, 'hold_expired', now) }))
    return { ok: false, reason: 'hold_expired' }
  }
  patchOrder(id, (x) => ({ ...x, customer: customer ?? x.customer, status: 'scheduled', paidAt: now, events: event(x, 'paid', now) }))
  return { ok: true }
}

export function announceEta(id, minutesFromNow, now = Date.now()) {
  patchOrder(id, (o) => ({ ...o, etaMs: now + minutesFromNow * MIN, events: event(o, `eta_${minutesFromNow}`, now) }))
}

export function shiftReady(id, deltaMin, now = Date.now()) {
  patchOrder(id, (o) => {
    const base = o.etaMs ?? o.readyMs
    return { ...o, etaMs: base + deltaMin * MIN, events: event(o, `shift_${deltaMin}`, now) }
  })
}

export function markArrived(id, now = Date.now()) {
  patchOrder(id, (o) => ({ ...o, arrivedAt: now, events: event(o, 'arrived', now) }))
}

const NEXT = { to_launch: 'preparing', scheduled: 'preparing', preparing: 'ready', ready: 'handed_over' }

export function advance(id, now = Date.now()) {
  patchOrder(id, (o) => {
    const status = NEXT[o.status]
    if (!status) return o
    const stamp = { preparing: 'startedAt', ready: 'readyAt', handed_over: 'handedAt' }[status]
    return { ...o, status, [stamp]: now, events: event(o, status, now) }
  })
}

// Annuler la dernière étape dans les secondes qui suivent (même règle que undo_advance en base).
export function undoAdvance(id, now = Date.now()) {
  let ok = false
  patchOrder(id, (o) => {
    const stampKey = { preparing: 'startedAt', ready: 'readyAt', handed_over: 'handedAt' }[o.status]
    if (!stampKey || !o[stampKey] || now - o[stampKey] > 15_000) return o
    ok = true
    const prev = o.status === 'preparing' ? (o.launchAt <= now ? 'to_launch' : 'scheduled') : o.status === 'ready' ? 'preparing' : 'ready'
    return { ...o, status: prev, [stampKey]: null, events: event(o, 'undo', now) }
  })
  return ok
}

export function cancelOrder(id, now = Date.now()) {
  patchOrder(id, (o) => ({ ...o, status: 'cancelled', events: event(o, 'cancelled', now) }))
}

export function setCashed(id, value) {
  patchOrder(id, (o) => ({ ...o, cashedInRegister: value }))
}

// Recalcul périodique (toutes les 30 s côté serveur ; ici déclenché par l'écran cuisine).
export function tick(restaurant, now = Date.now()) {
  const orders = restaurantOrders(restaurant.id)
  let changed = false
  const next = state.orders.map((o) => {
    if (o.restaurantId !== restaurant.id) return o
    if (o.status === 'held' && o.holdUntil < now) {
      changed = true
      return { ...o, status: 'cancelled', events: event(o, 'hold_expired', now) }
    }
    const r = recompute(o, restaurant, orders, now)
    if (r.launchAt !== o.launchAt || r.status !== o.status) {
      changed = true
      return r.status === 'to_launch' ? { ...r, events: event(r, 'to_launch', now) } : r
    }
    return o
  })
  if (changed) commit({ ...state, orders: next })
  return changed
}

export function resetDemo() {
  commit(seed())
}
