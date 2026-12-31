export default function DashboardLoading() {
  return (
    <section className="workspace-loading" role="status" aria-live="polite" aria-busy="true">
      <p className="sr-only">Loading your page...</p>
      <div className="loading-placeholder" aria-hidden="true">
        <span /><span /><span /><span /><span />
      </div>
    </section>
  )
}
