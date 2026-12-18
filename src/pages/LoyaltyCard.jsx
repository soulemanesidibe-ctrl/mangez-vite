import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import Logo from '../components/Logo.jsx'
import { TicketSkeleton } from '../components/Loading.jsx'
import StampCard from '../components/StampCard.jsx'
import { api } from '../lib/api/index.js'
import { getCardToken, setCardToken } from '../lib/cardStore.js'
import { fmtDay } from '../lib/format.js'
import { CONSENT_TEXTS, EMAIL_RE, LOYALTY_DEFAULTS, cardStatus } from '../lib/loyalty.js'
import { useData } from '../lib/useData.js'

const localWatch = api.mode === 'local' ? (cb) => api.watch(null, cb) : undefined

// Carte du client : tampons, rappel par courriel (accord retirable), effacement (art. 17 RGPD).
export default function LoyaltyCard() {
  const { token } = useParams()
  const [params] = useSearchParams()
  const { data: card, loading, reload } = useData(() => api.loyaltyCard(token), [token], { watch: localWatch })
  const [form, setForm] = useState(null)
  const [msg, setMsg] = useState(null)
  const [gone, setGone] = useState(false)

  useEffect(() => {
    if (card) {
      setForm({ email: card.email ?? '', reminder: card.reminderOptIn })
      // Le lien ouvert sur un autre appareil y installe la carte.
      if (!getCardToken(card.restaurantSlug)) setCardToken(card.restaurantSlug, card.token)
    }
  }, [card?.token])

  // Lien de désinscription d'un courriel de rappel : effet immédiat, sans connexion.
  useEffect(() => {
    if (card && params.get('desinscription') && card.reminderOptIn) {
      api.loyaltyUpdate(token, { email: card.email, reminder: false, wording: 'Désinscription par le lien du courriel' }).then(() => {
        setMsg('Vous ne recevrez plus le rappel par courriel.')
        reload()
      })
    }
  }, [card?.token])

  if (loading) return <TicketSkeleton />
  if (gone) {
    return (
      <main className="client">
        <header><Logo /></header>
        <section className="ticket stack"><h1 style={{ margin: 0 }}>Carte supprimée</h1><p style={{ margin: 0 }}>Vos données de fidélité ont été effacées.</p></section>
      </main>
    )
  }
  if (!card) return <main className="client"><header><Logo /></header><p>Carte introuvable.</p></main>

  const settings = { ...LOYALTY_DEFAULTS, ...card.loyalty }
  const status = cardStatus(card, settings, Date.now())

  async function save(e) {
    e.preventDefault()
    const res = await api.loyaltyUpdate(token, { email: form.email.trim(), reminder: form.reminder, wording: form.reminder ? CONSENT_TEXTS.reminder(card.restaurantName) : 'Retrait depuis la carte' })
    setMsg(res.ok ? 'Préférences enregistrées.' : 'Indiquez une adresse électronique pour recevoir le rappel.')
    reload()
  }

  async function forget() {
    if (!confirm('Supprimer définitivement votre carte et vos passages ?')) return
    await api.loyaltyForget(token)
    setCardToken(card.restaurantSlug, null)
    setGone(true)
  }

  return (
    <main className="client">
      <header>
        <Logo />
        <span className="small muted">{card.restaurantName}</span>
      </header>
      <section className="ticket stack">
        <h1 style={{ margin: 0 }}>Bonjour {card.firstName}</h1>
        <StampCard stamps={status.stamps} goal={settings.goal} settings={settings} expiresAt={card.stampsExpireAt} />
        {card.stampsExpireAt && status.stamps > 0 && (
          <p className="small muted" style={{ margin: 0 }}>Vos tampons restent valables jusqu'au {fmtDay(card.stampsExpireAt)} ; chaque passage prolonge ce délai.</p>
        )}
        <Link className="btn block" to={`/r/${card.restaurantSlug}`}>Commander</Link>
        <p className="small muted" style={{ margin: 0 }}>Gardez ce lien en favori pour retrouver votre carte sur un autre appareil.</p>
      </section>

      {form && (
        <form className="ticket stack" style={{ marginTop: 24 }} onSubmit={save}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Rappel avant le déjeuner</h2>
          <label className="check">
            <input type="checkbox" checked={form.reminder} onChange={(e) => setForm({ ...form, reminder: e.target.checked })} />
            <span>{CONSENT_TEXTS.reminder(card.restaurantName)}</span>
          </label>
          {form.reminder && (
            <label className="field">
              <span>Adresse électronique</span>
              <input className="input" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </label>
          )}
          <button className="btn" type="submit" disabled={form.reminder && !EMAIL_RE.test(form.email.trim())}>Enregistrer</button>
          {msg && <p className="small" role="status" style={{ margin: 0 }}>{msg}</p>}
          <hr className="cut" />
          <h2 style={{ margin: 0, fontSize: 18 }}>Vos données</h2>
          <p className="small" style={{ margin: 0 }}>
            Conservées : votre prénom, {card.email ? 'votre adresse électronique, ' : ''}le nombre de passages et la date du dernier. Effacées automatiquement 3 ans après votre dernier passage.
            Responsable : {card.restaurantName}. Pour toute question ou réclamation, vous pouvez aussi saisir la CNIL (cnil.fr).
          </p>
          <button className="btn ghost" type="button" onClick={forget}>Supprimer ma carte</button>
        </form>
      )}
    </main>
  )
}
