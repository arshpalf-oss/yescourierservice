"use client";

export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string, public readonly details?: unknown, public readonly requestId?: string) { super(message); }
}

let volatileDeviceId = "";

export async function apiRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  headers.set("x-device-id", deviceId());
  const response = await fetch(url, { ...options, headers, credentials: "same-origin" });
  const requestId = response.headers.get("x-request-id") ?? undefined;
  const contentType = response.headers.get("content-type") ?? "";
  const payload = response.status === 204 ? null : contentType.includes("application/json") ? await response.json() : null;
  if (!response.ok) {
    const error = payload?.error;
    throw new ApiError(error?.message ?? `Request failed (${response.status})`, response.status, error?.code, error?.details, requestId);
  }
  return payload as T;
}

export function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function deviceId(): string {
  if (typeof window === "undefined") return "server";
  try {
    const key = "ycs-device-id";
    let value = window.localStorage.getItem(key);
    if (!value) {
      value = newIdempotencyKey();
      volatileDeviceId = value;
      window.localStorage.setItem(key, value);
    }
    return value;
  } catch {
    // Keep a stable session-local identifier when storage is blocked or full.
    volatileDeviceId ||= newIdempotencyKey();
    return volatileDeviceId;
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return `${error.message}${error.requestId ? ` (Request ${error.requestId})` : ""}`;
  return error instanceof Error ? error.message : "The request could not be completed";
}
