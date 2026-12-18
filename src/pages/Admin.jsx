import { useEffect, useId, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import '../admin.css'
import Logo from '../components/Logo.jsx'
import RequireStaff from '../components/RequireStaff.jsx'
import { api } from '../lib/api/index.js'
import {
  CANCEL_REASONS, CODE_STATES, CUTS_ORDERING, EDITABLE_STATUSES, REDEEM_ERRORS, STATUSES, codeState, daysLeft,
  describeBenefit, effectiveStatus, filterRows, generateCode, monthlyRecurring, statusCounts, todoQueue,
  validateCodeDraft,
} from '../lib/admin.js'
import { fmtPrice } from '../lib/format.js'
import { useData } from '../lib/useData.js'

const date = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short', year: 'numeric' })
const dateTime = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })
const fmtDate = (ms) => (ms ? date.format(ms) : '—')
const toInput = (ms) => (ms ? ymd.format(ms) : '')
const fromInput = (s) => (s ? new Date(`${s}T23:59:00`).getTime() : null)

const TABS = [
  { id: 'tour', label: 'Tour de contrôle' },
  { id: 'restaurants', label: 'Restaurants' },
  { id: 'codes', label: 'Codes' },
  { id: 'journal', label: 'Journal' },
]

export default function Admin() {
  return (
    <RequireStaff>
      <PlatformGate />
    </RequireStaff>
  )
}

// Deuxième barrière : la base revérifie le rôle à chaque appel, l'écran ne fait que l'annoncer.
function PlatformGate() {
  const [ok, setOk] = useState(undefined)
  useEffect(() => {
    api.isPlatformAdmin().then(setOk).catch(() => setOk(false))
  }, [])
  if (ok === undefined) return <main className="client"><p>Vérification des droits…</p></main>
  if (!ok) {
    return (
      <main className="client">
        <header><Logo /></header>
        <div className="ticket stack">
          <h1 style={{ margin: 0 }}>Accès réservé</h1>
          <p>Cet espace est réservé à l'équipe MANGEZ VITE !. Votre compte n'y a pas accès.</p>
          <button className="btn ghost" onClick={() => api.signOut()}>Changer de compte</button>
        </div>
      </main>
    )
  }
  return <Console />
}

function Console() {
  const [tab, setTab] = useState('tour')
  const [focus, setFocus] = useState(null)
  const { data: rows, error, reload } = useData(() => api.adminOverview(), [], { watch: api.adminWatch })
  const now = Date.now()
  const queue = useMemo(() => todoQueue(rows ?? [], now), [rows, now])
  const urgent = queue.filter((q) => q.signals.some((s) => s.level === 'urgent')).length

  const openRestaurant = (id) => {
    setFocus(id)
    setTab('restaurants')
  }

  return (
    <div className="adm">
      <header className="adm-top">
        <div className="inner">
          <Logo to="/admin" />
          <span className="where">Administration</span>
          <nav className="adm-nav" aria-label="Sections de l'administration">
            {TABS.map((t) => (
              <button key={t.id} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
                {t.label}
                {t.id === 'tour' && urgent > 0 && <span className="count" aria-label={`${urgent} urgences`}>{urgent}</span>}
              </button>
            ))}
          </nav>
          <div className="who">
            {api.mode === 'local' && <span>Démo locale</span>}
            {api.mode !== 'local' && <button className="btn sm ghost" onClick={() => api.signOut()}>Se déconnecter</button>}
          </div>
        </div>
      </header>
      <main className="adm-main">
        {error && <div className="alert" role="alert">Chargement impossible : {error.message}</div>}
        {!rows && !error && <p>Chargement…</p>}
        {rows && tab === 'tour' && <ControlTower rows={rows} queue={queue} now={now} onOpen={openRestaurant} />}
        {rows && tab === 'restaurants' && <Restaurants rows={rows} reload={reload} now={now} focus={focus} />}
        {tab === 'codes' && <Codes onChange={reload} />}
        {tab === 'journal' && <Journal />}
      </main>
    </div>
  )
}

