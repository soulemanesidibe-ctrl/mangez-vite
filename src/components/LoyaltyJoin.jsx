import { useState } from 'react'
import { api } from '../lib/api/index.js'
import { setCardToken } from '../lib/cardStore.js'
import { CONSENT_TEXTS, EMAIL_RE, rewardLabel } from '../lib/loyalty.js'

// Adhésion à la carte après une commande payée. Deux accords distincts, aucun pré-coché :
// la carte (conservation des passages) et le rappel par courriel (prospection, art. L34-5 CPCE).
export default function LoyaltyJoin({ orderRef, restaurantSlug, restaurantName, settings, firstName, onJoined }) {
  const [form, setForm] = useState({ firstName: firstName && firstName !== '-' ? firstName : '', loyalty: false, reminder: false, email: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const emailOk = !form.reminder || EMAIL_RE.test(form.email.trim())

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await api.loyaltyJoin(orderRef, {
        firstName: form.firstName.trim(),
        email: form.reminder ? form.email.trim() : '',
        reminder: form.reminder,
        loyaltyWording: CONSENT_TEXTS.loyalty(restaurantName),
        reminderWording: form.reminder ? CONSENT_TEXTS.reminder(restaurantName) : '',
      })
      if (!res.ok) {
        setError(res.reason === 'already' ? 'Cette commande compte déjà sur une carte.' : 'Inscription impossible pour le moment.')
        return
      }
      setCardToken(restaurantSlug, res.token)
      onJoined?.(res.token)
    } catch {
      setError('Connexion impossible. Réessayez.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={submit} aria-labelledby="join-title">
      <h2 id="join-title" style={{ margin: 0, fontSize: 18 }}>Votre carte de fidélité</h2>
      <p className="small" style={{ margin: 0 }}>
        {rewardLabel(settings).replace(/^./, (c) => c.toUpperCase())} au bout de {settings.goal} passages. Cette commande compte déjà. Pas d'appli, pas de mot de passe : la carte reste sur ce téléphone.
      </p>
      <label className="field">
        <span>Prénom</span>
        <input className="input" required autoComplete="given-name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
      </label>
      <label className="check">
        <input type="checkbox" required checked={form.loyalty} onChange={(e) => setForm({ ...form, loyalty: e.target.checked })} />
        <span>{CONSENT_TEXTS.loyalty(restaurantName)}</span>
      </label>
      <label className="check">
        <input type="checkbox" checked={form.reminder} onChange={(e) => setForm({ ...form, reminder: e.target.checked })} />
        <span>Facultatif. {CONSENT_TEXTS.reminder(restaurantName)}</span>
      </label>
      {form.reminder && (
        <label className="field">
          <span>Adresse électronique</span>
          <input className="input" type="email" required autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} aria-invalid={!emailOk} />
        </label>
      )}
      {error && <div className="alert" role="alert">{error}</div>}
      <button className="btn block" type="submit" disabled={busy || !form.loyalty || !form.firstName.trim() || !emailOk}>
        Créer ma carte
      </button>
      <p className="small muted" style={{ margin: 0 }}>
        {restaurantName} est responsable de ces données ; MANGEZ VITE ! les héberge pour son compte dans l'Union européenne. Vous pouvez consulter, modifier ou supprimer votre carte à tout moment depuis la carte elle-même.
      </p>
    </form>
  )
}
