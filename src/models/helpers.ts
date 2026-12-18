import mongoose, { Schema, type Model, type SchemaDefinition } from "mongoose";

export const schemaOptions = {
  timestamps: true,
  versionKey: false,
  strict: "throw",
  minimize: false,
} as const;

export function appendOnly(schema: Schema): void {
  const reject = function () { throw new Error("Append-only records cannot be modified or deleted"); };
  schema.pre("updateOne", reject);
  schema.pre("findOneAndUpdate", reject);
  schema.pre("findOneAndReplace", reject);
  schema.pre("replaceOne", reject);
  schema.pre("deleteOne", reject);
  schema.pre("findOneAndDelete", reject);
}

export function getModel<T>(name: string, schema: Schema<T>): Model<T> {
  // Model compilation is cached by Mongoose across Next.js hot reloads.
  return (mongoose.models[name] as Model<T> | undefined) ?? mongoose.model<T>(name, schema);
}

export const addressSnapshotDefinition: SchemaDefinition = {
  name: { type: String, required: true, trim: true, maxlength: 120 },
  mobile: { type: String, required: true, trim: true, maxlength: 20 },
  email: { type: String, trim: true, lowercase: true, maxlength: 160 },
  address: { type: String, required: true, trim: true, maxlength: 500 },
  city: { type: String, required: true, trim: true, maxlength: 100 },
  state: { type: String, required: true, trim: true, maxlength: 100 },
  pinCode: { type: String, required: true, trim: true, match: /^\d{6}$/ },
};
