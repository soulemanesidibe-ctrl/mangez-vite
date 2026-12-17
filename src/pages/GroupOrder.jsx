import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Logo from '../components/Logo.jsx'
import StripePay, { onlinePaymentsConfigured } from '../components/StripePay.jsx'
import { allergenLabel } from '../lib/allergens.js'
import { api } from '../lib/api/index.js'
import { getCardToken, getMemberToken, setMemberToken } from '../lib/cardStore.js'
import { counterProposal, readyOptions } from '../lib/engine.js'
import { fmtPrice, fmtTime, minutesUntil } from '../lib/format.js'
import { useData } from '../lib/useData.js'
import { useNow } from '../lib/useStore.js'

const localWatch = api.mode === 'local' ? (cb) => api.watch(null, cb) : undefined
const CATEGORY_ORDER = ['Entrées', 'Plats', 'Accompagnements', 'Desserts', 'Boissons']

// Création d'une commande groupée : l'organisateur choisit qui paie.
export function GroupStart() {
  const { slug } = useParams()
  const navigate = useNavigate()
  const { data: restaurant, loading } = useData(() => api.loadRestaurant(slug), [slug])
  const [form, setForm] = useState({ firstName: '', payMode: 'split' })
  const [error, setError] = useState(null)
  if (loading) return <main className="client"><p>Chargement…</p></main>
  if (!restaurant) return <main className="client"><p>Restaurant introuvable.</p></main>

  async function submit(e) {
    e.preventDefault()
    setError(null)
    const res = await api.groupCreate(restaurant, form.firstName.trim(), form.payMode).catch(() => ({ ok: false }))
    if (!res.ok) return setError('Création impossible. Réessayez.')
    setMemberToken(res.groupToken, res.memberToken)
    navigate(`/groupe/${res.groupToken}`)
  }

  return (
    <main className="client">
      <header><Logo /><span className="small muted">{restaurant.name}</span></header>
      <form className="ticket stack" onSubmit={submit}>
        <Link className="btn sm ghost" to={`/r/${slug}`}>← Commande individuelle</Link>
        <h1 style={{ margin: 0 }}>Commande groupée du bureau</h1>
        <ol className="small" style={{ margin: 0, paddingLeft: 20 }}>
          <li>Vous partagez un lien avec vos collègues.</li>
          <li>Chacun choisit ses plats, avec ses allergènes.</li>
          <li>Vous choisissez l'heure : tout est prêt en même temps.</li>
        </ol>
        <label className="field">
          <span>Votre prénom</span>
          <input className="input" required autoComplete="given-name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
        </label>
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>Qui paie ?</legend>
          <label className="check">
            <input type="radio" name="pay" checked={form.payMode === 'split'} onChange={() => setForm({ ...form, payMode: 'split' })} />
            <span><strong>Chacun sa part.</strong> Idéal avec les cartes titres-restaurant, qui ne paient que le repas de leur titulaire.</span>
          </label>
          <label className="check">
            <input type="radio" name="pay" checked={form.payMode === 'organizer'} onChange={() => setForm({ ...form, payMode: 'organizer' })} />
            <span><strong>Je paie pour tout le monde.</strong> Un seul paiement.</span>
          </label>
        </fieldset>
        {error && <div className="alert" role="alert">{error}</div>}
        <button className="btn block" type="submit" disabled={!form.firstName.trim()}>Créer et obtenir le lien</button>
      </form>
    </main>
  )
}

export default function GroupOrder() {
  const { token } = useParams()
  const [memberToken, setMember] = useState(() => getMemberToken(token))
  const now = useNow(5000)
  const { data: view, loading, reload } = useData(
    () => (memberToken ? api.groupView(token, memberToken) : null),
    [token, memberToken],
    { watch: localWatch, poll: 5000 },
  )

  if (!memberToken) return <JoinGroup token={token} onJoined={setMember} />
  if (loading) return <main className="client"><p>Chargement…</p></main>
  if (!view) return <JoinGroup token={token} onJoined={setMember} />
  return <GroupBoard view={view} token={token} memberToken={memberToken} now={now} reload={reload} />
}

function JoinGroup({ token, onJoined }) {
  const [firstName, setFirstName] = useState('')
  const [error, setError] = useState(null)
  async function submit(e) {
    e.preventDefault()
    const res = await api.groupJoin(token, firstName.trim()).catch(() => ({ ok: false }))
    if (!res.ok) return setError(res.reason === 'closed' ? 'Cette commande est déjà partie en réservation : demandez à l\u2019organisateur.' : 'Lien invalide ou commande pleine.')
    setMemberToken(token, res.memberToken)
    onJoined(res.memberToken)
  }
  return (
    <main className="client">
      <header><Logo /></header>
      <form className="ticket stack" onSubmit={submit}>
        <h1 style={{ margin: 0 }}>Rejoindre la commande du bureau</h1>
        <label className="field">
          <span>Votre prénom (affiché aux collègues et sur le bon de cuisine)</span>
          <input className="input" required autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
        </label>
        {error && <div className="alert" role="alert">{error}</div>}
        <button className="btn block" type="submit" disabled={!firstName.trim()}>Rejoindre</button>
      </form>
    </main>
  )
}

