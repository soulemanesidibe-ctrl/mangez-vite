import { Link } from 'react-router-dom'
import Logo from '../components/Logo.jsx'
import { api } from '../lib/api/index.js'

export default function Home() {
  return (
    <main className="client">
      <header><Logo /></header>
      <div className="ticket stack">
        <h1 style={{ margin: 0 }}>Démo locale</h1>
        <p className="muted">
          Le plat est prêt quand le client arrive. Ouvrez la page client et l'écran cuisine côte à côte :
          les commandes passent de l'un à l'autre en direct.
        </p>
        <hr className="cut" />
        <Link className="btn block" to="/r/chez-demo">Commander comme un client</Link>
        <Link className="btn block ghost" to="/cuisine/chez-demo" target="_blank">Ouvrir l'écran cuisine</Link>
        <Link className="btn block ghost" to="/gerant/chez-demo">Espace gérant</Link>
        <hr className="cut" />
        {api.mode === 'local' ? (
          <>
            <p className="small muted">
              Mode démo local : données gardées dans ce navigateur, paiement simulé sans débit.
            </p>
            <button className="btn sm ghost" onClick={() => confirm('Effacer toutes les commandes de démo ?') && api.resetDemo()}>
              Réinitialiser la démo
            </button>
          </>
        ) : (
          <p className="small muted">
            Connecté à la base Supabase (Paris) : la commande passée sur un téléphone arrive sur la tablette
            cuisine. Paiement simulé sans débit. L'écran cuisine et l'espace gérant demandent le compte de l'équipe.
          </p>
        )}
      </div>
    </main>
  )
}
