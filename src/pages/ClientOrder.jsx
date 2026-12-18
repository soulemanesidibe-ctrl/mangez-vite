import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Logo from '../components/Logo.jsx'
import { NotFound, TicketSkeleton } from '../components/Loading.jsx'
import StampCard from '../components/StampCard.jsx'
import { getCardToken, setCardToken } from '../lib/cardStore.js'
import { cardStatus, loyaltySettings, rewardLabel } from '../lib/loyalty.js'
import StripePay, { onlinePaymentsConfigured } from '../components/StripePay.jsx'
import { allergenLabel } from '../lib/allergens.js'
import { api } from '../lib/api/index.js'
import { counterProposal, readyOptions } from '../lib/engine.js'
import { fmtPrice, fmtTime, minutesUntil, plural } from '../lib/format.js'
import { MEAL_VOUCHER_DAILY_CAP_CENTS, mealVoucherCents } from '../lib/payment.js'
import { useData } from '../lib/useData.js'
import { useNow } from '../lib/useStore.js'

// Ordre d'une carte de restaurant, quel que soit l'ordre de la base.
const CATEGORY_ORDER = ['Entrées', 'Plats', 'Accompagnements', 'Desserts', 'Boissons']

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
  const [intent, setIntent] = useState(null)
  const [partIndex, setPartIndex] = useState(0)
  const [useMeal, setUseMeal] = useState(false)
  const [mealEuros, setMealEuros] = useState('')
  // Avantages : carte de fidélité gardée sur ce téléphone, code entreprise voisine.
  const [card, setCard] = useState(null)
  const [priced, setPriced] = useState(null)
  const [companyCode, setCompanyCode] = useState('')
  const [useReward, setUseReward] = useState(false)
  const [benefitError, setBenefitError] = useState(null)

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

  const subtotal = lines.reduce((s, l) => s + l.priceCents * l.qty, 0)
  // Prix affiché = prix payé : le total vient du serveur dès qu'une remise est appliquée.
  const total = priced?.total ?? subtotal
  const loyalty = loyaltySettings(restaurant)
  const cardState = card ? cardStatus(card, { ...loyalty, ...card.loyalty }, now) : null
  const count = lines.reduce((s, l) => s + l.qty, 0)
  const options = lines.length ? readyOptions({ restaurant, orders, lines, nowMs: now }) : []
  const rank = (c) => (CATEGORY_ORDER.indexOf(c) + 1 || 99)
  const categories = [...new Set(restaurant.menu.map((m) => m.category))].sort((a, b) => rank(a) - rank(b))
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
      setPriced(null)
      setUseReward(false)
      setStep('pay')
      await loadCard(res.ref)
    } catch {
      setRefusal({ reason: 'network' })
    } finally {
      setBusy(false)
    }
  }

  async function loadCard(ref) {
    const token = getCardToken(slug)
    if (!token || !loyalty.enabled) return
    const c = await api.loyaltyCard(token).catch(() => null)
    if (!c) {
      setCardToken(slug, null)
      return
    }
    setCard(c)
    // Rattache la commande à la carte : le passage sera compté au paiement.
    const res = await api.applyBenefits(ref, { cardToken: token, companyCode: '', useReward: false }).catch(() => null)
    if (res?.ok) setPriced(res)
  }

  async function applyBenefits(next = {}) {
    const opts = { cardToken: card?.token ?? null, companyCode, useReward, ...next }
    setBenefitError(null)
    try {
      const res = await api.applyBenefits(held.ref, opts)
      if (!res.ok) {
        if (res.reason === 'unknown_code') setBenefitError('Code entreprise inconnu ou expiré.')
        else if (res.reason === 'not_held') expired()
        return
      }
      setPriced(res)
      if (opts.useReward && !res.rewardDiscount) {
        setUseReward(false)
        setBenefitError(res.reason === 'min_amount' ? 'Ajoutez un article : le reste à payer doit dépasser 0,50 € pour utiliser la récompense.' : 'Récompense indisponible.')
      }
    } catch {
      setBenefitError('Connexion impossible. Réessayez.')
    }
  }

  async function back() {
    if (held) await api.cancelHeld(held.ref).catch(() => {})
    setHeld(null)
    setIntent(null)
    setPartIndex(0)
    setPriced(null)
    reloadLoads()
    setStep(step === 'pay' ? 'time' : 'menu')
  }

  const online = restaurant.paymentsEnabled && onlinePaymentsConfigured
  const payMode = online ? 'online' : restaurant.allowTestPayments ? 'test' : 'none'

  const mealMax = Math.min(MEAL_VOUCHER_DAILY_CAP_CENTS, total)
  const mealCents = online && restaurant.mealVouchersEnabled && useMeal ? mealVoucherCents(mealEuros, total) : 0

  async function changeSplit() {
    await api.cancelPayment(held.ref)
    setIntent(null)
    setPartIndex(0)
  }

  function expired() {
    setHeld(null)
    setIntent(null)
    setStep('time')
    setRefusal({ reason: 'hold_expired' })
  }

  async function pay(e) {
    e.preventDefault()
    setBusy(true)
    try {
      if (payMode === 'online') {
        // Crée le paiement chez Stripe ; le formulaire de carte s'affiche ensuite.
        const res = await api.startPayment(held.ref, customer, mealCents)
        if (!res.ok) return res.reason === 'hold_expired' || res.reason === 'not_held' ? expired() : setRefusal({ reason: res.reason })
        setRefusal(null)
        setPartIndex(0)
        setIntent(res)
        return
      }
      const res = await api.payTest(held.ref, customer)
      if (!res.ok) return expired()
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
            {restaurant.orderingSuspended && (
              <div className="notice" role="status" style={{ marginTop: 12 }}>
                La commande en ligne est momentanément indisponible dans ce restaurant. La carte reste consultable.
              </div>
            )}
            <p style={{ margin: '12px 0 0' }}>Choisissez vos plats, puis l'heure à laquelle vous voulez les trouver prêts.</p>
            <Link className="btn sm ghost" style={{ marginTop: 12 }} to={`/r/${slug}/groupe`}>Commander pour le bureau, à plusieurs</Link>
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
            {refusal?.reason === 'hold_expired' && <div className="alert"><strong>Délai dépassé.</strong> L'horaire a été libéré et rien n'a été débité. Choisissez-en un à nouveau ci-dessous.</div>}
            {refusal?.reason === 'too_soon' && <div className="alert"><strong>Trop proche.</strong> La cuisine n'aura pas le temps de préparer votre commande pour cet horaire. Choisissez le suivant.</div>}
            {refusal?.reason === 'menu_changed' && <div className="alert"><strong>La carte vient de changer.</strong> Un plat n'est peut-être plus disponible. <button className="btn sm ghost" style={{ marginTop: 8 }} onClick={back}>Revoir le panier</button></div>}
            {refusal?.reason === 'network' && <div className="alert"><strong>Connexion impossible.</strong> Vérifiez votre réseau, puis touchez à nouveau l'horaire voulu.</div>}
            {refusal?.reason === 'suspended' && <div className="alert"><strong>Commande en ligne indisponible.</strong> Ce restaurant ne prend pas de commande en ligne pour le moment. Vous pouvez commander sur place.</div>}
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
          {priced?.companyDiscount > 0 && (
            <div className="row between">
              <span>Remise {priced.companyName}</span>
              <span className="mono">−{fmtPrice(priced.companyDiscount)}</span>
            </div>
          )}
          {priced?.rewardDiscount > 0 && (
            <div className="row between">
              <span>Fidélité : {rewardLabel({ ...loyalty, ...card?.loyalty })}</span>
              <span className="mono">−{fmtPrice(priced.rewardDiscount)}</span>
            </div>
          )}
          <div className="row between" style={{ fontWeight: 900 }}>
            <span>Total TTC</span>
            <span className="mono">{fmtPrice(total)}</span>
          </div>
          {!intent && (
            <details className="benefits" open={Boolean(card) || undefined}>
              <summary>Carte de fidélité, code entreprise</summary>
              <div className="stack" style={{ marginTop: 12 }}>
                {card && cardState && (
                  <>
                    <StampCard stamps={cardState.stamps} goal={cardState.goal} settings={{ ...loyalty, ...card.loyalty }} compact />
                    {cardState.rewardReady && (
                      <label className="check">
                        <input type="checkbox" checked={useReward} onChange={(e) => { setUseReward(e.target.checked); applyBenefits({ useReward: e.target.checked }) }} />
                        <span>Utiliser ma récompense maintenant</span>
                      </label>
                    )}
                  </>
                )}
                <div className="row" style={{ alignItems: 'flex-end' }}>
                  <label className="field grow">
                    <span>Code de votre entreprise</span>
                    <input className="input mono" autoCapitalize="characters" autoComplete="off" value={companyCode} onChange={(e) => setCompanyCode(e.target.value)} />
                  </label>
                  <button type="button" className="btn ghost" onClick={() => applyBenefits()} disabled={!companyCode.trim()}>Appliquer</button>
                </div>
                {benefitError && <div className="alert small" role="alert">{benefitError}</div>}
              </div>
            </details>
          )}
          <hr className="cut" />
          <div className="notice small">
            <strong>Allergènes de votre commande :</strong>{' '}
            {allergenSet.length ? allergenSet.map(allergenLabel).join(', ') : 'aucun des 14 allergènes réglementaires'}.
            <label className="check" style={{ marginTop: 6 }}>
              <input type="checkbox" disabled={!!intent} checked={allergensSeen} onChange={(e) => setAllergensSeen(e.target.checked)} />
              <span>J'ai pris connaissance des allergènes</span>
            </label>
          </div>
          <label className="field">
            <span>Prénom</span>
            <input className="input" required disabled={!!intent} autoComplete="given-name" value={customer.firstName} onChange={(e) => setCustomer({ ...customer, firstName: e.target.value })} />
          </label>
          <label className="field">
            <span>Téléphone (pour vous prévenir)</span>
            <input className="input" disabled={!!intent} type="tel" autoComplete="tel" inputMode="tel" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} />
          </label>
          {payMode === 'test' && (
            <div className="notice small">Restaurant de démonstration : paiement simulé, aucune carte n'est débitée.</div>
          )}
          {payMode === 'none' && (
            <div className="alert">Ce restaurant n'a pas encore activé le paiement en ligne. Commandez directement sur place.</div>
          )}
          {refusal?.reason === 'network' && <div className="alert">Connexion impossible. Réessayez.</div>}
          {refusal?.reason === 'stripe_error' && <div className="alert">Le service de paiement ne répond pas. Réessayez dans un instant.</div>}
          {refusal?.reason === 'payments_disabled' && <div className="alert">Le paiement en ligne de ce restaurant est momentanément indisponible.</div>}
          {(refusal?.reason === 'meal_vouchers_unavailable' || refusal?.reason === 'meal_vouchers_disabled') && (
            <div className="alert">Le paiement par titre-restaurant est indisponible pour le moment. Réglez par carte bancaire.</div>
          )}
          {online && restaurant.mealVouchersEnabled && !intent && (
            <div className="notice small stack">
              <label className="check">
                <input type="checkbox" checked={useMeal} onChange={(e) => { setUseMeal(e.target.checked); if (!mealEuros) setMealEuros((mealMax / 100).toFixed(2).replace('.', ',')) }} />
                <span>Payer une partie avec ma carte titre-restaurant</span>
              </label>
              {useMeal && (
                <>
                  <label className="field">
                    <span>Montant en titre-restaurant (25 € maximum par jour)</span>
                    <input className="input mono" inputMode="decimal" value={mealEuros} onChange={(e) => setMealEuros(e.target.value)} />
                  </label>
                  <span>
                    Titre-restaurant <span className="mono">{fmtPrice(mealCents)}</span> · carte bancaire{' '}
                    <span className="mono">{fmtPrice(total - mealCents)}</span>. Les montants sont réservés maintenant et débités au lancement en cuisine.
                  </span>
                </>
              )}
            </div>
          )}
          {!intent && payMode !== 'none' && (
            <button className="btn block" type="submit" disabled={!allergensSeen || !customer.firstName.trim() || busy}>
              {payMode === 'online' ? 'Continuer vers le paiement' : `Payer ${fmtPrice(total)}`}
            </button>
          )}
          {!intent && payMode !== 'none' && (!allergensSeen || !customer.firstName.trim()) && (
            <p className="small muted" style={{ margin: 0 }}>Cochez les allergènes et indiquez votre prénom pour continuer.</p>
          )}
        </form>
      )}

      {step === 'pay' && held && intent && intent.parts[partIndex] && (
        <section className="ticket stack" style={{ marginTop: 12 }}>
          <div className="row between">
            <strong>
              {intent.parts.length > 1 && `${partIndex + 1}/${intent.parts.length} · `}
              {intent.parts[partIndex].kind === 'meal_voucher' ? 'Carte titre-restaurant' : 'Carte bancaire'}
            </strong>
            {intent.parts.length > 1 && <button type="button" className="btn sm ghost" onClick={changeSplit}>Modifier la répartition</button>}
          </div>
          {intent.parts.length > 1 && (
            <div className="small">
              Reste à payer :{' '}
              <span className="mono">{fmtPrice(intent.parts.slice(partIndex).reduce((t, p) => t + p.amountCents, 0))}</span>
            </div>
          )}
          <StripePay
            key={intent.parts[partIndex].clientSecret}
            account={intent.account}
            clientSecret={intent.parts[partIndex].clientSecret}
            totalCents={intent.parts[partIndex].amountCents}
            returnUrl={`${window.location.origin}/suivi/${held.ref}`}
            onPaid={() => (partIndex + 1 < intent.parts.length ? setPartIndex(partIndex + 1) : navigate(`/suivi/${held.ref}`))}
          />
        </section>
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
