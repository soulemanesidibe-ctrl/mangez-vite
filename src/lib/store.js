// Mode démo local : les données vivent dans le navigateur (localStorage) et les onglets
// se synchronisent entre eux. Le même contrat sera implémenté sur Supabase.
import { DEFAULT_SETTINGS, MIN, counterProposal, evaluate, orderUnits, prepMinutes, recompute } from './engine.js'
import { demoCards, demoCompanies, demoRestaurant } from './demoData.js'
import { CONSENT_TEXTS, GROUP_HOLD_MIN, creditCard, groupShares, loyaltySettings, normalizeCode, priceOrder } from './loyalty.js'

const KEY = 'mv-demo-v1'
const EMPTY = { cards: [], consents: [], companies: [], groups: [], members: [] }
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('mv-demo') : null
const listeners = new Set()

function load() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...EMPTY, ...JSON.parse(raw) }
  } catch {
    /* données corrompues : on repart de la démo */
  }
  return seed()
}

function seed() {
  const r = demoRestaurant()
  return { ...EMPTY, restaurants: { [r.slug]: r }, orders: [], cards: demoCards(r.id), companies: demoCompanies(r.id) }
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
  onPaid(getOrder(id), now)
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
  onCancelled(getOrder(id))
}

export function setCashed(id, value) {
  patchOrder(id, (o) => ({ ...o, cashedInRegister: value }))
}

