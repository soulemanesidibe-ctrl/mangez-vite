import { useEffect, useState } from 'react'
import Logo from './Logo.jsx'
import { api } from '../lib/api/index.js'

// Écran cuisine et espace gérant : réservés à l'équipe du restaurant (en mode Supabase).
export default function RequireStaff({ children }) {
  const [user, setUser] = useState(undefined)
  const [form, setForm] = useState({ email: '', password: '' })
  const [error, setError] = useState(null)

  useEffect(() => {
    const load = () => api.getUser().then(setUser).catch(() => setUser(null))
    load()
    return api.onAuth(load)
  }, [])

  if (user === undefined) return <main className="client"><p>Chargement…</p></main>
  if (user) return children

  async function submit(e) {
    e.preventDefault()
    setError(null)
    const res = await api.signIn(form.email.trim(), form.password)
    if (!res.ok) setError('Identifiants refusés.')
  }

  return (
    <main className="client">
      <header><Logo /></header>
      <form className="ticket stack" onSubmit={submit}>
        <h1 style={{ margin: 0 }}>Espace restaurant</h1>
        <p className="muted small" style={{ margin: 0 }}>Connectez-vous avec le compte de votre équipe.</p>
        <label className="field">
          <span>E-mail</span>
          <input className="input" type="email" autoComplete="username" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </label>
        <label className="field">
          <span>Mot de passe</span>
          <input className="input" type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </label>
        {error && <div className="alert" role="alert">{error}</div>}
        <button className="btn block" type="submit">Se connecter</button>
      </form>
    </main>
  )
}
