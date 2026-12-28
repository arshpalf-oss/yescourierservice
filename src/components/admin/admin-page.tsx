import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function PageHeading({ eyebrow, title, description, actions }: { eyebrow: string; title: string; description: string; actions?: React.ReactNode }) {
  return <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between"><div className="min-w-0"><p className="text-xs font-black uppercase tracking-[.16em] text-accent-600">{eyebrow}</p><h1 className="admin-title mt-1 [text-wrap:balance]">{title}</h1><p className="admin-subtitle max-w-3xl">{description}</p></div>{actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}</div>;
}

export function FilterForm({ action, query, status, statuses, placeholder = "Search", extra }: { action: string; query?: string; status?: string; statuses?: string[]; placeholder?: string; extra?: React.ReactNode }) {
  return <form action={action} className="card mb-5 mt-6 flex flex-col gap-3 p-4 md:flex-row"><input name="q" defaultValue={query} placeholder={placeholder} className="field-input md:max-w-sm" aria-label={placeholder} />{statuses && <select name="status" defaultValue={status ?? ""} className="field-input md:max-w-52" aria-label="Filter status"><option value="">All statuses</option>{statuses.map((value) => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}</select>}{extra}<button type="submit" className="min-h-11 rounded-xl bg-accent-600 px-5 text-sm font-bold text-white shadow-sm transition-all hover:bg-accent-700">Apply filters</button>{(query || status) && <Link href={action} className="inline-flex min-h-11 items-center justify-center rounded-xl border px-4 text-sm font-bold transition-colors hover:border-accent-500 hover:text-accent-700">Clear</Link>}</form>;
}

export function Pagination({ basePath, page, pages, total, query, parameters }: { basePath: string; page: number; pages: number; total: number; query?: string; parameters?: Record<string, string | undefined> }) {
  if (pages <= 1 && total === 0) return null;
  const href = (target: number) => {
    const params = new URLSearchParams();
    Object.entries(parameters ?? {}).forEach(([key, value]) => { if (value) params.set(key, value); });
    if (query) params.set("q", query);
    params.set("page", String(target));
    return `${basePath}${basePath.includes("?") ? "&" : "?"}${params.toString()}`;
  };
  return <nav aria-label="Pagination" className="mt-5 flex flex-col gap-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between"><p>Page {page} of {Math.max(1, pages)} · {total} record{total === 1 ? "" : "s"}</p>{pages > 1 && <div className="flex gap-2">{page > 1 && <Link href={href(page - 1)} aria-label="Previous page" className="inline-flex min-h-10 items-center rounded-lg border bg-white px-3 font-bold transition-colors hover:border-accent-500 hover:text-accent-700"><ChevronLeft className="h-4 w-4" />Previous</Link>}{page < pages && <Link href={href(page + 1)} aria-label="Next page" className="inline-flex min-h-10 items-center rounded-lg border bg-white px-3 font-bold transition-colors hover:border-accent-500 hover:text-accent-700">Next<ChevronRight className="h-4 w-4" /></Link>}</div>}</nav>;
}

export function SectionHeading({ title, description }: { title: string; description?: string }) {
  return <div className="mb-4 mt-8"><h2 className="text-xl font-black tracking-tight text-ink">{title}</h2>{description && <p className="mt-1 text-sm leading-6 text-slate-500">{description}</p>}</div>;
}
