import type { BookingInput } from "@/lib/validation/schemas";
import { ValidationError } from "@/lib/domain/errors";

export type BookingFieldConfig = Record<string, "required" | "optional" | "hidden">;

const fieldPaths: Record<string, string[]> = {
  senderName: ["sender", "name"], senderMobile: ["sender", "mobile"], senderAddress: ["sender", "address"], senderCityStatePin: ["sender", "city"],
  receiverName: ["receiver", "name"], receiverMobile: ["receiver", "mobile"], receiverAddress: ["receiver", "address"], receiverCityStatePin: ["receiver", "city"],
  parcelCategory: ["parcelCategory"], packages: ["packages"], actualWeight: ["actualWeight"], dimensions: ["dimensions"], declaredValue: ["declaredValue"],
  serviceType: ["serviceType"], paymentType: ["paymentType"], codAmount: ["codAmount"], creditCustomer: ["customerId"], pickupAddress: ["pickupAddress"],
  specialInstructions: ["specialInstructions"], internalNotes: ["internalNotes"],
};

function getPath(input: unknown, path: string[]): unknown {
  return path.reduce<unknown>((value, key) => value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined, input);
}

export function validateConfiguredBookingFields(input: BookingInput, config: BookingFieldConfig): void {
  const errors: Record<string, string[]> = {};
  for (const [field, rule] of Object.entries(config)) {
    const path = fieldPaths[field];
    if (!path || rule === "optional") continue;
    const value = getPath(input, path);
    const missing = value === undefined || value === null || value === "";
    if (rule === "required" && missing) {
      const key = path.join(".");
      errors[key] = [...(errors[key] ?? []), "This field is required by current booking settings"];
    }
    if (field === "senderCityStatePin" || field === "receiverCityStatePin") {
      const prefix = field.startsWith("sender") ? "sender" : "receiver";
      for (const key of ["city", "state", "pinCode"]) {
        const item = getPath(input, [prefix, key]);
        if (rule === "required" && !item) errors[`${prefix}.${key}`] = ["This field is required by current booking settings"];
      }
    }
  }
  if (input.paymentType === "cod" && !input.codAmount) errors.codAmount = ["COD amount is required for COD bookings"];
  if ((input.paymentType === "credit" || input.paymentType === "cod") && !input.customerId) errors.customerId = ["Select an approved customer account"];
  if (input.mode === "pickup_requested" && config.pickupAddress !== "hidden" && !input.pickupAddress && !input.sender.address) errors.pickupAddress = ["Pickup address is required"];
  if (Object.keys(errors).length) throw new ValidationError("Booking fields do not match current settings", { fieldErrors: errors });
}

export function hiddenBookingValue(input: BookingInput, field: string, config: BookingFieldConfig): boolean {
  return config[field] === "hidden";
}
