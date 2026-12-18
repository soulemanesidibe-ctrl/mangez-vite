import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Logo from '../components/Logo.jsx'
import { ALLERGENS } from '../lib/allergens.js'
import { DEFAULT_SETTINGS, MIN, SLOT_MIN, slotCapacity, slotLoads, slotStart } from '../lib/engine.js'
import { fmtDay, fmtPrice, fmtTime, shortId } from '../lib/format.js'
import RequireStaff from '../components/RequireStaff.jsx'
import SubscriptionPanel from '../components/SubscriptionPanel.jsx'
import { api } from '../lib/api/index.js'
import { useData } from '../lib/useData.js'
import ControlTower from './manager/ControlTower.jsx'
import LoyaltyAdmin from './manager/LoyaltyAdmin.jsx'
import { useNow } from '../lib/useStore.js'

const TABS = [
  { id: 'pilotage', label: 'Tour de contrôle' },
  { id: 'fidelite', label: 'Fidélité' },
  { id: 'carte', label: 'Carte' },
  { id: 'creneaux', label: 'Créneaux' },
  { id: 'reglages', label: 'Réglages' },
  { id: 'ventes', label: 'Ventes' },
  { id: 'abonnement', label: 'Abonnement' },
]

export default function Manager() {
  return (
    <RequireStaff>
      <ManagerSpace />
    </RequireStaff>
  )
}

