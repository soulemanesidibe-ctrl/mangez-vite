// Démo locale de l'administration : abonnements, codes et journal gardés dans le navigateur.
// Les restaurants autres que « Chez Démo » sont fictifs et ne servent qu'à remplir la liste.
import * as s from './store.js'
import { CUTS_ORDERING, DAY, normalizeCode, redeem } from './admin.js'

const KEY = 'mv-admin-demo-v2'
const listeners = new Set()

const FICTIONAL = [
  { id: 'f-zinc', slug: 'le-zinc-demo', name: 'Le Zinc (fictif)', address: 'Lyon 2e', status: 'active', plan: 'Essentiel', monthlyPriceCents: 4900, period: 12, orders30d: 214, ordersPrev30d: 190, lastOrder: 0, menuReady: 18 },
  { id: 'f-pho', slug: 'pho-13-demo', name: 'Phở 13 (fictif)', address: 'Paris 13e', status: 'trial', trial: -2, orders30d: 37, ordersPrev30d: 0, lastOrder: 1, menuReady: 22 },
  { id: 'f-bao', slug: 'bao-bar-demo', name: 'Bao Bar (fictif)', address: 'Lille', status: 'trial', trial: 4, orders30d: 0, ordersPrev30d: 0, lastOrder: null, menuReady: 9 },
  { id: 'f-cantine', slug: 'la-cantine-demo', name: 'La Cantine (fictif)', address: 'Nantes', status: 'past_due', plan: 'Essentiel', monthlyPriceCents: 4900, period: -3, pastDue: 16, orders30d: 122, ordersPrev30d: 130, lastOrder: 0, menuReady: 14 },
  { id: 'f-crepe', slug: 'creperie-demo', name: 'Crêperie du Port (fictif)', address: 'Brest', status: 'active', plan: 'Essentiel', monthlyPriceCents: 4900, period: 20, orders30d: 11, ordersPrev30d: 64, lastOrder: 9, menuReady: 12 },
  { id: 'f-grill', slug: 'grill-15-demo', name: 'Grill 15 (fictif)', address: 'Marseille 15e', status: 'suspended', plan: 'Essentiel', monthlyPriceCents: 4900, orders30d: 0, ordersPrev30d: 48, lastOrder: 35, menuReady: 10 },
]

function seed(now = Date.now()) {
  const subscriptions = {}
  for (const r of Object.values(s.getState().restaurants)) {
    subscriptions[r.id] = { status: 'trial', trialEndsAt: now + 30 * DAY, discountPct: 0 }
  }
  for (const f of FICTIONAL) {
    subscriptions[f.id] = {
      status: f.status,
      plan: f.plan ?? null,
      monthlyPriceCents: f.monthlyPriceCents ?? null,
      trialEndsAt: f.trial != null ? now + f.trial * DAY : null,
      currentPeriodEnd: f.period != null ? now + f.period * DAY : null,
      pastDueSince: f.pastDue != null ? now - f.pastDue * DAY : null,
      discountPct: 0,
    }
  }
  return {
    subscriptions,
    codes: [
      { id: 'c1', code: 'PILOTE-2027', kind: 'trial', trialDays: 60, maxRedemptions: 10, redeemedCount: 1, expiresAt: Date.UTC(2027, 5, 30), active: true, note: 'Restaurants pilotes', createdAt: now - 3 * DAY },
      { id: 'c2', code: 'SALON-SIRHA', kind: 'discount', discountPct: 30, discountMonths: 3, maxRedemptions: null, redeemedCount: 0, expiresAt: Date.UTC(2027, 1, 28), active: true, note: 'Salon', createdAt: now - DAY },
    ],
    redemptions: [{ codeId: 'c1', restaurantId: 'f-bao', at: now - 2 * DAY }],
    audit: [],
  }
}

function load() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw)
  } catch {
    /* données corrompues : on repart de la démo */
  }
  return seed()
}

let state = typeof localStorage !== 'undefined' ? load() : seed()

function commit(next) {
  state = next
  localStorage.setItem(KEY, JSON.stringify(state))
  listeners.forEach((l) => l())
}

function log(action, restaurantId, details) {
  return [{ id: crypto.randomUUID(), actor: 'démo locale', action, restaurantId, details, at: Date.now() }, ...state.audit]
}

export function subscribe(fn) {
  listeners.add(fn)
  const off = s.subscribe(fn)
  return () => {
    listeners.delete(fn)
    off()
  }
}

