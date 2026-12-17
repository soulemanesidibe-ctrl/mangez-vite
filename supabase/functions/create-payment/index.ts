// Client : crée le paiement Stripe sur le compte du restaurant (charge directe).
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

  const { token, firstName, phone } = await req.json().catch(() => ({}))
  if (typeof token !== 'string' || !UUID.test(token)) return json({ ok: false, reason: 'invalid' }, 400)

  const { data: prep, error } = await admin.rpc('prepare_payment', {
    p_token: token, p_first_name: String(firstName ?? ''), p_phone: String(phone ?? ''),
  })
  if (error) return json({ ok: false, reason: 'server' }, 500)
  if (!prep.ok) return json(prep)

  try {
    const opts = { stripeAccount: prep.account }
    let intent = prep.paymentIntentId ? await stripe.paymentIntents.retrieve(prep.paymentIntentId, opts) : null
    if (!intent || intent.status === 'canceled') {
      intent = await stripe.paymentIntents.create(
        {
          amount: prep.amountCents,
          currency: 'eur',
          automatic_payment_methods: { enabled: true },
          ...(PLATFORM_FEE_CENTS > 0 && PLATFORM_FEE_CENTS < prep.amountCents ? { application_fee_amount: PLATFORM_FEE_CENTS } : {}),
          description: `Commande ${String(prep.orderId).slice(-4).toUpperCase()} · ${prep.restaurantName}`,
          statement_descriptor_suffix: 'MANGEZ VITE',
          metadata: { order_id: prep.orderId },
        },
        { ...opts, idempotencyKey: `pi-${prep.orderId}` },
      )
      await admin.rpc('set_payment_intent', { p_order: prep.orderId, p_intent: intent.id })
    }
    return json({ ok: true, clientSecret: intent.client_secret, account: prep.account })
  } catch (e) {
    console.error('create-payment', (e as Error).message)
    return json({ ok: false, reason: 'stripe_error' }, 502)
  }
})
