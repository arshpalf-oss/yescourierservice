type RunRecord = {
  _id: unknown; runNumber: string; status: string; date: Date | string; branch: unknown;
  rider: unknown; vehicle?: unknown; completionStatus?: string; version?: number; createdAt?: Date | string; updatedAt?: Date | string;
};
type ItemRecord = {
  _id?: unknown; shipment?: unknown; shipmentId?: string; awbNumber: string; status: string;
  collection?: { _id?: unknown; amount?: number; paymentMode?: string; status?: string } | unknown;
};

function id(value: unknown): string | undefined {
  return value === null || value === undefined ? undefined : String(typeof value === "object" && value && "_id" in value ? (value as { _id: unknown })._id : value);
}

export function deliveryRunMutationProjection(run: RunRecord, items: ItemRecord[]) {
  // The creating manager needs only run identity/status and item AWB/status. The
  // assigned rider's collection projection remains in operations-query.ts, where
  // run membership is checked. Do not return embedded payment snapshots here.
  return {
    run: {
      _id: String(run._id), runNumber: run.runNumber, status: run.status, date: run.date,
      branch: id(run.branch), rider: id(run.rider),
      ...(id(run.vehicle) ? { vehicle: id(run.vehicle) } : {}),
      ...(run.completionStatus ? { completionStatus: run.completionStatus } : {}),
      ...(run.version !== undefined ? { version: run.version } : {}),
      ...(run.createdAt ? { createdAt: run.createdAt } : {}), ...(run.updatedAt ? { updatedAt: run.updatedAt } : {}),
    },
    items: items.map((item) => ({ ...(item._id ? { _id: String(item._id) } : {}), ...(id(item.shipment ?? item.shipmentId) ? { shipment: id(item.shipment ?? item.shipmentId) } : {}), awbNumber: item.awbNumber, status: item.status })),
  };
}
