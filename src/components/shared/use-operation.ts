"use client";
import { useCallback, useRef, useState } from "react";
import { apiRequest, errorMessage, newIdempotencyKey } from "@/components/shared/api-client";

export function useOperation() {
  const [loading, setLoading] = useState(false); const [error, setError] = useState("");
  const keyRef = useRef(newIdempotencyKey()); const fingerprintRef = useRef(""); const activeRef = useRef(false);
  const run = useCallback(async <T extends Record<string, unknown>>(url: string, body: Record<string, unknown>, options: { method?: string; idempotent?: boolean } = {}): Promise<T | null> => {
    if (activeRef.current) return null;
    activeRef.current = true;
    const method = options.method ?? "POST"; const idempotent = options.idempotent ?? true;
    const fingerprint = JSON.stringify({ url, method, body, idempotent });
    if (fingerprintRef.current !== fingerprint) { fingerprintRef.current = fingerprint; keyRef.current = newIdempotencyKey(); }
    setLoading(true); setError("");
    try {
      const payload = idempotent ? { ...body, idempotencyKey: keyRef.current } : body;
      const response = await apiRequest<T>(url, { method, body: JSON.stringify(payload) });
      keyRef.current = newIdempotencyKey(); fingerprintRef.current = ""; return response;
    } catch (reason) { setError(errorMessage(reason)); return null; }
    finally { activeRef.current = false; setLoading(false); }
  }, []);
  const resetError = useCallback(() => setError(""), []);
  return { loading, error, run, resetError };
}
