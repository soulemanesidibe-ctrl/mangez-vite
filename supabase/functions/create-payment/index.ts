// Client : crée le ou les paiements Stripe sur le compte du restaurant (charges directes) :
// une part titre-restaurant (25 € max) et une part carte pour le complément.
// Le montant vient de la commande en base, jamais du navigateur.
import Stripe from 'npm:stripe@23.3.0'
import { createClient } from 'npm:@supabase/supabase-js@2'

// Créé seulement si la clé est configurée (secret de la fonction, jamais dans le code).
const STRIPE_KEY = Deno.env.get('STRIPE_SECRET_KEY')
const stripe = (STRIPE_KEY ? new Stripe(STRIPE_KEY) : null) as Stripe
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
// Commission plateforme par commande, en centimes. 0 par défaut : modèle d'abonnement sans commission.
const PLATFORM_FEE_CENTS = Number(Deno.env.get('PLATFORM_FEE_CENTS') ?? '0')

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  if (!STRIPE_KEY) return json({ ok: false, reason: 'stripe_not_configured' }, 503)

  const { token, firstName, phone, mealCents, action } = await req.json().catch(() => ({}))
  if (typeof token !== 'string' || !UUID.test(token)) return json({ ok: false, reason: 'invalid' }, 400)

  // Retour arrière du client : on libère les fonds réservés (titre-restaurant notamment).
  if (action === 'cancel') {
    const { data: order } = await admin.from('orders').select('id, status, paid_at').eq('public_token', token).maybeSingle()
    if (!order || order.paid_at) return json({ ok: true })
    await releaseParts(order.id)
    return json({ ok: true })
  }

  const meal = Math.max(0, Math.round(Number(mealCents) || 0))
  const { data: prep, error } = await admin.rpc('prepare_payment', {
    p_token: token, p_first_name: String(firstName ?? ''), p_phone: String(phone ?? ''), p_meal_cents: meal,
  })
  if (error) return json({ ok: false, reason: 'server' }, 500)
  if (!prep.ok) return json(prep)

  try {
    const opts = { stripeAccount: prep.account }
    for (const id of prep.staleIntents ?? []) await stripe.paymentIntents.cancel(id, {}, opts).catch(() => {})

    // Avec un titre-restaurant, les deux parts sont seulement autorisées : rien n'est débité
    // si l'une échoue, et l'encaissement se fait au lancement en cuisine.
    const manual = prep.mealCents > 0
    const parts = [
      ...(prep.mealCents > 0 ? [{ kind: 'meal_voucher', amount: prep.mealCents }] : []),
      ...(prep.amountCents - prep.mealCents > 0 ? [{ kind: 'card', amount: prep.amountCents - prep.mealCents }] : []),
    ]
    const out = []
    for (const part of parts) {
      const fee = part.kind === 'card' && PLATFORM_FEE_CENTS > 0 && PLATFORM_FEE_CENTS < part.amount ? PLATFORM_FEE_CENTS : 0
      const intent = await stripe.paymentIntents.create(
        {
          amount: part.amount,
          currency: 'eur',
          ...(part.kind === 'meal_voucher'
            ? { payment_method_types: ['card'], payment_details: { benefit: { fr_meal_voucher: { siret: prep.siret } } } }
            : { automatic_payment_methods: { enabled: true } }),
          ...(manual ? { capture_method: 'manual' } : {}),
          ...(fee ? { application_fee_amount: fee } : {}),
          description: `Commande ${String(prep.orderId).slice(-4).toUpperCase()} · ${prep.restaurantName}`,
          ...(part.kind === 'card' ? { statement_descriptor_suffix: 'MANGEZ VITE' } : {}),
          metadata: { order_id: prep.orderId, kind: 'order_part', part: part.kind },
        } as Stripe.PaymentIntentCreateParams,
        opts,
      )
      await admin.rpc('record_payment_part', {
        p_order: prep.orderId, p_intent: intent.id, p_kind: part.kind, p_amount: part.amount, p_manual: manual,
      })
      out.push({ kind: part.kind, amountCents: part.amount, clientSecret: intent.client_secret })
    }
    return json({ ok: true, account: prep.account, parts: out })
  } catch (e) {
    console.error('create-payment', (e as Error).message)
    const msg = (e as Error).message ?? ''
    return json({ ok: false, reason: /meal|benefit|siret/i.test(msg) ? 'meal_vouchers_unavailable' : 'stripe_error' }, 502)
  }
})

async function releaseParts(orderId: string) {
  const { data: intents } = await admin.rpc('cancel_payment_parts', { p_order: orderId })
  const { data: r } = await admin.from('orders').select('restaurants(psp_account_id)').eq('id', orderId).single()
  const account = (r as any)?.restaurants?.psp_account_id
  if (!account) return
  for (const id of intents ?? []) await stripe.paymentIntents.cancel(id, {}, { stripeAccount: account }).catch(() => {})
}
