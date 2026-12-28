export interface NotificationProvider {
  send(input: { recipient: string; template: string; data: Record<string, unknown> }): Promise<{ accepted: boolean; providerEventId?: string }>;
}
export interface StorageProvider {
  readonly enabled: boolean;
  put(input: { key: string; contentType: string; data: Uint8Array }): Promise<{ key: string; url?: string }>;
  get?(key: string): Promise<{ data: Uint8Array; contentType: string }>;
  remove(key: string): Promise<void>;
}
export interface MapsProvider { readonly enabled: boolean; geocode?(address: string): Promise<{ lat: number; lng: number }>; }
export interface PartnerCourierProvider { readonly enabled: boolean; createShipment?(awb: string): Promise<{ partnerReference: string }>; }
export interface BillingProvider { generateDocument(input: { type: "receipt" | "invoice"; reference: string }): Promise<{ provider: string; reference: string }>; }

export const inAppNotificationProvider: NotificationProvider = {
  async send() { return { accepted: true, providerEventId: "in_app" }; },
};
export const disabledStorageProvider: StorageProvider = {
  enabled: false,
  async put() { throw new Error("Proof storage is disabled. Configure a StorageProvider before enabling media proof."); },
  async remove() {},
};
export const disabledMapsProvider: MapsProvider = { enabled: false };
export const disabledPartnerCourierProvider: PartnerCourierProvider = { enabled: false };
export const localBillingProvider: BillingProvider = {
  async generateDocument(input) { return { provider: "local_pdf", reference: input.reference }; },
};

export const providers = {
  notifications: inAppNotificationProvider,
  storage: disabledStorageProvider,
  maps: disabledMapsProvider,
  partnerCourier: disabledPartnerCourierProvider,
  billing: localBillingProvider,
};
