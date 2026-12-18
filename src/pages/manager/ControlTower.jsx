import { customerMetrics, dayMetrics, loadTimeline } from '../../lib/dashboard.js'
import { fmtDay, fmtPrice, fmtTime } from '../../lib/format.js'
import { loyaltySettings } from '../../lib/loyalty.js'
import { api } from '../../lib/api/index.js'
import { useData } from '../../lib/useData.js'
import { useNow } from '../../lib/useStore.js'

const DAY = 24 * 3600e3
const ago = (ms, now) => {
  if (!ms) return '—'
  const d = Math.floor((now - ms) / DAY)
  return d <= 0 ? 'aujourd\u2019hui' : d === 1 ? 'hier' : `il y a ${d} j`
}

// Tour de contrôle : ce qui se passe maintenant, ce qui arrive, et qui revient.
export default function ControlTower({ restaurant, goTo }) {
  const now = useNow(15000)
  const opts = { watch: (cb) => api.watch(restaurant, cb), poll: 30000 }
  const { data: orders = [] } = useData(() => api.loadOrders(restaurant), [restaurant.id], opts)
  const { data: cards = [] } = useData(() => api.loadCards(restaurant), [restaurant.id], opts)
  const { data: companies = [] } = useData(() => api.loadCompanies(restaurant), [restaurant.id])
  const { data: groups = [] } = useData(() => api.loadGroups(restaurant), [restaurant.id], opts)

  const m = dayMetrics(orders, restaurant, now)
  const timeline = loadTimeline(orders, restaurant, now, 12)
  const settings = loyaltySettings(restaurant)
  const c = customerMetrics(cards, settings, now)
  const refunds = groups.flatMap((g) => g.members.filter((x) => x.refundDue))
  const loyalShare = m.orders ? Math.round((m.loyal / m.orders) * 100) : 0
  const byCompany = companies
    .map((co) => ({ ...co, count: orders.filter((o) => o.companyId === co.id && o.paidAt && o.paidAt >= now - DAY).length }))
    .filter((co) => co.count > 0)

  const alerts = [
    m.late > 0 && { text: `${m.late} commande${m.late > 1 ? 's' : ''} en retard`, action: 'Voir la cuisine', href: `/cuisine/${restaurant.slug}` },
    m.toCash > 0 && restaurant.cashRegister === 'manual' && { text: `${m.toCash} vente${m.toCash > 1 ? 's' : ''} à saisir dans la caisse`, action: 'Voir les ventes', tab: 'ventes' },
    refunds.length > 0 && { text: `${refunds.length} part${refunds.length > 1 ? 's' : ''} de commande groupée à rembourser`, action: 'Voir les ventes', tab: 'ventes' },
    timeline.some((t) => t.level === 'full') && { text: 'Un créneau des 3 prochaines heures est complet', action: 'Gérer les créneaux', tab: 'creneaux' },
  ].filter(Boolean)

  return (
    <div className="tower">
      <div className="row between wrap">
        <h1 style={{ margin: 0, fontSize: 22 }}>Aujourd'hui · {fmtDay(now)}</h1>
        <span className="mono">{fmtTime(now)}</span>
      </div>

      <section aria-label="Alertes" className="stack">
        {alerts.length === 0 ? (
          <div className="notice row"><span className="chip ready">Tout va bien</span><span className="small">Aucune commande en retard, aucune action en attente.</span></div>
        ) : (
          alerts.map((a) => (
            <div key={a.text} className="alert row between wrap" role="status">
              <strong>{a.text}</strong>
              {a.href ? <a className="btn sm ghost" href={a.href}>{a.action}</a> : <button className="btn sm ghost" onClick={() => goTo(a.tab)}>{a.action}</button>}
            </div>
          ))
        )}
      </section>

      <section className="kpis" aria-label="Chiffres du jour">
        <Kpi label="Ventes en ligne" value={fmtPrice(m.revenue)} hint={m.discounts ? `dont ${fmtPrice(m.discounts)} de remises accordées` : 'TTC, encaissées'} />
        <Kpi label="Commandes" value={m.orders} hint={m.cancelled ? `${m.cancelled} annulée${m.cancelled > 1 ? 's' : ''}` : 'aucune annulation'} />
        <Kpi label="Panier moyen" value={fmtPrice(m.basket)} hint={m.groups ? `${m.groups} commande${m.groups > 1 ? 's' : ''} de groupe` : 'TTC'} />
        <Kpi label="Clients fidèles" value={`${loyalShare} %`} hint={`${m.loyal} commande${m.loyal > 1 ? 's' : ''} avec carte`} />
      </section>

      <div className="tower-grid">
        <section className="ticket stack" aria-labelledby="service-title">
          <h2 id="service-title" className="h2">Service en cours</h2>
          <div className="counts">
            <Count label="À venir" value={m.live.upcoming} />
            <Count label="À lancer" value={m.live.toLaunch} urgent={m.live.toLaunch > 0} />
            <Count label="En préparation" value={m.live.preparing} />
            <Count label="Prêtes" value={m.live.ready} />
          </div>
          <h3 className="upper" style={{ margin: '8px 0 0' }}>Charge cuisine, prochaines 3 h</h3>
          <ol className="loadbars" aria-label="Charge par créneau de 15 minutes">
            {timeline.map((t) => (
              <li key={t.slot} className={t.level}>
                <span className="mono small">{fmtTime(t.slot)}</span>
                <span className="bar" aria-hidden="true"><i style={{ width: `${Math.min(100, t.ratio * 100)}%` }} /></span>
                <span className="small mono">{t.load}/{t.capacity}</span>
                <span className="small tag">{t.level === 'full' ? 'Complet' : t.level === 'busy' ? 'Chargé' : ''}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="ticket stack" aria-labelledby="canal-title">
          <h2 id="canal-title" className="h2">Sur place ou à emporter</h2>
          <Split label="À emporter" part={m.takeaway} total={m.orders} />
          <Split label="Sur place" part={m.onsite} total={m.orders} />
          <hr className="cut" />
          <h2 className="h2">Entreprises du quartier</h2>
          {byCompany.length ? (
            <ul className="plain">
              {byCompany.map((co) => (
                <li key={co.id} className="row between small"><span>{co.name}</span><span className="mono">{co.count} cde{co.count > 1 ? 's' : ''}</span></li>
              ))}
            </ul>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>
              Aucune commande avec un code entreprise sur 24 h. <button className="linkbtn" onClick={() => goTo('fidelite')}>Créer un code pour un bureau voisin</button>
            </p>
          )}
        </section>
      </div>

      <section className="ticket stack" aria-labelledby="fid-title">
        <div className="row between wrap">
          <h2 id="fid-title" className="h2">Clients réguliers</h2>
          <button className="btn sm ghost" onClick={() => goTo('fidelite')}>Réglages fidélité</button>
        </div>
        <div className="counts">
          <Count label="Cartes" value={c.total} />
          <Count label="Nouvelles (7 j)" value={c.newThisWeek} />
          <Count label="Revenus (7 j)" value={c.returningThisWeek} />
          <Count label="Récompenses prêtes" value={c.rewardsReady} />
          <Count label="Habitués absents 14 j" value={c.drifting} />
          <Count label="Inscrits au rappel" value={c.reminderOptIn} />
        </div>
        {c.top.length > 0 ? (
          <table>
            <caption className="sr-only">Clients les plus fidèles</caption>
            <thead><tr><th>Prénom</th><th>Passages</th><th>Dernier passage</th><th>Carte</th></tr></thead>
            <tbody>
              {c.top.map((card) => (
                <tr key={card.id}>
                  <td>{card.firstName}</td>
                  <td className="mono">{card.visits}</td>
                  <td>{ago(card.lastVisitAt, now)}</td>
                  <td className="mono">{Math.min(card.stamps, settings.goal)}/{settings.goal}{card.stamps >= settings.goal ? ' · récompense prête' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>Aucune carte pour l'instant : elle est proposée au client juste après son paiement.</p>
        )}
      </section>
    </div>
  )
}

function Kpi({ label, value, hint }) {
  return (
    <div className="kpi">
      <div className="upper muted">{label}</div>
      <div className="kpi-value mono">{value}</div>
      <div className="small muted">{hint}</div>
    </div>
  )
}

function Count({ label, value, urgent }) {
  return (
    <div className={`count ${urgent ? 'urgent' : ''}`}>
      <span className="mono count-value">{value}</span>
      <span className="small">{label}</span>
    </div>
  )
}

function Split({ label, part, total }) {
  const pct = total ? Math.round((part.count / total) * 100) : 0
  return (
    <div>
      <div className="row between small"><strong>{label}</strong><span className="mono">{part.count} · {fmtPrice(part.revenue)}</span></div>
      <div className="gauge" aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>
    </div>
  )
}
