// Adaptateur Supabase. Le client public passe uniquement par des fonctions SQL
// (place_order, pay_test, order_by_token…) ; l'équipe lit ses commandes via RLS et temps réel.
import { createClient } from '@supabase/supabase-js'

export const mode = 'supabase'

const url = import.meta.env.VITE_SUPABASE_URL
const sb = url ? createClient(url, import.meta.env.VITE_SUPABASE_ANON_KEY) : null
const ms = (iso) => (iso ? Date.parse(iso) : null)
const iso = (t) => new Date(t).toISOString()

function check({ data, error }) {
  if (error) throw new Error(error.message)
  return data
}

function toMenuItem(m) {
  return {
    id: m.id,
    name: m.name,
    category: m.category,
    priceCents: m.price_cents,
    prepMin: m.prep_min,
    units: m.units,
    allergens: m.allergens ?? [],
    allergensChecked: m.allergens_checked,
    meatOrigin: m.meat_origin ?? '',
    available: m.available,
  }
}

export async function loadRestaurant(slug) {
  const r = check(await sb.from('restaurants').select('*').eq('slug', slug).maybeSingle())
  if (!r) return null
  const menu = check(await sb.from('menu_items').select('*').eq('restaurant_id', r.id).order('category').order('name'))
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    address: r.address,
    settings: r.settings,
    openingHours: r.opening_hours,
    capacityRules: [],
    closedSlots: (r.closed_slots ?? []).map(ms),
    cashRegister: r.cash_register,
    orderingSuspended: !!r.ordering_suspended,
    paymentsEnabled: Boolean(r.psp_account_id && r.psp_charges_enabled),
    pspAccountId: r.psp_account_id,
    allowTestPayments: r.allow_test_payments,
    mealVouchersEnabled: Boolean(r.meal_vouchers_enabled && r.siret),
    mealVouchersOptIn: r.meal_vouchers_enabled,
    siret: r.siret ?? '',
    menu: menu.map(toMenuItem),
  }
}

// Le client ne voit que la charge agrégée par créneau, jamais les commandes.
export async function loadPublicOrders(restaurant) {
  const data = check(await sb.rpc('public_load', { p_slug: restaurant.slug }))
  const loads = data.loads.map((l) => ({ id: `slot-${l.slot}`, status: 'scheduled', launchAt: l.slot, units: Number(l.units) }))
  const preparing = Array.from({ length: data.preparing }, (_, i) => ({ id: `prep-${i}`, status: 'preparing', launchAt: 0, units: 0 }))
  return [...loads, ...preparing]
}

export async function placeOrder({ restaurant, lines, readyMs, mode: m, customer }) {
  const call = await sb.rpc('place_order', {
    p_slug: restaurant.slug,
    p_lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty })),
    p_ready: iso(readyMs),
    p_mode: m,
    p_first_name: customer.firstName,
    p_phone: customer.phone,
  })
  // Restaurant suspendu par MANGEZ VITE ! : refus posé par un déclencheur en base.
  if (call.error?.message?.includes('restaurant_suspended')) return { ok: false, reason: 'suspended' }
  const res = check(call)
  return res.ok ? { ok: true, ref: res.token, holdUntil: res.holdUntil } : { ok: false, reason: res.reason }
}

export async function payTest(ref, customer) {
  return check(await sb.rpc('pay_test', { p_token: ref, p_first_name: customer.firstName, p_phone: customer.phone }))
}
// Paiement réel : la fonction serveur crée le paiement Stripe sur le compte du restaurant.
// mealCents : part réglée avec une carte titre-restaurant (0 = tout en carte bancaire).
export async function startPayment(ref, customer, mealCents = 0) {
  const { data, error } = await sb.functions.invoke('create-payment', {
    body: { token: ref, firstName: customer.firstName, phone: customer.phone, mealCents },
  })
  if (error && !data) {
    const body = await error.context?.json?.().catch(() => null)
    return body ?? { ok: false, reason: 'network' }
  }
  return data
}
// Espace gérant : compte Stripe du restaurant (ouverture, vérification, état).
export async function paymentAccount(restaurant, action) {
  const { data, error } = await sb.functions.invoke('stripe-connect', {
    body: { action, slug: restaurant.slug, origin: window.location.origin },
  })
  if (error) {
    const body = await error.context?.json?.().catch(() => null)
    throw new Error(body?.message || body?.error || error.message)
  }
  return data
}
// Libère les fonds déjà réservés (titre-restaurant) quand le client revient en arrière.
export async function cancelPayment(ref) {
  await sb.functions.invoke('create-payment', { body: { token: ref, action: 'cancel' } }).catch(() => {})
}
export async function cancelHeld(ref) {
  await cancelPayment(ref)
  check(await sb.rpc('cancel_held', { p_token: ref }))
}
export async function loadOrder(ref) {
  const o = check(await sb.rpc('order_by_token', { p_token: ref }))
  return o ? { ...o, lines: o.lines ?? [] } : null
}
export async function clientEta(ref, minutes) {
  check(await sb.rpc('client_eta', { p_token: ref, p_minutes: minutes, p_shift: null }))
}
export async function clientShift(ref, minutes) {
  check(await sb.rpc('client_eta', { p_token: ref, p_minutes: null, p_shift: minutes }))
}
export async function clientArrived(ref) {
  check(await sb.rpc('client_arrived', { p_token: ref }))
}

