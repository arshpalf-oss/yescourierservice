import { cookies } from "next/headers";
import { cache } from "react";
import { SignJWT, jwtVerify } from "jose";
import { connectDB } from "@/lib/db/connect";
import { Role, User, type IUser } from "@/models/core";
import { DEFAULT_ROLE_PERMISSIONS } from "@/lib/permissions";
import { isRole, type ActorContext } from "@/types/domain";
import { DomainError, UnauthorizedError } from "@/lib/domain/errors";

export const SESSION_COOKIE = "ycs_session";
export const SESSION_DURATION_SECONDS = 8 * 60 * 60;

export function isSessionSecretConfigured(): boolean {
  const value = process.env.SESSION_SECRET;
  return Boolean(value && value.length >= 32);
}

export function assertSessionSecretConfigured(): void {
  if (!isSessionSecretConfigured()) {
    throw new DomainError("SESSION_SECRET must be configured with at least 32 characters", 503, "SESSION_NOT_CONFIGURED");
  }
}

function secret(): Uint8Array {
  assertSessionSecretConfigured();
  return new TextEncoder().encode(process.env.SESSION_SECRET ?? "");
}

export async function createSessionToken(user: IUser & { _id: unknown }): Promise<string> {
  if (!isRole(user.role)) throw new UnauthorizedError("This account has an invalid role");
  return new SignJWT({ tv: user.tokenVersion ?? 0, role: user.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(user._id))
    .setIssuedAt()
    .setIssuer("ycs-operations")
    .setAudience("ycs-web")
    .setExpirationTime(`${SESSION_DURATION_SECONDS}s`)
    .sign(secret());
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_DURATION_SECONDS,
  };
}

export async function setSessionCookie(token: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, token, sessionCookieOptions());
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, "", { ...sessionCookieOptions(), maxAge: 0, expires: new Date(0) });
}

export const getSessionUser = cache(async (): Promise<(IUser & { _id: unknown }) | null> => {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { issuer: "ycs-operations", audience: "ycs-web" });
    if (!payload.sub || typeof payload.tv !== "number") return null;
    await connectDB();
    const user = await User.findById(payload.sub).select("+tokenVersion").lean();
    if (!user || !user.active || user.tokenVersion !== payload.tv || user.role !== payload.role) return null;
    return user as IUser & { _id: unknown };
  } catch {
    return null;
  }
});

const getActiveRole = cache(async (role: string) => Role.findOne({ key: role, active: true }).lean());

export async function actorFromUser(user: IUser & { _id: unknown }, requestId: string): Promise<ActorContext> {
  if (!isRole(user.role)) throw new UnauthorizedError("This account has an invalid role");
  const roleRecord = await getActiveRole(user.role);
  return {
    userId: String(user._id), name: user.name, email: user.email, role: user.role,
    branchIds: (user.branchIds ?? []).map(String), regionIds: (user.regionIds ?? []).map(String),
    permissions: roleRecord?.permissions?.length ? roleRecord.permissions : DEFAULT_ROLE_PERMISSIONS[user.role],
    requestId,
  };
}

export async function getActor(requestId: string): Promise<ActorContext> {
  const user = await getSessionUser();
  if (!user) throw new UnauthorizedError();
  return actorFromUser(user, requestId);
}
