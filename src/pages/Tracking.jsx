import { useParams } from 'react-router-dom'
import Logo from '../components/Logo.jsx'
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
  if (loading) return <main className="client"><p>Chargement…</p></main>
  if (!order) return <main className="client"><p>Commande introuvable.</p></main>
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
        {order.status === 'held' && (
          <div className="notice" role="status">Paiement en cours de confirmation par la banque. Cette page se met à jour toute seule.</div>
        )}
        {cancelled ? (
          <div className="alert">Cette commande a été annulée.</div>
        ) : done ? (
          <h1 style={{ margin: 0 }}>Bon appétit, {order.customer.firstName} !</h1>
        ) : order.status === 'ready' ? (
          <>
            <span className="chip ready">Prête</span>
            <h1 style={{ margin: 0 }}>Votre commande vous attend.</h1>
          </>
        ) : (
          <>
            <div className="upper muted">Prêt à</div>
            <div className="big-time">{fmtTime(expected)}</div>
            <p className="muted" style={{ margin: 0 }}>
              {order.mode === 'emporter' ? 'À emporter, au comptoir.' : 'Sur place, servi à votre arrivée.'}{' '}
              {launched ? 'La cuisine prépare votre commande.' : `La cuisine lancera la préparation à ${fmtTime(order.launchAt)}.`}
            </p>
          </>
        )}

        <ol className="row wrap" style={{ listStyle: 'none', padding: 0, margin: 0 }} aria-label="Avancement">
          {STEPS.map((s, i) => (
            <li key={s.id} className={`chip ${i <= rank && !cancelled ? 'dark' : ''}`} aria-current={i === rank ? 'step' : undefined}>
              {s.label}
            </li>
          ))}
        </ol>

        {!done && !cancelled && (
          <>
            <hr className="cut" />
            {order.arrivedAt ? (
              <div className="notice">Vous êtes signalé comme arrivé. {order.status === 'ready' ? 'Présentez-vous au comptoir.' : 'Votre commande arrive.'}</div>
            ) : (
              <div className="stack">
                <h2 style={{ margin: 0, fontSize: 18 }}>Votre arrivée</h2>
                {!launched && (
                  <div className="row wrap">
                    <button className="btn sm ghost" onClick={act(() => api.clientShift(id, 10))}>Je serai en retard de 10 min</button>
                    <button className="btn sm ghost" onClick={act(() => api.clientEta(id, 10))}>J'arrive dans 10 min</button>
                  </div>
                )}
                {order.etaMs && !launched && (
                  <p className="small muted" style={{ margin: 0 }}>Arrivée annoncée à {fmtTime(order.etaMs)}, dans {Math.max(0, minutesUntil(order.etaMs, now))} min.</p>
                )}
                <button className="btn block" onClick={act(() => api.clientArrived(id))}>Je suis là</button>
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
        <div className="row between" style={{ fontWeight: 900 }}>
          <span>Payé</span>
          <span className="mono">{fmtPrice(order.totalCents)}</span>
        </div>
        {order.mealVoucherCents > 0 && (
          <div className="small muted">
            Dont <span className="mono">{fmtPrice(order.mealVoucherCents)}</span> en titre-restaurant, débités au lancement en cuisine.
          </div>
        )}
        <p className="small muted" style={{ margin: 0 }}>
          Gardez cette page ouverte : elle se met à jour toute seule. Annulation gratuite tant que la cuisine n'a pas lancé la préparation (règle à confirmer).
        </p>
      </section>
    </main>
  )
}
