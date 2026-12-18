import { useMemo, useState } from 'react'
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js'
import { loadStripe } from '@stripe/stripe-js'
import { fmtPrice } from '../lib/format.js'

const PK = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY
export const onlinePaymentsConfigured = Boolean(PK)

// Une instance Stripe par compte de restaurant (charge directe sur son compte).
const cache = new Map()
function stripeFor(account) {
  if (!cache.has(account)) cache.set(account, loadStripe(PK, { stripeAccount: account }))
  return cache.get(account)
}

const appearance = {
  theme: 'stripe',
  variables: {
    colorPrimary: '#141414',
    colorText: '#141414',
    colorDanger: '#D7261E',
    fontFamily: '"Schibsted Grotesk", system-ui, sans-serif',
    borderRadius: '4px',
  },
}

// Erreurs de paiement en français, avec la marche à suivre ; jamais le code brut.
const DECLINE_MESSAGES = {
  insufficient_funds: 'Solde insuffisant. Essayez une autre carte ou un montant plus faible en titre-restaurant.',
  expired_card: 'Cette carte a expiré. Essayez une autre carte.',
  incorrect_cvc: 'Le cryptogramme est incorrect. Vérifiez les 3 chiffres au dos de la carte.',
  processing_error: 'Le paiement n\u2019a pas pu aboutir. Réessayez dans un instant.',
}
function frenchError(err) {
  if (err.type === 'validation_error') return err.message
  if (err.code === 'card_declined') return DECLINE_MESSAGES[err.decline_code] ?? 'Carte refusée. Essayez une autre carte.'
  if (err.code === 'payment_intent_authentication_failure') return 'La vérification par votre banque a échoué. Réessayez ou essayez une autre carte.'
  return DECLINE_MESSAGES[err.code] ?? 'Le paiement n\u2019a pas abouti. Essayez une autre carte.'
}

export default function StripePay({ account, clientSecret, totalCents, returnUrl, onPaid }) {
  const stripePromise = useMemo(() => stripeFor(account), [account])
  return (
    <Elements stripe={stripePromise} options={{ clientSecret, appearance, locale: 'fr' }}>
      <PayForm totalCents={totalCents} returnUrl={returnUrl} onPaid={onPaid} />
    </Elements>
  )
}

function PayForm({ totalCents, returnUrl, onPaid }) {
  const stripe = useStripe()
  const elements = useElements()
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    if (!stripe || !elements) return
    setBusy(true)
    setError(null)
    const { error: submitError } = await elements.submit()
    if (submitError) {
      setError(frenchError(submitError))
      setBusy(false)
      return
    }
    // Carte : pas de redirection, sauf si la banque l'exige (3-D Secure par redirection, autres moyens).
    const { error: payError } = await stripe.confirmPayment({ elements, redirect: 'if_required', confirmParams: { return_url: returnUrl } })
    if (payError) {
      setError(frenchError(payError))
      setBusy(false)
      return
    }
    onPaid()
  }

  return (
    <form className="stack" onSubmit={submit}>
      <PaymentElement />
      {error && <div className="alert" role="alert">{error}</div>}
      <button className="btn block" type="submit" disabled={!stripe || busy}>
        {busy ? 'Paiement en cours…' : `Payer ${fmtPrice(totalCents)}`}
      </button>
      <p className="small muted" style={{ margin: 0 }}>
        Paiement sécurisé par Stripe, versé directement au restaurant. Nous ne voyons jamais votre carte.
      </p>
    </form>
  )
}
