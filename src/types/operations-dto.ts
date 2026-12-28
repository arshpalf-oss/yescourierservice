export interface LocationLabel { _id: string; name: string; code: string; city: string; region: string | undefined; }
export interface PersonLabel { _id: string; name: string; phone?: string; }
export interface BagRecord {
  _id: string; code: string; barcodeData: string; type: string; customType?: string; status: string;
  origin: LocationLabel; destination: LocationLabel; shipmentIds: string[]; shipmentCount: number;
  activeManifest?: { _id: string; manifestNumber: string; status?: string } | null;
  createdAt: Date | string; updatedAt: Date | string; sealedAt?: Date | string; dispatchedAt?: Date | string; receivedAt?: Date | string; closedAt?: Date | string;
}
export interface BagShipmentRecord { _id: string; awbNumber: string; currentStatus: string; currentBranch: LocationLabel | null; destinationBranch: LocationLabel | null; receiverSnapshot: { city: string }; }
export interface BagListData { bags: BagRecord[]; total: number; page: number; pages: number; }
export interface BagDetailData { bag: BagRecord; shipments: BagShipmentRecord[]; }

export interface ManifestRecord {
  _id: string; manifestNumber: string; status: string; origin: LocationLabel; destination: LocationLabel;
  route: { _id: string; code: string; expectedTransitHours?: number } | null; vehicle: { _id: string; registrationNumber: string; type?: string } | null;
  driverSnapshot?: { name: string; phone: string }; bagIds: string[]; expectedParcelCount: number; actualScannedParcelCount: number;
  preDispatchReconciled: boolean; dispatchOverrideReason?: string; dispatchTime?: Date | string; receiptTime?: Date | string; createdAt: Date | string; updatedAt: Date | string;
  discrepancies: Array<{ type?: string; awbNumber?: string; notes?: string; resolved?: boolean; createdAt?: Date | string }>;
  statusHistory: Array<{ status: string; at: Date | string; actorName?: string; reason?: string }>;
}
export interface ManifestItemRecord {
  _id: string; awbNumber?: string; expected: boolean; received: boolean; status: string; scannedAt?: Date | string; exceptionType?: string;
  shipment: { _id: string; awbNumber: string; currentStatus: string; activeBagId?: string | null; receiverSnapshot: { city: string } } | null;
  bag: { _id: string; code: string; type: string; shipmentCount: number } | null;
}
export interface ManifestListData { manifests: ManifestRecord[]; total: number; page: number; pages: number; }
export interface ManifestDetailData { manifest: ManifestRecord; items: ManifestItemRecord[]; itemTotal: number; bags: BagRecord[]; }

export interface DeliveryRunRecord {
  _id: string; runNumber: string; status: string; handoverStatus: string; completionStatus: string;
  date: Date | string; branch: LocationLabel; rider: PersonLabel;
  vehicle: { _id: string; registrationNumber: string; type?: string } | null;
  cancelledReason?: string; createdAt: Date | string; updatedAt: Date | string;
}
export interface DeliveryRunItemRecord {
  _id: string; awbNumber: string; status: string; handoverAt?: Date | string; outForDeliveryAt?: Date | string;
  completedAt?: Date | string; returnedAt?: Date | string; notes?: string; createdAt: Date | string; updatedAt: Date | string;
  shipment: {
    _id: string; awbNumber: string; currentStatus: string; deliveryAttemptCount: number;
    receiverSnapshot: { name: string; mobile: string; address: string; city: string; state: string; pinCode: string };
    parcelDetails: { category?: string; packages?: number; specialInstructions?: string };
    payment?: { paymentType: string; codAmount: number; collectionDue: number };
  } | null;
}
export interface DeliveryRunListData { runs: DeliveryRunRecord[]; total: number; page: number; pages: number; }
export interface DeliveryRunDetailData { run: DeliveryRunRecord; items: DeliveryRunItemRecord[]; itemTotal: number; }

export interface ReturnRecord {
  _id: string; returnNumber: string; status: string; reason: string;
  shipment: { _id: string; awbNumber: string; currentStatus: string } | null;
  fromBranch: LocationLabel; toBranch: LocationLabel; requestedBy: PersonLabel; approvedBy: PersonLabel | null;
  customerApprovalRequired: boolean; customerApprovedAt?: Date | string;
  manifest: { _id: string; manifestNumber: string } | null;
  history: Array<{ status?: string; at?: Date | string; reason?: string; note?: string; receivedByName?: string; customerApproved?: boolean }>;
  createdAt: Date | string; updatedAt: Date | string;
}
export interface ReturnListData { returns: ReturnRecord[]; total: number; page: number; pages: number; }

export interface ExceptionRecord {
  _id: string; caseNumber: string; type: string; severity: string; status: string; notes: string;
  branch: LocationLabel | null; regionId?: string; owner: PersonLabel | null; resolvedBy: PersonLabel | null;
  shipment: { _id: string; awbNumber: string; currentStatus: string } | null;
  manifest: { _id: string; manifestNumber: string } | null; bag: { _id: string; code: string } | null; awbNumber?: string;
  attachmentCount: number; resolutionAction?: string; resolutionNotes?: string; resolvedAt?: Date | string;
  createdAt: Date | string; updatedAt: Date | string;
}
export interface ExceptionListData { exceptions: ExceptionRecord[]; total: number; page: number; pages: number; }

export interface PickupRequestRecord {
  _id: string; reference: string; type: string; name: string; mobile: string; email?: string; company?: string;
  pickupAddress?: string; city: string; state: string; pinCode: string; preferredDate?: Date | string;
  parcelDescription?: string; status: string; assignedBranch: LocationLabel | null; notes?: string;
  createdAt: Date | string; updatedAt: Date | string;
}
export interface PickupRequestListData { requests: PickupRequestRecord[]; total: number; page: number; pages: number; }