function GroupBoard({ view, token, memberToken, now, reload }) {
  const { data: restaurant } = useData(() => api.loadRestaurant(view.restaurantSlug), [view.restaurantSlug])
  const me = view.members.find((m) => m.isMe)
  const isOrganizer = me?.isOrganizer
  const link = `${window.location.origin}/groupe/${token}`
  const [copied, setCopied] = useState(false)
  const subtotal = view.members.reduce((s, m) => s + m.lines.reduce((t, l) => t + l.priceCents * l.qty, 0), 0)
  const people = view.members.filter((m) => m.lines.length).length

  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: `Commande ${view.restaurantName}`, text: 'Ajoute ton déjeuner à la commande du bureau :', url: link })
      else {
        await navigator.clipboard.writeText(link)
        setCopied(true)
      }
    } catch {
      /* partage annulé */
    }
  }

  return (
    <main className="client">
      <header><Logo /><span className="small muted">{view.restaurantName}</span></header>
      <section className="ticket stack">
        <div className="upper muted">Commande groupée · {view.payMode === 'split' ? 'chacun sa part' : 'payée par l\u2019organisateur'}</div>
        <h1 style={{ margin: 0 }}>
          {people} personne{people > 1 ? 's' : ''} · <span className="mono">{fmtPrice(view.total ?? subtotal)}</span>
        </h1>
        {view.status === 'open' && (
          <div className="row wrap">
            <button className="btn sm" onClick={share}>Partager le lien</button>
            <span className="small muted mono" style={{ wordBreak: 'break-all' }}>{link}</span>
            {copied && <span className="small" role="status">Lien copié.</span>}
          </div>
        )}
        {view.status === 'paid' && (
          <div className="notice" role="status">
            Tout est payé. Commande prête à <strong className="mono">{fmtTime(view.readyMs)}</strong>.{' '}
            <Link to={`/suivi/${view.orderToken}`}>Suivre la commande</Link>
          </div>
        )}
        {view.status === 'cancelled' && (
          <div className="alert">Le délai de paiement est dépassé et la réservation a été annulée. Les parts déjà payées seront remboursées par le restaurant.</div>
        )}
        <hr className="cut" />
        <ul className="members">
          {view.members.map((m) => (
            <li key={m.id}>
              <div className="row between">
                <strong>{m.firstName}{m.isOrganizer ? ' · organise' : ''}{m.isMe ? ' (vous)' : ''}</strong>
                {view.status !== 'open' && m.shareCents > 0 && (
                  <span className={`chip ${m.paid ? 'ready' : ''}`}>{m.paid ? 'Payé' : 'À payer'} · <span className="mono">{fmtPrice(m.shareCents)}</span></span>
                )}
              </div>
              {m.lines.length ? (
                <div className="small">{m.lines.map((l) => `${l.qty} × ${l.name}`).join(' · ')}</div>
              ) : (
                <div className="small muted">Pas encore choisi.</div>
              )}
            </li>
          ))}
        </ul>
      </section>

      {view.status === 'open' && restaurant && me && <MyBasket restaurant={restaurant} me={me} memberToken={memberToken} reload={reload} />}
      {view.status === 'open' && isOrganizer && restaurant && <Reserve restaurant={restaurant} view={view} memberToken={memberToken} reload={reload} now={now} />}
      {view.status === 'locked' && restaurant && <GroupPayment restaurant={restaurant} view={view} token={token} memberToken={memberToken} isOrganizer={isOrganizer} reload={reload} now={now} />}
    </main>
  )
}