function ControlTower({ rows, queue, now, onOpen }) {
  const counts = statusCounts(rows, now)
  const orders = rows.reduce((s, r) => s + (r.orders30d ?? 0), 0)
  return (
    <>
      <h1>Tour de contrôle</h1>
      <p className="lede">Ce qui demande une action aujourd'hui : argent en jeu d'abord, risques de départ ensuite.</p>
      <div className="adm-grid">
        <section aria-labelledby="todo-title">
          <h2 id="todo-title">À traiter <span className="mono muted">({queue.length})</span></h2>
          {queue.length === 0 ? (
            <div className="empty">
              <strong>Rien à traiter.</strong>
              <p>Aucun impayé, aucune fin d'essai proche, aucun restaurant inactif.</p>
            </div>
          ) : (
            <ul className="todo">
              {queue.map(({ row, signals }) => {
                const isUrgent = signals.some((s) => s.level === 'urgent')
                return (
                  <li key={row.id} className={isUrgent ? 'is-urgent' : ''}>
                    <div>
                      <div className="name">{row.name}</div>
                      <div className="row wrap small muted" style={{ gap: 8, marginTop: 4 }}>
                        <StatusChip row={row} now={now} />
                        <span className="mono">{row.orders30d ?? 0} cmd / 30 j</span>
                      </div>
                    </div>
                    <button className="btn sm ghost" onClick={() => onOpen(row.id)}>
                      Ouvrir la fiche<span className="sr-only"> de {row.name}</span>
                    </button>
                    <ul className="signals">
                      {signals.map((s) => (
                        <li key={s.code}>
                          <span className={`level ${s.level}`}>{s.level === 'urgent' ? 'Urgent' : 'À surveiller'}</span>
                          <span>{s.text}</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
        <aside className="ticket zticket" aria-labelledby="z-title">
          <h2 id="z-title">Ticket Z</h2>
          <p className="date">{fmtDate(now)}</p>
          <hr className="cut" />
          <ZLine label="Restaurants" value={counts.all} />
          <ZLine label="Payants" value={counts.active ?? 0} />
          <ZLine label="En essai" value={(counts.trial ?? 0) + (counts.trial_expired ?? 0)} />
          <ZLine label="Impayés" value={counts.past_due ?? 0} />
          <ZLine label="Suspendus" value={counts.suspended ?? 0} />
          <ZLine label="Commandes 30 j" value={orders} />
          <hr className="cut" />
          <ZLine label="Revenu mensuel" value={fmtPrice(monthlyRecurring(rows, now))} total />
          <p className="foot">Abonnements payants, remises en cours déduites. Estimation, hors frais de paiement.</p>
        </aside>
      </div>
    </>
  )
}

function ZLine({ label, value, total }) {
  return (
    <div className={`zline${total ? ' total' : ''}`}>
      <span>{label}</span>
      <i aria-hidden="true" />
      <b>{value}</b>
    </div>
  )
}

function StatusChip({ row, now }) {
  const s = effectiveStatus(row, now)
  const meta = STATUSES[s]
  return <span className={`chip ${meta.chip}`} title={meta.hint}>{meta.label}</span>
}

function dueLine(row, now) {
  const s = effectiveStatus(row, now)
  if (s === 'trial') {
    const d = daysLeft(row.trialEndsAt, now)
    return d != null ? `fin d'essai dans ${d} j` : null
  }
  if (s === 'trial_expired') return `essai terminé le ${fmtDate(row.trialEndsAt)}`
  if (s === 'active' && row.currentPeriodEnd) return `échéance le ${fmtDate(row.currentPeriodEnd)}`
  if (s === 'past_due' && row.pastDueSince) return `impayé depuis le ${fmtDate(row.pastDueSince)}`
  if (s === 'cancelled' && row.cancelReason) return CANCEL_REASONS[row.cancelReason]
  return null
}

const FILTERS = ['all', 'trial', 'trial_expired', 'active', 'past_due', 'suspended', 'cancelled']

function Restaurants({ rows, reload, now, focus }) {
  const [status, setStatus] = useState('all')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(focus)
  const counts = statusCounts(rows, now)
  const shown = filterRows(rows, { status, query }, now)

  return (
    <>
      <h1>Restaurants clients</h1>
      <p className="lede">Statut d'abonnement, essai et codes de chaque restaurant. Suspendre ou résilier coupe aussitôt la commande en ligne ; la carte reste visible.</p>
      <div className="toolbar">
        <div className="filters" role="group" aria-label="Filtrer par statut">
          {FILTERS.filter((f) => f === 'all' || counts[f]).map((f) => (
            <button key={f} aria-pressed={status === f} onClick={() => setStatus(f)}>
              {f === 'all' ? 'Tous' : STATUSES[f].label} <span className="n">{counts[f] ?? 0}</span>
            </button>
          ))}
        </div>
        <label className="search">
          <span className="sr-only">Rechercher un restaurant ou un code</span>
          <input className="input" type="search" placeholder="Restaurant, ville ou code" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      <p className="sr-only" role="status">{shown.length} restaurant(s) affiché(s)</p>
      {shown.length === 0 ? (
        <div className="empty">
          <strong>Aucun restaurant ne correspond.</strong>
          <p>Changez de filtre ou effacez la recherche.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="adm-table stack-table">
            <caption className="sr-only">Restaurants clients et abonnements</caption>
            <thead>
              <tr>
                <th scope="col">Restaurant</th>
                <th scope="col">Statut</th>
                <th scope="col">Formule</th>
                <th scope="col" className="num">Cmd 30 j</th>
                <th scope="col">Codes</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const isOpen = open === r.id
                const due = dueLine(r, now)
                return [
                  <tr key={r.id} className={isOpen ? 'open' : ''}>
                    <td data-label="Restaurant">
                      <strong>{r.name}</strong>
                      <span className="sub">/{r.slug}{r.address ? ` · ${r.address}` : ''}</span>
                    </td>
                    <td data-label="Statut">
                      <StatusChip row={r} now={now} />
                      {due && <span className="due">{due}</span>}
                    </td>
                    <td data-label="Formule">
                      {r.plan ?? '—'}
                      {r.monthlyPriceCents != null && <span className="sub">{fmtPrice(r.monthlyPriceCents)} / mois{r.discountPct > 0 && r.discountUntil > now ? ` · −${r.discountPct} %` : ''}</span>}
                    </td>
                    <td className="num" data-label="Commandes 30 j">{r.orders30d ?? 0}</td>
                    <td className="mono small" data-label="Codes">{r.codes?.length ? r.codes.join(', ') : '—'}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button className={`btn sm ${isOpen ? '' : 'ghost'}`} aria-expanded={isOpen} aria-controls={`edit-${r.id}`} onClick={() => setOpen(isOpen ? null : r.id)}>
                        {isOpen ? 'Fermer' : 'Gérer'}<span className="sr-only"> {r.name}</span>
                      </button>
                    </td>
                  </tr>,
                  isOpen && (
                    <tr key={`${r.id}-edit`} className="editor" id={`edit-${r.id}`}>
                      <td colSpan={6}>
                        <SubscriptionEditor row={r} reload={reload} />
                      </td>
                    </tr>
                  ),
                ]
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

function SubscriptionEditor({ row, reload }) {
  const id = useId()
  const [f, setF] = useState({
    status: row.status,
    trialEndsAt: toInput(row.trialEndsAt),
    currentPeriodEnd: toInput(row.currentPeriodEnd),
    plan: row.plan ?? '',
    price: row.monthlyPriceCents != null ? String(row.monthlyPriceCents / 100) : '',
    cancelReason: row.cancelReason ?? '',
    note: row.note ?? '',
  })
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState('')
  const [codeMsg, setCodeMsg] = useState(null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  const cutsNow = CUTS_ORDERING.has(f.status) && !CUTS_ORDERING.has(row.status)
  const reopens = !CUTS_ORDERING.has(f.status) && CUTS_ORDERING.has(row.status)
  const missingReason = f.status === 'cancelled' && !f.cancelReason

  async function save(e) {
    e.preventDefault()
    if (missingReason) return setMsg({ error: 'Indiquez le motif de départ avant de résilier.' })
    setBusy(true)
    setMsg(null)
    try {
      await api.adminSetSubscription(row.id, {
        status: f.status,
        trialEndsAt: fromInput(f.trialEndsAt),
        currentPeriodEnd: fromInput(f.currentPeriodEnd),
        plan: f.plan.trim() || null,
        monthlyPriceCents: f.price === '' ? null : Math.round(Number(f.price.replace(',', '.')) * 100),
        cancelReason: f.cancelReason || null,
        note: f.note,
      })
      await reload()
      setMsg({ ok: 'Enregistré.' })
    } catch (err) {
      setMsg({ error: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function applyCode(e) {
    e.preventDefault()
    setCodeMsg(null)
    try {
      const res = await api.redeemCode(row, code)
      if (res.ok) {
        setCode('')
        setCodeMsg({ ok: 'Code appliqué.' })
        await reload()
      } else setCodeMsg({ error: REDEEM_ERRORS[res.reason] ?? 'Code refusé.' })
    } catch (err) {
      setCodeMsg({ error: err.message })
    }
  }

  const label = cutsNow ? (f.status === 'cancelled' ? 'Résilier et couper les commandes' : 'Suspendre et couper les commandes') : reopens ? 'Enregistrer et rouvrir les commandes' : 'Enregistrer'

  return (
    <div className="stack">
      <form onSubmit={save}>
        <div className="form-grid">
          <label className="field">
            <span>Statut</span>
            <select className="input" value={f.status} onChange={set('status')}>
              {EDITABLE_STATUSES.map((s) => <option key={s} value={s}>{STATUSES[s].label}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Fin d'essai</span>
            <input className="input" type="date" value={f.trialEndsAt} onChange={set('trialEndsAt')} />
          </label>
          <label className="field">
            <span>Prochaine échéance</span>
            <input className="input" type="date" value={f.currentPeriodEnd} onChange={set('currentPeriodEnd')} />
          </label>
          <label className="field">
            <span>Formule</span>
            <input className="input" value={f.plan} onChange={set('plan')} placeholder="Ex. Essentiel" />
          </label>
          <label className="field">
            <span>Prix mensuel (€)</span>
            <input className="input mono" inputMode="decimal" value={f.price} onChange={set('price')} placeholder="Ex. 49" />
            <span className="help">Hypothèse tant que le modèle de revenu n'est pas fixé.</span>
          </label>
          {f.status === 'cancelled' && (
            <label className="field">
              <span>Motif de départ</span>
              <select className="input" value={f.cancelReason} onChange={set('cancelReason')} aria-invalid={missingReason} aria-describedby={`${id}-reason`} required>
                <option value="">Choisir…</option>
                {Object.entries(CANCEL_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <span className="help" id={`${id}-reason`}>Sert à comprendre les départs.</span>
            </label>
          )}
          <label className="field wide">
            <span>Note interne</span>
            <textarea className="input" rows={2} value={f.note} onChange={set('note')} placeholder="Échanges, engagements pris, prochaine relance…" />
          </label>
        </div>
        {cutsNow && (
          <div className="alert" style={{ marginTop: 14 }}>
            La commande en ligne de <strong>{row.name}</strong> sera coupée dès l'enregistrement. Les commandes déjà payées restent servies.
          </div>
        )}
        <div className="actions">
          <button className="btn" type="submit" disabled={busy}>{busy ? 'Enregistrement…' : label}</button>
          <Link className="btn ghost" to={`/r/${row.slug}`} target="_blank">Voir la page client</Link>
          <span role="status" aria-live="polite">
            {msg?.ok && <span className="saved">{msg.ok}</span>}
          </span>
        </div>
        {msg?.error && <div className="alert" role="alert" style={{ marginTop: 12 }}>{msg.error}</div>}
      </form>
      <hr className="cut" />
      <form className="row wrap" onSubmit={applyCode} style={{ alignItems: 'flex-end' }}>
        <label className="field" style={{ minWidth: 240 }}>
          <span>Appliquer un code</span>
          <input className="input mono" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="PILOTE-2027" autoComplete="off" />
        </label>
        <button className="btn ghost" type="submit" disabled={!code.trim()}>Appliquer</button>
        <span role="status" aria-live="polite">{codeMsg?.ok && <span className="saved">{codeMsg.ok}</span>}</span>
        {codeMsg?.error && <span className="alert small" role="alert">{codeMsg.error}</span>}
      </form>
    </div>
  )
}

const EMPTY_DRAFT = { kind: 'trial', code: '', trialDays: 30, discountPct: 20, discountMonths: 3, maxRedemptions: '', expiresAt: '', note: '' }

function Codes({ onChange }) {
  const { data: codes, reload } = useData(() => api.adminCodes(), [], { watch: api.adminWatch })
  const [d, setD] = useState(() => ({ ...EMPTY_DRAFT, code: generateCode('ESSAI') }))
  const [errors, setErrors] = useState({})
  const [msg, setMsg] = useState(null)
  const [copied, setCopied] = useState(null)
  const now = Date.now()

  const draft = {
    kind: d.kind,
    code: d.code,
    trialDays: d.kind === 'trial' ? Number(d.trialDays) : null,
    discountPct: d.kind === 'discount' ? Number(d.discountPct) : null,
    discountMonths: d.kind === 'discount' ? Number(d.discountMonths) : null,
    maxRedemptions: d.maxRedemptions === '' ? null : Number(d.maxRedemptions),
    expiresAt: fromInput(d.expiresAt),
    note: d.note,
  }
  const set = (k) => (e) => setD({ ...d, [k]: e.target.value })

  async function create(e) {
    e.preventDefault()
    const errs = validateCodeDraft(draft)
    setErrors(errs)
    setMsg(null)
    if (Object.keys(errs).length) return
    try {
      await api.adminCreateCode({ ...draft, code: draft.code.trim().toUpperCase() })
      setMsg({ ok: `Code ${draft.code.toUpperCase()} créé.` })
      setD({ ...EMPTY_DRAFT, kind: d.kind, code: generateCode(d.kind === 'trial' ? 'ESSAI' : 'REMISE') })
      reload()
      onChange()
    } catch (err) {
      setMsg({ error: err.message.includes('duplicate') ? 'Ce code existe déjà.' : err.message })
    }
  }

  async function toggle(c) {
    await api.adminSetCodeActive(c.id, !c.active).catch((err) => setMsg({ error: err.message }))
    reload()
  }

  async function copy(code) {
    await navigator.clipboard?.writeText(code).catch(() => {})
    setCopied(code)
  }

  const terms = [
    draft.maxRedemptions ? `${draft.maxRedemptions} utilisation${draft.maxRedemptions > 1 ? 's' : ''} max` : 'utilisations illimitées',
    draft.expiresAt ? `valable jusqu'au ${fmtDate(draft.expiresAt)}` : 'sans date limite',
  ].join(' · ')

  return (
    <>
      <h1>Codes d'essai et de remise</h1>
      <p className="lede">Un code d'essai ajoute des jours gratuits à un restaurant en essai. Un code de remise baisse l'abonnement pendant quelques mois. Le gérant le saisit dans son espace, ou l'équipe l'applique depuis la fiche du restaurant.</p>
      <div className="codes-grid">
        <form className="ticket stack" onSubmit={create} noValidate>
          <h2>Nouveau code</h2>
          <div className="seg" role="group" aria-label="Type de code">
            <button type="button" aria-pressed={d.kind === 'trial'} onClick={() => setD({ ...d, kind: 'trial', code: generateCode('ESSAI') })}>Essai gratuit</button>
            <button type="button" aria-pressed={d.kind === 'discount'} onClick={() => setD({ ...d, kind: 'discount', code: generateCode('REMISE') })}>Remise</button>
          </div>
          <Field label="Code" error={errors.code}>
            {(p) => (
              <div className="row">
                <input {...p} className="input mono grow" value={d.code} onChange={(e) => setD({ ...d, code: e.target.value.toUpperCase() })} autoComplete="off" />
                <button type="button" className="btn ghost" onClick={() => setD({ ...d, code: generateCode(d.kind === 'trial' ? 'ESSAI' : 'REMISE') })}>Générer</button>
              </div>
            )}
          </Field>
          {d.kind === 'trial' ? (
            <Field label="Jours d'essai offerts" error={errors.trialDays}>
              {(p) => <input {...p} className="input mono" type="number" min={1} max={365} value={d.trialDays} onChange={set('trialDays')} />}
            </Field>
          ) : (
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <Field label="Remise (%)" error={errors.discountPct}>
                {(p) => <input {...p} className="input mono" type="number" min={1} max={100} value={d.discountPct} onChange={set('discountPct')} />}
              </Field>
              <Field label="Pendant (mois)" error={errors.discountMonths}>
                {(p) => <input {...p} className="input mono" type="number" min={1} max={36} value={d.discountMonths} onChange={set('discountMonths')} />}
              </Field>
            </div>
          )}
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <Field label="Utilisations max" error={errors.maxRedemptions} help="Vide : illimité">
              {(p) => <input {...p} className="input mono" type="number" min={1} value={d.maxRedemptions} onChange={set('maxRedemptions')} />}
            </Field>
            <Field label="Valable jusqu'au">
              {(p) => <input {...p} className="input" type="date" value={d.expiresAt} onChange={set('expiresAt')} />}
            </Field>
          </div>
          <Field label="Note interne">
            {(p) => <input {...p} className="input" value={d.note} onChange={set('note')} placeholder="Ex. salon, pilotes, partenaire" />}
          </Field>
          <div className="coupon" aria-label="Aperçu du code">
            <div className="code">{d.code.trim().toUpperCase() || '—'}</div>
            <div className="what">{describeBenefit(draft)}</div>
            <div className="terms">{terms}</div>
          </div>
          <button className="btn block" type="submit">Créer le code</button>
          <div role="status" aria-live="polite">{msg?.ok && <span className="saved">{msg.ok}</span>}</div>
          {msg?.error && <div className="alert" role="alert">{msg.error}</div>}
        </form>

        <section aria-labelledby="codes-list">
          <h2 id="codes-list">Codes existants</h2>
          {!codes ? <p>Chargement…</p> : codes.length === 0 ? (
            <div className="empty"><strong>Aucun code pour l'instant.</strong><p>Créez un code d'essai pour vos restaurants pilotes.</p></div>
          ) : (
            <div className="table-wrap" style={{ marginTop: 16 }}>
              <table className="adm-table stack-table">
                <caption className="sr-only">Codes d'essai et de remise</caption>
                <thead>
                  <tr><th scope="col">Code</th><th scope="col">Avantage</th><th scope="col" className="num">Utilisé</th><th scope="col">Expire</th><th scope="col">État</th><th scope="col"><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody>
                  {codes.map((c) => {
                    const st = CODE_STATES[codeState(c, now)]
                    return (
                      <tr key={c.id}>
                        <td data-label="Code">
                          <button className="copy" onClick={() => copy(c.code)} aria-label={`Copier le code ${c.code}`}>{c.code}</button>
                          {copied === c.code && <span className="sub" role="status">Copié</span>}
                          {c.note && <span className="sub">{c.note}</span>}
                        </td>
                        <td data-label="Avantage">{describeBenefit(c)}</td>
                        <td className="num" data-label="Utilisé">{c.redeemedCount}{c.maxRedemptions ? ` / ${c.maxRedemptions}` : ''}</td>
                        <td data-label="Expire">{fmtDate(c.expiresAt)}</td>
                        <td data-label="État"><span className={`chip ${st.chip}`}>{st.label}</span></td>
                        <td style={{ textAlign: 'right' }}>
                          <button className="btn sm ghost" onClick={() => toggle(c)}>{c.active ? 'Désactiver' : 'Réactiver'}<span className="sr-only"> {c.code}</span></button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  )
}

function Field({ label, error, help, children }) {
  const id = useId()
  const describedBy = [error && `${id}-err`, help && `${id}-help`].filter(Boolean).join(' ') || undefined
  return (
    <label className="field grow" htmlFor={id}>
      <span>{label}</span>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {help && <span className="help" id={`${id}-help`}>{help}</span>}
      {error && <span className="err" id={`${id}-err`}>{error}</span>}
    </label>
  )
}

const ACTIONS = {
  'subscription.update': (d) => `Abonnement : ${STATUSES[d.from]?.label ?? d.from ?? '—'} → ${STATUSES[d.to]?.label ?? d.to}${d.cancelReason ? ` (${CANCEL_REASONS[d.cancelReason]})` : ''}`,
  'code.create': (d) => `Code créé : ${d.code}`,
  'code.enable': (d) => `Code réactivé : ${d.code}`,
  'code.disable': (d) => `Code désactivé : ${d.code}`,
  'code.redeem': (d) => `Code appliqué : ${d.code}`,
}

function Journal() {
  const { data: entries, error } = useData(() => api.adminAudit(), [], { watch: api.adminWatch })
  return (
    <>
      <h1>Journal</h1>
      <p className="lede">Chaque changement d'abonnement et chaque code, avec sa date. Le journal ne peut être ni modifié ni effacé.</p>
      {error && <div className="alert" role="alert">{error.message}</div>}
      {entries && entries.length === 0 && <div className="empty"><strong>Journal vide.</strong><p>Les actions de l'équipe apparaîtront ici.</p></div>}
      {entries && entries.length > 0 && (
        <div className="table-wrap" style={{ marginTop: 20 }}>
          <table className="adm-table stack-table">
            <caption className="sr-only">Journal des actions d'administration</caption>
            <thead><tr><th scope="col">Date</th><th scope="col">Action</th><th scope="col">Restaurant</th></tr></thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="mono small" data-label="Date" style={{ whiteSpace: 'nowrap' }}>{dateTime.format(e.at)}</td>
                  <td data-label="Action">{ACTIONS[e.action]?.(e.details ?? {}) ?? e.action}</td>
                  <td data-label="Restaurant">{e.restaurantName ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
