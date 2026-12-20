import { describe, expect, it } from "vitest";
import { createRateCard } from "@/lib/domain/rating";
import type { ActorContext } from "@/types/domain";

const actor: ActorContext = {
  userId: "64b000000000000000000001", name: "Regional Pricing", email: "pricing@ycs.test", role: "regional_manager",
  branchIds: ["64b000000000000000000002"], regionIds: ["64b000000000000000000003"], permissions: ["rate_card.manage"], requestId: "rating-scope-test",
};
const input = {
  name: "Regional test card", code: "REGIONAL-TEST", active: true, priority: 0,
  weightSlabs: [{ upToKg: 1, price: 100 }], volumetricDivisor: 5000, minimumCharge: 0, serviceCharge: 0, additionalKgPrice: 0,
  codSurchargeType: "fixed" as const, codSurchargeValue: 0, handlingSurcharge: 0, discountType: "fixed" as const, discountValue: 0,
  reason: "Testing global rate-card scope",
};

describe("rate-card mutation scope", () => {
  it("does not allow a regional manager to create a global rate card", async () => {
    await expect(createRateCard(input, actor)).rejects.toMatchObject({
      status: 403,
      message: "Global rate cards require global operations scope",
    });
  });
});
