import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Logo from '../components/Logo.jsx'
import { ALLERGENS } from '../lib/allergens.js'
import { DEFAULT_SETTINGS, MIN, SLOT_MIN, slotCapacity, slotLoads, slotStart } from '../lib/engine.js'
import { fmtDay, fmtPrice, fmtTime, shortId } from '../lib/format.js'
import { getRestaurant, restaurantOrders, saveRestaurant } from '../lib/store.js'
import { useNow, useStoreState } from '../lib/useStore.js'

const TABS = [
  { id: 'carte', label: 'Carte' },
  { id: 'creneaux', label: 'Créneaux' },
  { id: 'reglages', label: 'Réglages' },
  { id: 'ventes', label: 'Ventes' },
]

export default function Manager() {
  const { slug } = useParams()
  useStoreState()
  const restaurant = getRestaurant(slug)
  const [tab, setTab] = useState('carte')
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
      {tab === 'carte' && <Menu restaurant={restaurant} />}
      {tab === 'creneaux' && <Slots restaurant={restaurant} />}
      {tab === 'reglages' && <Settings restaurant={restaurant} />}
      {tab === 'ventes' && <Sales restaurant={restaurant} />}
    </main>
  )
}

function Menu({ restaurant }) {
  const [open, setOpen] = useState(null)
  const update = (id, patch) => saveRestaurant({ ...restaurant, menu: restaurant.menu.map((m) => (m.id === id ? { ...m, ...patch } : m)) })
  const add = () => {
    const id = crypto.randomUUID().slice(0, 8)
    saveRestaurant({ ...restaurant, menu: [...restaurant.menu, { id, name: 'Nouveau plat', category: 'Plats', priceCents: 1000, prepMin: 5, units: 1, allergens: [], meatOrigin: '', available: false }] })
    setOpen(id)
  }
  const remove = (id) => confirm('Supprimer ce plat de la carte ?') && saveRestaurant({ ...restaurant, menu: restaurant.menu.filter((m) => m.id !== id) })

  return (
    <section className="ticket">
      <div className="row between">
        <h1 style={{ margin: 0, fontSize: 22 }}>Carte</h1>
        <button className="btn sm" onClick={add}>Ajouter un plat</button>
      </div>
      <p className="small muted">Temps de préparation en minutes et poids en unités : ils fixent le moment du lancement et la charge de chaque créneau. Un plat sans allergènes vérifiés ne doit pas être mis en vente.</p>
      <table>
        <thead>
          <tr><th>Plat</th><th>Catégorie</th><th>Prix TTC (€)</th><th>Préparation (min)</th><th>Unités</th><th>En vente</th><th></th></tr>
        </thead>
        <tbody>
          {restaurant.menu.map((m) => (
            <MenuRow key={m.id} m={m} open={open === m.id} onToggle={() => setOpen(open === m.id ? null : m.id)} update={update} remove={remove} />
          ))}
        </tbody>
      </table>
    </section>
  )
}

function MenuRow({ m, open, onToggle, update, remove }) {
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
      </tr>
      {open && (
        <tr>
          <td colSpan={7}>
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

function Slots({ restaurant }) {
  const now = useNow(15000)
  const orders = restaurantOrders(restaurant.id)
  const loads = slotLoads(orders, now)
  const start = slotStart(now)
  const slots = Array.from({ length: 16 }, (_, i) => start + i * SLOT_MIN * MIN)
  const toggle = (ms) => {
    const closed = restaurant.closedSlots ?? []
    saveRestaurant({ ...restaurant, closedSlots: closed.includes(ms) ? closed.filter((x) => x !== ms) : [...closed, ms] })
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

function Settings({ restaurant }) {
  const s = { ...DEFAULT_SETTINGS, ...restaurant.settings }
  const set = (k, v) => saveRestaurant({ ...restaurant, settings: { ...s, [k]: Math.max(0, Number(v) || 0) } })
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
        <select className="input" value={restaurant.cashRegister} onChange={(e) => saveRestaurant({ ...restaurant, cashRegister: e.target.value })}>
          <option value="manual">Mode manuel guidé (vente à saisir dans votre caisse)</option>
          <option value="hubrise" disabled>HubRise (bientôt)</option>
        </select>
      </label>
    </section>
  )
}

function Sales({ restaurant }) {
  const orders = restaurantOrders(restaurant.id).filter((o) => o.paidAt).sort((a, b) => b.paidAt - a.paidAt)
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
