import type { ClientSession } from "mongoose";
import { Branch, CreditAccount, Customer, Route } from "@/models/core";
import { Shipment, type IShipment } from "@/models/operations";
import { CashCollection } from "@/models/finance";
import type { ActorContext, AddressSnapshot, ShipmentStatus } from "@/types/domain";
import type { BookingInput } from "@/lib/validation/schemas";
import { validateConfiguredBookingFields, type BookingFieldConfig } from "@/lib/validation/booking-fields";
import { assertAssignedBranchAccess, assertBranchAccess } from "@/lib/auth/scope";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/domain/errors";
import { getSettings } from "@/lib/domain/settings";
import { priceForBooking } from "@/lib/domain/pricing-service";
import { assertCreditCodEligibility } from "@/lib/domain/eligibility";
import { formatAwb, nextFormattedNumber, nextSequence } from "@/lib/domain/numbers";
import { withTransaction } from "@/lib/db/transaction";
import { appendShipmentEvent } from "@/lib/domain/events";
import { payloadHash } from "@/lib/domain/idempotency";
import { changeAccountBalance } from "@/lib/domain/ledger";
import { auditLog, notify } from "@/lib/security/audit";

async function activeBranch(id: string) {
  const branch = await Branch.findOne({ _id: id, active: true, archivedAt: { $exists: false } }).lean();
  if (!branch) throw new NotFoundError("Active branch");
  return branch;
}

function snapshot(address: BookingInput["sender"], fallback: { city: string; state: string; pinCode: string }, prefix: "sender" | "receiver", fields: BookingFieldConfig): AddressSnapshot {
  const hidden = (key: string) => fields[`${prefix}${key}`] === "hidden";
  const value = (key: "name" | "mobile" | "address", fallbackValue = "Not provided") => hidden(key[0]!.toUpperCase() + key.slice(1)) || !address[key] ? fallbackValue : address[key]!;
  const locationHidden = hidden("CityStatePin");
  return {
    name: value("name"), mobile: value("mobile"), email: address.email || undefined,
    address: value("address"), city: locationHidden ? fallback.city : address.city || fallback.city,
    state: locationHidden ? fallback.state : address.state || fallback.state,
    pinCode: locationHidden ? fallback.pinCode : address.pinCode || fallback.pinCode,
  };
}

async function applyAccountUsage(input: BookingInput, total: number, session: ClientSession): Promise<void> {
  if (!input.customerId || (input.paymentType !== "credit" && input.paymentType !== "cod")) return;
  const isCredit = input.paymentType === "credit";
  const amount = isCredit ? total : input.codAmount ?? 0;
  await changeAccountBalance(input.customerId, isCredit ? "outstandingBalance" : "codOutstanding", amount, session);
}

async function bookingCustomer(customerId: string | undefined, actor: ActorContext) {
  if (!customerId) return { customer: null, account: null };
  const customer = await Customer.findOne({ _id: customerId, archivedAt: { $exists: false } }).lean();
  if (!customer) throw new NotFoundError("Customer");
  const homeBranch = await Branch.findById(customer.homeBranch).lean();
  if (!homeBranch) throw new NotFoundError("Customer home branch");
  assertAssignedBranchAccess(actor, homeBranch);
  const account = await CreditAccount.findOne({ customer: customerId }).lean();
  return { customer, account };
}

export async function quoteBooking(input: BookingInput, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.bookingQuote);
  const settings = await getSettings();
  validateConfiguredBookingFields(input, settings.bookingFields as BookingFieldConfig);
  const [origin, destination] = await Promise.all([activeBranch(input.originBranchId), activeBranch(input.destinationBranchId)]);
  assertBranchAccess(actor, origin);
  if (input.override) assertPermission(actor, PERMISSIONS.priceOverride);
  const { customer: quotedCustomer, account: quotedAccount } = await bookingCustomer(input.customerId, actor);
  const actualWeight = input.actualWeight ?? settings.operations.defaultActualWeight;
  const pricingSnapshot = await priceForBooking({
    origin, destination, serviceType: input.serviceType, customerId: input.customerId,
    actualWeight, dimensions: input.dimensions, codAmount: input.codAmount, override: input.override,
  });
  if (input.customerId && (input.paymentType === "credit" || input.paymentType === "cod")) {
    assertCreditCodEligibility(quotedCustomer ? {
      type: quotedCustomer.type as never, accountStatus: quotedCustomer.accountStatus, creditLimit: quotedAccount?.creditLimit ?? quotedCustomer.creditLimit,
      codLimit: quotedAccount?.codLimit ?? quotedCustomer.codLimit, outstandingBalance: quotedAccount?.outstandingBalance ?? quotedCustomer.outstandingBalance,
      codOutstanding: quotedAccount?.codOutstanding ?? quotedCustomer.codOutstanding, accountStatusCode: quotedAccount?.status,
    } : null, input.paymentType, pricingSnapshot.total, input.codAmount);
  }
  return { pricingSnapshot, serverCalculated: true };
}

