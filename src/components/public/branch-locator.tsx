"use client";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { Clock3, MapPin, Phone, Search } from "lucide-react";
import { apiRequest, errorMessage } from "@/components/shared/api-client";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { EmptyState, ErrorState, LoadingState } from "@/components/shared/data-state";
import { titleCase } from "@/lib/utils";

interface PublicBranch { _id: string; name: string; code: string; address: string; city: string; state: string; pinCode: string; contactPhone: string; contactEmail?: string; operatingHours: string; capabilities: string[]; }
const states = ["Uttar Pradesh", "Delhi", "Haryana", "Rajasthan", "Madhya Pradesh", "Maharashtra", "Karnataka", "Tamil Nadu", "West Bengal", "Telangana"];
export function BranchLocator() {
  const [branches, setBranches] = useState<PublicBranch[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [filters, setFilters] = useState({ city: "", state: "", pinCode: "" });
  const load = useCallback(async (values = filters) => {
    setLoading(true); setError("");
    const params = new URLSearchParams(Object.entries(values).filter(([, value]) => value));
    try { const response = await apiRequest<{ branches: PublicBranch[] }>(`/api/v1/public/branches?${params}`); setBranches(response.branches); }
    catch (reason) { setError(errorMessage(reason)); } finally { setLoading(false); }
  }, [filters]);
  useEffect(() => { void load({ city: "", state: "", pinCode: "" }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  function submit(event: FormEvent) { event.preventDefault(); void load(filters); }
  return <div><form onSubmit={submit} className="card grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4 lg:items-end"><Field label="City" htmlFor="branch-city"><Input id="branch-city" value={filters.city} onChange={(e) => setFilters({ ...filters, city: e.target.value })} placeholder="e.g. Mathura" /></Field><Field label="State" htmlFor="branch-state"><Select id="branch-state" value={filters.state} onChange={(e) => setFilters({ ...filters, state: e.target.value })}><option value="">All states</option>{states.map((state) => <option key={state}>{state}</option>)}</Select></Field><Field label="PIN code" htmlFor="branch-pin"><Input id="branch-pin" inputMode="numeric" pattern="\d{6}" maxLength={6} value={filters.pinCode} onChange={(e) => setFilters({ ...filters, pinCode: e.target.value.replace(/\D/g, "") })} placeholder="6-digit PIN" /></Field><Button type="submit" loading={loading}><Search className="h-4 w-4" />Search branches</Button></form>
    <div className="mt-8" aria-live="polite">{loading && <LoadingState label="Finding active YCS locations…" />}{error && <ErrorState description={error} onRetry={() => void load()} />}{!loading && !error && !branches.length && <EmptyState title="No matching public branches" description="Try a nearby city or remove the PIN filter. You can also contact support to confirm pickup serviceability." />}{!loading && !error && <><p className="mb-4 text-sm font-medium text-slate-500">{branches.length} active public {branches.length === 1 ? "location" : "locations"}</p><div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">{branches.map((branch) => <article key={branch._id} className="card interactive-card flex flex-col p-6"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-black tracking-widest text-brand-600">{branch.code}</p><h2 className="mt-1 text-lg font-bold">{branch.name}</h2></div><MapPin className="h-6 w-6 text-accent-500" /></div><p className="mt-4 flex-1 text-sm leading-6 text-slate-600">{branch.address}<br />{branch.city}, {branch.state} {branch.pinCode}</p><div className="mt-4 flex flex-wrap gap-1.5">{branch.capabilities.filter((item) => ["booking_counter", "pickup_operations", "delivery_branch"].includes(item)).map((item) => <span key={item} className="rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-bold text-brand-700">{titleCase(item)}</span>)}</div><div className="mt-5 space-y-2 border-t pt-4 text-xs leading-5 text-slate-500"><p className="flex gap-2"><Clock3 className="h-4 w-4 shrink-0" />{branch.operatingHours}</p><a className="flex gap-2 font-semibold text-brand-700" href={`tel:${branch.contactPhone.replace(/\s/g, "")}`}><Phone className="h-4 w-4" />{branch.contactPhone}</a></div></article>)}</div></>}</div>
  </div>;
}
