import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import Logo from '../components/Logo.jsx'
import { allergenLabel } from '../lib/allergens.js'
import { isLate } from '../lib/engine.js'
import { fmtTime, minutesUntil, shortId } from '../lib/format.js'
import { advance, getRestaurant, restaurantOrders, setCashed, tick } from '../lib/store.js'
import { useNow, useStoreState } from '../lib/useStore.js'

const COLUMNS = [
  { id: 'scheduled', title: 'À venir' },
  { id: 'to_launch', title: 'À lancer' },
  { id: 'preparing', title: 'En préparation' },
  { id: 'ready', title: 'Prêtes · comptoir' },
]

export default function Kitchen() {
  const { slug } = useParams()
  useStoreState()
  const now = useNow(1000)
  const restaurant = getRestaurant(slug)
  const [sound, setSound] = useState(false)
  const audio = useRef(null)
  const seen = useRef(new Set())

  useEffect(() => {
    if (!restaurant) return
    tick(restaurant)
    const t = setInterval(() => tick(restaurant), 5000)
    return () => clearInterval(t)
  }, [restaurant])

  const orders = restaurant ? restaurantOrders(restaurant.id) : []
  const toLaunch = orders.filter((o) => o.status === 'to_launch')

  useEffect(() => {
    const fresh = toLaunch.filter((o) => !seen.current.has(o.id))
    fresh.forEach((o) => seen.current.add(o.id))
    if (fresh.length && sound) beep(audio)
  }, [toLaunch.map((o) => o.id).join(), sound])

  if (!restaurant) return <p>Restaurant introuvable.</p>

  const byCol = (id) =>
    orders
      .filter((o) => o.status === id)
      .sort((a, b) => (id === 'ready' ? (a.etaMs ?? a.readyMs) - (b.etaMs ?? b.readyMs) : a.launchAt - b.launchAt))

  return (
    <div className="kds">
      <div className="kds-top no-print">
        <div className="row">
          <Logo />
          <span>{restaurant.name} · cuisine</span>
        </div>
        <div className="row">
          <span className="mono" style={{ fontSize: 22 }}>{fmtTime(now)}</span>
          <button className={`btn sm ${sound ? 'ready' : 'ghost'}`} style={sound ? {} : { color: '#fff', borderColor: '#fff' }} onClick={() => { setSound(!sound); if (!sound) beep(audio) }}>
            {sound ? 'Son activé' : 'Activer le son'}
          </button>
        </div>
      </div>
      <div className="kds-cols">
        {COLUMNS.map((c) => {
          const list = byCol(c.id)
          return (
            <section className="kds-col" key={c.id} aria-label={c.title}>
              <h2>
                <span>{c.title}</span>
                <span className="mono">{list.length}</span>
              </h2>
              <div className="stack">
                {list.map((o) => (
                  <Ticket key={o.id} order={o} now={now} restaurant={restaurant} />
                ))}
                {list.length === 0 && <p className="muted small">Rien pour l'instant.</p>}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}

function Ticket({ order, now, restaurant }) {
  const expected = order.etaMs ?? order.readyMs
  const cls = { scheduled: 'upcoming', to_launch: 'go', ready: 'done' }[order.status] ?? ''
  const late = isLate(order, restaurant, now)
  const allergens = [...new Set(order.lines.flatMap((l) => l.allergens ?? []))]
  const manualRegister = restaurant.cashRegister === 'manual'

  return (
    <article className={`order ${cls}`}>
      <div className="row between">
        <span className="mono" style={{ fontWeight: 700 }}>N° {shortId(order.id)}</span>
        <span className="chip">{order.mode === 'emporter' ? 'À emporter' : 'Sur place'}</span>
      </div>
      <div className="small" style={{ marginTop: 4 }}>{order.customer.firstName}</div>
      <ul>
        {order.lines.map((l) => (
          <li key={l.itemId}>{l.qty} × {l.name}</li>
        ))}
      </ul>
      {allergens.length > 0 && <div className="small muted">Allergènes : {allergens.map(allergenLabel).join(', ')}</div>}

      {order.status === 'scheduled' && (
        <div className="small" style={{ marginTop: 8 }}>
          Lancement à <span className="mono">{fmtTime(order.launchAt)}</span> · prêt pour <span className="mono">{fmtTime(expected)}</span>
        </div>
      )}
      {order.status === 'to_launch' && (
        <>
          <div className="row between" style={{ marginTop: 8 }}>
            <span className="small">Prêt pour <span className="mono">{fmtTime(expected)}</span></span>
            <span className="countdown" aria-label="Minutes avant l'arrivée">{Math.max(0, minutesUntil(expected, now))} min</span>
          </div>
          <button className="btn urgent block" style={{ marginTop: 8 }} onClick={() => advance(order.id)}>Lancer</button>
        </>
      )}
      {order.status === 'preparing' && (
        <>
          <div className="small" style={{ marginTop: 8 }}>Prêt pour <span className="mono">{fmtTime(expected)}</span></div>
          <button className="btn ready block" style={{ marginTop: 8 }} onClick={() => advance(order.id)}>Prête</button>
        </>
      )}
      {order.status === 'ready' && (
        <>
          <div style={{ marginTop: 8 }}>
            {order.arrivedAt ? (
              <span className="chip dark">Client arrivé</span>
            ) : late ? (
              <span className="chip urgent">Retard de plus de 15 min · appeler {order.customer.phone || 'le client'}</span>
            ) : (
              <span className="small">Arrivée prévue <span className="mono">{fmtTime(expected)}</span></span>
            )}
          </div>
          <button className="btn block" style={{ marginTop: 8 }} onClick={() => advance(order.id)} disabled={manualRegister && !order.cashedInRegister}>
            Remise
          </button>
        </>
      )}
      {manualRegister && order.status !== 'scheduled' && (
        <label className="row small" style={{ marginTop: 8, fontWeight: 700 }}>
          <input type="checkbox" checked={order.cashedInRegister} onChange={(e) => setCashed(order.id, e.target.checked)} />
          <span>Encaissée dans la caisse (payée en ligne)</span>
        </label>
      )}
    </article>
  )
}

function beep(ref) {
  try {
    ref.current ??= new AudioContext()
    const ctx = ref.current
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.frequency.value = 880
    g.gain.setValueAtTime(0.3, ctx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6)
    o.connect(g).connect(ctx.destination)
    o.start()
    o.stop(ctx.currentTime + 0.6)
  } catch {
    /* navigateur sans audio */
  }
}
