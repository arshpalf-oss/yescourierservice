import type { ClientSession } from "mongoose";
import { Counter } from "@/models/core";
import { ConflictError } from "@/lib/domain/errors";

export function formatSequentialNumber(prefix: string, sequence: number, year?: number, pad = 8): string {
  if (!Number.isSafeInteger(sequence) || sequence < 1) throw new ConflictError("Invalid sequence number");
  const normalized = prefix.replace(/[^a-zA-Z0-9-]/g, "").replace(/-$/, "");
  if (!normalized) throw new ConflictError("Invalid numbering prefix");
  const middle = year ? `-${year}` : "";
  return `${normalized}${middle}-${String(sequence).padStart(pad, "0")}`;
}

export function formatAwb(sequence: number, year: number, prefix = "YCS"): string {
  return formatSequentialNumber(prefix, sequence, year, 8);
}

export async function nextSequence(key: string, session?: ClientSession): Promise<number> {
  try {
    const counter = await Counter.findOneAndUpdate(
      { _id: key }, { $inc: { sequence: 1 } }, { new: true, upsert: true, session, setDefaultsOnInsert: true },
    ).lean();
    if (!counter) throw new ConflictError("Could not allocate a unique number");
    return counter.sequence;
  } catch (error: unknown) {
    if (typeof error === "object" && error && "code" in error && error.code === 11000) {
      const counter = await Counter.findOneAndUpdate({ _id: key }, { $inc: { sequence: 1 } }, { new: true, session }).lean();
      if (counter) return counter.sequence;
    }
    throw error;
  }
}

export async function nextFormattedNumber(prefix: string, key: string, session?: ClientSession, year = new Date().getFullYear(), pad = 8): Promise<string> {
  const sequence = await nextSequence(`${key}:${year}`, session);
  return formatSequentialNumber(prefix, sequence, year, pad);
}
