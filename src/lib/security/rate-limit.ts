import { Schema } from "mongoose";
import { createHash } from "node:crypto";
import { getModel } from "@/models/helpers";
import { connectDB } from "@/lib/db/connect";
import { RateLimitError } from "@/lib/domain/errors";

interface IRateLimitBucket { _id: string; count: number; expiresAt: Date; }
const RateLimitSchema = new Schema<IRateLimitBucket>({
  _id: { type: String, required: true }, count: { type: Number, required: true, default: 0 },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { versionKey: false, timestamps: { createdAt: true, updatedAt: false } });
const RateLimitBucket = getModel<IRateLimitBucket>("RateLimitBucket", RateLimitSchema);

export interface RateLimitResult { allowed: boolean; remaining: number; retryAfter: number; }

export function hashRateLimitKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Atomic shared fixed-window limiter; suitable for multiple Vercel instances backed by one Atlas cluster. */
export async function consumeRateLimit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
  await connectDB();
  const now = Date.now();
  const windowStart = Math.floor(now / (windowSeconds * 1000)) * windowSeconds * 1000;
  const retryAfter = Math.max(1, Math.ceil((windowStart + windowSeconds * 1000 - now) / 1000));
  const id = `${key}:${windowStart}`.slice(0, 900);
  // An upsert can race with another request creating the same fixed-window
  // bucket. On a duplicate key, retry the conditional increment without upsert;
  // never treat the loser of that race as an uncounted allowed request.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const bucket = await RateLimitBucket.findOneAndUpdate(
        { _id: id, count: { $lt: limit } },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(windowStart + (windowSeconds + 60) * 1000) } },
        { new: true, upsert: attempt === 0 },
      ).lean();
      if (!bucket) throw new RateLimitError(retryAfter);
      return { allowed: true, remaining: Math.max(0, limit - bucket.count), retryAfter };
    } catch (error: unknown) {
      if (error instanceof RateLimitError) throw error;
      if (typeof error === "object" && error && "code" in error && error.code === 11000 && attempt === 0) continue;
      throw error;
    }
  }
  throw new RateLimitError(retryAfter);
}

/** Deterministic limiter used by unit tests and non-HTTP domain adapters. */
export class MemoryRateLimiter {
  private buckets = new Map<string, { count: number; resetAt: number }>();
  consume(key: string, limit: number, windowSeconds: number, now = Date.now()): RateLimitResult {
    const current = this.buckets.get(key);
    if (!current || current.resetAt <= now) {
      const next = { count: 1, resetAt: now + windowSeconds * 1000 };
      this.buckets.set(key, next);
      return { allowed: true, remaining: limit - 1, retryAfter: windowSeconds };
    }
    current.count += 1;
    const retryAfter = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    if (current.count > limit) throw new RateLimitError(retryAfter);
    return { allowed: true, remaining: Math.max(0, limit - current.count), retryAfter };
  }
}
