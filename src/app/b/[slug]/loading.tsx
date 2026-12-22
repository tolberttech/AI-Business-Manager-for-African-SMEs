export default function Loading() {
  return (
    <div className="animate-pulse space-y-5" role="status" aria-label="Loading">
      <div className="h-8 w-48 rounded-md bg-muted" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-28 rounded-xl bg-muted" />)}</div>
      <div className="h-72 rounded-xl bg-muted" />
    </div>
  );
}