export async function createBooking(input: BookingInput, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.bookingCreate);
  const requestHash = payloadHash(input);
  const settings = await getSettings();
  const fields = settings.bookingFields as BookingFieldConfig;
  validateConfiguredBookingFields(input, fields);
  const [origin, destination] = await Promise.all([activeBranch(input.originBranchId), activeBranch(input.destinationBranchId)]);
  assertBranchAccess(actor, origin);
  if (!origin.capabilities.includes(input.mode === "pickup_requested" ? "pickup_operations" : "booking_counter")) {
    throw new ForbiddenError("Origin location does not have the required booking/pickup capability");
  }
  if (!destination.capabilities.includes("delivery_branch") && !destination.capabilities.includes("origin_branch")) {
    throw new ForbiddenError("Destination location is not enabled for delivery");
  }
  if (input.override) assertPermission(actor, PERMISSIONS.priceOverride);
  if (input.idempotencyKey) {
    const existing = await Shipment.findOne({ bookingIdempotencyKey: input.idempotencyKey }).lean();
    if (existing) {
      if (String(existing.bookedBy) !== actor.userId) throw new ConflictError("This idempotency key belongs to a different booking");
      if (existing.bookingRequestHash !== requestHash) throw new ConflictError("This idempotency key was already used with a different booking payload");
      const existingOrigin = await Branch.findById(existing.originBranch).lean();
      if (!existingOrigin) throw new NotFoundError("Booking origin");
      assertBranchAccess(actor, existingOrigin);
      return { data: existing, duplicate: true };
    }
  }

  const { customer, account } = await bookingCustomer(input.customerId, actor);
  const actualWeight = input.actualWeight ?? settings.operations.defaultActualWeight;
  const pricingSnapshot = await priceForBooking({
    origin, destination, serviceType: input.serviceType, customerId: input.customerId,
    actualWeight, dimensions: input.dimensions, codAmount: input.codAmount, override: input.override,
  });
  assertCreditCodEligibility(customer ? {
    type: customer.type as never, accountStatus: customer.accountStatus, creditLimit: account?.creditLimit ?? customer.creditLimit,
    codLimit: account?.codLimit ?? customer.codLimit, outstandingBalance: account?.outstandingBalance ?? customer.outstandingBalance,
    codOutstanding: account?.codOutstanding ?? customer.codOutstanding, accountStatusCode: account?.status,
  } : null, input.paymentType, pricingSnapshot.total, input.codAmount);

  const directRoute = await Route.findOne({ origin: origin._id, destination: destination._id, active: true, archivedAt: { $exists: false } }).lean();
  const bookingDate = new Date();
  const expectedDeliveryDate = directRoute ? new Date(bookingDate.getTime() + directRoute.expectedTransitHours * 3_600_000) : undefined;
  const status: ShipmentStatus = input.mode === "pickup_requested" ? "pickup_requested" : "booked";

  const attempt = async (): Promise<IShipment & { _id: unknown }> => withTransaction(async (session) => {
    const year = bookingDate.getFullYear();
    const sequence = await nextSequence(`awb:${year}`, session);
    const awbNumber = formatAwb(sequence, year, settings.operations.awbPrefix);
    await applyAccountUsage(input, pricingSnapshot.total, session);
    const paymentSnapshot = {
      paymentType: input.paymentType, currency: "INR", bookingAmount: pricingSnapshot.total,
      codAmount: input.paymentType === "cod" ? input.codAmount ?? 0 : 0,
      amountPaid: input.paymentType === "paid_counter" ? pricingSnapshot.total : 0,
      amountDue: input.paymentType === "paid_counter" ? 0 : pricingSnapshot.total + (input.paymentType === "cod" ? input.codAmount ?? 0 : 0),
      collectionStatus: input.paymentType === "paid_counter" ? "collected" : input.paymentType === "credit" ? "credit_account" : "expected",
      priceOverrideReason: pricingSnapshot.override?.reason,
    };
    const created = await Shipment.create([{
      awbNumber, senderSnapshot: snapshot(input.sender, origin, "sender", fields), receiverSnapshot: snapshot(input.receiver, destination, "receiver", fields),
      originBranch: origin._id, destinationBranch: destination._id, currentBranch: origin._id, currentStatus: status,
      serviceType: input.serviceType,
      parcelDetails: {
        category: fields.parcelCategory === "hidden" ? "General" : input.parcelCategory || "General",
        packages: fields.packages === "hidden" ? 1 : input.packages ?? 1,
        dimensions: fields.dimensions === "hidden" ? undefined : input.dimensions,
        declaredValue: fields.declaredValue === "hidden" ? undefined : input.declaredValue,
        specialInstructions: fields.specialInstructions === "hidden" ? undefined : input.specialInstructions,
        internalNotes: fields.internalNotes === "hidden" ? undefined : input.internalNotes,
        pickupAddress: input.pickupAddress,
      },
      actualWeight, volumetricWeight: pricingSnapshot.volumetricWeight, chargeableWeight: pricingSnapshot.chargeableWeight,
      pricingSnapshot, paymentSnapshot,
      customerAccountSnapshot: customer ? { customerId: String(customer._id), customerCode: customer.customerCode, name: customer.name, type: customer.type, accountStatus: account?.status ?? customer.accountStatus } : undefined,
      currentCustody: { type: origin.locationType === "hub" ? "hub" : "branch", id: origin._id, name: `${origin.name} (${origin.code})`, since: bookingDate },
      deliveryAttemptCount: 0, expectedDeliveryDate,
      estimatedDeliveryMessage: directRoute ? `Estimated transit time is ${directRoute.expectedTransitHours} hours on the configured direct route` : undefined,
      exceptionState: "none", bookedBy: actor.userId, bookingDate, bookingIdempotencyKey: input.idempotencyKey, bookingRequestHash: input.idempotencyKey ? requestHash : undefined,
    }], { session });
    const shipment = created[0];
    if (!shipment) throw new ConflictError("Shipment creation did not return a record");
    await appendShipmentEvent({
      shipment, actor, eventType: "booking.created", toStatus: status, locationId: String(origin._id), locationCity: origin.city,
      description: `Booking created at ${origin.name}`, customerMessage: status === "booked" ? "Booking confirmed. Please hand over the parcel at the origin branch." : "Pickup request recorded.",
      metadata: { serviceType: input.serviceType, mode: input.mode }, idempotencyKey: input.idempotencyKey ? `booking:${input.idempotencyKey}` : undefined,
    }, session);
    if (input.paymentType !== "credit") {
      const collectionNumber = await nextFormattedNumber("YCS-COL", "collection", session, year, 8);
      await CashCollection.create([{
        collectionNumber, shipment: shipment._id, customer: customer?._id, branch: origin._id,
        amount: paymentSnapshot.amountDue + paymentSnapshot.amountPaid,
        paymentMode: "cash", status: input.paymentType === "paid_counter" ? "collected" : "expected",
        collectedBy: input.paymentType === "paid_counter" ? actor.userId : undefined, collectedAt: input.paymentType === "paid_counter" ? bookingDate : undefined,
        reason: input.paymentType === "cod" ? "COD and/or shipping collection recorded at booking" : "Booking collection",
      }], { session });
    }
    await auditLog(actor, { action: "booking.created", entityType: "Shipment", entityId: String(shipment._id), newValue: { awbNumber, status, total: pricingSnapshot.total, origin: origin.code, destination: destination.code }, branchId: String(origin._id) }, session);
    await notify({ branchId: String(origin._id), type: "booking.created", title: `New booking ${awbNumber}`, body: `${origin.name} created a ${input.serviceType} booking.`, entityType: "Shipment", entityId: String(shipment._id) }, session);
    return shipment;
  });

  for (let retry = 0; retry < 3; retry += 1) {
    try { return { data: await attempt(), duplicate: false }; } catch (error: unknown) {
      const duplicate = typeof error === "object" && error && "code" in error && error.code === 11000;
      if (!duplicate) throw error;
      if (input.idempotencyKey) {
        const existing = await Shipment.findOne({ bookingIdempotencyKey: input.idempotencyKey }).lean();
        if (existing) {
          if (String(existing.bookedBy) !== actor.userId || existing.bookingRequestHash !== requestHash) throw new ConflictError("Idempotency key replay does not match the original booking");
          const replayOrigin = await Branch.findById(existing.originBranch).lean();
          if (!replayOrigin) throw new NotFoundError("Booking origin");
          assertBranchAccess(actor, replayOrigin);
          return { data: existing, duplicate: true };
        }
      }
      if (retry === 2) throw new ConflictError("Could not allocate a unique AWB. Please retry the booking.");
    }
  }
  throw new ConflictError("Booking could not be completed");
}
