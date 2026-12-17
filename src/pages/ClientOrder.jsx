import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import Logo from '../components/Logo.jsx'
import { NotFound, TicketSkeleton } from '../components/Loading.jsx'
import { allergenLabel } from '../lib/allergens.js'
import { api } from '../lib/api/index.js'
import { counterProposal, readyOptions } from '../lib/engine.js'
import { fmtPrice, fmtTime, minutesUntil, plural } from '../lib/format.js'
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

  // Chaque étape repart du haut : sur mobile, on ne doit pas arriver au milieu de la liste des horaires.
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [step])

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

  if (loading) return <TicketSkeleton label="Chargement de la carte…" />
  if (!restaurant) return <NotFound title="Restaurant introuvable"><p className="muted">Vérifiez le lien reçu ou scanné : il ne correspond à aucun restaurant ouvert à la commande.</p></NotFound>

  const total = lines.reduce((s, l) => s + l.priceCents * l.qty, 0)
  const count = lines.reduce((s, l) => s + l.qty, 0)
  const options = lines.length ? readyOptions({ restaurant, orders, lines, nowMs: now }) : []
  const categories = [...new Set(restaurant.menu.map((m) => m.category))]
  const setQty = (id, d) => setCart((c) => ({ ...c, [id]: Math.max(0, (c[id] ?? 0) + d) }))
  const earliest = options.find((o) => o.ok)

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
      <Steps step={step} />

      {step === 'menu' && (
        <>
          {categories.length > 2 && (
            <nav className="catnav no-print" aria-label="Rubriques de la carte">
              {categories.map((cat) => <a key={cat} href={`#cat-${slugify(cat)}`}>{cat}</a>)}
            </nav>
          )}
          <section className="ticket">
            <h1 style={{ margin: '0 0 4px' }}>{restaurant.name}</h1>
            <p className="muted small" style={{ margin: 0 }}>{restaurant.address}</p>
            <p style={{ margin: '12px 0 0' }}>Choisissez vos plats, puis l'heure à laquelle vous voulez les trouver prêts.</p>
            {categories.map((cat) => (
              <div key={cat} id={`cat-${slugify(cat)}`}>
                <hr className="cut" />
                <h2 className="upper" style={{ margin: 0 }}>{cat}</h2>
                {restaurant.menu.filter((m) => m.category === cat).map((m) => (
                  <MenuItem key={m.id} item={m} qty={cart[m.id] ?? 0} onChange={(d) => setQty(m.id, d)} />
                ))}
              </div>
            ))}
          </section>
        </>
      )}

      {step === 'time' && (
        <section className="ticket stack" aria-busy={busy}>
          <button className="btn sm ghost" onClick={back}>← Modifier le panier</button>
          <h1 style={{ margin: 0 }}>Quand passez-vous ?</h1>
          <div className="seg" role="group" aria-label="Mode de remise">
            <button aria-pressed={mode === 'emporter'} onClick={() => setMode('emporter')}>À emporter</button>
            <button aria-pressed={mode === 'sur_place'} onClick={() => setMode('sur_place')}>Sur place</button>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            L'heure choisie est celle où votre commande sera prête. La cuisine la lance juste avant, pour que ce soit chaud à votre arrivée.
          </p>
          <div aria-live="assertive">
            {refusal?.reason === 'full' && <Refusal refusal={refusal} onPick={reserve} />}
            {refusal?.reason === 'hold_expired' && <div className="alert"><strong>Délai dépassé.</strong> Votre horaire n'a été gardé que 5 minutes. Choisissez-en un à nouveau.</div>}
            {refusal?.reason === 'too_soon' && <div className="alert"><strong>Trop proche.</strong> La cuisine n'aura pas le temps de préparer votre commande pour cet horaire. Choisissez le suivant.</div>}
            {refusal?.reason === 'menu_changed' && <div className="alert"><strong>La carte vient de changer.</strong> Un plat n'est peut-être plus disponible. <button className="btn sm ghost" style={{ marginTop: 8 }} onClick={back}>Revoir le panier</button></div>}
            {refusal?.reason === 'network' && <div className="alert"><strong>Connexion impossible.</strong> Vérifiez votre réseau, puis touchez à nouveau l'horaire voulu.</div>}
          </div>
          {busy && <p className="small" role="status" style={{ margin: 0 }}>Réservation de l'horaire…</p>}
          {options.length === 0 ? (
            <div className="notice">Plus aucun horaire aujourd'hui. Le restaurant reprend les commandes au prochain service.</div>
          ) : (
            <>
              {earliest && (
                <button className="earliest" disabled={busy} onClick={() => reserve(earliest.readyMs)}>
                  <span>
                    <span className="small" style={{ display: 'block' }}>Le plus tôt possible</span>
                    <strong>Prêt à</strong>
                  </span>
                  <span className="big">{fmtTime(earliest.readyMs)}</span>
                </button>
              )}
              <h2 style={{ margin: '20px 0 0', fontSize: 18 }}>Ou choisissez votre heure</h2>
              {groupByHour(options).map(([hour, list]) => (
                <div className="hourgroup" key={hour}>
                  <h3>{hour}</h3>
                  <div className="times">
                    {list.map((o) => (
                      <button key={o.readyMs} className="time" disabled={!o.ok || busy} aria-pressed={readyMs === o.readyMs} onClick={() => reserve(o.readyMs)}>
                        {fmtTime(o.readyMs)}
                        {!o.ok && <span className="sr-only"> (complet)</span>}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {options.some((o) => !o.ok) && <p className="small muted" style={{ margin: 0 }}>Les horaires barrés sont complets.</p>}
            </>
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
            {earliest && <div className="hint">Prêt au plus tôt à <span className="mono" style={{ fontWeight: 700 }}>{fmtTime(earliest.readyMs)}</span></div>}
            <button className="btn block lg" onClick={() => setStep('time')}>
              <span>Choisir l'heure <span className="small" style={{ fontWeight: 400 }}>· {plural(count, 'article')}</span></span>
              <span className="mono">{fmtPrice(total)}</span>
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
      <strong>La cuisine est complète à {fmtTime(refusal.readyMs)}.</strong>
      {before || after ? (
        <>
          <span>Elle peut vous servir à :</span>
          <div className="duo">
            {before && <button className="btn" onClick={() => onPick(before)}>Plus tôt · <span className="mono">{fmtTime(before)}</span></button>}
            {after && <button className="btn" onClick={() => onPick(after)}>Plus tard · <span className="mono">{fmtTime(after)}</span></button>}
          </div>
        </>
      ) : (
        <span>Aucun horaire libre dans l'heure autour. Choisissez une heure plus loin dans la liste.</span>
      )}
    </div>
  )
}

function Steps({ step }) {
  const all = [['menu', 'Plats'], ['time', 'Heure'], ['pay', 'Paiement']]
  const at = all.findIndex(([id]) => id === step)
  return (
    <ol className="steps" aria-label={`Étape ${at + 1} sur ${all.length}`}>
      {all.map(([id, label], i) => (
        <li key={id} className={i < at ? 'done' : ''} aria-current={i === at ? 'step' : undefined}>{i + 1}. {label}</li>
      ))}
    </ol>
  )
}

function MenuItem({ item: m, qty, onChange }) {
  return (
    <div className={`item ${m.available ? '' : 'soldout'} ${qty ? 'in-cart' : ''}`}>
      <div className="grow">
        <div className="name">{m.name}</div>
        <div className="mono price">{fmtPrice(m.priceCents)}</div>
        <div className="meta">
          {m.allergens.length ? <>Contient : <strong>{m.allergens.map(allergenLabel).join(', ')}</strong></> : 'Aucun des 14 allergènes réglementaires'}
        </div>
        {m.meatOrigin && <div className="meta">Origine : {m.meatOrigin}</div>}
      </div>
      {!m.available ? (
        <span className="chip dashed">Épuisé</span>
      ) : qty === 0 ? (
        <button className="add" aria-label={`Ajouter ${m.name}`} onClick={() => onChange(1)}>Ajouter</button>
      ) : (
        <div className="qty" role="group" aria-label={`Quantité de ${m.name}`}>
          <button aria-label={`Retirer un ${m.name}`} onClick={() => onChange(-1)}>−</button>
          <output aria-live="polite">{qty}</output>
          <button aria-label={`Ajouter un ${m.name}`} onClick={() => onChange(1)}>+</button>
        </div>
      )}
    </div>
  )
}

const slugify = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')

const hourFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit' })
function groupByHour(options) {
  const groups = new Map()
  for (const o of options) {
    const h = `${hourFmt.format(o.readyMs).replace(/\D/g, '')}\u00a0h`
    if (!groups.has(h)) groups.set(h, [])
    groups.get(h).push(o)
  }
  return [...groups]
}
