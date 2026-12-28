import type { NextRequest } from "next/server";
import type { DeviceContext } from "@/lib/domain/idempotency";

export function deviceContext(request: NextRequest): DeviceContext {
  return {
    deviceId: request.headers.get("x-device-id") ?? undefined,
    userAgent: request.headers.get("user-agent") ?? undefined,
  };
}
