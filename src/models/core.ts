import { Schema, Types, type Model } from "mongoose";
import { CUSTOMER_TYPES, LOCATION_CAPABILITIES, ROLES } from "@/types/domain";
import { getModel, schemaOptions } from "@/models/helpers";

export interface IUser {
  name: string; email: string; passwordHash: string; role: string; phone?: string;
  active: boolean; branchIds: Types.ObjectId[]; regionIds: Types.ObjectId[]; tokenVersion: number;
  lastLoginAt?: Date; archivedAt?: Date; createdAt: Date; updatedAt: Date;
}
const UserSchema = new Schema<IUser>({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ROLES, required: true, index: true },
  phone: { type: String, trim: true, maxlength: 20 },
  active: { type: Boolean, default: true, index: true },
  tokenVersion: { type: Number, default: 0, select: false },
  branchIds: [{ type: Schema.Types.ObjectId, ref: "Branch", index: true }],
  regionIds: [{ type: Schema.Types.ObjectId, ref: "Region", index: true }],
  lastLoginAt: Date, archivedAt: Date,
}, schemaOptions);
UserSchema.index({ role: 1, active: 1 });

export interface IRole { key: string; name: string; description: string; permissions: string[]; active: boolean; system: boolean; createdAt: Date; updatedAt: Date; }
const RoleSchema = new Schema<IRole>({
  key: { type: String, enum: ROLES, required: true, unique: true },
  name: { type: String, required: true }, description: { type: String, default: "" },
  permissions: [{ type: String, required: true }], active: { type: Boolean, default: true },
  system: { type: Boolean, default: true },
}, schemaOptions);

export interface IRegion { name: string; code: string; states: string[]; managerIds: Types.ObjectId[]; active: boolean; archivedAt?: Date; createdAt: Date; updatedAt: Date; }
const RegionSchema = new Schema<IRegion>({
  name: { type: String, required: true, trim: true }, code: { type: String, required: true, unique: true, uppercase: true, trim: true },
  states: [{ type: String, uppercase: true, trim: true }], managerIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
  active: { type: Boolean, default: true, index: true }, archivedAt: Date,
}, schemaOptions);

export interface IBranch {
  name: string; code: string; locationType: "branch" | "hub"; address: string; city: string; state: string;
  pinCode: string; region: Types.ObjectId; contactPhone: string; contactEmail?: string; operatingHours: string;
  active: boolean; managerIds: Types.ObjectId[]; staffIds: Types.ObjectId[]; capabilities: string[];
  archivedAt?: Date; createdAt: Date; updatedAt: Date;
}
const BranchSchema = new Schema<IBranch>({
  name: { type: String, required: true, trim: true, maxlength: 140 },
  code: { type: String, required: true, unique: true, uppercase: true, trim: true, match: /^[A-Z0-9-]{2,20}$/ },
  locationType: { type: String, enum: ["branch", "hub"], required: true, index: true },
  address: { type: String, required: true, maxlength: 500 }, city: { type: String, required: true, trim: true, index: true },
  state: { type: String, required: true, trim: true, index: true }, pinCode: { type: String, required: true, match: /^\d{6}$/ },
  region: { type: Schema.Types.ObjectId, ref: "Region", required: true, index: true },
  contactPhone: { type: String, required: true, maxlength: 20 }, contactEmail: { type: String, lowercase: true, trim: true },
  operatingHours: { type: String, required: true, default: "09:00–18:00, Monday–Saturday" },
  active: { type: Boolean, default: true, index: true }, managerIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
  staffIds: [{ type: Schema.Types.ObjectId, ref: "User" }], capabilities: [{ type: String, enum: LOCATION_CAPABILITIES, required: true }],
  archivedAt: Date,
}, schemaOptions);
BranchSchema.index({ city: 1, state: 1, active: 1 });
BranchSchema.index({ region: 1, active: 1 });