function ManagerSpace() {
  const { slug } = useParams()
  const { data: restaurant, loading, reload } = useData(() => api.loadRestaurant(slug), [slug], { watch: (cb) => api.watch(null, cb) })
  // Retour de la vérification Stripe : on ouvre directement les réglages.
  const [tab, setTab] = useState(() => (new URLSearchParams(window.location.search).has('stripe') ? 'reglages' : 'pilotage'))
  if (loading) return <p>Chargement…</p>
  if (!restaurant) return <p>Restaurant introuvable.</p>

  return (
    <main className="admin">
      <div className="row between wrap">
        <div className="row"><Logo /><span className="muted">Espace gérant · {restaurant.name}</span></div>
        <div className="row">
          <Link className="btn sm ghost" to={`/r/${slug}`}>Page client</Link>
          <Link className="btn sm ghost" to={`/cuisine/${slug}`}>Écran cuisine</Link>
        </div>
      </div>
      <nav className="tabs" aria-label="Sections">
        {TABS.map((t) => (
          <button key={t.id} className={`btn sm ${tab === t.id ? '' : 'ghost'}`} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </nav>
      {tab === 'pilotage' && <ControlTower restaurant={restaurant} goTo={setTab} />}
      {tab === 'fidelite' && <LoyaltyAdmin restaurant={restaurant} reload={reload} />}
      {tab === 'carte' && <Menu restaurant={restaurant} reload={reload} />}
      {tab === 'creneaux' && <Slots restaurant={restaurant} reload={reload} />}
      {tab === 'reglages' && (
        <div className="stack">
          <Payments restaurant={restaurant} reload={reload} />
          <Settings restaurant={restaurant} reload={reload} />
        </div>
      )}
      {tab === 'ventes' && <Sales restaurant={restaurant} reload={reload} />}
      {tab === 'abonnement' && <SubscriptionPanel restaurant={restaurant} />}
    </main>
  )
}

function Menu({ restaurant, reload }) {
  const [open, setOpen] = useState(null)
  const save = (item) => api.saveMenuItem(restaurant, item).then(reload).catch((e) => alert(e.message))
  const add = async () => {
    const item = await api.addMenuItem(restaurant)
    await reload()
    setOpen(item.id)
  }
  const remove = async (id) => {
    if (!confirm('Supprimer ce plat de la carte ?')) return
    await api.deleteMenuItem(restaurant, id).catch((e) => alert(e.message))
    reload()
  }

  return (
    <section className="ticket">
      <div className="row between">
        <h1 style={{ margin: 0, fontSize: 22 }}>Carte</h1>
        <button className="btn sm" onClick={add}>Ajouter un plat</button>
      </div>
      <p className="small muted">Temps de préparation en minutes et poids en unités : ils fixent le moment du lancement et la charge de chaque créneau. Un plat sans allergènes vérifiés ne doit pas être mis en vente.</p>
      <table>
        <thead>
          <tr><th>Plat</th><th>Catégorie</th><th>Prix TTC (€)</th><th>Préparation (min)</th><th>Unités</th><th>En vente</th><th></th><th></th></tr>
        </thead>
        <tbody>
          {restaurant.menu.map((m) => (
            <MenuRow key={m.id} saved={m} open={open === m.id} onToggle={() => setOpen(open === m.id ? null : m.id)} save={save} remove={remove} />
          ))}
        </tbody>
      </table>
    </section>
  )
}

function MenuRow({ saved, open, onToggle, save, remove }) {
  const [m, setM] = useState(saved)
  useEffect(() => setM(saved), [saved])
  const update = (_id, patch) => setM((x) => ({ ...x, ...patch }))
  const dirty = JSON.stringify(m) !== JSON.stringify(saved)
  const num = (v) => Math.max(0, Number(v) || 0)
  return (
    <>
      <tr>
        <td><input className="input" aria-label="Nom du plat" value={m.name} onChange={(e) => update(m.id, { name: e.target.value })} /></td>
        <td><input className="input" aria-label="Catégorie" value={m.category} onChange={(e) => update(m.id, { category: e.target.value })} /></td>
        <td><input className="input mono" aria-label="Prix TTC en euros" type="number" step="0.1" min="0" value={m.priceCents / 100} onChange={(e) => update(m.id, { priceCents: Math.round(num(e.target.value) * 100) })} /></td>
        <td><input className="input mono" aria-label="Préparation en minutes" type="number" min="0" value={m.prepMin} onChange={(e) => update(m.id, { prepMin: num(e.target.value) })} /></td>
        <td><input className="input mono" aria-label="Unités de préparation" type="number" min="0" value={m.units} onChange={(e) => update(m.id, { units: num(e.target.value) })} /></td>
        <td><input type="checkbox" aria-label="En vente" checked={m.available} onChange={(e) => update(m.id, { available: e.target.checked })} /></td>
        <td><button className="btn sm ghost" onClick={onToggle} aria-expanded={open}>Allergènes</button></td>
        <td><button className="btn sm" disabled={!dirty} onClick={() => save(m)}>Enregistrer</button></td>
      </tr>
      {open && (
        <tr>
          <td colSpan={8}>
            <div className="allergen-grid">
              {ALLERGENS.map((a) => (
                <label key={a.id} className="row small">
                  <input type="checkbox" checked={m.allergens.includes(a.id)} onChange={(e) => update(m.id, { allergens: e.target.checked ? [...m.allergens, a.id] : m.allergens.filter((x) => x !== a.id) })} />
                  {a.label}
                </label>
              ))}
            </div>
            <label className="field" style={{ marginTop: 12 }}>
              <span>Origine des viandes (si le plat en contient)</span>
              <input className="input" value={m.meatOrigin} onChange={(e) => update(m.id, { meatOrigin: e.target.value })} placeholder="Ex. : Bœuf né, élevé et abattu en France" />
            </label>
            <button className="btn sm ghost" style={{ marginTop: 12 }} onClick={() => remove(m.id)}>Supprimer le plat</button>
          </td>
        </tr>
      )}
    </>
  )
}

function Slots({ restaurant, reload }) {
  const now = useNow(15000)
  const { data: orders = [] } = useData(() => api.loadOrders(restaurant), [restaurant.id, restaurant.closedSlots?.join()], { watch: (cb) => api.watch(restaurant, cb) })
  const loads = slotLoads(orders, now)
  const start = slotStart(now)
  const slots = Array.from({ length: 16 }, (_, i) => start + i * SLOT_MIN * MIN)
  const toggle = (ms) => {
    const closed = restaurant.closedSlots ?? []
    api
      .saveRestaurantSettings(restaurant, { closedSlots: closed.includes(ms) ? closed.filter((x) => x !== ms) : [...closed, ms] })
      .then(reload)
      .catch((e) => alert(e.message))
  }
  return (
    <section className="ticket">
      <h1 style={{ margin: 0, fontSize: 22 }}>Créneaux cuisine · {fmtDay(now)}</h1>
      <p className="small muted">Charge de chaque créneau de lancement de 15 min, en unités, après la réserve pour les clients sans commande en ligne. Fermer un créneau bloque toute nouvelle commande qui y serait lancée.</p>
      <div className="slots">
        {slots.map((ms) => {
          const closed = (restaurant.closedSlots ?? []).includes(ms)
          const cap = slotCapacity(restaurant, ms)
          const load = loads.get(ms) ?? 0
          const pct = cap ? Math.min(100, (load / cap) * 100) : 100
          return (
            <div key={ms} className={`slot ${closed ? 'closed' : ''}`}>
              <div className="mono" style={{ fontWeight: 700 }}>{fmtTime(ms)}</div>
              <div className={`gauge ${pct >= 100 ? 'full' : ''}`} aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>
              <div className="small mono">{load} / {cap} u.</div>
              <button className={`btn sm ${closed ? '' : 'ghost'} block`} style={{ marginTop: 6 }} onClick={() => toggle(ms)}>{closed ? 'Rouvrir' : 'Fermer'}</button>
            </div>
          )
        })}
      </div>
    </section>
  )
}

// Paiement en ligne : chaque restaurant a son propre compte Stripe, à son nom.
// Stripe vérifie son identité, encaisse pour lui et lui verse les fonds, frais déduits.
function Payments({ restaurant, reload }) {
  const [state, setState] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const supabaseMode = api.mode === 'supabase'

  useEffect(() => {
    if (!supabaseMode || !restaurant.pspAccountId) return
    api.paymentAccount(restaurant, 'status').then((s) => { setState(s); if (s.chargesEnabled !== restaurant.paymentsEnabled) reload() }).catch((e) => setError(e.message))
  }, [restaurant.id])

  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      const { url } = await api.paymentAccount(restaurant, 'onboard')
      window.location.assign(url)
    } catch (e) {
      setError(e.message === 'stripe_not_configured' ? 'Le paiement en ligne n\u2019est pas encore configuré sur la plateforme.' : e.message)
      setBusy(false)
    }
  }

  const enabled = restaurant.paymentsEnabled
  return (
    <section className="ticket stack" style={{ maxWidth: 560 }}>
      <h1 style={{ margin: 0, fontSize: 22 }}>Paiement en ligne</h1>
      {!supabaseMode ? (
        <p className="small muted" style={{ margin: 0 }}>Disponible avec la base en ligne. En démo locale, le paiement est simulé.</p>
      ) : enabled ? (
        <>
          <span className="chip ready">Actif</span>
          <p style={{ margin: 0 }}>
            Vos clients paient par carte à la commande. Stripe vous verse l'argent directement, frais Stripe déduits.
            {state && state.livemode === false && ' Mode test : aucune carte réelle n\u2019est débitée.'}
          </p>
          <a className="btn sm ghost" href="https://dashboard.stripe.com/" target="_blank" rel="noreferrer">Voir mes paiements sur Stripe</a>
          <MealVouchers restaurant={restaurant} reload={reload} />
        </>
      ) : (
        <>
          <p style={{ margin: 0 }}>
            Ouvrez votre compte Stripe pour encaisser en ligne. Stripe vérifie l'identité de l'établissement (Kbis, pièce d'identité, IBAN) ;
            l'argent est ensuite versé directement sur votre compte bancaire.
          </p>
          {restaurant.pspAccountId && <p className="small muted" style={{ margin: 0 }}>Vérification en cours ou incomplète chez Stripe.</p>}
          <button className="btn" onClick={start} disabled={busy}>
            {busy ? 'Ouverture de Stripe…' : restaurant.pspAccountId ? 'Reprendre la vérification' : 'Activer le paiement en ligne'}
          </button>
        </>
      )}
      {error && <div className="alert" role="alert">{error}</div>}
    </section>
  )
}

// Titres-restaurant : l'établissement doit être agréé par la CNTR, avoir un contrat avec chaque
// émetteur et un SIRET provisionné chez Stripe. Les émetteurs versent l'argent hors Stripe.
function MealVouchers({ restaurant, reload }) {
  const [siret, setSiret] = useState(restaurant.siret)
  const [on, setOn] = useState(restaurant.mealVouchersOptIn)
  const [msg, setMsg] = useState(null)
  const valid = siret === '' || /^[0-9]{14}$/.test(siret)
  const save = async () => {
    try {
      await api.saveRestaurantSettings(restaurant, { siret, mealVouchersOptIn: on && siret !== '' })
      await reload()
      setMsg('Enregistré.')
    } catch (e) {
      setMsg(e.message)
    }
  }
  return (
    <div className="stack" style={{ borderTop: '1px dashed currentColor', paddingTop: 12 }}>
      <h2 style={{ margin: 0, fontSize: 18 }}>Titres-restaurant</h2>
      <p className="small" style={{ margin: 0 }}>
        Pour accepter Pluxee, Bimpli ou Up en ligne : agrément de la{' '}
        <a href="https://www.cntr.fr/" target="_blank" rel="noreferrer">Commission nationale des titres-restaurant</a>,
        contrat avec chaque émetteur, puis SIRET de l'établissement déclaré à Stripe. Plafond légal : 25 € par jour et par salarié.
      </p>
      <label className="field">
        <span>SIRET de l'établissement (14 chiffres)</span>
        <input className="input mono" inputMode="numeric" value={siret} onChange={(e) => { setMsg(null); setSiret(e.target.value.replace(/\s/g, '')) }} />
      </label>
      {!valid && <div className="alert">Le SIRET compte 14 chiffres.</div>}
      <label className="row">
        <input type="checkbox" checked={on} onChange={(e) => { setMsg(null); setOn(e.target.checked) }} />
        <span>Proposer le paiement par titre-restaurant</span>
      </label>
      <button className="btn sm" onClick={save} disabled={!valid}>Enregistrer</button>
      {msg && <p className="small" role="status" style={{ margin: 0 }}>{msg}</p>}
    </div>
  )
}

function Settings({ restaurant, reload }) {
  const [s, setS] = useState({ ...DEFAULT_SETTINGS, ...restaurant.settings })
  const [cash, setCash] = useState(restaurant.cashRegister)
  const [saved, setSaved] = useState(false)
  const set = (k, v) => {
    setSaved(false)
    setS({ ...s, [k]: Math.max(0, Number(v) || 0) })
  }
  const submit = async () => {
    await api.saveRestaurantSettings(restaurant, { settings: s, cashRegister: cash }).catch((e) => alert(e.message))
    await reload()
    setSaved(true)
  }
  const fields = [
    ['defaultCapacity', 'Capacité par créneau de 15 min (unités)'],
    ['onsiteReservePct', 'Réserve pour les clients sans commande en ligne (%)'],
    ['marginMin', 'Marge de sécurité (min)'],
    ['chargePerOrders', '+1 min de préparation par tranche de N commandes en cours'],
    ['searchWindowMin', 'Fenêtre de recherche d\u2019un autre horaire (± min)'],
  ]
  return (
    <section className="ticket stack" style={{ maxWidth: 560 }}>
      <h1 style={{ margin: 0, fontSize: 22 }}>Réglages</h1>
      {fields.map(([k, label]) => (
        <label className="field" key={k}>
          <span>{label}</span>
          <input className="input mono" type="number" min="0" value={s[k]} onChange={(e) => set(k, e.target.value)} />
        </label>
      ))}
      <label className="field">
        <span>Caisse du restaurant</span>
        <select className="input" value={cash} onChange={(e) => { setSaved(false); setCash(e.target.value) }}>
          <option value="manual">Mode manuel guidé (vente à saisir dans votre caisse)</option>
          <option value="hubrise" disabled>HubRise (bientôt)</option>
        </select>
      </label>
      <button className="btn" onClick={submit}>Enregistrer</button>
      {saved && <p className="small" role="status">Réglages enregistrés.</p>}
    </section>
  )
}

function Sales({ restaurant }) {
  const { data: all = [] } = useData(() => api.loadOrders(restaurant), [restaurant.id], { watch: (cb) => api.watch(restaurant, cb) })
  const { data: groups = [] } = useData(() => api.loadGroups(restaurant), [restaurant.id])
  const refunds = groups.flatMap((g) => g.members.filter((m) => m.refundDue).map((m) => ({ ...m, groupId: g.id })))
  const orders = all.filter((o) => o.paidAt).sort((a, b) => b.paidAt - a.paidAt)
  const total = orders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.totalCents, 0)
  const exportCsv = () => {
    const rows = [['numero', 'payee_le', 'pret_a', 'mode', 'statut', 'total_ttc_eur', 'encaissee_en_caisse']]
    orders.forEach((o) => rows.push([shortId(o.id), new Date(o.paidAt).toISOString(), new Date(o.readyMs).toISOString(), o.mode, o.status, (o.totalCents / 100).toFixed(2), o.cashedInRegister ? 'oui' : 'non']))
    const blob = new Blob([rows.map((r) => r.join(';')).join('\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `ventes-${restaurant.slug}.csv`
    a.click()
  }
  return (
    <section className="ticket">
      <div className="row between">
        <h1 style={{ margin: 0, fontSize: 22 }}>Ventes en ligne · <span className="mono">{fmtPrice(total)}</span></h1>
        <button className="btn sm" onClick={exportCsv} disabled={!orders.length}>Exporter (CSV)</button>
      </div>
      {refunds.length > 0 && (
        <div className="alert stack" style={{ marginTop: 12 }}>
          <strong>Parts de commande groupée à rembourser</strong>
          <span className="small">La réservation a expiré avant que tout le groupe ait payé. Remboursez ces parts depuis votre tableau de bord Stripe (recherche par prénom ou montant).</span>
          <ul className="plain">
            {refunds.map((m) => <li key={m.id} className="small">{m.firstName} · <span className="mono">{fmtPrice(m.shareCents)}</span></li>)}
          </ul>
        </div>
      )}
      <table style={{ marginTop: 12 }}>
        <thead><tr><th>N°</th><th>Prêt à</th><th>Mode</th><th>Statut</th><th>Total</th><th>En caisse</th></tr></thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id}>
              <td className="mono">{shortId(o.id)}</td>
              <td className="mono">{fmtTime(o.readyMs)}</td>
              <td>{o.mode === 'emporter' ? 'À emporter' : 'Sur place'}</td>
              <td>{STATUS[o.status] ?? o.status}</td>
              <td className="mono">{fmtPrice(o.totalCents)}</td>
              <td>{o.cashedInRegister ? 'Oui' : <span className="chip urgent">À saisir</span>}</td>
            </tr>
          ))}
          {orders.length === 0 && <tr><td colSpan={6} className="muted">Aucune vente pour l'instant.</td></tr>}
        </tbody>
      </table>
    </section>
  )
}

const STATUS = { scheduled: 'À venir', to_launch: 'À lancer', preparing: 'En préparation', ready: 'Prête', handed_over: 'Remise', cancelled: 'Annulée' }
