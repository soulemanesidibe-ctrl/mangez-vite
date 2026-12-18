// Espace gérant : ouverture du compte Stripe du restaurant (vérification d'identité chez Stripe)
// et lecture de son état. Le restaurant encaisse sur son propre compte ; la plateforme ne touche pas aux fonds.
import Stripe from 'npm:stripe@23.3.0'
import { createClient } from 'npm:@supabase/supabase-js@2'

// Créé seulement si la clé est configurée (secret de la fonction, jamais dans le code).
const STRIPE_KEY = Deno.env.get('STRIPE_SECRET_KEY')
const stripe = (STRIPE_KEY ? new Stripe(STRIPE_KEY) : null) as Stripe
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
// Liste blanche des adresses de retour après la vérification Stripe (pas de redirection ouverte).
const ALLOWED_ORIGINS = (Deno.env.get('APP_ORIGINS') ?? 'https://mangez-vite.vercel.app,http://localhost:5173').split(',')

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

async function syncAccount(restaurantId: string, accountId: string) {
  const acct = await stripe.accounts.retrieve(accountId)
  const enabled = Boolean(acct.charges_enabled)
  const kyc = enabled ? 'verified' : acct.requirements?.disabled_reason?.startsWith('rejected') ? 'rejected' : 'pending'
  await admin.from('restaurants').update({ psp_charges_enabled: enabled, psp_kyc_status: kyc }).eq('id', restaurantId)
  return {
    accountId,
    chargesEnabled: enabled,
    payoutsEnabled: Boolean(acct.payouts_enabled),
    detailsSubmitted: Boolean(acct.details_submitted),
    kyc,
    livemode: !(STRIPE_KEY ?? '').startsWith('sk_test_'),
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  if (!STRIPE_KEY) return json({ error: 'stripe_not_configured' }, 503)

  // Seul un gérant connecté du restaurant peut agir sur son compte de paiement.
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: userData } = await admin.auth.getUser(jwt)
  const user = userData?.user
  if (!user) return json({ error: 'unauthorized' }, 401)

  const { action, slug, origin } = await req.json().catch(() => ({}))
  const { data: r } = await admin.from('restaurants').select('id, slug, name, psp_account_id').eq('slug', slug).maybeSingle()
  if (!r) return json({ error: 'not_found' }, 404)
  const { data: member } = await admin
    .from('restaurant_members').select('role').eq('restaurant_id', r.id).eq('user_id', user.id).maybeSingle()
  if (member?.role !== 'manager') return json({ error: 'forbidden' }, 403)

  try {
    if (action === 'status') {
      if (!r.psp_account_id) return json({ accountId: null, chargesEnabled: false, kyc: 'pending' })
      return json(await syncAccount(r.id, r.psp_account_id))
    }

    if (action === 'onboard') {
      if (!ALLOWED_ORIGINS.includes(origin)) return json({ error: 'bad_origin' }, 400)
      let accountId = r.psp_account_id as string | null
      if (!accountId) {
        // Compte au nom du restaurant : il paie les frais Stripe, Stripe vérifie son identité,
        // il dispose de son propre tableau de bord Stripe (charges directes).
        const acct = await stripe.accounts.create(
          {
            country: 'FR',
            email: user.email ?? undefined,
            business_profile: { name: r.name, mcc: '5814' },
            controller: {
              fees: { payer: 'account' },
              losses: { payments: 'stripe' },
              stripe_dashboard: { type: 'full' },
              requirement_collection: 'stripe',
            },
            metadata: { restaurant_id: r.id },
          },
          { idempotencyKey: `acct-${r.id}` },
        )
        accountId = acct.id
        await admin.from('restaurants').update({ psp_account_id: accountId }).eq('id', r.id)
      }
      const back = `${origin}/gerant/${r.slug}?stripe=retour`
      const link = await stripe.accountLinks.create({
        account: accountId,
        type: 'account_onboarding',
        refresh_url: `${origin}/gerant/${r.slug}?stripe=relancer`,
        return_url: back,
      })
      return json({ url: link.url })
    }

    return json({ error: 'bad_action' }, 400)
  } catch (e) {
    console.error('stripe-connect', (e as Error).message)
    return json({ error: 'stripe_error', message: (e as Error).message }, 502)
  }
})
