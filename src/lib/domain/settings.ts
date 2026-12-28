import { cache } from "react";
import { SystemSetting } from "@/models/core";
import { connectDB } from "@/lib/db/connect";

export const DEFAULT_SETTINGS = {
  company: {
    name: "Yes Courier Service", shortName: "YCS", tagline: "Every parcel. Every handover. Accounted for.",
    phone: "+91 90000 00000", supportPhone: "+91 90000 00001", email: "care@yescourier.example",
    address: "YCS House, NH-2, Mathura, Uttar Pradesh 281001", gstNumber: "", cin: "",
  },
  website: {
    heroEyebrow: "INDIA'S DEPENDABLE COURIER NETWORK",
    heroTitle: "Moving your world, with care at every step.",
    heroSubtitle: "From booking counter to doorstep, Yes Courier Service keeps every parcel visible, secure and accounted for across our branch and hub network.",
    aboutTitle: "A courier network built around accountability",
    aboutBody: "YCS is an Indian courier operations company connecting businesses and communities through trained branch teams, organized line-haul and careful last-mile delivery. Our chain-of-custody approach means every scan has a purpose and every handover has an owner.",
    supportTitle: "Real people, ready to help",
    supportBody: "For shipment help, branch directions or a business pickup, contact our customer care team.",
    networkMessage: "Our branch and hub teams connect cities and states through organized line-haul, careful sorting and accountable last-mile delivery. No parcel is handed to an unknown third-party delivery partner.",
    services: [
      { name: "Documents & parcels", description: "Counter booking, secure packaging guidance and end-to-end scanning for documents and general parcels.", features: "AWB labeling · Weight-based rating · Delivery proof" },
      { name: "Business pickups", description: "Scheduled pickup requests for regular shippers, with branch confirmation and consolidated booking support.", features: "Pickup requests · Credit approval · Customer rate cards" },
      { name: "COD & account billing", description: "Approved customer accounts with configurable COD, credit, collections, remittances and optional PDF invoices.", features: "COD limits · Credit limits · Reconciliation" },
      { name: "Delivery support & returns", description: "Recorded delivery attempts, branch holds, reattempts and auditable return-to-origin workflows.", features: "Failed-attempt reasons · Branch holds · Return manifests" },
    ],
    processSteps: [
      { title: "Book and label", description: "Share sender, receiver and parcel details. Our team weighs and rates the shipment on the server and issues a unique AWB." },
      { title: "Scan every handover", description: "Origin, sorting, bag, manifest, line-haul and delivery teams record each custody change." },
      { title: "Track and receive", description: "Follow customer-safe updates online and receive the parcel with a recorded delivery confirmation." },
    ],
    faqs: [
      { question: "How can I track my parcel?", answer: "Enter the AWB number printed on your receipt in the tracking field. Tracking shows customer-safe updates without internal notes or staff details." },
      { question: "Can I book at a YCS branch?", answer: "Yes. Visit an active booking counter with the receiver's complete address and parcel details. Our staff will weigh, rate and label your shipment." },
      { question: "Do you offer business pickups?", answer: "Submit a pickup request with your city, PIN code and preferred date. Our team will contact you to confirm serviceability and scheduling." },
      { question: "What happens if a delivery attempt fails?", answer: "The branch records the reason and may arrange a reattempt, hold the parcel or begin an authorized return-to-origin workflow." },
    ],
  },
  legal: {
    privacy: "YCS collects only the information needed to provide courier services, including contact details, addresses, shipment contents declared by the sender and delivery history. We use role-based access, retain operational audit records and never sell customer data. Public tracking intentionally excludes exact addresses, financial information and internal notes. Contact the company address for privacy requests.",
    terms: "Shipments are accepted subject to verification of contents, packaging, serviceability and applicable prohibitions. The sender must provide accurate receiver and value information. Delivery estimates are indicative unless explicitly confirmed. Title and risk remain subject to the receipt terms and applicable law. COD, credit and returns are available only where approved and recorded by YCS.",
  },
  bookingFields: {
    senderName: "required", senderMobile: "required", senderAddress: "required", senderCityStatePin: "required",
    receiverName: "required", receiverMobile: "required", receiverAddress: "required", receiverCityStatePin: "required",
    parcelCategory: "required", packages: "required", actualWeight: "required", dimensions: "optional", declaredValue: "optional",
    serviceType: "required", paymentType: "required", codAmount: "optional", creditCustomer: "optional", pickupAddress: "optional",
    specialInstructions: "optional", internalNotes: "optional",
  },
  operations: {
    volumetricDivisor: 5000, defaultActualWeight: 0.5, allowLooseDispatch: false, customBagTypes: [] as string[],
    awbPrefix: "YCS", bagPrefix: "YCS-BAG", manifestPrefix: "YCS-MAN", runPrefix: "YCS-RUN", returnPrefix: "YCS-RTO",
    loadPrefix: "YCS-LOAD", householdPrefix: "YCS-HG", consentPrefix: "YCS-CONSENT", ewayPrefix: "YCS-EWB", ledgerPrefix: "YCS-LED", cashBookPrefix: "YCS-CASH", scanPrefix: "YCS-SCAN",
  },
  delivery: {
    maxDeliveryAttempts: 3, reattemptIntervalHours: 24, maxBranchHoldHours: 72,
    returnTrigger: "manual", returnRequiresCustomerApproval: false,
    overrideRoles: ["super_admin", "national_operations", "regional_manager", "branch_manager"],
    proof: { recipientName: true, signature: false, photo: false, otp: false },
    failedReasons: ["Customer unavailable", "Incorrect/incomplete address", "Customer refused", "Delivery area unavailable", "Recipient requested reschedule", "Security/access restriction", "COD/payment issue", "Parcel damaged", "Other"],
  },
  invoicing: { enabled: false, prefix: "YCS-INV", financialYearBased: true, dueDays: 15, taxLabel: "GST", defaultTaxRate: 0, invoiceNotes: "Payment is due by the date shown on this invoice." },
  householdGoods: { enabled: true, baseCharge: 0, packingCharge: 0, storageChargePerDay: 0, maxDeclaredValue: 100000000, allowedCategories: [] as string[] },
  ewayBill: { enabled: true, expiryAlertDays: 7 },
} as const;

export type SettingKey = keyof typeof DEFAULT_SETTINGS;
type Widen<T> = T extends string ? string : T extends number ? number : T extends boolean ? boolean
  : T extends readonly (infer U)[] ? Widen<U>[]
  : T extends object ? { -readonly [K in keyof T]: Widen<T[K]> } : T;
export type AppSettings = Widen<typeof DEFAULT_SETTINGS>;

function mergeDefaults<T>(defaults: T, saved: unknown): T {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return defaults;
  if (Array.isArray(defaults)) return (saved as T) ?? defaults;
  const output: Record<string, unknown> = { ...(defaults as Record<string, unknown>) };
  for (const [key, value] of Object.entries(saved as Record<string, unknown>)) {
    if (key in output) output[key] = mergeDefaults(output[key], value);
  }
  return output as T;
}

export const getSettings = cache(async (): Promise<AppSettings> => {
  await connectDB();
  const records = await SystemSetting.find({ key: { $in: Object.keys(DEFAULT_SETTINGS) } }).lean();
  const saved = Object.fromEntries(records.map((record) => [record.key, record.value]));
  return mergeDefaults(DEFAULT_SETTINGS, saved) as unknown as AppSettings;
});

export async function getSetting<K extends SettingKey>(key: K): Promise<AppSettings[K]> {
  const settings = await getSettings();
  return settings[key];
}
