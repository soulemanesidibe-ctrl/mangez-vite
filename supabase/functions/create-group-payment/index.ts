// Commande groupée : crée le paiement Stripe d'une part sur le compte du restaurant (charge directe).
// Le montant vient de la part calculée en base, jamais du navigateur. Le webhook reconnaît
// metadata.kind = 'group_share' et appelle confirm_group_payment.
import Stripe from 'npm:stripe@23.3.0'
import { createClient } from 'npm:@supabase/supabase-js@2'

const STRIPE_KEY = Deno.env.get('STRIPE_SECRET_KEY')
const stripe = (STRIPE_KEY ? new Stripe(STRIPE_KEY) : null) as Stripe
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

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

  const { groupToken, memberId } = await req.json().catch(() => ({}))
  if (!UUID.test(String(groupToken)) || !UUID.test(String(memberId))) return json({ ok: false, reason: 'invalid' }, 400)

  const { data: prep, error } = await admin.rpc('prepare_group_payment', { p_group_token: groupToken, p_member: memberId })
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
          description: `Commande groupée ${String(prep.orderId).slice(-4).toUpperCase()} · part de ${prep.firstName} · ${prep.restaurantName}`,
          statement_descriptor_suffix: 'MANGEZ VITE',
          metadata: { kind: 'group_share', order_id: prep.orderId, member_id: prep.memberId },
        },
        { ...opts, idempotencyKey: `pi-share-${prep.memberId}` },
      )
      await admin.rpc('set_group_intent', { p_member: prep.memberId, p_intent: intent.id })
    }
    return json({ ok: true, clientSecret: intent.client_secret, account: prep.account, amountCents: prep.amountCents })
  } catch (e) {
    console.error('create-group-payment', (e as Error).message)
    return json({ ok: false, reason: 'stripe_error' }, 502)
  }
})
