import { ConflictError, ValidationError } from "@/lib/domain/errors";

export interface Dimensions { length: number; width: number; height: number; }
export interface WeightSlab { upToKg: number; price: number; }
export interface PriceProfile {
  id?: string; code: string; name: string; weightSlabs: WeightSlab[];
  volumetricDivisor?: number; minimumCharge?: number; serviceCharge?: number; additionalKgPrice?: number;
  codSurchargeType?: "fixed" | "percent"; codSurchargeValue?: number; handlingSurcharge?: number;
  discountType?: "fixed" | "percent"; discountValue?: number;
}
export interface PriceCalculationInput {
  actualWeight: number; dimensions?: Dimensions; serviceType: string; codAmount?: number; profile: PriceProfile;
}

export function roundMoney(value: number): number { return Math.round((value + Number.EPSILON) * 100) / 100; }
export function ceilHalf(value: number): number { return Math.ceil((value - Number.EPSILON) * 2) / 2; }

export function calculateVolumetricWeight(dimensions: Dimensions | undefined, divisor = 5000): number {
  if (!dimensions) return 0;
  if (divisor <= 0) throw new ValidationError("Volumetric divisor must be positive");
  return roundMoney((dimensions.length * dimensions.width * dimensions.height) / divisor);
}

export function calculateChargeableWeight(actualWeight: number, volumetricWeight: number): number {
  if (actualWeight <= 0 || volumetricWeight < 0) throw new ValidationError("Invalid parcel weight");
  return Math.max(0.5, ceilHalf(Math.max(actualWeight, volumetricWeight)));
}

export function calculatePrice(input: PriceCalculationInput) {
  const { profile } = input;
  const divisor = profile.volumetricDivisor ?? 5000;
  const volumetricWeight = calculateVolumetricWeight(input.dimensions, divisor);
  const chargeableWeight = calculateChargeableWeight(input.actualWeight, volumetricWeight);
  const slabs = [...profile.weightSlabs].sort((a, b) => a.upToKg - b.upToKg);
  if (!slabs.length) throw new ConflictError(`Rate card ${profile.code} has no weight slabs`);
  const slab = slabs.find((item) => chargeableWeight <= item.upToKg);
  const lastSlab = slabs[slabs.length - 1]!;
  const extraKg = slab ? 0 : Math.max(0, ceilHalf(chargeableWeight - lastSlab.upToKg));
  if (!slab && !(profile.additionalKgPrice && profile.additionalKgPrice > 0)) {
    throw new ConflictError(`Chargeable weight ${chargeableWeight} kg exceeds rate card ${profile.code}; configure an additional-kg rate`);
  }
  const weightCharge = slab?.price ?? roundMoney(lastSlab.price + extraKg * (profile.additionalKgPrice ?? 0));
  const minimumCharge = profile.minimumCharge ?? 0;
  const serviceCharge = profile.serviceCharge ?? 0;
  const handlingSurcharge = profile.handlingSurcharge ?? 0;
  const baseAfterMinimum = Math.max(weightCharge, minimumCharge);
  const subtotal = roundMoney(baseAfterMinimum + serviceCharge + handlingSurcharge);
  const codSurcharge = input.codAmount && input.codAmount > 0
    ? roundMoney(profile.codSurchargeType === "percent" ? subtotal * (profile.codSurchargeValue ?? 0) / 100 : (profile.codSurchargeValue ?? 0))
    : 0;
  const beforeDiscount = roundMoney(subtotal + codSurcharge);
  const rawDiscount = profile.discountType === "percent" ? beforeDiscount * (profile.discountValue ?? 0) / 100 : (profile.discountValue ?? 0);
  const discount = roundMoney(Math.min(beforeDiscount, Math.max(0, rawDiscount)));
  const total = roundMoney(Math.max(0, beforeDiscount - discount));
  return {
    currency: "INR" as const, rateCardId: profile.id, rateCardCode: profile.code, rateCardName: profile.name,
    actualWeight: input.actualWeight, volumetricWeight, chargeableWeight, volumetricDivisor: divisor,
    appliedSlabUpToKg: slab?.upToKg ?? null, additionalKg: extraKg, weightCharge: roundMoney(weightCharge), minimumCharge,
    serviceCharge, handlingSurcharge, subtotal, codSurcharge, discount, calculatedTotal: total, total,
    serviceType: input.serviceType, calculatedAt: new Date().toISOString(), override: null as null | { amount: number; reason: string; calculatedTotal: number },
  };
}

export type PriceSnapshot = ReturnType<typeof calculatePrice>;

export function applyPriceOverride(snapshot: PriceSnapshot, amount: number, reason: string): PriceSnapshot {
  if (!reason.trim() || reason.trim().length < 5) throw new ValidationError("A reason of at least 5 characters is required for a price override");
  if (amount < 0 || !Number.isFinite(amount)) throw new ValidationError("Invalid override amount");
  return { ...snapshot, total: roundMoney(amount), override: { amount: roundMoney(amount), reason: reason.trim(), calculatedTotal: snapshot.calculatedTotal } };
}
