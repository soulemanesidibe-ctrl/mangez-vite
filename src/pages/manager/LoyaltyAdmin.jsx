import { useState } from 'react'
import { fmtDay } from '../../lib/format.js'
import { loyaltySettings, reminderSettings } from '../../lib/loyalty.js'
import { api } from '../../lib/api/index.js'
import { useData } from '../../lib/useData.js'

// Réglages fidélité du restaurant : récompense, rappel avant midi, codes des entreprises voisines.
export default function LoyaltyAdmin({ restaurant, reload }) {
  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <Program restaurant={restaurant} reload={reload} />
      <Companies restaurant={restaurant} />
      <Reminder restaurant={restaurant} reload={reload} />
      <Clients restaurant={restaurant} />
    </div>
  )
}

function Program({ restaurant, reload }) {
  const [l, setL] = useState(loyaltySettings(restaurant))
  const [saved, setSaved] = useState(false)
  const set = (k, v) => {
    setSaved(false)
    setL({ ...l, [k]: v })
  }
  const num = (v, min, max) => Math.min(max, Math.max(min, Math.round(Number(v) || 0)))
  async function save() {
    await api.saveRestaurantSettings(restaurant, { settings: { ...restaurant.settings, loyalty: l } }).catch((e) => alert(e.message))
    await reload()
    setSaved(true)
  }
  return (
    <section className="ticket stack">
      <h1 style={{ margin: 0, fontSize: 22 }}>Carte de fidélité</h1>
      <p className="small muted" style={{ margin: 0 }}>
        Un tampon par commande payée. La carte est proposée au client juste après son paiement, sans appli ni mot de passe. Une première récompense rapide fait revenir : 5 à 8 passages est un bon repère pour un déjeuner de semaine.
      </p>
      <label className="check">
        <input type="checkbox" checked={l.enabled} onChange={(e) => set('enabled', e.target.checked)} />
        <span>Proposer la carte de fidélité à mes clients</span>
      </label>
      <div className="grid2">
        <label className="field">
          <span>Passages pour une récompense</span>
          <input className="input mono" type="number" min="2" max="20" value={l.goal} onChange={(e) => set('goal', num(e.target.value, 2, 20))} />
        </label>
        <label className="field">
          <span>Récompense</span>
          <select className="input" value={l.rewardType} onChange={(e) => set('rewardType', e.target.value)}>
            <option value="free_item">Un plat offert</option>
            <option value="percent">Un pourcentage de remise</option>
          </select>
        </label>
        {l.rewardType === 'free_item' ? (
          <label className="field">
            <span>Valeur maximale du plat offert (€)</span>
            <input className="input mono" type="number" min="1" step="0.5" value={l.rewardMaxCents / 100} onChange={(e) => set('rewardMaxCents', num(Number(e.target.value) * 100, 100, 5000))} />
          </label>
        ) : (
          <label className="field">
            <span>Remise sur la commande (%)</span>
            <input className="input mono" type="number" min="1" max="50" value={l.rewardPct} onChange={(e) => set('rewardPct', num(e.target.value, 1, 50))} />
          </label>
        )}
        <label className="field">
          <span>Validité des tampons (jours sans passage)</span>
          <input className="input mono" type="number" min="30" max="730" value={l.expiryDays} onChange={(e) => set('expiryDays', num(e.target.value, 30, 730))} />
        </label>
      </div>
      <button className="btn" onClick={save}>Enregistrer</button>
      {saved && <p className="small" role="status" style={{ margin: 0 }}>Programme enregistré.</p>}
    </section>
  )
}

const EMPTY = { name: '', code: '', discountPct: 10, active: true }

function Companies({ restaurant }) {
  const { data: companies = [], reload } = useData(() => api.loadCompanies(restaurant), [restaurant.id])
  const [draft, setDraft] = useState(EMPTY)
  const [error, setError] = useState(null)

  async function save(c) {
    setError(null)
    try {
      await api.saveCompany(restaurant, c)
      if (!c.id) setDraft(EMPTY)
      reload()
    } catch (e) {
      setError(e.message)
    }
  }
  async function remove(c) {
    if (!confirm(`Supprimer le code ${c.code} ? Les commandes passées gardent leur remise.`)) return
    await api.deleteCompany(restaurant, c.id)
    reload()
  }

  return (
    <section className="ticket stack">
      <h2 className="h2">Entreprises du quartier</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Donnez un code à chaque bureau voisin : ses salariés le saisissent à la commande et obtiennent la remise. Un moyen simple de démarcher les entreprises autour de vous (affiche dans leur cafétéria, message à leur service RH).
      </p>
      <table>
        <thead><tr><th>Entreprise</th><th>Code</th><th>Remise (%)</th><th>Actif</th><th></th></tr></thead>
        <tbody>
          {companies.map((c) => <CompanyRow key={c.id} company={c} save={save} remove={remove} />)}
          <tr>
            <td><input className="input" aria-label="Nom de la nouvelle entreprise" placeholder="Nom de l'entreprise" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></td>
            <td><input className="input mono" aria-label="Code de la nouvelle entreprise" placeholder="EX. OPERA10" value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase() })} /></td>
            <td><input className="input mono" aria-label="Remise en pourcentage" type="number" min="0" max="50" value={draft.discountPct} onChange={(e) => setDraft({ ...draft, discountPct: e.target.value })} /></td>
            <td></td>
            <td><button className="btn sm" onClick={() => save(draft)} disabled={!draft.name.trim() || !draft.code.trim()}>Ajouter</button></td>
          </tr>
        </tbody>
      </table>
      {error && <div className="alert" role="alert">{error}</div>}
    </section>
  )
}