export interface IRoute {
  origin: Types.ObjectId; destination: Types.ObjectId; code: string; active: boolean;
  expectedTransitHours: number; serviceDays: number[]; vehicle?: Types.ObjectId; capacityNote?: string;
  operationalNotes?: string; reverseRoute?: Types.ObjectId; archivedAt?: Date; createdAt: Date; updatedAt: Date;
}
const RouteSchema = new Schema<IRoute>({
  origin: { type: Schema.Types.ObjectId, ref: "Branch", required: true }, destination: { type: Schema.Types.ObjectId, ref: "Branch", required: true },
  code: { type: String, required: true, unique: true, uppercase: true, trim: true }, active: { type: Boolean, default: true, index: true },
  expectedTransitHours: { type: Number, required: true, min: 1, max: 720 }, serviceDays: [{ type: Number, min: 0, max: 6 }],
  vehicle: { type: Schema.Types.ObjectId, ref: "Vehicle" }, capacityNote: String, operationalNotes: String,
  reverseRoute: { type: Schema.Types.ObjectId, ref: "Route" }, archivedAt: Date,
}, schemaOptions);
RouteSchema.index({ origin: 1, destination: 1, active: 1 }, { unique: true, partialFilterExpression: { archivedAt: { $exists: false } } });
RouteSchema.pre("validate", function () { if (this.origin.equals(this.destination)) this.invalidate("destination", "Origin and destination must differ"); });

export interface IVehicle { registrationNumber: string; type: string; capacityNote?: string; branch: Types.ObjectId; active: boolean; archivedAt?: Date; }
const VehicleSchema = new Schema<IVehicle>({
  registrationNumber: { type: String, required: true, unique: true, uppercase: true, trim: true }, type: { type: String, required: true },
  capacityNote: String, branch: { type: Schema.Types.ObjectId, ref: "Branch", required: true }, active: { type: Boolean, default: true }, archivedAt: Date,
}, schemaOptions);

export interface ICustomer {
  customerCode: string; homeBranch: Types.ObjectId; name: string; mobile: string; email?: string; company?: string; gstNumber?: string;
  address: string; city: string; state: string; pinCode: string; type: string; accountStatus: "active" | "suspended" | "closed";
  creditLimit: number; codLimit: number; outstandingBalance: number; codOutstanding: number;
  approvedBy?: Types.ObjectId; archivedAt?: Date; createdAt: Date; updatedAt: Date;
}
const CustomerSchema = new Schema<ICustomer>({
  customerCode: { type: String, required: true, unique: true, uppercase: true }, homeBranch: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true }, name: { type: String, required: true, trim: true },
  mobile: { type: String, required: true, trim: true, index: true }, email: { type: String, lowercase: true, trim: true }, company: String, gstNumber: String,
  address: { type: String, required: true }, city: { type: String, required: true }, state: { type: String, required: true }, pinCode: { type: String, required: true, match: /^\d{6}$/ },
  type: { type: String, enum: CUSTOMER_TYPES, default: "walk_in", index: true }, accountStatus: { type: String, enum: ["active", "suspended", "closed"], default: "active" },
  creditLimit: { type: Number, default: 0, min: 0 }, codLimit: { type: Number, default: 0, min: 0 },
  outstandingBalance: { type: Number, default: 0, min: 0 }, codOutstanding: { type: Number, default: 0, min: 0 },
  approvedBy: { type: Schema.Types.ObjectId, ref: "User" }, archivedAt: Date,
}, schemaOptions);
CustomerSchema.index({ name: "text", mobile: "text", company: "text" });
CustomerSchema.index({ homeBranch: 1, archivedAt: 1, name: 1 });

export interface IRateCard {
  name: string; code: string; active: boolean; priority: number; originBranch?: Types.ObjectId; destinationBranch?: Types.ObjectId;
  originCity?: string; destinationCity?: string; originState?: string; destinationState?: string; zone?: string; serviceType?: string;
  weightSlabs: { upToKg: number; price: number }[]; volumetricDivisor: number; minimumCharge: number; serviceCharge: number;
  codSurchargeType: "fixed" | "percent"; codSurchargeValue: number; handlingSurcharge: number; additionalKgPrice: number;
  discountType: "fixed" | "percent"; discountValue: number; validFrom?: Date; validUntil?: Date; archivedAt?: Date;
}
const RateCardSchema = new Schema<IRateCard>({
  name: { type: String, required: true }, code: { type: String, required: true, unique: true, uppercase: true }, active: { type: Boolean, default: true, index: true }, priority: { type: Number, default: 0 },
  originBranch: { type: Schema.Types.ObjectId, ref: "Branch" }, destinationBranch: { type: Schema.Types.ObjectId, ref: "Branch" },
  originCity: String, destinationCity: String, originState: String, destinationState: String, zone: String, serviceType: String,
  weightSlabs: [{ upToKg: { type: Number, required: true, min: 0.5 }, price: { type: Number, required: true, min: 0 } }],
  volumetricDivisor: { type: Number, default: 5000, min: 1 }, minimumCharge: { type: Number, default: 0, min: 0 }, serviceCharge: { type: Number, default: 0, min: 0 },
  codSurchargeType: { type: String, enum: ["fixed", "percent"], default: "fixed" }, codSurchargeValue: { type: Number, default: 0, min: 0 },
  handlingSurcharge: { type: Number, default: 0, min: 0 }, additionalKgPrice: { type: Number, default: 0, min: 0 }, discountType: { type: String, enum: ["fixed", "percent"], default: "fixed" }, discountValue: { type: Number, default: 0, min: 0 },
  validFrom: Date, validUntil: Date, archivedAt: Date,
}, schemaOptions);
RateCardSchema.index({ active: 1, archivedAt: 1, priority: -1, code: 1 });
RateCardSchema.index({ originBranch: 1, destinationBranch: 1, active: 1 });

