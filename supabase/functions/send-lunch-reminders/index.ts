// Rappel avant midi par courriel, aux seuls clients qui l'ont accepté (art. L34-5 CPCE).
// À appeler par un cron (Bearer CRON_SECRET) toutes les 15 min entre 10 h et 12 h, jours ouvrés.
// Envoi via Brevo (prestataire français) ; sans clé configurée, rien n'est envoyé.
import { createClient } from 'npm:@supabase/supabase-js@2'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const BREVO_KEY = Deno.env.get('BREVO_API_KEY')
const SENDER = Deno.env.get('REMINDER_SENDER_EMAIL') ?? ''
const APP_URL = Deno.env.get('APP_URL') ?? 'https://mangez-vite.vercel.app'
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? ''

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

Deno.serve(async (req) => {
  const auth = req.headers.get('Authorization') ?? ''
  if (!CRON_SECRET || auth !== `Bearer ${CRON_SECRET}`) return new Response('forbidden', { status: 403 })
  if (!BREVO_KEY || !SENDER) return new Response(JSON.stringify({ sent: 0, reason: 'not_configured' }), { status: 200 })

  const { data: batch, error } = await admin.rpc('reminder_batch')
  if (error) return new Response('db', { status: 500 })

  let sent = 0
  for (const r of batch as Array<Record<string, string>>) {
    const order = `${APP_URL}/r/${r.slug}`
    const unsubscribe = `${APP_URL}/carte/${r.token}?desinscription=1`
    const html =
      '<div style="font-family:Arial,sans-serif;color:#141414;max-width:480px">' +
      '<p>Bonjour ' + esc(r.first_name) + ',</p>' +
      '<p>' + esc(r.message) + '</p>' +
      '<p><a href="' + order + '" style="display:inline-block;background:#141414;color:#fff;padding:12px 18px;text-decoration:none;font-weight:bold">Commander chez ' + esc(r.restaurant_name) + '</a></p>' +
      '<p style="font-size:12px;color:#5b5a56">Vous recevez ce courriel car vous l\'avez accepté avec votre carte de fidélité. ' +
      '<a href="' + unsubscribe + '">Ne plus recevoir ce rappel</a>.</p></div>'
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': BREVO_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: SENDER, name: r.restaurant_name },
        to: [{ email: r.email, name: r.first_name }],
        subject: `${r.restaurant_name} : votre déjeuner prêt à l'heure`,
        htmlContent: html,
        headers: { 'List-Unsubscribe': `<${unsubscribe}>` },
      }),
    })
    if (res.ok) sent++
    else console.error('brevo', res.status)
  }
  return new Response(JSON.stringify({ sent }), { status: 200, headers: { 'Content-Type': 'application/json' } })
})