function CompanyRow({ company, save, remove }) {
  const [c, setC] = useState(company)
  const dirty = JSON.stringify(c) !== JSON.stringify(company)
  return (
    <tr>
      <td><input className="input" aria-label="Nom de l'entreprise" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} /></td>
      <td><input className="input mono" aria-label="Code" value={c.code} onChange={(e) => setC({ ...c, code: e.target.value.toUpperCase() })} /></td>
      <td><input className="input mono" aria-label="Remise en pourcentage" type="number" min="0" max="50" value={c.discountPct} onChange={(e) => setC({ ...c, discountPct: e.target.value })} /></td>
      <td><input type="checkbox" className="cell-check" aria-label={`Code ${c.code || ""} actif`} checked={c.active} onChange={(e) => setC({ ...c, active: e.target.checked })} /></td>
      <td className="row">
        <button className="btn sm" disabled={!dirty} onClick={() => save(c)}>Enregistrer</button>
        <button className="btn sm ghost" onClick={() => remove(company)} aria-label={`Supprimer ${company.name}`}>Supprimer</button>
      </td>
    </tr>
  )
}

function Reminder({ restaurant, reload }) {
  const [r, setR] = useState(reminderSettings(restaurant))
  const [saved, setSaved] = useState(false)
  const set = (k, v) => {
    setSaved(false)
    setR({ ...r, [k]: v })
  }
  async function save() {
    await api.saveRestaurantSettings(restaurant, { settings: { ...restaurant.settings, reminder: r } }).catch((e) => alert(e.message))
    await reload()
    setSaved(true)
  }
  return (
    <section className="ticket stack">
      <h2 className="h2">Rappel avant midi, par courriel</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Envoyé les jours ouvrés, une fois par jour, uniquement aux clients qui l'ont accepté (case non cochée par défaut, accord enregistré) et venus dans les 60 derniers jours. Chaque courriel contient un lien de désinscription en un clic (CNIL, règles de la prospection électronique).
      </p>
      <label className="check">
        <input type="checkbox" checked={r.enabled} onChange={(e) => set('enabled', e.target.checked)} />
        <span>Envoyer le rappel</span>
      </label>
      <div className="grid2">
        <label className="field">
          <span>Heure d'envoi</span>
          <input className="input mono" type="time" min="09:00" max="12:00" step="900" value={r.hour} onChange={(e) => set('hour', e.target.value)} />
        </label>
      </div>
      <label className="field">
        <span>Message</span>
        <textarea className="input" maxLength={280} value={r.message} onChange={(e) => set('message', e.target.value)} />
      </label>
      <button className="btn" onClick={save}>Enregistrer</button>
      {saved && <p className="small" role="status" style={{ margin: 0 }}>Rappel enregistré. L'envoi démarre dès que le service de courriel de la plateforme est branché.</p>}
    </section>
  )
}

function Clients({ restaurant }) {
  const { data: cards = [] } = useData(() => api.loadCards(restaurant), [restaurant.id])
  const goal = loyaltySettings(restaurant).goal
  return (
    <section className="ticket stack">
      <h2 className="h2">Fichier clients ({cards.length})</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Vous êtes responsable de ce fichier. Il ne sert qu'à la fidélité et au rappel accepté par le client ; ne l'utilisez pas pour d'autres envois. Chaque client peut supprimer sa carte lui-même ; les cartes sans passage depuis 3 ans sont effacées automatiquement.
      </p>
      <table>
        <thead><tr><th>Prénom</th><th>Passages</th><th>Tampons</th><th>Dernier passage</th><th>Rappel</th></tr></thead>
        <tbody>
          {cards.map((c) => (
            <tr key={c.id}>
              <td>{c.firstName}</td>
              <td className="mono">{c.visits}</td>
              <td className="mono">{Math.min(c.stamps, goal)}/{goal}</td>
              <td>{c.lastVisitAt ? fmtDay(c.lastVisitAt) : '—'}</td>
              <td>{c.reminderOptIn ? 'Oui' : 'Non'}</td>
            </tr>
          ))}
          {cards.length === 0 && <tr><td colSpan={5} className="muted">Aucune carte pour l'instant.</td></tr>}
        </tbody>
      </table>
    </section>
  )
}
