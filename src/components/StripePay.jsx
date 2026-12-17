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
      setError(submitError.message)
      setBusy(false)
      return
    }
    // Carte : pas de redirection, sauf si la banque l'exige (3-D Secure par redirection, autres moyens).
    const { error: payError } = await stripe.confirmPayment({ elements, redirect: 'if_required', confirmParams: { return_url: returnUrl } })
    if (payError) {
      setError(payError.message)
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
