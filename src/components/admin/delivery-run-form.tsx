"use client";

import { FormEvent, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Route, Truck } from "lucide-react";
import { useOperation } from "@/components/shared/use-operation";
import { ErrorState } from "@/components/shared/data-state";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { formatDate, formatMoney, titleCase } from "@/lib/utils";

interface BranchOption { _id: string; name: string; code: string; city: string }
interface RiderOption { _id: string; name: string; phone?: string; branchIds: string[] }
interface VehicleOption { _id: string; registrationNumber: string; type: string; branch: string; capacityNote?: string }
interface ShipmentOption {
  _id: string; awbNumber: string; branch: string; currentStatus: string; receiverCity: string;
  deliveryAttemptCount: number; custodySince: Date | string; paymentType?: string; codAmount?: number;
}
interface Props {
  branches: BranchOption[]; riders: RiderOption[]; vehicles: VehicleOption[]; shipments: ShipmentOption[];
  shipmentTotal: number; defaultDate: string; maxDeliveryAttempts: number; canOverride: boolean; canViewFinance: boolean;
}

export function DeliveryRunForm({ branches, riders, vehicles, shipments, shipmentTotal, defaultDate, maxDeliveryAttempts, canOverride, canViewFinance }: Props) {
  const [branchId, setBranchId] = useState("");
  const [riderId, setRiderId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [selected, setSelected] = useState<string[]>([]);
  const [overrideReason, setOverrideReason] = useState("");
  const [created, setCreated] = useState<{ _id: string; runNumber: string } | null>(null);
  const { loading, error, run } = useOperation();
  const router = useRouter();
  const availableRiders = useMemo(() => riders.filter((rider) => rider.branchIds.includes(branchId)), [riders, branchId]);
  const availableVehicles = useMemo(() => vehicles.filter((vehicle) => vehicle.branch === branchId), [vehicles, branchId]);
  const availableShipments = useMemo(() => shipments.filter((shipment) => shipment.branch === branchId), [shipments, branchId]);

  function toggleShipment(id: string, checked: boolean) {
    setSelected((current) => checked ? (current.includes(id) || current.length >= 500 ? current : [...current, id]) : current.filter((item) => item !== id));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const response = await run<{ result: { run: { _id: string; runNumber: string }; items: unknown[] } }>("/api/v1/delivery-runs", {
      branchId, riderId, vehicleId: vehicleId || undefined, date, shipmentIds: selected,
      ruleOverrideReason: overrideReason || undefined,
    });
    if (response) {
      setCreated(response.result.run);
      router.refresh();
    }
  }

  if (created) return (
    <div className="card p-7 text-center" role="status">
      <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
      <h2 className="mt-4 font-mono text-2xl font-black">{created.runNumber}</h2>
      <p className="mt-2 text-sm leading-6 text-slate-500">Run created. Review the assigned parcels and complete the physical handover before the rider can start delivery.</p>
      <Link href={`/admin/delivery/${created._id}`} className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-accent-600 transition-all duration-200 hover:bg-accent-700 px-5 text-sm font-bold text-white">Open delivery run</Link>
      <Button type="button" variant="ghost" className="ml-2 mt-6" onClick={() => { setCreated(null); setSelected([]); setRiderId(""); setVehicleId(""); }}>Create another</Button>
    </div>
  );

  return (
    <form onSubmit={submit} className="card grid gap-5 p-5 sm:p-6">
      {error && <ErrorState title="Delivery run not created" description={error} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Destination delivery branch" htmlFor="run-branch" required>
          <Select id="run-branch" value={branchId} onChange={(event) => { setBranchId(event.target.value); setRiderId(""); setVehicleId(""); setSelected([]); }} required>
            <option value="">Select branch</option>
            {branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.code} · {branch.name} · {branch.city}</option>)}
          </Select>
        </Field>
        <Field label="Run date" htmlFor="run-date" required>
          <Input id="run-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
        </Field>
        <Field label="Assigned rider" htmlFor="run-rider" required hint={!branchId ? "Select a branch first" : !availableRiders.length ? "No active rider is assigned to this branch" : undefined}>
          <Select id="run-rider" value={riderId} onChange={(event) => setRiderId(event.target.value)} required disabled={!branchId}>
            <option value="">Select rider</option>
            {availableRiders.map((rider) => <option key={rider._id} value={rider._id}>{rider.name}{rider.phone ? ` · ${rider.phone}` : ""}</option>)}
          </Select>
        </Field>
        <Field label="Vehicle (optional)" htmlFor="run-vehicle">
          <Select id="run-vehicle" value={vehicleId} onChange={(event) => setVehicleId(event.target.value)} disabled={!branchId}>
            <option value="">No vehicle assigned</option>
            {availableVehicles.map((vehicle) => <option key={vehicle._id} value={vehicle._id}>{vehicle.registrationNumber} · {vehicle.type}</option>)}
          </Select>
        </Field>
      </div>

      <fieldset className="rounded-2xl border p-4" disabled={!branchId}>
        <legend className="px-2 text-sm font-black">Eligible destination parcels</legend>
        <p className="mb-3 text-xs leading-5 text-slate-500">Only unassigned parcels physically at their destination branch are listed. Select up to 500; the server rechecks every custody and delivery-rule condition.</p>
        {!branchId ? <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Select a branch to view eligible parcels.</p> : availableShipments.length ? (
          <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
            {availableShipments.map((shipment) => {
              const attemptWarning = shipment.deliveryAttemptCount >= maxDeliveryAttempts;
              return (
                <label key={shipment._id} className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition hover:border-brand-400 has-checked:border-brand-500 has-checked:bg-brand-50/50">
                  <input type="checkbox" className="mt-1 h-4 w-4 accent-brand-600" checked={selected.includes(shipment._id)} onChange={(event) => toggleShipment(shipment._id, event.target.checked)} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center justify-between gap-2"><span className="font-mono text-xs font-black">{shipment.awbNumber}</span><span className="text-[11px] font-bold text-slate-500">{titleCase(shipment.currentStatus)}</span></span>
                    <span className="mt-1 block text-xs text-slate-500">{shipment.receiverCity} · {shipment.deliveryAttemptCount} prior attempt{shipment.deliveryAttemptCount === 1 ? "" : "s"} · Held since {formatDate(shipment.custodySince, true)}</span>
                    {canViewFinance && shipment.paymentType === "cod" && <span className="mt-1 block text-xs font-bold text-amber-800">COD {formatMoney(shipment.codAmount)}</span>}
                    {attemptWarning && <span className="mt-1 block text-xs font-bold text-red-700">Maximum attempts reached; an authorized override reason is required.</span>}
                  </span>
                </label>
              );
            })}
          </div>
        ) : <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No eligible loose parcels at this branch. You can create an empty draft and add parcels later.</p>}
        {shipmentTotal > shipments.length && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">Showing the first {shipments.length} of {shipmentTotal} eligible parcels across your scope. Work branch by branch or ask an administrator to narrow the queue.</p>}
        <p className="mt-3 text-xs font-bold text-slate-600">{selected.length} selected</p>
      </fieldset>

      {canOverride && <Field label="Delivery-rule override reason (only when required)" htmlFor="run-override" hint="Attempt limits, reattempt intervals and branch-hold limits are enforced again on the server.">
        <Textarea id="run-override" value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} minLength={5} maxLength={1000} />
      </Field>}
      <Button type="submit" size="lg" loading={loading} disabled={!branchId || !riderId || !date}>
        {selected.length ? <Route className="h-5 w-5" /> : <Truck className="h-5 w-5" />}
        {selected.length ? `Create run with ${selected.length} parcel${selected.length === 1 ? "" : "s"}` : "Create empty draft run"}
      </Button>
    </form>
  );
}
