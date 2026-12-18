// Adaptateur « démo locale » : tout reste dans le navigateur (voir ../store.js).
import * as s from '../store.js'
import * as a from '../adminStore.js'

export const mode = 'local'

export async function loadRestaurant(slug) {
  const r = s.getRestaurant(slug)
  // En démo locale, seul le paiement simulé existe.
  return r ? { ...r, paymentsEnabled: false, allowTestPayments: true } : r
}
export async function cancelPayment() {}
export async function startPayment() {
  return { ok: false, reason: 'payments_disabled' }
}
export async function paymentAccount() {
  throw new Error('Paiement en ligne disponible uniquement avec la base Supabase.')
}
export async function loadPublicOrders(restaurant) {
  return s.restaurantOrders(restaurant.id)
}
export async function placeOrder({ restaurant, lines, readyMs, mode: m, customer }) {
  if (s.getRestaurant(restaurant.slug)?.orderingSuspended) return { ok: false, reason: 'suspended' }
  const res = s.createOrder({ restaurant, lines, readyMs, mode: m, customer })
  return res.ok ? { ok: true, ref: res.order.id, holdUntil: res.order.holdUntil } : { ok: false, reason: res.reason }
}
export async function payTest(ref, customer) {
  return s.confirmPayment(ref, customer)
}
export async function cancelHeld(ref) {
  const o = s.getOrder(ref)
  if (o?.status === 'held') s.cancelOrder(ref)
}
export async function loadOrder(ref) {
  const o = s.getOrder(ref)
  if (!o) return null
  return { ...o, restaurantName: s.getRestaurant(o.restaurantSlug)?.name }
}
export async function clientEta(ref, minutes) {
  s.announceEta(ref, minutes)
}
export async function clientShift(ref, minutes) {
  s.shiftReady(ref, minutes)
}
export async function clientArrived(ref) {
  s.markArrived(ref)
}

export async function loadOrders(restaurant) {
  return s.restaurantOrders(restaurant.id)
}
export async function advance(order) {
  s.advance(order.id)
}
export async function undoAdvance(order) {
  if (!s.undoAdvance(order.id)) throw new Error('undo_expired')
}
export async function setCashed(order, value) {
  s.setCashed(order.id, value)
}
export async function tick(restaurant) {
  s.tick(restaurant)
}
export async function saveRestaurantSettings(restaurant, patch) {
  s.saveRestaurant({ ...restaurant, ...patch })
}
export async function saveMenuItem(restaurant, item) {
  s.saveRestaurant({ ...restaurant, menu: restaurant.menu.map((m) => (m.id === item.id ? item : m)) })
}
export async function addMenuItem(restaurant) {
  const item = { id: crypto.randomUUID().slice(0, 8), name: 'Nouveau plat', category: 'Plats', priceCents: 1000, prepMin: 5, units: 1, allergens: [], meatOrigin: '', available: false }
  s.saveRestaurant({ ...restaurant, menu: [...restaurant.menu, item] })
  return item
}
export async function deleteMenuItem(restaurant, id) {
  s.saveRestaurant({ ...restaurant, menu: restaurant.menu.filter((m) => m.id !== id) })
}

export function watch(_restaurant, cb) {
  return s.subscribe(cb)
}

export async function getUser() {
  return { email: 'démo locale', role: 'manager' }
}
export async function signIn() {
  return { ok: true }
}
export async function signOut() {}
export function onAuth() {
  return () => {}
}
export async function resetDemo() {
  s.resetDemo()
  a.reset()
}

// Administration MANGEZ VITE ! (démo : tout visiteur est considéré comme membre de l'équipe).
export async function isPlatformAdmin() {
  return true
}
export async function adminOverview() {
  return a.overview()
}
export async function adminSetSubscription(restaurantId, patch) {
  a.setSubscription(restaurantId, patch)
}
export async function adminCodes() {
  return a.codes()
}
export async function adminCreateCode(draft) {
  a.createCode(draft)
}
export async function adminSetCodeActive(id, active) {
  a.setCodeActive(id, active)
}
export async function adminAudit() {
  const names = Object.fromEntries(a.overview().map((r) => [r.id, r.name]))
  return a.audit().map((e) => ({ ...e, restaurantName: names[e.restaurantId] }))
}
export function adminWatch(cb) {
  return a.subscribe(cb)
}
export async function loadSubscription(restaurant) {
  return a.subscriptionOf(restaurant.id)
}
export async function redeemCode(restaurant, code) {
  return a.redeemCode(restaurant.id, code)
}

// ── Fidélité, entreprises voisines, commandes groupées ──
export async function applyBenefits(ref, opts) {
  return s.applyBenefits(ref, opts)
}
export async function loyaltyCard(token) {
  return s.loyaltyCard(token)
}
export async function loyaltyJoin(ref, data) {
  return s.loyaltyJoin(ref, data)
}
export async function loyaltyUpdate(token, data) {
  return s.loyaltyUpdate(token, data)
}
export async function loyaltyForget(token) {
  s.loyaltyForget(token)
}
export async function loadCards(restaurant) {
  return s.restaurantCards(restaurant.id)
}
export async function loadCompanies(restaurant) {
  return s.restaurantCompanies(restaurant.id)
}
export async function saveCompany(restaurant, company) {
  const res = s.saveCompany(restaurant.id, company)
  if (!res.ok) throw new Error(res.reason === 'duplicate_code' ? 'Ce code est déjà utilisé.' : 'Code invalide : 3 à 20 lettres, chiffres ou tirets.')
}
export async function deleteCompany(_restaurant, id) {
  s.deleteCompany(id)
}
export async function loadGroups(restaurant) {
  return s.restaurantGroups(restaurant.id)
}
export async function groupCreate(restaurant, firstName, payMode) {
  return s.groupCreate(restaurant.slug, firstName, payMode)
}
export async function groupJoin(groupToken, firstName) {
  return s.groupJoin(groupToken, firstName)
}
export async function groupSetLines(memberToken, lines, cardToken) {
  return s.groupSetLines(memberToken, lines, cardToken)
}
export async function groupLeave(memberToken) {
  s.groupLeave(memberToken)
}
export async function groupView(groupToken, memberToken) {
  return s.groupView(groupToken, memberToken)
}
export async function groupLock(memberToken, opts) {
  return s.groupLock(memberToken, opts)
}
export async function groupUnlock(memberToken) {
  return s.groupUnlock(memberToken)
}
export async function groupCoverRest(memberToken) {
  return s.groupCoverRest(memberToken)
}
export async function groupPayTest(groupToken, memberId) {
  return s.groupPayShare(groupToken, memberId)
}
export async function startGroupPayment() {
  return { ok: false, reason: 'payments_disabled' }
}
