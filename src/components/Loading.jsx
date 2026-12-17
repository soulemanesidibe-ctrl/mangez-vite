// Squelette de ticket pendant le chargement : la page garde sa forme, rien ne saute.
export function TicketSkeleton({ label = 'Chargement…' }) {
  return (
    <main className="client" aria-busy="true">
      <p className="sr-only" role="status">{label}</p>
      <div className="ticket" aria-hidden="true">
        <span className="skeleton title" />
        <span className="skeleton line" />
        <span className="skeleton short" />
        <hr className="cut" />
        <span className="skeleton line" />
        <span className="skeleton line" />
        <span className="skeleton short" />
      </div>
    </main>
  )
}

export function NotFound({ title, children }) {
  return (
    <main className="client">
      <div className="ticket stack">
        <h1 style={{ margin: 0 }}>{title}</h1>
        {children}
      </div>
    </main>
  )
}
