"use client";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { SHIPMENT_STATUSES } from "@/types/domain";
import { titleCase } from "@/lib/utils";

export function ShipmentFilters({ initial, branches }: { initial: { awb?: string; status?: string; branchId?: string; from?: string; to?: string }; branches: { _id: string; name: string; code: string }[] }) {
  const router = useRouter(); const [values, setValues] = useState(initial);
  function submit(event: FormEvent) { event.preventDefault(); const params = new URLSearchParams(Object.entries(values).filter(([, value]) => value)); router.push(`/admin/shipments?${params}`); }
  return <form onSubmit={submit} className="card mb-6 grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-6 lg:items-end"><Field label="AWB starts with" htmlFor="filter-awb"><Input id="filter-awb" value={values.awb ?? ""} onChange={(e) => setValues({ ...values, awb: e.target.value })} placeholder="YCS-2026…" /></Field><Field label="Status" htmlFor="filter-status"><Select id="filter-status" value={values.status ?? ""} onChange={(e) => setValues({ ...values, status: e.target.value })}><option value="">All statuses</option>{SHIPMENT_STATUSES.map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}</Select></Field><Field label="Current branch" htmlFor="filter-branch"><Select id="filter-branch" value={values.branchId ?? ""} onChange={(e) => setValues({ ...values, branchId: e.target.value })}><option value="">All assigned branches</option>{branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.code} · {branch.name}</option>)}</Select></Field><Field label="Booked from" htmlFor="filter-from"><Input id="filter-from" type="date" value={values.from ?? ""} onChange={(e) => setValues({ ...values, from: e.target.value })} /></Field><Field label="Booked to" htmlFor="filter-to"><Input id="filter-to" type="date" value={values.to ?? ""} onChange={(e) => setValues({ ...values, to: e.target.value })} /></Field><div className="flex gap-2"><Button type="submit"><Search className="h-4 w-4" />Apply</Button>{Object.values(values).some(Boolean) && <Button type="button" variant="ghost" size="icon" aria-label="Clear filters" onClick={() => { setValues({}); router.push("/admin/shipments"); }}><X className="h-4 w-4" /></Button>}</div></form>;
}
