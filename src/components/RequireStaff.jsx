import { useEffect, useState } from 'react'
import Logo from './Logo.jsx'
import { TicketSkeleton } from './Loading.jsx'
import { api } from '../lib/api/index.js'

// Écran cuisine et espace gérant : réservés à l'équipe du restaurant (en mode Supabase).
export default function RequireStaff({ children }) {
  const [user, setUser] = useState(undefined)
  const [form, setForm] = useState({ email: '', password: '' })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const load = () => api.getUser().then(setUser).catch(() => setUser(null))
    load()
    return api.onAuth(load)
  }, [])

  if (user === undefined) return <TicketSkeleton />
  if (user) return children

  async function submit(e) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    const res = await api.signIn(form.email.trim(), form.password).catch(() => ({ ok: false, network: true }))
    setBusy(false)
    if (!res.ok) setError(res.network ? 'Connexion impossible. Vérifiez le réseau du restaurant et réessayez.' : 'E-mail ou mot de passe incorrect. Vérifiez les deux, puis réessayez.')
  }

  return (
    <main className="client">
      <header><Logo /></header>
      <form className="ticket stack" onSubmit={submit}>
        <h1 style={{ margin: 0 }}>Espace restaurant</h1>
        <p className="muted small" style={{ margin: 0 }}>Écran cuisine et espace gérant : connectez-vous avec le compte de votre équipe.</p>
        <label className="field">
          <span>E-mail</span>
          <input className="input" type="email" autoComplete="username" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </label>
        <label className="field">
          <span>Mot de passe</span>
          <input className="input" type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </label>
        {error && <div className="alert" role="alert">{error}</div>}
        <button className="btn block" type="submit" disabled={busy}>{busy ? 'Connexion…' : 'Se connecter'}</button>
      </form>
    </main>
  )
}