export interface ICustomerRateCard { customer: Types.ObjectId; rateCard: Types.ObjectId; priority: number; active: boolean; validFrom?: Date; validUntil?: Date; }
const CustomerRateCardSchema = new Schema<ICustomerRateCard>({
  customer: { type: Schema.Types.ObjectId, ref: "Customer", required: true, index: true }, rateCard: { type: Schema.Types.ObjectId, ref: "RateCard", required: true },
  priority: { type: Number, default: 100 }, active: { type: Boolean, default: true }, validFrom: Date, validUntil: Date,
}, schemaOptions);
CustomerRateCardSchema.index({ customer: 1, active: 1, priority: -1 });
CustomerRateCardSchema.index({ customer: 1, rateCard: 1 }, { unique: true });

export interface ICreditAccount {
  customer: Types.ObjectId; status: "active" | "suspended" | "closed"; creditLimit: number; codLimit: number;
  outstandingBalance: number; codOutstanding: number; version: number; createdAt: Date; updatedAt: Date;
}
const CreditAccountSchema = new Schema<ICreditAccount>({
  customer: { type: Schema.Types.ObjectId, ref: "Customer", required: true, unique: true }, status: { type: String, enum: ["active", "suspended", "closed"], default: "active" },
  creditLimit: { type: Number, default: 0, min: 0 }, codLimit: { type: Number, default: 0, min: 0 }, outstandingBalance: { type: Number, default: 0, min: 0 }, codOutstanding: { type: Number, default: 0, min: 0 }, version: { type: Number, default: 0 },
}, schemaOptions);

export interface ISystemSetting { key: string; category: string; value: unknown; description?: string; updatedBy?: Types.ObjectId; createdAt: Date; updatedAt: Date; }
const SystemSettingSchema = new Schema<ISystemSetting>({
  key: { type: String, required: true, unique: true }, category: { type: String, required: true, index: true }, value: { type: Schema.Types.Mixed, required: true }, description: String,
  updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
}, schemaOptions);

export interface ICounter { _id: string; sequence: number; }
const CounterSchema = new Schema<ICounter>({ _id: { type: String, required: true }, sequence: { type: Number, required: true, default: 0, min: 0 } }, { versionKey: false });
export const User = getModel<IUser>("User", UserSchema);
export const Role = getModel<IRole>("Role", RoleSchema);
export const Region = getModel<IRegion>("Region", RegionSchema);
export const Branch = getModel<IBranch>("Branch", BranchSchema);
export const Route = getModel<IRoute>("Route", RouteSchema);
export const Vehicle = getModel<IVehicle>("Vehicle", VehicleSchema);
export const Customer = getModel<ICustomer>("Customer", CustomerSchema);
export const RateCard = getModel<IRateCard>("RateCard", RateCardSchema);
export const CustomerRateCard = getModel<ICustomerRateCard>("CustomerRateCard", CustomerRateCardSchema);
export const CreditAccount = getModel<ICreditAccount>("CreditAccount", CreditAccountSchema);
export const SystemSetting = getModel<ISystemSetting>("SystemSetting", SystemSettingSchema);
export const Counter = getModel<ICounter>("Counter", CounterSchema);

export type UserModel = Model<IUser>;
