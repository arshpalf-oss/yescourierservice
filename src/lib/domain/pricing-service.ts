import { CustomerRateCard, RateCard, type IBranch, type IRateCard } from "@/models/core";
import { applyPriceOverride, calculatePrice, type PriceSnapshot } from "@/lib/domain/pricing";
import { ConflictError } from "@/lib/domain/errors";

interface RateMatchInput {
  origin: Pick<IBranch, "city" | "state"> & { _id: unknown };
  destination: Pick<IBranch, "city" | "state"> & { _id: unknown };
  serviceType: string; customerId?: string; at?: Date;
}

function normalized(value: unknown): string { return String(value ?? "").trim().toLowerCase(); }
function dateValid(card: IRateCard, at: Date): boolean {
  return (!card.validFrom || card.validFrom <= at) && (!card.validUntil || card.validUntil >= at);
}

export function rateCardMatchScore(card: IRateCard, input: RateMatchInput): number | null {
  const at = input.at ?? new Date();
  if (!card.active || card.archivedAt || !dateValid(card, at)) return null;
  if (card.serviceType && normalized(card.serviceType) !== normalized(input.serviceType)) return null;
  let score = card.priority ?? 0;
  if (card.serviceType) score += 8;
  if (card.originBranch && String(card.originBranch) !== String(input.origin._id)) return null;
  if (card.destinationBranch && String(card.destinationBranch) !== String(input.destination._id)) return null;
  if (card.originBranch) score += 20;
  if (card.destinationBranch) score += 20;
  if (card.originCity && normalized(card.originCity) !== normalized(input.origin.city)) return null;
  if (card.destinationCity && normalized(card.destinationCity) !== normalized(input.destination.city)) return null;
  if (card.originCity) score += 10;
  if (card.destinationCity) score += 10;
  if (card.originState && normalized(card.originState) !== normalized(input.origin.state)) return null;
  if (card.destinationState && normalized(card.destinationState) !== normalized(input.destination.state)) return null;
  if (card.originState) score += 5;
  if (card.destinationState) score += 5;
  return score;
}

export async function selectRateCard(input: RateMatchInput): Promise<{ card: IRateCard; customerSpecific: boolean; score: number } | null> {
  const at = input.at ?? new Date();
  const customerLinks = input.customerId ? await CustomerRateCard.find({
    customer: input.customerId, active: true,
    $and: [{ $or: [{ validFrom: { $exists: false } }, { validFrom: { $lte: at } }] }, { $or: [{ validUntil: { $exists: false } }, { validUntil: { $gte: at } }] }],
  }).lean() : [];
  const customerCardIds = customerLinks.map((link) => link.rateCard);
  const cards = await RateCard.find({ active: true, $or: [{ archivedAt: { $exists: false } }, { archivedAt: null }] }).lean();
  const linkPriority = new Map(customerLinks.map((link) => [String(link.rateCard), link.priority]));
  const candidates = cards.map((card) => {
    const score = rateCardMatchScore(card, { ...input, at });
    if (score === null) return null;
    const customerSpecific = customerCardIds.some((id) => String(id) === String((card as IRateCard & { _id: unknown })._id));
    return { card, customerSpecific, score: score + (customerSpecific ? 1000 + (linkPriority.get(String((card as IRateCard & { _id: unknown })._id)) ?? 0) : 0) };
  }).filter((value): value is NonNullable<typeof value> => Boolean(value));
  candidates.sort((a, b) => b.score - a.score || String(a.card.code).localeCompare(String(b.card.code)));
  return candidates[0] ?? null;
}

export async function priceForBooking(input: RateMatchInput & {
  actualWeight: number; dimensions?: { length: number; width: number; height: number }; codAmount?: number;
  override?: { amount: number; reason: string };
}): Promise<PriceSnapshot> {
  const selected = await selectRateCard(input);
  if (!selected && !input.override) throw new ConflictError("No active rate card matches this route and service. Configure a rate card or use an authorized manual override.");
  const card = selected?.card;
  const snapshot = calculatePrice({
    actualWeight: input.actualWeight, dimensions: input.dimensions, serviceType: input.serviceType, codAmount: input.codAmount,
    profile: card ? {
      id: String((card as IRateCard & { _id: unknown })._id), code: card.code, name: card.name, weightSlabs: card.weightSlabs,
      volumetricDivisor: card.volumetricDivisor, minimumCharge: card.minimumCharge, serviceCharge: card.serviceCharge,
      additionalKgPrice: card.additionalKgPrice, codSurchargeType: card.codSurchargeType, codSurchargeValue: card.codSurchargeValue,
      handlingSurcharge: card.handlingSurcharge, discountType: card.discountType, discountValue: card.discountValue,
    } : { code: "MANUAL", name: "Authorized manual price", weightSlabs: [{ upToKg: Number.MAX_SAFE_INTEGER, price: 0 }], additionalKgPrice: 1 },
  });
  return input.override ? applyPriceOverride(snapshot, input.override.amount, input.override.reason) : snapshot;
}