function MyBasket({ restaurant, me, memberToken, reload }) {
  const initial = useMemo(() => Object.fromEntries(me.lines.map((l) => [l.itemId, l.qty])), [me.id])
  const [cart, setCart] = useState(initial)
  const [saved, setSaved] = useState(true)
  const rank = (c) => CATEGORY_ORDER.indexOf(c) + 1 || 99
  const categories = [...new Set(restaurant.menu.map((m) => m.category))].sort((a, b) => rank(a) - rank(b))
  const setQty = (id, d) => {
    setSaved(false)
    setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(20, (c[id] ?? 0) + d)) }))
  }
  const total = restaurant.menu.reduce((s, m) => s + (cart[m.id] ?? 0) * m.priceCents, 0)

  async function save() {
    const lines = Object.entries(cart).filter(([, q]) => q > 0).map(([itemId, qty]) => ({ itemId, qty }))
    await api.groupSetLines(memberToken, lines, getCardToken(restaurant.slug))
    setSaved(true)
    reload()
  }

  return (
    <section className="ticket" style={{ marginTop: 24 }}>
      <h2 style={{ margin: 0, fontSize: 18 }}>Mon déjeuner</h2>
      {categories.map((cat) => (
        <div key={cat}>
          <hr className="cut" />
          <h3 className="upper" style={{ margin: 0 }}>{cat}</h3>
          {restaurant.menu.filter((m) => m.category === cat && m.available).map((m) => (
            <div className="item" key={m.id}>
              <div className="grow">
                <div style={{ fontWeight: 700 }}>{m.name}</div>
                <div className="mono small">{fmtPrice(m.priceCents)}</div>
                <div className="small muted">Allergènes : {m.allergens.length ? m.allergens.map(allergenLabel).join(', ') : 'aucun des 14 allergènes réglementaires'}</div>
              </div>
              <div className="qty">
                <button aria-label={`Retirer ${m.name}`} onClick={() => setQty(m.id, -1)} disabled={!cart[m.id]}>−</button>
                <span className="mono" aria-live="polite">{cart[m.id] ?? 0}</span>
                <button aria-label={`Ajouter ${m.name}`} onClick={() => setQty(m.id, 1)}>+</button>
              </div>
            </div>
          ))}
        </div>
      ))}
      <button className="btn block" style={{ marginTop: 12 }} onClick={save} disabled={saved}>
        {saved ? 'Mon choix est enregistré' : <>Enregistrer mon choix · <span className="mono">{fmtPrice(total)}</span></>}
      </button>
    </section>
  )
}

