import mongoose from "mongoose";

const uri = process.env.MONGODB_URI;

interface MongooseCache {
  connection: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

declare global {
  // eslint-disable-next-line no-var
  var _ycsMongoose: MongooseCache | undefined;
}

const cached: MongooseCache = global._ycsMongoose ?? { connection: null, promise: null };
global._ycsMongoose = cached;

export async function connectDB(): Promise<typeof mongoose> {
  if (cached.connection) return cached.connection;
  if (!uri) throw new Error("MONGODB_URI is not configured. Copy .env.example to .env.local and add your MongoDB Atlas connection string.");

  if (!cached.promise) {
    cached.promise = mongoose.connect(uri, {
      dbName: process.env.MONGODB_DB || "ycs",
      bufferCommands: false,
      maxPoolSize: 10,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 8_000,
      socketTimeoutMS: 20_000,
    });
  }

  try {
    cached.connection = await cached.promise;
    return cached.connection;
  } catch (error) {
    cached.promise = null;
    cached.connection = null;
    throw error;
  }
}

export async function disconnectDB(): Promise<void> {
  if (cached.connection) await cached.connection.disconnect();
  cached.connection = null;
  cached.promise = null;
}
