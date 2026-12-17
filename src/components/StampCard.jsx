import { rewardLabel } from '../lib/loyalty.js'

// Carte à tampons façon ticket : un trou poinçonné par passage.
export default function StampCard({ stamps, goal, settings, compact = false }) {
  const filled = Math.min(stamps, goal)
  const ready = stamps >= goal
  return (
    <div className={`stampcard ${compact ? 'compact' : ''}`}>
      <div className="row between">
        <span className="upper">Carte de fidélité</span>
        <span className="mono small" aria-hidden="true">{filled}/{goal}</span>
      </div>
      <ol className="stamps" aria-label={`${filled} passage${filled > 1 ? 's' : ''} sur ${goal}`}>
        {Array.from({ length: goal }, (_, i) => (
          <li key={i} className={i < filled ? 'on' : ''} aria-hidden="true">{i < filled ? '✓' : i + 1}</li>
        ))}
      </ol>
      <p className="small" style={{ margin: 0 }}>
        {ready ? (
          <strong>Récompense disponible : {rewardLabel(settings)} à votre prochaine commande.</strong>
        ) : (
          <>Encore {goal - filled} passage{goal - filled > 1 ? 's' : ''} avant {rewardLabel(settings)}.</>
        )}
      </p>
    </div>
  )
}
