import { connectDB } from "@/lib/db/connect";
import type { ClientSession } from "mongoose";

/** Runs custody/financial writes in one Atlas transaction. Conditional updates remain in each service. */
export async function withTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  const mongoose = await connectDB();
  const session = await mongoose.startSession();
  try {
    let result: T | undefined;
    await session.withTransaction(async () => {
      result = await work(session);
    }, {
      readConcern: { level: "snapshot" },
      writeConcern: { w: "majority" },
      maxCommitTimeMS: 10_000,
    });
    if (result === undefined) throw new Error("Transaction completed without a result");
    return result;
  } finally {
    await session.endSession();
  }
}