// Recalcul périodique (toutes les 30 s côté serveur ; ici déclenché par l'écran cuisine).
export function tick(restaurant, now = Date.now()) {
  const orders = restaurantOrders(restaurant.id)
  const expired = []
  let changed = false
  const next = state.orders.map((o) => {
    if (o.restaurantId !== restaurant.id) return o
    if (o.status === 'held' && o.holdUntil < now) {
      changed = true
      expired.push(o.id)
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
  expired.forEach((id) => onCancelled(getOrder(id)))
  return changed
}

export function resetDemo() {
  commit(seed())
}

// ── Fidélité, entreprises voisines, commandes groupées (miroir des fonctions SQL) ────────

const restaurantById = (id) => Object.values(state.restaurants).find((r) => r.id === id)
const patch = (key, id, fn) => commit({ ...state, [key]: state[key].map((x) => (x.id === id ? fn(x) : x)) })
const withMenu = (lines, menu) =>
  lines.map((l) => {
    const m = menu.find((x) => x.id === l.itemId)
    return { ...l, name: m?.name ?? l.name, priceCents: m?.priceCents ?? l.priceCents, category: m?.category, allergens: m?.allergens ?? [] }
  })

function credit(cardId, rewardUsed, now) {
  const card = state.cards.find((c) => c.id === cardId)
  if (!card) return
  const settings = loyaltySettings(restaurantById(card.restaurantId))
  patch('cards', cardId, (c) => creditCard(c, { rewardUsed }, settings, now))
}

function onPaid(order, now) {
  if (order.cardId) credit(order.cardId, order.rewardApplied, now)
  if (order.groupId) {
    const cards = new Set(state.members.filter((m) => m.groupId === order.groupId && m.cardId).map((m) => m.cardId))
    cards.forEach((id) => credit(id, false, now))
    patch('groups', order.groupId, (g) => ({ ...g, status: 'paid' }))
  }
}

function onCancelled(order) {
  if (!order?.groupId || order.paidAt) return
  commit({
    ...state,
    members: state.members.map((m) => (m.groupId === order.groupId && m.paidAt ? { ...m, refundDue: true } : m)),
    groups: state.groups.map((g) => (g.id === order.groupId ? { ...g, status: 'cancelled' } : g)),
  })
}

export function applyBenefits(orderId, { cardToken, companyCode, useReward }, now = Date.now()) {
  const o = getOrder(orderId)
  if (!o || o.status !== 'held' || o.holdUntil < now) return { ok: false, reason: 'not_held' }
  if (o.groupId) return { ok: false, reason: 'locked' }
  const r = restaurantById(o.restaurantId)
  const code = normalizeCode(companyCode)
  const company = code ? state.companies.find((c) => c.restaurantId === r.id && c.active && c.code === code) : null
  if (code && !company) return { ok: false, reason: 'unknown_code' }
  const card = cardToken ? state.cards.find((c) => c.token === cardToken && c.restaurantId === r.id) : null
  const settings = loyaltySettings(r)
  const p = priceOrder({ lines: withMenu(o.lines, r.menu), companyPct: company?.discountPct ?? 0, card, useReward: useReward && settings.enabled, settings, nowMs: now })
  patchOrder(orderId, (x) => ({ ...x, subtotalCents: p.subtotal, discountCents: p.discount, totalCents: p.total, cardId: card?.id ?? null, companyId: company?.id ?? null, rewardApplied: p.rewardApplied }))
  return { ok: true, subtotal: p.subtotal, companyDiscount: p.companyDiscount, rewardDiscount: p.rewardDiscount, total: p.total, companyName: company?.name ?? null, reason: useReward && !p.rewardApplied ? p.reason : null }
}

function cardView(c) {
  const r = restaurantById(c.restaurantId)
  return { ...c, restaurantSlug: r?.slug, restaurantName: r?.name, loyalty: loyaltySettings(r) }
}

export function loyaltyCard(token) {
  const c = state.cards.find((x) => x.token === token)
  return c ? cardView(c) : null
}

export function loyaltyJoin(orderId, { firstName, email, reminder, loyaltyWording, reminderWording }, now = Date.now()) {
  const o = getOrder(orderId)
  if (!o?.paidAt) return { ok: false, reason: 'not_paid' }
  if (o.cardId) return { ok: false, reason: 'already' }
  if (reminder && !email) return { ok: false, reason: 'email_required' }
  const card = {
    id: crypto.randomUUID(),
    token: crypto.randomUUID(),
    restaurantId: o.restaurantId,
    firstName: firstName.trim().slice(0, 60),
    email: email?.trim().toLowerCase() || null,
    reminderOptIn: Boolean(reminder),
    stamps: 0,
    visits: 0,
    rewardsUsed: 0,
    createdAt: now,
  }
  const consents = [{ cardId: card.id, purpose: 'loyalty', granted: true, wording: loyaltyWording, at: now }]
  if (reminder) consents.push({ cardId: card.id, purpose: 'reminder_email', granted: true, wording: reminderWording, at: now })
  commit({ ...state, cards: [...state.cards, card], consents: [...state.consents, ...consents], orders: state.orders.map((x) => (x.id === orderId ? { ...x, cardId: card.id } : x)) })
  credit(card.id, false, now)
  return { ok: true, token: card.token }
}

export function loyaltyUpdate(token, { email, reminder, wording }, now = Date.now()) {
  const c = state.cards.find((x) => x.token === token)
  if (!c) return { ok: false, reason: 'not_found' }
  if (reminder && !email) return { ok: false, reason: 'email_required' }
  const log = Boolean(reminder) !== c.reminderOptIn ? [{ cardId: c.id, purpose: 'reminder_email', granted: Boolean(reminder), wording: wording || 'Désinscription', at: now }] : []
  commit({ ...state, consents: [...state.consents, ...log], cards: state.cards.map((x) => (x.id === c.id ? { ...x, email: email?.trim().toLowerCase() || null, reminderOptIn: Boolean(reminder) } : x)) })
  return { ok: true }
}

export function loyaltyForget(token) {
  const c = state.cards.find((x) => x.token === token)
  if (!c) return
  commit({
    ...state,
    cards: state.cards.filter((x) => x.id !== c.id),
    consents: state.consents.filter((x) => x.cardId !== c.id),
    orders: state.orders.map((o) => (o.cardId === c.id ? { ...o, cardId: null } : o)),
    members: state.members.map((m) => (m.cardId === c.id ? { ...m, cardId: null } : m)),
  })
}

export const restaurantCards = (restaurantId) => state.cards.filter((c) => c.restaurantId === restaurantId)
export const restaurantCompanies = (restaurantId) => state.companies.filter((c) => c.restaurantId === restaurantId)

export function saveCompany(restaurantId, company) {
  const code = normalizeCode(company.code)
  if (!/^[A-Z0-9-]{3,20}$/.test(code)) return { ok: false, reason: 'invalid_code' }
  if (state.companies.some((c) => c.restaurantId === restaurantId && c.code === code && c.id !== company.id)) return { ok: false, reason: 'duplicate_code' }
  const row = { ...company, code, restaurantId, discountPct: Math.min(50, Math.max(0, Number(company.discountPct) || 0)) }
  const exists = state.companies.some((c) => c.id === company.id)
  commit({ ...state, companies: exists ? state.companies.map((c) => (c.id === company.id ? row : c)) : [...state.companies, { ...row, id: crypto.randomUUID(), createdAt: Date.now() }] })
  return { ok: true }
}

export function deleteCompany(id) {
  commit({ ...state, companies: state.companies.filter((c) => c.id !== id) })
}

export function groupCreate(slug, firstName, payMode, now = Date.now()) {
  const r = getRestaurant(slug)
  if (!r) return { ok: false, reason: 'not_found' }
  const g = { id: crypto.randomUUID(), token: crypto.randomUUID(), restaurantId: r.id, payMode, status: 'open', orderId: null, companyId: null, createdAt: now }
  const m = { id: crypto.randomUUID(), memberToken: crypto.randomUUID(), groupId: g.id, firstName: firstName.trim().slice(0, 60), isOrganizer: true, lines: [], cardId: null, shareCents: 0, paidAt: null, refundDue: false, createdAt: now }
  commit({ ...state, groups: [...state.groups, g], members: [...state.members, m] })
  return { ok: true, groupToken: g.token, memberToken: m.memberToken }
}

export function groupJoin(groupToken, firstName, now = Date.now()) {
  const g = state.groups.find((x) => x.token === groupToken)
  if (!g) return { ok: false, reason: 'not_found' }
  if (g.status !== 'open') return { ok: false, reason: 'closed' }
  if (state.members.filter((m) => m.groupId === g.id).length >= 30) return { ok: false, reason: 'too_many' }
  const m = { id: crypto.randomUUID(), memberToken: crypto.randomUUID(), groupId: g.id, firstName: firstName.trim().slice(0, 60), isOrganizer: false, lines: [], cardId: null, shareCents: 0, paidAt: null, refundDue: false, createdAt: now }
  commit({ ...state, members: [...state.members, m] })
  return { ok: true, memberToken: m.memberToken }
}

export function groupSetLines(memberToken, lines, cardToken) {
  const m = state.members.find((x) => x.memberToken === memberToken)
  if (!m) return { ok: false, reason: 'not_found' }
  const g = state.groups.find((x) => x.id === m.groupId)
  if (g.status !== 'open') return { ok: false, reason: 'closed' }
  const r = restaurantById(g.restaurantId)
  const clean = lines.filter((l) => l.qty >= 1 && l.qty <= 20 && r.menu.some((x) => x.id === l.itemId && x.available)).map((l) => ({ itemId: l.itemId, qty: l.qty }))
  const card = cardToken ? state.cards.find((c) => c.token === cardToken && c.restaurantId === r.id) : null
  patch('members', m.id, (x) => ({ ...x, lines: clean, cardId: card?.id ?? null }))
  return { ok: true }
}

export function groupLeave(memberToken) {
  const m = state.members.find((x) => x.memberToken === memberToken)
  const g = m && state.groups.find((x) => x.id === m.groupId)
  if (!m || m.isOrganizer || g.status !== 'open') return
  commit({ ...state, members: state.members.filter((x) => x.id !== m.id) })
}

export function groupView(groupToken, memberToken) {
  const g = state.groups.find((x) => x.token === groupToken)
  if (!g) return null
  const members = state.members.filter((m) => m.groupId === g.id)
  if (!members.some((m) => m.memberToken === memberToken)) return null
  const r = restaurantById(g.restaurantId)
  const o = g.orderId ? getOrder(g.orderId) : null
  const company = g.companyId ? state.companies.find((c) => c.id === g.companyId) : null
  return {
    token: g.token,
    status: g.status,
    payMode: g.payMode,
    restaurantSlug: r.slug,
    restaurantName: r.name,
    orderToken: o?.id ?? null,
    orderStatus: o?.status ?? null,
    readyMs: o?.readyMs ?? null,
    mode: o?.mode ?? null,
    holdUntil: o?.holdUntil ?? null,
    subtotal: o?.subtotalCents ?? null,
    discount: o?.discountCents ?? null,
    total: o?.totalCents ?? null,
    company: company ? { name: company.name, pct: company.discountPct } : null,
    members: [...members]
      .sort((a, b) => b.isOrganizer - a.isOrganizer || a.createdAt - b.createdAt)
      .map((m) => ({ id: m.id, firstName: m.firstName, isOrganizer: m.isOrganizer, isMe: m.memberToken === memberToken, shareCents: m.shareCents, paid: Boolean(m.paidAt), refundDue: m.refundDue, hasCard: Boolean(m.cardId), lines: withMenu(m.lines, r.menu) })),
  }
}

export function groupLock(memberToken, { readyMs, mode, companyCode }, now = Date.now()) {
  const m = state.members.find((x) => x.memberToken === memberToken)
  if (!m?.isOrganizer) return { ok: false, reason: 'forbidden' }
  const g = state.groups.find((x) => x.id === m.groupId)
  if (g.status !== 'open') return { ok: false, reason: 'closed' }
  const r = restaurantById(g.restaurantId)
  const code = normalizeCode(companyCode)
  const company = code ? state.companies.find((c) => c.restaurantId === r.id && c.active && c.code === code) : null
  if (code && !company) return { ok: false, reason: 'unknown_code' }
  const members = state.members.filter((x) => x.groupId === g.id).sort((a, b) => a.createdAt - b.createdAt)
  const lines = members.flatMap((x) => withMenu(x.lines, r.menu).map((l) => ({ ...l, forName: x.firstName })))
  if (!lines.length) return { ok: false, reason: 'empty' }
  const res = createOrder({ restaurant: r, lines, readyMs, mode, customer: { firstName: m.firstName, phone: '' }, now })
  if (!res.ok) return { ok: false, reason: res.reason }
  const p = priceOrder({ lines, companyPct: company?.discountPct ?? 0, settings: loyaltySettings(r), nowMs: now })
  const shares = groupShares({ members: members.map((x) => ({ ...x, lines: withMenu(x.lines, r.menu) })), total: p.total, payMode: g.payMode })
  const holdMin = r.settings?.groupHoldMin ?? GROUP_HOLD_MIN
  commit({
    ...state,
    orders: state.orders.map((o) => (o.id === res.order.id ? { ...o, subtotalCents: p.subtotal, discountCents: p.discount, totalCents: p.total, companyId: company?.id ?? null, groupId: g.id, holdUntil: now + holdMin * MIN } : o)),
    members: state.members.map((x) => {
      const i = members.findIndex((y) => y.id === x.id)
      return i >= 0 ? { ...x, shareCents: shares[i] } : x
    }),
    groups: state.groups.map((x) => (x.id === g.id ? { ...x, status: 'locked', orderId: res.order.id, companyId: company?.id ?? null } : x)),
  })
  return { ok: true, orderToken: res.order.id }
}

export function groupUnlock(memberToken) {
  const m = state.members.find((x) => x.memberToken === memberToken)
  if (!m?.isOrganizer) return { ok: false, reason: 'forbidden' }
  const g = state.groups.find((x) => x.id === m.groupId)
  if (g.status !== 'locked') return { ok: false, reason: 'not_locked' }
  if (state.members.some((x) => x.groupId === g.id && x.paidAt)) return { ok: false, reason: 'payment_started' }
  commit({
    ...state,
    orders: state.orders.map((o) => (o.id === g.orderId && o.status === 'held' ? { ...o, status: 'cancelled' } : o)),
    members: state.members.map((x) => (x.groupId === g.id ? { ...x, shareCents: 0 } : x)),
    groups: state.groups.map((x) => (x.id === g.id ? { ...x, status: 'open', orderId: null } : x)),
  })
  return { ok: true }
}

export function groupCoverRest(memberToken) {
  const m = state.members.find((x) => x.memberToken === memberToken)
  if (!m?.isOrganizer) return { ok: false, reason: 'forbidden' }
  if (m.paidAt) return { ok: false, reason: 'own_share_started' }
  const others = state.members.filter((x) => x.groupId === m.groupId && x.id !== m.id && !x.paidAt)
  const sum = others.reduce((s, x) => s + x.shareCents, 0)
  const ids = new Set(others.map((x) => x.id))
  commit({ ...state, members: state.members.map((x) => (ids.has(x.id) ? { ...x, shareCents: 0 } : x.id === m.id ? { ...x, shareCents: x.shareCents + sum } : x)) })
  return { ok: true, covered: sum }
}

export function groupPayShare(groupToken, memberId, now = Date.now()) {
  const g = state.groups.find((x) => x.token === groupToken)
  const m = g && state.members.find((x) => x.id === memberId && x.groupId === g.id)
  if (!m || g.status !== 'locked' || !m.shareCents) return { ok: false, reason: 'invalid' }
  const o = getOrder(g.orderId)
  if (o.status !== 'held') return { ok: false, reason: 'hold_expired' }
  patch('members', m.id, (x) => ({ ...x, paidAt: now }))
  const unpaid = state.members.some((x) => x.groupId === g.id && x.shareCents > 0 && !x.paidAt)
  if (!unpaid) {
    patchOrder(o.id, (x) => ({ ...x, status: 'scheduled', paidAt: now, holdUntil: null, events: event(x, 'paid', now) }))
    onPaid(getOrder(o.id), now)
  } else {
    patchOrder(o.id, (x) => ({ ...x, holdUntil: Math.max(x.holdUntil, now + 10 * MIN) }))
  }
  return { ok: true }
}

export const restaurantGroups = (restaurantId) =>
  state.groups.filter((g) => g.restaurantId === restaurantId).map((g) => ({ ...g, members: state.members.filter((m) => m.groupId === g.id) }))

export { CONSENT_TEXTS }
