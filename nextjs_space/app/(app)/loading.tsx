export default function AppLoading() {
  return (
    <div className="p-4 sm:p-6" aria-busy="true" aria-label="Chargement">
      <div className="h-8 w-48 animate-pulse rounded-md bg-muted" />
      <div className="mt-2 h-4 w-72 max-w-full animate-pulse rounded bg-muted/70" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-xl bg-card shadow-sm" />
        ))}
      </div>
      <div className="mt-6 h-64 animate-pulse rounded-xl bg-card shadow-sm" />
    </div>
  )
}
