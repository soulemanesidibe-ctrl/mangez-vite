// Webhook Stripe (événements des comptes connectés). Seule source de vérité du statut « payée ».
import Stripe from 'npm:stripe@23.3.0'
import { createClient } from 'npm:@supabase/supabase-js@2'

// Créé seulement si la clé est configurée (secret de la fonction, jamais dans le code).
const STRIPE_KEY = Deno.env.get('STRIPE_SECRET_KEY')
const stripe = (STRIPE_KEY ? new Stripe(STRIPE_KEY) : null) as Stripe
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const secret = Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? ''
const cryptoProvider = Stripe.createSubtleCryptoProvider()

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method', { status: 405 })
  if (!secret || !STRIPE_KEY) return new Response('not configured', { status: 503 })
  const body = await req.text()
  let event: Stripe.Event
  try {
    event = await stripe.webhooks.constructEventAsync(body, req.headers.get('Stripe-Signature') ?? '', secret, undefined, cryptoProvider)
  } catch {
    return new Response('bad signature', { status: 400 })
  }

  // Dédoublonnage : Stripe peut renvoyer un même événement.
  const { error: dup } = await admin.from('psp_events').insert({ id: event.id, type: event.type, account: event.account ?? null })
  if (dup) {
    if (dup.code === '23505') return new Response('duplicate', { status: 200 })
    return new Response('db', { status: 500 })
  }

  try {
    if (event.type === 'payment_intent.succeeded' || event.type === 'payment_intent.amount_capturable_updated') {
      const pi = event.data.object as Stripe.PaymentIntent
      const account = event.account ?? ''
      const succeeded = event.type === 'payment_intent.succeeded'
      const amount = succeeded ? pi.amount_received : pi.amount_capturable
      // Part d'une commande groupée : circuit propre au groupe (fil fidélité / commandes groupées).
      const { data, error } = pi.metadata?.kind === 'group_share'
        ? await admin.rpc('confirm_group_payment', { p_intent: pi.id, p_account: account, p_amount: amount })
        : await admin.rpc('confirm_payment', { p_intent: pi.id, p_account: account, p_amount: amount, p_status: succeeded ? 'succeeded' : 'authorized' })
      if (error) throw new Error(error.message)
      if (!data?.ok) console.warn('confirm', pi.id, data?.reason)
    } else if (event.type === 'account.updated') {
      const acct = event.data.object as Stripe.Account
      await admin.from('restaurants')
        .update({ psp_charges_enabled: Boolean(acct.charges_enabled), psp_kyc_status: acct.charges_enabled ? 'verified' : 'pending' })
        .eq('psp_account_id', acct.id)
    }
  } catch (e) {
    // On retire l'événement du journal pour que la nouvelle tentative de Stripe soit traitée.
    await admin.from('psp_events').delete().eq('id', event.id)
    console.error('stripe-webhook', (e as Error).message)
    return new Response('error', { status: 500 })
  }
  return new Response('ok', { status: 200 })
})
