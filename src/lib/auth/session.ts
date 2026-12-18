import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { connectDB } from "@/lib/db/connect";
import { Role, User, type IUser } from "@/models/core";
import { DEFAULT_ROLE_PERMISSIONS } from "@/lib/permissions";
import { isRole, type ActorContext } from "@/types/domain";
import { UnauthorizedError } from "@/lib/domain/errors";

export const SESSION_COOKIE = "ycs_session";
export const SESSION_DURATION_SECONDS = 8 * 60 * 60;

function secret(): Uint8Array {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error("SESSION_SECRET must contain at least 32 characters");
  return new TextEncoder().encode(value);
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

export async function getSessionUser(): Promise<(IUser & { _id: unknown }) | null> {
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
}

export async function actorFromUser(user: IUser & { _id: unknown }, requestId: string): Promise<ActorContext> {
  if (!isRole(user.role)) throw new UnauthorizedError("This account has an invalid role");
  const roleRecord = await Role.findOne({ key: user.role, active: true }).lean();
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