export async function loadOrders(restaurant) {
  const since = new Date(Date.now() - 24 * 3600e3).toISOString()
  const rows = check(
    await sb.from('orders').select('*, order_items(*), order_payments(kind, amount_cents, status, capture_manual)').eq('restaurant_id', restaurant.id).gte('created_at', since).order('launch_at'),
  )
  return rows.map((o) => ({
    id: o.id,
    restaurantId: o.restaurant_id,
    status: o.status,
    mode: o.mode,
    customer: { firstName: o.customer_first_name, phone: o.customer_phone ?? '' },
    readyMs: ms(o.ready_at),
    etaMs: ms(o.eta_at),
    launchAt: ms(o.launch_at),
    holdUntil: ms(o.hold_until),
    units: o.units,
    prepMin: o.prep_min,
    totalCents: o.total_cents,
    cashedInRegister: o.cashed_in_register,
    arrivedAt: ms(o.arrived_at),
    paidAt: ms(o.paid_at),
    subtotalCents: o.subtotal_cents ?? o.total_cents,
    discountCents: o.discount_cents ?? 0,
    cardId: o.card_id,
    companyId: o.company_id,
    rewardApplied: o.reward_applied,
    groupId: o.group_id,
    payments: (o.order_payments ?? []).filter((p) => p.status === 'authorized' || p.status === 'succeeded')
      .map((p) => ({ kind: p.kind, amountCents: p.amount_cents, captured: p.status === 'succeeded' })),
    needsCapture: (o.order_payments ?? []).some((p) => p.status === 'authorized' && p.capture_manual),
    lines: o.order_items.map((i) => ({ itemId: i.menu_item_id, name: i.name, qty: i.qty, priceCents: i.unit_price_cents, allergens: i.allergens, forName: i.for_name })),
  }))
}

const NEXT = { to_launch: 'preparing', scheduled: 'preparing', preparing: 'ready', ready: 'handed_over' }
export async function advance(order) {
  const to = NEXT[order.status]
  check(await sb.rpc('advance_order', { p_order: order.id, p_to: to }))
  // Titre-restaurant : les fonds réservés sont encaissés dès le lancement (fin de l'annulation gratuite).
  if (order.needsCapture && (to === 'preparing' || to === 'handed_over')) {
    await sb.functions.invoke('capture-payments', { body: { orderId: order.id } }).catch(() => {})
  }
}
export async function undoAdvance(order) {
  check(await sb.rpc('undo_advance', { p_order: order.id }))
}
export async function setCashed(order, value) {
  check(await sb.rpc('set_cashed', { p_order: order.id, p_value: value }))
}
export async function tick(restaurant) {
  check(await sb.rpc('tick_orders', { p_restaurant: restaurant.id }))
}

export async function saveRestaurantSettings(restaurant, patch) {
  const row = {}
  if (patch.settings) row.settings = patch.settings
  if (patch.closedSlots) row.closed_slots = patch.closedSlots.map(iso)
  if (patch.cashRegister) row.cash_register = patch.cashRegister
  if (patch.siret !== undefined) row.siret = patch.siret || null
  if (patch.mealVouchersOptIn !== undefined) row.meal_vouchers_enabled = patch.mealVouchersOptIn
  check(await sb.from('restaurants').update(row).eq('id', restaurant.id))
}

export async function saveMenuItem(restaurant, item) {
  check(
    await sb
      .from('menu_items')
      .update({
        name: item.name,
        category: item.category,
        price_cents: item.priceCents,
        prep_min: item.prepMin,
        units: item.units,
        allergens: item.allergens,
        // Le gérant a vu et enregistré la liste des allergènes de ce plat.
        allergens_checked: true,
        meat_origin: item.meatOrigin || null,
        available: item.available,
      })
      .eq('id', item.id)
      .eq('restaurant_id', restaurant.id),
  )
}
export async function addMenuItem(restaurant) {
  const row = check(
    await sb.from('menu_items').insert({ restaurant_id: restaurant.id, name: 'Nouveau plat', price_cents: 1000, prep_min: 5, units: 1 }).select().single(),
  )
  return toMenuItem(row)
}
export async function deleteMenuItem(restaurant, id) {
  check(await sb.from('menu_items').delete().eq('id', id).eq('restaurant_id', restaurant.id))
}