function realStats(r, now = Date.now()) {
  const paid = s.restaurantOrders(r.id).map((o) => o.paidAt).filter(Boolean)
  return {
    orders30d: paid.filter((t) => t > now - 30 * DAY).length,
    ordersPrev30d: paid.filter((t) => t <= now - 30 * DAY && t > now - 60 * DAY).length,
    lastOrderAt: paid.length ? Math.max(...paid) : null,
    menuReady: r.menu.filter((m) => m.available).length,
    staffCount: 1,
  }
}

function allRestaurants() {
  const real = Object.values(s.getState().restaurants).map((r) => ({
    id: r.id, slug: r.slug, name: r.name, address: r.address, orderingSuspended: !!r.orderingSuspended,
    ...realStats(r), demo: true,
  }))
  const now = Date.now()
  const fake = FICTIONAL.map((f) => ({
    id: f.id, slug: f.slug, name: f.name, address: f.address, fictional: true,
    orders30d: f.orders30d, ordersPrev30d: f.ordersPrev30d, menuReady: f.menuReady, staffCount: 2,
    lastOrderAt: f.lastOrder != null ? now - f.lastOrder * DAY - 3 * 3600e3 : null,
  }))
  return [...real, ...fake]
}

export function overview() {
  return allRestaurants()
    .map((r) => {
      const sub = state.subscriptions[r.id] ?? { status: 'trial', discountPct: 0 }
      const codes = state.redemptions
        .filter((x) => x.restaurantId === r.id)
        .map((x) => state.codes.find((c) => c.id === x.codeId)?.code)
        .filter(Boolean)
      return { ...r, ...sub, orderingSuspended: CUTS_ORDERING.has(sub.status), codes }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
}

export function setSubscription(restaurantId, patch) {
  const before = state.subscriptions[restaurantId]
  if (patch.status === 'cancelled' && !patch.cancelReason) throw new Error('Indiquez le motif de départ.')
  const next = {
    ...before,
    ...patch,
    cancelReason: patch.status === 'cancelled' ? patch.cancelReason : null,
    pastDueSince: patch.status === 'past_due' ? before?.pastDueSince ?? Date.now() : null,
  }
  commit({
    ...state,
    subscriptions: { ...state.subscriptions, [restaurantId]: next },
    audit: log('subscription.update', restaurantId, { from: before?.status, to: next.status, cancelReason: next.cancelReason }),
  })
  const real = Object.values(s.getState().restaurants).find((r) => r.id === restaurantId)
  if (real) s.saveRestaurant({ ...real, orderingSuspended: CUTS_ORDERING.has(next.status) })
}

export const codes = () => [...state.codes].sort((a, b) => b.createdAt - a.createdAt)

export function createCode(draft) {
  const code = normalizeCode(draft.code)
  if (state.codes.some((c) => c.code === code)) throw new Error('Ce code existe déjà.')
  const row = { ...draft, id: crypto.randomUUID(), code, redeemedCount: 0, active: true, createdAt: Date.now() }
  commit({ ...state, codes: [row, ...state.codes], audit: log('code.create', null, { code, kind: draft.kind }) })
}

export function setCodeActive(id, active) {
  const c = state.codes.find((x) => x.id === id)
  commit({
    ...state,
    codes: state.codes.map((x) => (x.id === id ? { ...x, active } : x)),
    audit: log(active ? 'code.enable' : 'code.disable', null, { code: c?.code }),
  })
}

export function subscriptionOf(restaurantId) {
  return overview().find((r) => r.id === restaurantId) ?? null
}

export function redeemCode(restaurantId, input) {
  const code = state.codes.find((c) => c.code === normalizeCode(input))
  const alreadyUsed = !!code && state.redemptions.some((x) => x.codeId === code.id && x.restaurantId === restaurantId)
  const res = redeem({ subscription: state.subscriptions[restaurantId], code, alreadyUsed })
  if (!res.ok) return res
  commit({
    ...state,
    subscriptions: { ...state.subscriptions, [restaurantId]: res.subscription },
    codes: state.codes.map((c) => (c.id === code.id ? { ...c, redeemedCount: c.redeemedCount + 1 } : c)),
    redemptions: [...state.redemptions, { codeId: code.id, restaurantId, at: Date.now() }],
    audit: log('code.redeem', restaurantId, { code: code.code }),
  })
  return { ok: true, kind: code.kind }
}

export const audit = () => state.audit

export function reset() {
  commit(seed())
}
