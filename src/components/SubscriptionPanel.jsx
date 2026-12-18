import { useState } from 'react'
import { REDEEM_ERRORS, STATUSES, daysLeft, effectiveStatus } from '../lib/admin.js'
import { api } from '../lib/api/index.js'
import { fmtPrice } from '../lib/format.js'
import { useData } from '../lib/useData.js'

const date = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' })

// Espace gérant : état de l'abonnement et saisie d'un code d'essai ou de remise.
export default function SubscriptionPanel({ restaurant }) {
  const { data: sub, reload, error } = useData(() => api.loadSubscription(restaurant), [restaurant.id])
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const now = Date.now()

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      const res = await api.redeemCode(restaurant, code)
      if (res.ok) {
        setCode('')
        setMsg({ ok: res.kind === 'trial' ? 'Code appliqué : votre essai est prolongé.' : 'Code appliqué : la remise est active.' })
        reload()
      } else setMsg({ error: REDEEM_ERRORS[res.reason] ?? 'Code refusé.' })
    } catch (err) {
      setMsg({ error: err.message })
    } finally {
      setBusy(false)
    }
  }

  if (error) return <div className="alert" role="alert">Abonnement indisponible : {error.message}</div>
  if (!sub) return <p>Chargement…</p>
  const status = effectiveStatus(sub, now)
  const meta = STATUSES[status]
  const left = daysLeft(sub.trialEndsAt, now)

  return (
    <section className="ticket stack" style={{ maxWidth: 560 }}>
      <h1 style={{ margin: 0, fontSize: 22 }}>Abonnement</h1>
      <div className="row wrap">
        <span className={`chip ${meta.chip}`}>{meta.label}</span>
        {status === 'trial' && left != null && <span>Essai gratuit jusqu'au <strong>{date.format(sub.trialEndsAt)}</strong> ({left} j)</span>}
        {status === 'trial_expired' && <span>Votre essai est terminé. L'équipe MANGEZ VITE ! vous contacte pour la suite.</span>}
        {status === 'active' && sub.currentPeriodEnd && <span>Prochaine échéance le <strong>{date.format(sub.currentPeriodEnd)}</strong></span>}
        {status === 'past_due' && <span>Le dernier paiement n'a pas abouti. Vos commandes en ligne restent ouvertes pour l'instant.</span>}
        {(status === 'suspended' || status === 'cancelled') && <span>La commande en ligne est coupée. Contactez l'équipe MANGEZ VITE !.</span>}
      </div>
      {sub.plan && <p className="small" style={{ margin: 0 }}>Formule {sub.plan}{sub.monthlyPriceCents != null ? ` · ${fmtPrice(sub.monthlyPriceCents)} par mois` : ''}</p>}
      {sub.discountPct > 0 && sub.discountUntil > now && (
        <p className="small" style={{ margin: 0 }}>Remise de {sub.discountPct} % jusqu'au {date.format(sub.discountUntil)}.</p>
      )}
      <hr className="cut" />
      <form className="stack" onSubmit={submit}>
        <label className="field">
          <span>Vous avez un code ?</span>
          <input className="input mono" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="PILOTE-2027" autoComplete="off" />
        </label>
        <button className="btn" type="submit" disabled={busy || !code.trim()}>Appliquer le code</button>
        <div role="status" aria-live="polite">{msg?.ok && <strong style={{ color: 'var(--ready)' }}>{msg.ok}</strong>}</div>
        {msg?.error && <div className="alert" role="alert">{msg.error}</div>}
      </form>
    </section>
  )
}