// Équipe : temps réel sur les commandes du restaurant (filtré, et RLS côté serveur).
export function watch(restaurant, cb) {
  if (!restaurant) return () => {}
  const ch = sb
    .channel(`orders-${restaurant.id}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `restaurant_id=eq.${restaurant.id}` }, cb)
    .subscribe()
  return () => sb.removeChannel(ch)
}

export async function getUser() {
  const { data } = await sb.auth.getUser()
  return data.user ? { email: data.user.email } : null
}
export async function signIn(email, password) {
  const { error } = await sb.auth.signInWithPassword({ email, password })
  return error ? { ok: false, error: error.message } : { ok: true }
}
export async function signOut() {
  await sb.auth.signOut()
}
export function onAuth(cb) {
  const { data } = sb.auth.onAuthStateChange(() => cb())
  return () => data.subscription.unsubscribe()
}
export async function resetDemo() {}

// Administration MANGEZ VITE ! — réservée aux comptes de platform_admins (vérifié en base).
const at = (v) => (v ? Date.parse(v) : null)
const toIso = (v) => (v ? new Date(v).toISOString() : null)

export async function isPlatformAdmin() {
  const { data, error } = await sb.rpc('is_platform_admin')
  return !error && data === true
}
export async function adminOverview() {
  return check(await sb.rpc('admin_overview'))
}
export async function adminSetSubscription(restaurantId, p) {
  check(
    await sb.rpc('admin_set_subscription', {
      p_restaurant: restaurantId,
      p_status: p.status,
      p_trial_ends_at: toIso(p.trialEndsAt),
      p_current_period_end: toIso(p.currentPeriodEnd),
      p_plan: p.plan ?? null,
      p_monthly_price_cents: p.monthlyPriceCents ?? null,
      p_note: p.note ?? null,
      p_cancel_reason: p.status === 'cancelled' ? p.cancelReason ?? null : null,
    }),
  )
}
export async function adminCodes() {
  const rows = check(await sb.from('promo_codes').select('*').order('created_at', { ascending: false }))
  return rows.map((c) => ({
    id: c.id,
    code: c.code,
    kind: c.kind,
    trialDays: c.trial_days,
    discountPct: c.discount_pct,
    discountMonths: c.discount_months,
    maxRedemptions: c.max_redemptions,
    redeemedCount: c.redeemed_count,
    expiresAt: at(c.expires_at),
    active: c.active,
    note: c.note,
    createdAt: at(c.created_at),
  }))
}
export async function adminCreateCode(d) {
  check(
    await sb.rpc('admin_create_code', {
      p_code: d.code,
      p_kind: d.kind,
      p_trial_days: d.trialDays ?? null,
      p_discount_pct: d.discountPct ?? null,
      p_discount_months: d.discountMonths ?? null,
      p_max_redemptions: d.maxRedemptions ?? null,
      p_expires_at: toIso(d.expiresAt),
      p_note: d.note ?? null,
    }),
  )
}
export async function adminSetCodeActive(id, active) {
  check(await sb.rpc('admin_set_code_active', { p_code: id, p_active: active }))
}
export async function adminAudit() {
  const rows = check(await sb.from('admin_audit').select('*, restaurants(name)').order('at', { ascending: false }).limit(200))
  return rows.map((e) => ({ id: e.id, actor: e.actor, action: e.action, restaurantId: e.restaurant_id, restaurantName: e.restaurants?.name, details: e.details, at: at(e.at) }))
}
export function adminWatch() {
  return () => {}
}
export async function loadSubscription(restaurant) {
  const s = check(await sb.from('subscriptions').select('*').eq('restaurant_id', restaurant.id).maybeSingle())
  if (!s) return null
  return {
    status: s.status,
    plan: s.plan,
    monthlyPriceCents: s.monthly_price_cents,
    trialEndsAt: at(s.trial_ends_at),
    currentPeriodEnd: at(s.current_period_end),
    discountPct: s.discount_pct,
    discountUntil: at(s.discount_until),
  }
}
export async function redeemCode(restaurant, code) {
  return check(await sb.rpc('redeem_promo_code', { p_restaurant: restaurant.id, p_code: code }))
}

// ── Fidélité, entreprises voisines, commandes groupées ──
// Le client agit uniquement par jetons secrets (carte, groupe, membre), via des fonctions SQL.
const rpc = async (fn, args) => check(await sb.rpc(fn, args))

export async function applyBenefits(ref, { cardToken, companyCode, useReward }) {
  return rpc('apply_benefits', { p_token: ref, p_card_token: cardToken ?? null, p_company_code: companyCode ?? '', p_use_reward: Boolean(useReward) })
}
export async function loyaltyCard(token) {
  return rpc('loyalty_card', { p_token: token })
}
export async function loyaltyJoin(ref, { firstName, email, reminder, loyaltyWording, reminderWording }) {
  return rpc('loyalty_join', {
    p_order_token: ref, p_first_name: firstName, p_email: email ?? '', p_reminder: Boolean(reminder),
    p_loyalty_wording: loyaltyWording, p_reminder_wording: reminderWording ?? '',
  })
}
export async function loyaltyUpdate(token, { email, reminder, wording }) {
  return rpc('loyalty_update', { p_token: token, p_email: email ?? '', p_reminder: Boolean(reminder), p_wording: wording ?? '' })
}
export async function loyaltyForget(token) {
  await rpc('loyalty_forget', { p_token: token })
}

export async function loadCards(restaurant) {
  const rows = check(await sb.from('loyalty_cards').select('*').eq('restaurant_id', restaurant.id).order('last_visit_at', { ascending: false }))
  return rows.map((c) => ({
    id: c.id, firstName: c.first_name, email: c.email, reminderOptIn: c.reminder_opt_in, stamps: c.stamps,
    stampsExpireAt: ms(c.stamps_expire_at), visits: c.visits, rewardsUsed: c.rewards_used,
    lastVisitAt: ms(c.last_visit_at), createdAt: ms(c.created_at),
  }))
}
export async function loadCompanies(restaurant) {
  const rows = check(await sb.from('partner_companies').select('*').eq('restaurant_id', restaurant.id).order('created_at'))
  return rows.map((c) => ({ id: c.id, name: c.name, code: c.code, discountPct: c.discount_pct, active: c.active, createdAt: ms(c.created_at) }))
}
export async function saveCompany(restaurant, c) {
  const row = { restaurant_id: restaurant.id, name: c.name.trim(), code: c.code.trim().toUpperCase().replace(/\s+/g, ''), discount_pct: Number(c.discountPct) || 0, active: c.active }
  const { error } = c.id ? await sb.from('partner_companies').update(row).eq('id', c.id) : await sb.from('partner_companies').insert(row)
  if (error) throw new Error(error.code === '23505' ? 'Ce code est déjà utilisé.' : error.code === '23514' ? 'Code invalide : 3 à 20 lettres, chiffres ou tirets.' : error.message)
}
export async function deleteCompany(restaurant, id) {
  check(await sb.from('partner_companies').delete().eq('id', id).eq('restaurant_id', restaurant.id))
}
export async function loadGroups(restaurant) {
  const rows = check(await sb.from('order_groups').select('*, group_members(*)').eq('restaurant_id', restaurant.id).gte('created_at', new Date(Date.now() - 7 * 864e5).toISOString()))
  return rows.map((g) => ({
    id: g.id, status: g.status, payMode: g.pay_mode, orderId: g.order_id, createdAt: ms(g.created_at),
    members: g.group_members.map((m) => ({ id: m.id, firstName: m.first_name, shareCents: m.share_cents, paidAt: ms(m.paid_at), refundDue: m.refund_due })),
  }))
}

export async function groupCreate(restaurant, firstName, payMode) {
  return rpc('group_create', { p_slug: restaurant.slug, p_first_name: firstName, p_pay_mode: payMode })
}
export async function groupJoin(groupToken, firstName) {
  return rpc('group_join', { p_group_token: groupToken, p_first_name: firstName })
}
export async function groupSetLines(memberToken, lines, cardToken) {
  return rpc('group_set_lines', { p_member_token: memberToken, p_lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty })), p_card_token: cardToken ?? null })
}
export async function groupLeave(memberToken) {
  await rpc('group_leave', { p_member_token: memberToken })
}
export async function groupView(groupToken, memberToken) {
  return rpc('group_view', { p_group_token: groupToken, p_member_token: memberToken })
}
export async function groupLock(memberToken, { readyMs, mode, companyCode }) {
  return rpc('group_lock', { p_member_token: memberToken, p_ready: iso(readyMs), p_mode: mode, p_company_code: companyCode ?? '' })
}
export async function groupUnlock(memberToken) {
  return rpc('group_unlock', { p_member_token: memberToken })
}
export async function groupCoverRest(memberToken) {
  return rpc('group_cover_rest', { p_member_token: memberToken })
}
export async function groupPayTest(groupToken, memberId) {
  return rpc('group_pay_test', { p_group_token: groupToken, p_member: memberId })
}
export async function startGroupPayment(groupToken, memberId) {
  const { data, error } = await sb.functions.invoke('create-group-payment', { body: { groupToken, memberId } })
  if (error && !data) {
    const body = await error.context?.json?.().catch(() => null)
    return body ?? { ok: false, reason: 'network' }
  }
  return data
}
