import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, Paperclip, ShieldCheck } from "lucide-react";
import { requirePageActor } from "@/lib/auth/page";
import { getException } from "@/lib/domain/operations-query";
import { canAccessBranch } from "@/lib/auth/scope";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { NotFoundError } from "@/lib/domain/errors";
import { StatusBadge } from "@/components/shared/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ExceptionActions } from "@/components/admin/exception-actions";
import { formatDate, titleCase } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Exception Case" };
const severityClass: Record<string, string> = { low: "bg-slate-100 text-slate-700", medium: "bg-blue-100 text-blue-800", high: "bg-amber-100 text-amber-900", critical: "bg-red-100 text-red-800" };

export default async function ExceptionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const actor = await requirePageActor(crypto.randomUUID()); let record: Awaited<ReturnType<typeof getException>>;
  try { record = await getException(id, actor); } catch (error) { if (error instanceof NotFoundError) notFound(); throw error; }
  const global = ["super_admin", "national_operations"].includes(actor.role);
  const locationAccess = record.branch ? canAccessBranch(actor, record.branch) : record.regionId ? global || (actor.role === "regional_manager" && actor.regionIds.includes(record.regionId)) : false;
  const canManage = hasPermission(actor, PERMISSIONS.exceptionManage) && locationAccess;
  return <div className="mx-auto max-w-6xl"><Link href="/admin/exceptions" className="text-xs font-bold text-brand-700">← Exception queue</Link><div className="mt-3 flex flex-wrap items-center gap-3"><h1 className="font-mono text-2xl font-black sm:text-3xl">{record.caseNumber}</h1><StatusBadge status={record.status} /><span className={`rounded-full px-3 py-1 text-xs font-black uppercase ${severityClass[record.severity] ?? severityClass.medium}`}>{record.severity}</span></div><p className="admin-subtitle">{titleCase(record.type)} · Opened {formatDate(record.createdAt, true)}</p><div className="mt-7 grid gap-6 lg:grid-cols-[1fr_390px]"><div className="space-y-6"><Card className="border-amber-200"><CardHeader><CardTitle className="flex items-center gap-2 text-amber-950"><AlertTriangle className="h-5 w-5" />Investigation record</CardTitle></CardHeader><CardContent><p className="whitespace-pre-wrap text-sm leading-7 text-slate-700">{record.notes}</p><div className="mt-5 grid gap-4 border-t pt-5 text-sm sm:grid-cols-2"><div><p className="text-xs text-slate-400">Branch / region</p><p className="mt-1 font-bold">{record.branch ? `${record.branch.name} (${record.branch.code})` : record.regionId ? `Region ${record.regionId}` : "No location"}</p></div><div><p className="text-xs text-slate-400">Owner</p><p className="mt-1 font-bold">{record.owner?.name ?? "Unassigned"}</p>{record.owner?.phone && <p className="text-xs text-slate-500">{record.owner.phone}</p>}</div><div><p className="text-xs text-slate-400">AWB</p>{record.shipment ? <Link href={`/admin/shipments/${record.shipment.awbNumber}`} className="mt-1 inline-block font-mono font-bold text-brand-700">{record.shipment.awbNumber}</Link> : <p className="mt-1 font-mono text-xs">{record.awbNumber ?? "—"}</p>}</div><div><p className="text-xs text-slate-400">Attached evidence</p><p className="mt-1 flex items-center gap-2 font-bold"><Paperclip className="h-4 w-4 text-slate-400" />{record.attachmentCount} file{record.attachmentCount === 1 ? "" : "s"}</p></div>{record.manifest && <div><p className="text-xs text-slate-400">Manifest</p><Link href={`/admin/manifests/${record.manifest._id}`} className="mt-1 inline-block font-mono font-bold text-brand-700">{record.manifest.manifestNumber}</Link></div>}{record.bag && <div><p className="text-xs text-slate-400">Bag / container</p><Link href={`/admin/bags/${record.bag._id}`} className="mt-1 inline-block font-mono font-bold text-brand-700">{record.bag.code}</Link></div>}</div></CardContent></Card>{(record.resolutionAction || record.resolutionNotes) && <Card><CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-brand-600" />Resolution record</CardTitle></CardHeader><CardContent><p className="text-sm font-bold">{record.resolutionAction}</p><p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-slate-600">{record.resolutionNotes}</p><p className="mt-4 border-t pt-4 text-xs text-slate-400">Resolved by {record.resolvedBy?.name ?? "—"} · {formatDate(record.resolvedAt, true)}</p></CardContent></Card>}</div><aside><Card className="lg:sticky lg:top-24"><CardHeader><CardTitle>Case actions</CardTitle></CardHeader><CardContent><ExceptionActions id={record._id} status={record.status} canManage={canManage} /></CardContent></Card></aside></div></div>;
}
