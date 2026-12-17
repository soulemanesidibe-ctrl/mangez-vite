import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import Logo from '../components/Logo.jsx'
import { allergenLabel } from '../lib/allergens.js'
import { api } from '../lib/api/index.js'
import { counterProposal, readyOptions } from '../lib/engine.js'
import { fmtPrice, fmtTime, minutesUntil } from '../lib/format.js'
import { useData } from '../lib/useData.js'
import { useNow } from '../lib/useStore.js'

const localWatch = api.mode === 'local' ? (cb) => api.watch(null, cb) : undefined

export default function ClientOrder() {
  const { slug } = useParams()
  const now = useNow(15000)
  const { data: restaurant, loading } = useData(() => api.loadRestaurant(slug), [slug], { watch: localWatch, poll: 60000 })
  const { data: orders = [], reload: reloadLoads } = useData(
    () => (restaurant ? api.loadPublicOrders(restaurant) : []),
    [restaurant?.id],
    { watch: localWatch, poll: 20000 },
  )
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const [cart, setCart] = useState({})
  const [step, setStep] = useState('menu')
  const [mode, setMode] = useState('emporter')
  const [readyMs, setReadyMs] = useState(null)
  const [refusal, setRefusal] = useState(null)
  const [held, setHeld] = useState(null)
  const [customer, setCustomer] = useState({ firstName: '', phone: '' })
  const [allergensSeen, setAllergensSeen] = useState(false)

  const lines = useMemo(
    () =>
      Object.entries(cart)
        .filter(([, q]) => q > 0)
        .map(([itemId, qty]) => {
          const it = restaurant?.menu.find((m) => m.id === itemId)
          return { itemId, qty, name: it?.name, priceCents: it?.priceCents ?? 0, allergens: it?.allergens ?? [], meatOrigin: it?.meatOrigin ?? '' }
        }),
    [cart, restaurant],
  )

  if (loading) return <main className="client"><p>Chargement…</p></main>
  if (!restaurant) return <main className="client"><p>Restaurant introuvable.</p></main>

  const total = lines.reduce((s, l) => s + l.priceCents * l.qty, 0)
  const count = lines.reduce((s, l) => s + l.qty, 0)
  const options = lines.length ? readyOptions({ restaurant, orders, lines, nowMs: now }) : []
  const categories = [...new Set(restaurant.menu.map((m) => m.category))]
  const setQty = (id, d) => setCart((c) => ({ ...c, [id]: Math.max(0, (c[id] ?? 0) + d) }))

  async function reserve(ms) {
    setBusy(true)
    try {
      const res = await api.placeOrder({ restaurant, lines, readyMs: ms, mode, customer: { firstName: '-', phone: '' } })
      if (!res.ok) {
        // Créneau rempli entre-temps : on relit la charge pour proposer les horaires libres les plus proches.
        const fresh = await api.loadPublicOrders(restaurant)
        reloadLoads()
        const proposal = res.reason === 'full' ? counterProposal({ restaurant, orders: fresh, lines, readyMs: ms, nowMs: Date.now() }) : null
        setRefusal({ reason: res.reason, proposal, readyMs: ms })
        return
      }
      setRefusal(null)
      setReadyMs(ms)
      setHeld(res)
      setStep('pay')
    } catch {
      setRefusal({ reason: 'network' })
    } finally {
      setBusy(false)
    }
  }

  async function back() {
    if (held) await api.cancelHeld(held.ref).catch(() => {})
    setHeld(null)
    reloadLoads()
    setStep(step === 'pay' ? 'time' : 'menu')
  }

  async function pay(e) {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await api.payTest(held.ref, customer)
      if (!res.ok) {
        setHeld(null)
        setStep('time')
        setRefusal({ reason: 'hold_expired' })
        return
      }
      navigate(`/suivi/${held.ref}`)
    } catch {
      setRefusal({ reason: 'network' })
    } finally {
      setBusy(false)
    }
  }

  const allergenSet = [...new Set(lines.flatMap((l) => l.allergens))]

  return (
    <main className="client">
      <header>
        <Logo />
        <span className="small muted">{restaurant.name}</span>
      </header>

      {step === 'menu' && (
        <section className="ticket">
          <h1 style={{ margin: '0 0 4px' }}>{restaurant.name}</h1>
          <p className="muted small" style={{ margin: 0 }}>{restaurant.address}</p>
          {restaurant.orderingSuspended && (
            <div className="notice" role="status" style={{ marginTop: 12 }}>
              La commande en ligne est momentanément indisponible dans ce restaurant. La carte reste consultable.
            </div>
          )}
          <p style={{ margin: '12px 0 0' }}>Choisissez vos plats, puis l'heure à laquelle vous voulez les trouver prêts.</p>
          {restaurant.orderingSuspended && (
            <div className="notice" role="status" style={{ marginTop: 12 }}>
              La commande en ligne est momentanément indisponible dans ce restaurant. La carte reste consultable.
            </div>
          )}
          {categories.map((cat) => (
            <div key={cat}>
              <hr className="cut" />
              <h2 className="upper" style={{ margin: 0 }}>{cat}</h2>
              {restaurant.menu.filter((m) => m.category === cat).map((m) => (
                <div className="item" key={m.id}>
                  <div className="grow">
                    <div style={{ fontWeight: 700 }}>{m.name}</div>
                    <div className="mono small">{fmtPrice(m.priceCents)}</div>
                    <div className="small muted">
                      Allergènes : {m.allergens.length ? m.allergens.map(allergenLabel).join(', ') : 'aucun des 14 allergènes réglementaires'}
                    </div>
                    {m.meatOrigin && <div className="small muted">Origine : {m.meatOrigin}</div>}
                  </div>
                  {m.available ? (
                    <div className="qty" aria-label={`Quantité ${m.name}`}>
                      <button aria-label={`Retirer ${m.name}`} onClick={() => setQty(m.id, -1)} disabled={!cart[m.id]}>−</button>
                      <span className="mono" aria-live="polite">{cart[m.id] ?? 0}</span>
                      <button aria-label={`Ajouter ${m.name}`} onClick={() => setQty(m.id, 1)}>+</button>
                    </div>
                  ) : (
                    <span className="chip">Épuisé</span>
                  )}
                </div>
              ))}
            </div>
          ))}
        </section>
      )}

      {step === 'time' && (
        <section className="ticket stack">
          <button className="btn sm ghost" onClick={back}>← Modifier le panier</button>
          <h1 style={{ margin: 0 }}>Sur place ou à emporter ?</h1>
          <div className="seg" role="group" aria-label="Mode de remise">
            <button aria-pressed={mode === 'emporter'} onClick={() => setMode('emporter')}>À emporter</button>
            <button aria-pressed={mode === 'sur_place'} onClick={() => setMode('sur_place')}>Sur place</button>
          </div>
          <hr className="cut" />
          <h2 style={{ margin: 0 }}>À quelle heure voulez-vous que ce soit prêt ?</h2>
          <p className="small muted" style={{ margin: 0 }}>
            L'heure affichée est celle où votre commande sera prête. Les horaires barrés sont complets.
          </p>
          {refusal?.reason === 'full' && <Refusal refusal={refusal} onPick={reserve} />}
          {refusal?.reason === 'hold_expired' && <div className="alert">Le délai de paiement de 5 minutes est dépassé. Choisissez à nouveau votre horaire.</div>}
          {refusal?.reason === 'too_soon' && <div className="alert">Cet horaire est trop proche pour préparer votre commande. Choisissez un horaire suivant.</div>}
          {refusal?.reason === 'menu_changed' && <div className="alert">La carte vient de changer (plat épuisé ?). Revenez au panier pour vérifier.</div>}
          {refusal?.reason === 'network' && <div className="alert">Connexion impossible. Vérifiez votre réseau et réessayez.</div>}
          {refusal?.reason === 'suspended' && <div className="alert">La commande en ligne est momentanément indisponible dans ce restaurant.</div>}
          {options.length === 0 ? (
            <div className="notice">Aucun horaire disponible pour le moment. Revenez pour le prochain service.</div>
          ) : (
            <div className="times">
              {options.map((o) => (
                <button key={o.readyMs} className="time" disabled={!o.ok || busy} aria-pressed={readyMs === o.readyMs} onClick={() => reserve(o.readyMs)}>
                  {fmtTime(o.readyMs)}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {step === 'pay' && held && (
        <form className="ticket stack" onSubmit={pay}>
          <button type="button" className="btn sm ghost" onClick={back}>← Changer d'horaire</button>
          <div>
            <div className="upper muted">Prêt à</div>
            <div className="big-time">{fmtTime(readyMs)}</div>
            <div className="small muted">
              {mode === 'emporter' ? 'À emporter, au comptoir' : 'Sur place, servi à votre arrivée'} · horaire réservé encore{' '}
              {Math.max(0, minutesUntil(held.holdUntil, now))} min
            </div>
          </div>
          <hr className="cut" />
          {lines.map((l) => (
            <div className="row between" key={l.itemId}>
              <span>{l.qty} × {l.name}</span>
              <span className="mono">{fmtPrice(l.priceCents * l.qty)}</span>
            </div>
          ))}
          <div className="row between" style={{ fontWeight: 900 }}>
            <span>Total TTC</span>
            <span className="mono">{fmtPrice(total)}</span>
          </div>
          <hr className="cut" />
          <div className="notice small">
            <strong>Allergènes de votre commande :</strong>{' '}
            {allergenSet.length ? allergenSet.map(allergenLabel).join(', ') : 'aucun des 14 allergènes réglementaires'}.
            <label className="row" style={{ marginTop: 10 }}>
              <input type="checkbox" checked={allergensSeen} onChange={(e) => setAllergensSeen(e.target.checked)} />
              <span>J'ai pris connaissance des allergènes</span>
            </label>
          </div>
          <label className="field">
            <span>Prénom</span>
            <input className="input" required autoComplete="given-name" value={customer.firstName} onChange={(e) => setCustomer({ ...customer, firstName: e.target.value })} />
          </label>
          <label className="field">
            <span>Téléphone (pour vous prévenir)</span>
            <input className="input" type="tel" autoComplete="tel" inputMode="tel" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} />
          </label>
          <div className="notice small">Paiement de test : aucune carte n'est débitée. Le prestataire de paiement agréé sera branché ensuite.</div>
          {refusal?.reason === 'network' && <div className="alert">Connexion impossible. Réessayez.</div>}
          <button className="btn block" type="submit" disabled={!allergensSeen || !customer.firstName || busy}>
            Payer {fmtPrice(total)}
          </button>
        </form>
      )}

      {step === 'menu' && count > 0 && (
        <div className="cartbar no-print">
          <div className="inner">
            <button className="btn block" onClick={() => setStep('time')}>
              Choisir l'heure · {count} article{count > 1 ? 's' : ''} · <span className="mono">{fmtPrice(total)}</span>
            </button>
          </div>
        </div>
      )}
    </main>
  )
}

function Refusal({ refusal, onPick }) {
  const { before, after } = refusal.proposal ?? {}
  return (
    <div className="alert stack" role="alert">
      <strong>{fmtTime(refusal.readyMs)} est complet.</strong>
      {before || after ? (
        <>
          <span>Nous pouvons vous servir à :</span>
          <div className="row wrap">
            {before && <button className="btn sm" onClick={() => onPick(before)}>{fmtTime(before)}</button>}
            {after && <button className="btn sm" onClick={() => onPick(after)}>{fmtTime(after)}</button>}
          </div>
        </>
      ) : (
        <span>Aucun horaire libre dans l'heure qui entoure. Choisissez un autre service.</span>
      )}
    </div>
  )
}
