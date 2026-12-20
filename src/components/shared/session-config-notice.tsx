import { ErrorState } from "@/components/shared/data-state";

export function SessionConfigNotice() {
  return <div className="mt-8"><ErrorState title="Sign-in configuration required" description="SESSION_SECRET is missing or shorter than 32 characters. Add a unique random value to the server environment and redeploy before signing in." /></div>;
}
