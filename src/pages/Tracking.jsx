import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Logo from '../components/Logo.jsx'
import { NotFound, TicketSkeleton } from '../components/Loading.jsx'
import LoyaltyJoin from '../components/LoyaltyJoin.jsx'
import StampCard from '../components/StampCard.jsx'
import { getCardToken } from '../lib/cardStore.js'
import { LOYALTY_DEFAULTS, cardStatus, loyaltySettings } from '../lib/loyalty.js'
import { fmtPrice, fmtTime, minutesUntil, shortId } from '../lib/format.js'
import { api } from '../lib/api/index.js'
import { useData } from '../lib/useData.js'
import { useNow } from '../lib/useStore.js'

const localWatch = api.mode === 'local' ? (cb) => api.watch(null, cb) : undefined

const STEPS = [
  { id: 'scheduled', label: 'Commande reçue' },
  { id: 'preparing', label: 'En cuisine' },
  { id: 'ready', label: 'Prête' },
  { id: 'handed_over', label: 'Remise' },
]
const RANK = { held: 0, scheduled: 0, to_launch: 0, preparing: 1, ready: 2, handed_over: 3 }

export default function Tracking() {
  const { id } = useParams()
  const now = useNow(5000)
  const { data: order, loading, reload } = useData(() => api.loadOrder(id), [id], { watch: localWatch, poll: 5000 })
  if (loading) return <TicketSkeleton label="Chargement de votre commande…" />
  if (!order) return <NotFound title="Commande introuvable"><p className="muted">Ce lien de suivi ne correspond à aucune commande. Ouvrez le lien reçu après votre paiement.</p></NotFound>
  const act = (fn) => async () => {
    await fn().catch(() => {})
    reload()
  }
  const expected = order.etaMs ?? order.readyMs
  const rank = RANK[order.status] ?? 0
  const launched = rank >= 1
  const done = order.status === 'handed_over'
  const cancelled = order.status === 'cancelled'

  return (
    <main className="client">
      <header>
        <Logo />
        <span className="mono small">N° {shortId(order.id)}</span>
      </header>
      <section className="ticket stack">
        <div className="upper muted">{order.restaurantName}</div>
        <div aria-live="polite" className="stack">
          {order.status === 'held' && (
            <div className="notice" role="status">Paiement en cours de confirmation par la banque. Cette page se met à jour toute seule.</div>
          )}
          {cancelled ? (
            <div className="alert"><strong>Commande annulée.</strong> Si vous n'êtes pas à l'origine de l'annulation, contactez le restaurant.</div>
          ) : done ? (
            <h1 style={{ margin: 0 }}>Bon appétit, {order.customer.firstName} !</h1>
          ) : order.status === 'ready' ? (
            <>
              <span className="chip ready solid">Prête</span>
              <h1 style={{ margin: 0 }}>Votre commande vous attend.</h1>
              <div className="pickup">
                <div className="small">Donnez ce numéro {order.mode === 'emporter' ? 'au comptoir' : 'en arrivant'}</div>
                <div className="num">{shortId(order.id)}</div>
                <div className="small">au nom de {order.customer.firstName}</div>
              </div>
            </>
          ) : (
            <>
              <div className="upper muted">Prêt à</div>
              <div className="big-time">{fmtTime(expected)}</div>
              <p style={{ margin: 0 }}>
                {order.mode === 'emporter' ? 'À emporter, au comptoir.' : 'Sur place, servi à votre arrivée.'}{' '}
                <span className="muted">
                  {launched ? 'La cuisine prépare votre commande.' : <>La cuisine la lancera à <span className="mono">{fmtTime(order.launchAt)}</span>, pour qu'elle soit chaude à votre arrivée.</>}
                </span>
              </p>
            </>
          )}
        </div>

        {!cancelled && (
          <ol className="track" aria-label="Avancement de la commande">
            {STEPS.map((s, i) => (
              <li key={s.id} className={i <= rank || done ? 'done' : ''} aria-current={i === rank && !done ? 'step' : undefined}>
                {s.label}
              </li>
            ))}
          </ol>
        )}

        {!done && !cancelled && (
          <>
            <hr className="cut" />
            {order.arrivedAt ? (
              <div className="notice">
                <strong>Le restaurant sait que vous êtes là.</strong>{' '}
                {order.status === 'ready' ? 'Présentez-vous au comptoir.' : 'Votre commande arrive.'}
              </div>
            ) : (
              <div className="stack">
                <h2 style={{ margin: 0, fontSize: 18 }}>Votre arrivée</h2>
                <button className="btn block lg" onClick={act(() => api.clientArrived(id))}>Je suis là</button>
                {!launched && (
                  <>
                    <p className="small muted" style={{ margin: 0 }}>Un imprévu ? Prévenez la cuisine, elle décale la préparation.</p>
                    <div className="duo">
                      <button className="btn sm ghost" onClick={act(() => api.clientEta(id, 10))}>J'arrive dans 10 min</button>
                      <button className="btn sm ghost" onClick={act(() => api.clientShift(id, 10))}>10 min de retard</button>
                    </div>
                  </>
                )}
                {order.etaMs && !launched && (
                  <p className="small" role="status" style={{ margin: 0 }}>Arrivée annoncée à <span className="mono">{fmtTime(order.etaMs)}</span>, dans {Math.max(0, minutesUntil(order.etaMs, now))} min.</p>
                )}
              </div>
            )}
          </>
        )}

        <hr className="cut" />
        {order.lines.map((l) => (
          <div className="row between small" key={l.itemId ?? l.name}>
            <span>{l.qty} × {l.name}</span>
            <span className="mono">{fmtPrice(l.priceCents * l.qty)}</span>
          </div>
        ))}
        {order.lines.reduce((t, l) => t + l.priceCents * l.qty, 0) > order.totalCents && (
          <div className="row between small">
            <span>Remises</span>
            <span className="mono">−{fmtPrice(order.lines.reduce((t, l) => t + l.priceCents * l.qty, 0) - order.totalCents)}</span>
          </div>
        )}
        <div className="row between" style={{ fontWeight: 900 }}>
          <span>Payé TTC</span>
          <span className="mono">{fmtPrice(order.totalCents)}</span>
        </div>
        {order.mealVoucherCents > 0 && (
          <div className="small muted">
            Dont <span className="mono">{fmtPrice(order.mealVoucherCents)}</span> en titre-restaurant, débités au lancement en cuisine.
          </div>
        )}
        <p className="small muted" style={{ margin: 0 }}>
          Cette page se met à jour toute seule : gardez-la ouverte ou ajoutez-la à vos favoris. Annulation gratuite tant que la cuisine n'a pas lancé la préparation (règle à confirmer).
        </p>
      </section>
      {(order.paid ?? Boolean(order.paidAt)) && !cancelled && <Loyalty order={order} orderRef={id} />}
    </main>
  )
}

// Après le paiement : adhésion à la carte, ou état de la carte déjà gardée sur ce téléphone.
function Loyalty({ order, orderRef }) {
  const slug = order.restaurantSlug
  const [token, setToken] = useState(() => getCardToken(slug))
  const { data: restaurant } = useData(() => api.loadRestaurant(slug), [slug])
  const { data: card } = useData(() => (token ? api.loyaltyCard(token) : null), [token], { watch: localWatch, poll: 15000 })
  if (!restaurant) return null
  const settings = loyaltySettings(restaurant)
  if (!settings.enabled) return null
  if (token && card) {
    const s = { ...LOYALTY_DEFAULTS, ...card.loyalty }
    const st = cardStatus(card, s, Date.now())
    return (
      <section className="ticket stack" style={{ marginTop: 24 }}>
        <StampCard stamps={st.stamps} goal={s.goal} settings={s} expiresAt={card.stampsExpireAt} compact />
        <Link className="small" to={`/carte/${token}`}>Gérer ma carte et mes rappels</Link>
      </section>
    )
  }
  if (token) return null
  return (
    <section className="ticket" style={{ marginTop: 24 }}>
      <LoyaltyJoin orderRef={orderRef} restaurantSlug={slug} restaurantName={order.restaurantName} settings={settings} firstName={order.customer?.firstName} onJoined={setToken} />
    </section>
  )
}
