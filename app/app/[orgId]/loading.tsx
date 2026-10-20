export default function Loading() {
  return (
    <main
      id="workspace-content"
      tabIndex={-1}
      className="workspace-page"
      aria-busy="true"
      aria-label="Loading workspace"
    >
      <p role="status">Loading your workspace…</p>
      <div className="skeleton skeleton-title" />
      <div className="skeleton" />
      <div className="skeleton skeleton-panel" />
    </main>
  );
}
