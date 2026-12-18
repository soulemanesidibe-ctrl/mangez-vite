import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import Logo from '../components/Logo.jsx'
import { NotFound, TicketSkeleton } from '../components/Loading.jsx'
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

  const [error, setError] = useState(null)
  const act = (fn) => fn().then(reload).catch(() => setError('Action refusée. Vérifiez la connexion, puis réessayez.'))
  // Défaire la dernière étape pendant 10 s : un doigt mouillé ne doit pas remettre une commande au mauvais client.
  const [last, setLast] = useState(null)
  useEffect(() => {
    if (!last) return
    const t = setTimeout(() => setLast(null), Math.max(0, last.until - Date.now()))
    return () => clearTimeout(t)
  }, [last])
  const advance = (order) =>
    api.advance(order).then(() => {
      setError(null)
      setLast({ order, label: DONE_LABEL[order.status], until: Date.now() + 10_000 })
      reload()
    }).catch(() => setError('Action refusée. Vérifiez la connexion, puis réessayez.'))
  const undo = () => {
    const { order } = last
    setLast(null)
    api.undoAdvance(order).then(reload).catch(() => setError(`Trop tard pour annuler la commande N° ${shortId(order.id)}. Corrigez-la à la main.`))
  }
  const toLaunch = orders.filter((o) => o.status === 'to_launch')

  const [freshIds, setFreshIds] = useState(new Set())
  useEffect(() => {
    const fresh = toLaunch.filter((o) => !seen.current.has(o.id))
    fresh.forEach((o) => seen.current.add(o.id))
    if (!fresh.length) return
    if (sound) beep(audio)
    // Signal visuel en plus du son : la cuisine peut être bruyante ou le son coupé.
    setFreshIds(new Set(fresh.map((o) => o.id)))
    const t = setTimeout(() => setFreshIds(new Set()), 4000)
    return () => clearTimeout(t)
  }, [toLaunch.map((o) => o.id).join(), sound])

  if (loading) return <TicketSkeleton label="Chargement de l'écran cuisine…" />
  if (!restaurant) return <NotFound title="Restaurant introuvable"><p className="muted">Vérifiez l'adresse de l'écran cuisine dans l'espace gérant.</p></NotFound>

  const byCol = (id) =>
    orders
      .filter((o) => o.status === id)
      .sort((a, b) => (id === 'ready' ? (a.etaMs ?? a.readyMs) - (b.etaMs ?? b.readyMs) : a.launchAt - b.launchAt))

  return (
    <div className="kds">
      <div className="kds-top no-print">
        <div className="row wrap">
          <Logo />
          <span>{restaurant.name} · cuisine</span>
        </div>
        <div className="row">
          <span className="kds-clock" aria-label="Heure actuelle">{fmtTime(now)}</span>
          <button className={`btn sm on-dark ${sound ? 'ready' : 'ghost'}`} aria-pressed={sound} onClick={() => { setSound(!sound); if (!sound) beep(audio) }}>
            {sound ? 'Son activé' : 'Activer le son'}
          </button>
          {api.mode === 'supabase' && <button className="btn sm on-dark ghost" onClick={() => api.signOut()}>Se déconnecter</button>}
        </div>
      </div>
      <div className="kds-cols">
        {COLUMNS.map((c) => {
          const list = byCol(c.id)
          const cls = list.length === 0 ? 'empty' : c.id === 'to_launch' ? 'hot' : ''
          return (
            <section className={`kds-col ${cls}`} key={c.id} aria-labelledby={`col-${c.id}`}>
              <h2 id={`col-${c.id}`}>
                <span>{c.title}</span>
                <span className="count" aria-label={`${list.length} commande${list.length > 1 ? 's' : ''}`}>{list.length}</span>
              </h2>
              <div className="stack">
                {list.map((o) => (
                  <Ticket key={o.id} order={o} now={now} restaurant={restaurant} act={act} advance={advance} fresh={freshIds.has(o.id)} />
                ))}
                {list.length === 0 && <p className="kds-empty">{EMPTY[c.id]}</p>}
              </div>
            </section>
          )
        })}
      </div>
      <div className="kds-toast no-print" aria-live="polite">
        {error && (
          <div className="toast alert-toast" role="alert">
            <span>{error}</span>
            <button className="btn sm on-dark ghost" onClick={() => setError(null)}>Fermer</button>
          </div>
        )}
        {last && (
          <div className="toast">
            <span>N° {shortId(last.order.id)} {last.label}. <span className="muted-dark">Annulable {Math.max(0, Math.ceil((last.until - now) / 1000))} s</span></span>
            <button className="btn on-dark undo" onClick={undo}>Annuler</button>
          </div>
        )}
      </div>
      <p className="sr-only" aria-live="assertive">{toLaunch.length ? `${toLaunch.length} commande${toLaunch.length > 1 ? 's' : ''} à lancer` : ''}</p>
    </div>
  )
}

