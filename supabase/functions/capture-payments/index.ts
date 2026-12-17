// Équipe : encaisse les parts seulement autorisées (titre-restaurant + complément carte)
// quand la commande est lancée en cuisine, moment où l'annulation gratuite prend fin.
import Stripe from 'npm:stripe@23.3.0'
import { createClient } from 'npm:@supabase/supabase-js@2'

// Créé seulement si la clé est configurée (secret de la fonction, jamais dans le code).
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  if (!STRIPE_KEY) return json({ error: 'stripe_not_configured' }, 503)

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: userData } = await admin.auth.getUser(jwt)
  const user = userData?.user
  if (!user) return json({ error: 'unauthorized' }, 401)

  const { orderId } = await req.json().catch(() => ({}))
  const { data: info } = await admin.rpc('parts_to_capture', { p_order: orderId })
  if (!info) return json({ error: 'not_found' }, 404)
  const { data: member } = await admin
    .from('restaurant_members').select('role').eq('restaurant_id', info.restaurantId).eq('user_id', user.id).maybeSingle()
  if (!member) return json({ error: 'forbidden' }, 403)
  // On n'encaisse qu'une commande réellement lancée (ou plus avancée).
  if (!['preparing', 'ready', 'handed_over'].includes(info.status)) return json({ error: 'not_launched' }, 409)

  const results = []
  for (const id of info.intents as string[]) {
    try {
      // Clé d'idempotence : un double clic ou une relance ne capture jamais deux fois.
      await stripe.paymentIntents.capture(id, {}, { stripeAccount: info.account, idempotencyKey: `capture-${id}` })
      results.push({ id, ok: true })
    } catch (e) {
      console.error('capture', id, (e as Error).message)
      results.push({ id, ok: false })
    }
  }
  // Le statut « encaissé » est posé par le webhook payment_intent.succeeded.
  return json({ ok: results.every((r) => r.ok), results })
})
