import { NextRequest, NextResponse } from "next/server";
import { ZodError, z, type ZodType } from "zod";
import { DomainError, RateLimitError, UnauthorizedError } from "@/lib/domain/errors";
import { getActor } from "@/lib/auth/session";
import type { ActorContext } from "@/types/domain";
import { assertNoAuditWrite, assertPermission } from "@/lib/permissions";
import { consumeRateLimit, hashRateLimitKey } from "@/lib/security/rate-limit";

export function requestId(request: NextRequest): string {
  const supplied = request.headers.get("x-request-id");
  return supplied && /^[a-zA-Z0-9-]{8,80}$/.test(supplied) ? supplied : crypto.randomUUID();
}

export function apiJson(data: unknown, status = 200, id?: string, headers?: HeadersInit) {
  return NextResponse.json(data, { status, headers: { "x-request-id": id ?? "", "cache-control": "no-store", ...headers } });
}

export function apiMutation(result: unknown, status = 200, id?: string) {
  // Domain scan services return { data, duplicate }; creation and administration
  // services return their entity directly. Both have one consistent HTTP shape.
  if (result && typeof result === "object" && "data" in result && "duplicate" in result && typeof (result as { duplicate: unknown }).duplicate === "boolean" && Object.keys(result).length === 2) {
    const envelope = result as { data: unknown; duplicate: boolean };
    const data = envelope.data && typeof envelope.data === "object" ? envelope.data : { value: envelope.data };
    return apiJson({ success: true, ...data, duplicate: envelope.duplicate }, status, id);
  }
  if (result && typeof result === "object" && !Array.isArray(result)) return apiJson({ success: true, ...result }, status, id);
  return apiJson({ success: true, data: result }, status, id);
}

export function assertSameOrigin(request: NextRequest): void {
  const origin = request.headers.get("origin");
  if (!origin) return; // Non-browser server clients do not send Origin; authentication is still required.
  const trusted = new Set([request.nextUrl.origin, ...(process.env.TRUSTED_ORIGINS ?? "").split(",").map((value) => value.trim()).filter(Boolean)]);
  if (!trusted.has(origin)) throw new DomainError("Request origin is not trusted", 403, "INVALID_ORIGIN");
}

export async function parseBody<S extends ZodType>(request: NextRequest, schema: S): Promise<z.output<S>> {
  let body: unknown;
  try { body = await request.json(); } catch { throw new DomainError("Request body must be valid JSON", 400, "INVALID_JSON"); }
  const result = schema.safeParse(body);
  if (!result.success) throw new DomainError("Please correct the highlighted fields", 422, "VALIDATION_ERROR", result.error.flatten());
  return result.data;
}

export function publicError(error: unknown, requestId?: string): { response: NextResponse; status: number } {
  if (error instanceof ZodError) return { status: 422, response: NextResponse.json({ error: { code: "VALIDATION_ERROR", message: "Validation failed", details: error.flatten() } }, { status: 422 }) };
  if (error instanceof DomainError) return { status: error.status, response: NextResponse.json({ error: { code: error.code, message: error.message, details: error.details } }, { status: error.status }) };
  if (typeof error === "object" && error && "code" in error && error.code === 11000) {
    return { status: 409, response: NextResponse.json({ error: { code: "DUPLICATE_RECORD", message: "A record with this unique identifier already exists" } }, { status: 409 }) };
  }
  console.error("Unhandled API error", {
    requestId,
    name: error instanceof Error ? error.name : "Unknown",
    message: error instanceof Error ? error.message : "Unknown",
  });
  return { status: 500, response: NextResponse.json({ error: { code: "INTERNAL_ERROR", message: "The request could not be completed. Quote the request ID when contacting support." } }, { status: 500 }) };
}

interface HandlerOptions { permission?: string; originCheck?: boolean; rateLimit?: { limit: number; windowSeconds: number } }
export function apiRoute<RouteContext = unknown>(
  handler: (request: NextRequest, context: { actor: ActorContext; requestId: string; routeContext: RouteContext }) => Promise<NextResponse>,
  options: HandlerOptions = {},
) {
  return async (request: NextRequest, routeContext: RouteContext): Promise<NextResponse> => {
    const id = requestId(request);
    try {
      if (options.originCheck !== false) assertSameOrigin(request);
      const actor = await getActor(id);
      if (options.permission) assertPermission(actor, options.permission);
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
        assertNoAuditWrite(actor);
        const limit = options.rateLimit ?? { limit: request.nextUrl.pathname.startsWith("/api/v1/admin/") ? 60 : 120, windowSeconds: 60 };
        await consumeRateLimit(`mutation:${hashRateLimitKey(`${actor.userId}:${request.method}:${request.nextUrl.pathname}`)}`, limit.limit, limit.windowSeconds);
      }
      const response = await handler(request, { actor, requestId: id, routeContext });
      response.headers.set("x-request-id", id);
      response.headers.set("cache-control", "no-store");
      return response;
    } catch (error) {
      const { response } = publicError(error, id);
      response.headers.set("x-request-id", id);
      if (error instanceof RateLimitError) response.headers.set("retry-after", String((error.details as { retryAfter?: number })?.retryAfter ?? 60));
      if (error instanceof UnauthorizedError) response.headers.set("www-authenticate", "Cookie");
      response.headers.set("cache-control", "no-store");
      return response;
    }
  };
}

export function clientIp(request: NextRequest): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}


export async function routeParams<T>(routeContext: unknown): Promise<T> {
  if (!routeContext || typeof routeContext !== "object" || !("params" in routeContext)) throw new DomainError("Route parameters are missing", 500, "ROUTE_CONTEXT");
  return await (routeContext as { params: Promise<T> }).params;
}

export function publicApiRoute(
  handler: (request: NextRequest, context: { requestId: string; routeContext: unknown }) => Promise<NextResponse>,
  options: { originCheck?: boolean } = {},
) {
  return async (request: NextRequest, routeContext: unknown): Promise<NextResponse> => {
    const id = requestId(request);
    try {
      if (options.originCheck !== false) assertSameOrigin(request);
      const response = await handler(request, { requestId: id, routeContext });
      response.headers.set("x-request-id", id);
      response.headers.set("cache-control", "no-store");
      return response;
    } catch (error) {
      const { response } = publicError(error, id);
      response.headers.set("x-request-id", id);
      response.headers.set("cache-control", "no-store");
      if (error instanceof RateLimitError) response.headers.set("retry-after", String((error.details as { retryAfter?: number })?.retryAfter ?? 60));
      return response;
    }
  };
}