const DONE_LABEL = { scheduled: 'lancée', to_launch: 'lancée', preparing: 'marquée prête', ready: 'remise au client' }

const EMPTY = {
  scheduled: 'Aucune commande programmée.',
  to_launch: 'Rien à lancer. Les commandes arrivent ici au bon moment.',
  preparing: 'Aucune commande en cours.',
  ready: 'Comptoir vide.',
}

function Ticket({ order, now, restaurant, act, advance, fresh }) {
  const expected = order.etaMs ?? order.readyMs
  const cls = { scheduled: 'upcoming', to_launch: 'go', ready: 'done' }[order.status] ?? ''
  const late = isLate(order, restaurant, now)
  const allergens = [...new Set(order.lines.flatMap((l) => l.allergens ?? []))]
  const manualRegister = restaurant.cashRegister === 'manual'
  const left = Math.max(0, minutesUntil(expected, now))

  return (
    <article className={`order ${cls} ${fresh ? 'fresh' : ''}`} aria-label={`Commande ${shortId(order.id)}`}>
      <div className="row between">
        <span className="num">N° {shortId(order.id)}</span>
        <span className="chip">{order.mode === 'emporter' ? 'À emporter' : 'Sur place'}</span>
      </div>
      <div className="who">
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
          <div key={name} style={{ marginTop: 10 }}>
            <div className="upper">{name}</div>
            <ul className="lines" style={{ margin: '2px 0' }}>{ls.map((l, i) => <li key={i}><span className="q">{l.qty}×</span>{l.name}</li>)}</ul>
          </div>
        ))
      ) : (
        <ul className="lines">
          {order.lines.map((l) => (
            <li key={l.itemId ?? l.name}><span className="q">{l.qty}×</span>{l.name}</li>
          ))}
        </ul>
      )}
      {allergens.length > 0 && <div className="allergens">Allergènes : {allergens.map(allergenLabel).join(', ')}</div>}
      {order.payments?.some((p) => p.kind === 'meal_voucher') && (
        // À reporter tel quel dans la caisse : deux modes de règlement distincts.
        <div className="when">
          Payé en ligne :{' '}
          {order.payments.map((p, i) => (
            <span key={i}>{i > 0 && ' + '}<span className="mono">{fmtPrice(p.amountCents)}</span> {p.kind === 'meal_voucher' ? 'titre-restaurant' : 'CB'}</span>
          ))}
        </div>
      )}

      {order.status === 'scheduled' && (
        <div className="when">
          Lancer à <span className="mono">{fmtTime(order.launchAt)}</span> · prêt pour <span className="mono">{fmtTime(expected)}</span>
        </div>
      )}
      {order.status === 'to_launch' && (
        <>
          <div className="row between" style={{ marginTop: 10 }}>
            <span className="when" style={{ marginTop: 0 }}>Prêt pour <span className="mono">{fmtTime(expected)}</span></span>
            <span className="countdown" aria-label={`Client attendu dans ${left} minutes`}>{left}&nbsp;min</span>
          </div>
          <button className="btn urgent block" onClick={() => advance(order)}>Lancer</button>
        </>
      )}
      {order.status === 'preparing' && (
        <>
          <div className="row between" style={{ marginTop: 10 }}>
            <span className="when" style={{ marginTop: 0 }}>Prêt pour <span className="mono">{fmtTime(expected)}</span></span>
            <span className="countdown" aria-label={`Client attendu dans ${left} minutes`}>{left}&nbsp;min</span>
          </div>
          <button className="btn ready block" onClick={() => advance(order)}>Prête</button>
        </>
      )}
      {order.status === 'ready' && (
        <>
          <div style={{ marginTop: 10 }}>
            {order.arrivedAt ? (
              <span className="chip dark">Client arrivé</span>
            ) : late ? (
              <span className="chip urgent">Retard de plus de 15 min · appeler {order.customer.phone || 'le client'}</span>
            ) : (
              <span className="when">Arrivée prévue <span className="mono">{fmtTime(expected)}</span></span>
            )}
          </div>
          <button className="btn block" onClick={() => advance(order)} disabled={manualRegister && !order.cashedInRegister}>
            Remise au client
          </button>
          {manualRegister && !order.cashedInRegister && <p className="small" style={{ margin: '6px 0 0' }}>Cochez d'abord « Encaissée dans la caisse ».</p>}
        </>
      )}
      {manualRegister && order.status !== 'scheduled' && (
        <label className="check">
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