function Reserve({ restaurant, view, memberToken, reload, now }) {
  const { data: orders = [] } = useData(() => api.loadPublicOrders(restaurant), [restaurant.id], { watch: localWatch, poll: 20000 })
  const [mode, setMode] = useState('emporter')
  const [code, setCode] = useState('')
  const [refusal, setRefusal] = useState(null)
  const [busy, setBusy] = useState(false)
  const lines = view.members.flatMap((m) => m.lines)
  const options = lines.length ? readyOptions({ restaurant, orders, lines, nowMs: now }) : []

  async function lock(readyMs) {
    setBusy(true)
    setRefusal(null)
    try {
      const res = await api.groupLock(memberToken, { readyMs, mode, companyCode: code })
      if (!res.ok) {
        const fresh = await api.loadPublicOrders(restaurant)
        setRefusal({ reason: res.reason, readyMs, proposal: res.reason === 'full' ? counterProposal({ restaurant, orders: fresh, lines, readyMs, nowMs: Date.now() }) : null })
        return
      }
      reload()
    } catch {
      setRefusal({ reason: 'network' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="ticket stack" style={{ marginTop: 24 }}>
      <h2 style={{ margin: 0, fontSize: 18 }}>Réserver l'heure pour tout le groupe</h2>
      <p className="small muted" style={{ margin: 0 }}>Quand tout le monde a choisi. Ensuite, les paniers ne changent plus et chacun a {restaurant.settings?.groupHoldMin ?? 15} minutes pour payer.</p>
      <div className="seg" role="group" aria-label="Mode de remise">
        <button aria-pressed={mode === 'emporter'} onClick={() => setMode('emporter')}>À emporter</button>
        <button aria-pressed={mode === 'sur_place'} onClick={() => setMode('sur_place')}>Sur place</button>
      </div>
      <label className="field">
        <span>Code de votre entreprise (facultatif)</span>
        <input className="input mono" autoCapitalize="characters" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
      </label>
      {refusal?.reason === 'unknown_code' && <div className="alert" role="alert">Code entreprise inconnu ou expiré.</div>}
      {refusal?.reason === 'full' && (
        <div className="alert stack" role="alert">
          <strong>{fmtTime(refusal.readyMs)} est complet pour un groupe de cette taille.</strong>
          <div className="row wrap">
            {refusal.proposal?.before && <button className="btn sm" onClick={() => lock(refusal.proposal.before)}>{fmtTime(refusal.proposal.before)}</button>}
            {refusal.proposal?.after && <button className="btn sm" onClick={() => lock(refusal.proposal.after)}>{fmtTime(refusal.proposal.after)}</button>}
          </div>
        </div>
      )}
      {refusal && !['full', 'unknown_code'].includes(refusal.reason) && <div className="alert" role="alert">Réservation impossible ({refusal.reason === 'empty' ? 'personne n\u2019a encore choisi' : 'réessayez'}).</div>}
      {lines.length === 0 ? (
        <div className="notice small">Ajoutez au moins un plat pour voir les horaires.</div>
      ) : (
        <div className="times">
          {options.map((o) => (
            <button key={o.readyMs} className="time" disabled={!o.ok || busy} onClick={() => lock(o.readyMs)}>{fmtTime(o.readyMs)}</button>
          ))}
        </div>
      )}
    </section>
  )
}

function GroupPayment({ restaurant, view, token, memberToken, isOrganizer, reload, now }) {
  const navigate = useNavigate()
  const [intent, setIntent] = useState(null)
  const [error, setError] = useState(null)
  const online = restaurant.paymentsEnabled && onlinePaymentsConfigured
  const unpaid = view.members.filter((m) => m.shareCents > 0 && !m.paid)
  const me = view.members.find((m) => m.isMe)
  const anyPaid = view.members.some((m) => m.paid)
  const payers = view.members.filter((m) => m.shareCents > 0)
  const paidCount = payers.filter((m) => m.paid).length
  const remaining = unpaid.reduce((sum, m) => sum + m.shareCents, 0)

  useEffect(() => {
    if (view.orderStatus === 'scheduled') navigate(`/suivi/${view.orderToken}`)
  }, [view.orderStatus])

  async function pay(member) {
    setError(null)
    if (online) {
      const res = await api.startGroupPayment(token, member.id)
      if (!res.ok) return setError(res.reason === 'hold_expired' ? 'Délai dépassé : l\u2019organisateur doit réserver à nouveau.' : 'Paiement indisponible pour le moment.')
      setIntent({ ...res, member })
      return
    }
    if (!restaurant.allowTestPayments) return setError('Ce restaurant n\u2019a pas encore activé le paiement en ligne.')
    const res = await api.groupPayTest(token, member.id)
    if (!res.ok) setError('Paiement refusé : le délai est peut-être dépassé.')
    reload()
  }

  async function cover() {
    const res = await api.groupCoverRest(memberToken)
    if (!res.ok) setError('Impossible : votre propre part est déjà en cours de paiement.')
    reload()
  }

  async function unlock() {
    const res = await api.groupUnlock(memberToken)
    if (!res.ok) setError('Quelqu\u2019un a déjà commencé à payer : l\u2019horaire ne peut plus changer.')
    reload()
  }

  return (
    <section className="ticket stack" style={{ marginTop: 24 }}>
      <div>
        <div className="upper muted">Prêt à</div>
        <div className="big-time">{fmtTime(view.readyMs)}</div>
        <div className="small muted">
          {view.mode === 'emporter' ? 'À emporter, au comptoir' : 'Sur place'} · horaire réservé encore {Math.max(0, minutesUntil(view.holdUntil, now))} min
        </div>
      </div>
      {view.discount > 0 && (
        <div className="row between small">
          <span>Remise {view.company?.name}</span>
          <span className="mono">−{fmtPrice(view.discount)}</span>
        </div>
      )}
      <div className="row between" style={{ fontWeight: 900 }}>
        <span>Total TTC du groupe</span>
        <span className="mono">{fmtPrice(view.total)}</span>
      </div>
      <div className="row between" aria-live="polite">
        <span>Reste à payer · {paidCount} sur {payers.length} ont payé</span>
        <span className="mono">{fmtPrice(remaining)}</span>
      </div>
      <div className="notice small">
        <strong>Allergènes :</strong> chacun les a vus en choisissant ses plats. Ils figurent aussi sur le bon de cuisine.
      </div>
      {restaurant.allowTestPayments && !online && <div className="notice small">Restaurant de démonstration : paiement simulé.</div>}
      {error && <div className="alert" role="alert">{error}</div>}

      {intent ? (
        <div className="stack">
          <strong>Part de {intent.member.firstName}</strong>
          <StripePay account={intent.account} clientSecret={intent.clientSecret} totalCents={intent.amountCents} returnUrl={window.location.href} onPaid={() => { setIntent(null); reload() }} />
        </div>
      ) : (
        <ul className="members">
          {unpaid.map((m) => (
            <li key={m.id} className="row between">
              <span>{m.firstName}{m.isMe ? ' (vous)' : ''} · <span className="mono">{fmtPrice(m.shareCents)}</span></span>
              <button className={`btn sm ${m.isMe ? '' : 'ghost'}`} onClick={() => pay(m)}>{m.isMe ? 'Payer ma part' : 'Payer cette part'}</button>
            </li>
          ))}
        </ul>
      )}
      {view.payMode === 'split' && online && me && !me.paid && (
        <p className="small muted" style={{ margin: 0 }}>Carte titre-restaurant : elle paie seulement votre repas, 25 € au maximum par jour.</p>
      )}
      {isOrganizer && unpaid.length > 1 && !intent && (
        <button className="btn ghost block" onClick={cover}>Je paie les parts restantes</button>
      )}
      {isOrganizer && !anyPaid && !intent && (
        <button className="btn sm ghost" onClick={unlock}>Changer l'horaire ou les paniers</button>
      )}
    </section>
  )
}
