import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import Logo from '../components/Logo.jsx'
import { allergenLabel } from '../lib/allergens.js'
import { isLate } from '../lib/engine.js'
import { fmtPrice, fmtTime, minutesUntil, shortId } from '../lib/format.js'
import RequireStaff from '../components/RequireStaff.jsx'
import { api } from '../lib/api/index.js'
import { useData } from '../lib/useData.js'
import { useNow } from '../lib/useStore.js'

const COLUMNS = [
  { id: 'scheduled', title: 'À venir' },
  { id: 'to_launch', title: 'À lancer' },
  { id: 'preparing', title: 'En préparation' },
  { id: 'ready', title: 'Prêtes · comptoir' },
]

export default function Kitchen() {
  return (
    <RequireStaff>
      <KitchenBoard />
    </RequireStaff>
  )
}

function KitchenBoard() {
  const { slug } = useParams()
  const now = useNow(1000)
  const { data: restaurant, loading } = useData(() => api.loadRestaurant(slug), [slug], { watch: (cb) => api.watch(null, cb) })
  const { data: orders = [], reload } = useData(
    () => (restaurant ? api.loadOrders(restaurant) : []),
    [restaurant?.id],
    { watch: (cb) => api.watch(restaurant, cb), poll: 15000 },
  )
  const [sound, setSound] = useState(false)
  const audio = useRef(null)
  const seen = useRef(new Set())

  useEffect(() => {
    if (!restaurant) return
    const run = () => api.tick(restaurant).then(reload).catch(() => {})
    run()
    const t = setInterval(run, 10000)
    return () => clearInterval(t)
  }, [restaurant?.id])

  const act = (fn) => fn().then(reload).catch((e) => alert(e.message))
  const toLaunch = orders.filter((o) => o.status === 'to_launch')

  useEffect(() => {
    const fresh = toLaunch.filter((o) => !seen.current.has(o.id))
    fresh.forEach((o) => seen.current.add(o.id))
    if (fresh.length && sound) beep(audio)
  }, [toLaunch.map((o) => o.id).join(), sound])

  if (loading) return <p>Chargement…</p>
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
          {api.mode === 'supabase' && <button className="btn sm ghost" style={{ color: '#fff', borderColor: '#fff' }} onClick={() => api.signOut()}>Se déconnecter</button>}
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
                  <Ticket key={o.id} order={o} now={now} restaurant={restaurant} act={act} />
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

function Ticket({ order, now, restaurant, act }) {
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
      <div className="small" style={{ marginTop: 4 }}>
        {order.groupId ? `Groupe de ${order.customer.firstName} · ${new Set(order.lines.map((l) => l.forName)).size} pers.` : order.customer.firstName}
      </div>
      {(order.rewardApplied || order.companyId) && (
        <div className="row wrap" style={{ marginTop: 6, gap: 6 }}>
          {order.rewardApplied && <span className="chip dark">Fidélité : récompense</span>}
          {order.companyId && <span className="chip">Code entreprise</span>}
        </div>
      )}
      {order.groupId ? (
        // Bon nominatif : une section par personne pour emballer et appeler chacun.
        Object.entries(Object.groupBy ? Object.groupBy(order.lines, (l) => l.forName ?? '') : groupLines(order.lines)).map(([name, ls]) => (
          <div key={name} style={{ marginTop: 8 }}>
            <div className="upper">{name}</div>
            <ul style={{ margin: '2px 0' }}>{ls.map((l, i) => <li key={i}>{l.qty} × {l.name}</li>)}</ul>
          </div>
        ))
      ) : (
        <ul>
          {order.lines.map((l) => (
            <li key={l.itemId}>{l.qty} × {l.name}</li>
          ))}
        </ul>
      )}
      {allergens.length > 0 && <div className="small muted">Allergènes : {allergens.map(allergenLabel).join(', ')}</div>}
      {order.payments?.some((p) => p.kind === 'meal_voucher') && (
        // À reporter tel quel dans la caisse : deux modes de règlement distincts.
        <div className="small" style={{ marginTop: 4 }}>
          Payé en ligne :{' '}
          {order.payments.map((p, i) => (
            <span key={i}>{i > 0 && ' + '}<span className="mono">{fmtPrice(p.amountCents)}</span> {p.kind === 'meal_voucher' ? 'titre-restaurant' : 'CB'}</span>
          ))}
        </div>
      )}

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
          <button className="btn urgent block" style={{ marginTop: 8 }} onClick={() => act(() => api.advance(order))}>Lancer</button>
        </>
      )}
      {order.status === 'preparing' && (
        <>
          <div className="small" style={{ marginTop: 8 }}>Prêt pour <span className="mono">{fmtTime(expected)}</span></div>
          <button className="btn ready block" style={{ marginTop: 8 }} onClick={() => act(() => api.advance(order))}>Prête</button>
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
          <button className="btn block" style={{ marginTop: 8 }} onClick={() => act(() => api.advance(order))} disabled={manualRegister && !order.cashedInRegister}>
            Remise
          </button>
        </>
      )}
      {manualRegister && order.status !== 'scheduled' && (
        <label className="row small" style={{ marginTop: 8, fontWeight: 700 }}>
          <input type="checkbox" checked={order.cashedInRegister} onChange={(e) => act(() => api.setCashed(order, e.target.checked))} />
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

function groupLines(lines) {
  return lines.reduce((acc, l) => {
    ;(acc[l.forName ?? ''] ??= []).push(l)
    return acc
  }, {})
}
