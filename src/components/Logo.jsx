import { Link } from 'react-router-dom'

export default function Logo({ to = '/' }) {
  return (
    <Link to={to} className="logo" aria-label="MANGEZ VITE ! accueil">
      MANGEZ VITE<b>!</b>
    </Link>
  )
}
