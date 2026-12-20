export default function AdminLoading() {
  return <div className="mx-auto max-w-[1600px] animate-pulse" role="status" aria-live="polite">
    <span className="sr-only">Loading live operations data…</span>
    <div className="h-3 w-32 rounded-full bg-brand-100" /><div className="mt-3 h-8 w-72 max-w-full rounded-xl bg-slate-200" /><div className="mt-3 h-4 w-full max-w-xl rounded-full bg-slate-200/80" />
    <div className="mt-7 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{Array.from({ length: 8 }, (_, index) => <div key={index} className="card p-5"><div className="flex items-start justify-between"><div className="flex-1"><div className="h-3 w-24 rounded-full bg-slate-200" /><div className="mt-3 h-8 w-16 rounded-lg bg-brand-100" /></div><div className="h-10 w-10 rounded-xl bg-slate-100" /></div><div className="mt-4 h-3 w-20 rounded-full bg-slate-100" /></div>)}</div>
    <div className="card mt-8 overflow-hidden"><div className="border-b p-5"><div className="h-5 w-44 rounded-full bg-slate-200" /></div><div className="divide-y">{Array.from({ length: 5 }, (_, index) => <div key={index} className="grid grid-cols-4 gap-4 p-5"><div className="h-4 rounded-full bg-slate-200" /><div className="h-4 rounded-full bg-slate-100" /><div className="h-4 rounded-full bg-slate-100" /><div className="h-4 rounded-full bg-brand-50" /></div>)}</div></div>
  </div>;
}
