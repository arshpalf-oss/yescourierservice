"use client";
import { ErrorState } from "@/components/shared/data-state";
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorState description={`${error.message}${error.digest ? ` (Reference ${error.digest})` : ""}`} onRetry={reset} />;
}
