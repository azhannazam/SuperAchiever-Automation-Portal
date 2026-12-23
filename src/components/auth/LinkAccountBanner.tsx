import { useState } from "react";
import { AlertCircle, IdCard, Loader2, Link2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Shown to agents whose login isn't linked to an agent profile yet. They enter
 * their agent code; it links only if their login email matches the master listing.
 */
export function LinkAccountBanner() {
  const { user, isAdmin, profileStatus, linkError, linkAgent } = useAuth();
  const [code, setCode] = useState(
    typeof user?.user_metadata?.agent_code === "string" ? user.user_metadata.agent_code : "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user || isAdmin || profileStatus !== "unlinked") return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return setError("Enter your agent code.");
    setBusy(true);
    setError(null);
    const result = await linkAgent(code);
    setBusy(false);
    if (result.ok) toast.success(`Linked to agent ${result.agentCode}. Welcome, ${result.fullName ?? "agent"}!`);
    else setError(result.message ?? "Linking failed.");
  };

  const shownError = error ?? linkError;

  return (
    <div role="region" aria-label="Link your agent code"
      className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5 text-amber-900">
      <div className="flex items-start gap-3">
        <IdCard className="h-5 w-5 mt-0.5 shrink-0 text-amber-600" />
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <p className="font-semibold">Link your agent code</p>
            <p className="break-words text-sm text-amber-800">
              Your login isn't linked to an agent profile yet, so your cases and rankings can't be shown.
              Enter your agent code — it links when your email ({user.email}) matches the master listing.
            </p>
          </div>
          <form onSubmit={submit} className="flex flex-col sm:flex-row gap-2">
            <Input
              aria-label="Agent code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Agent code"
              autoCapitalize="characters"
              className="h-11 bg-white uppercase sm:h-10 sm:max-w-xs"
            />
            <Button type="submit" disabled={busy} className="h-11 gap-2 sm:h-10">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
              Link account
            </Button>
          </form>
          {shownError && (
            <p className="text-sm text-red-700 flex items-start gap-1">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" /> {shownError}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
