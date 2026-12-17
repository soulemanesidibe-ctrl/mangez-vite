import { Link } from 'react-router-dom'
import Logo from '../components/Logo.jsx'
import { resetDemo } from '../lib/store.js'

export default function Home() {
  return (
    <main className="client">
      <header><Logo /></header>
      <div className="ticket stack">
        <h1 style={{ margin: 0 }}>Démo locale</h1>
        <p className="muted">
          Le plat est prêt quand le client arrive. Ouvrez la page client et l'écran cuisine dans deux onglets
          du même navigateur : les commandes passent de l'un à l'autre en direct.
        </p>
        <hr className="cut" />
        <Link className="btn block" to="/r/chez-demo">Commander comme un client</Link>
        <Link className="btn block ghost" to="/cuisine/chez-demo" target="_blank">Ouvrir l'écran cuisine</Link>
        <Link className="btn block ghost" to="/gerant/chez-demo">Espace gérant</Link>
        <hr className="cut" />
        <p className="small muted">
          Mode démo : données gardées dans ce navigateur, paiement simulé sans débit. La base Supabase sera
          branchée ensuite pour tester sur deux appareils.
        </p>
        <button className="btn sm ghost" onClick={() => confirm('Effacer toutes les commandes de démo ?') && resetDemo()}>
          Réinitialiser la démo
        </button>
      </div>
    </main>
  )
}
