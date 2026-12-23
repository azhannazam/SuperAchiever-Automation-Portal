import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, CheckCircle2, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { clearRecovery, isRecovery, markRecovery } from "@/lib/recovery";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Landing page of the password-reset email. Supabase signs the user in with a
 * short-lived recovery session (from the link), then the user picks a new password.
 */
export default function ResetPassword() {
  const { user, isLoading, updatePassword } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [waited, setWaited] = useState(false);
  // Only someone who followed a reset link may set a password here without the
  // current one (an open session on a shared device is not enough).
  const [recovery, setRecovery] = useState(isRecovery());

  // The recovery session arrives a moment after the page loads (parsed from the link).
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), 3000);
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        markRecovery();
        setRecovery(true);
        setWaited(true);
      }
    });
    return () => {
      clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 6) return setError("Password must be at least 6 characters.");
    if (password !== confirm) return setError("Passwords don't match.");
    setSaving(true);
    const { error: updateError } = await updatePassword(password);
    setSaving(false);
    if (updateError) return setError(updateError.message || "Could not update the password.");
    clearRecovery();
    toast.success("Password updated. You're signed in.");
    navigate("/dashboard", { replace: true });
  };

  const linkMissing = !isLoading && waited && (!user || !recovery);

  return (
    <div
      className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-blue-900 via-blue-800 to-yellow-700 p-4"
      style={{ paddingTop: "max(1rem, env(safe-area-inset-top))", paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
    >
      <Card className="w-full max-w-md rounded-2xl shadow-2xl">
        <CardHeader className="text-center">
          <CardTitle className="text-2xl font-bold">Set a new password</CardTitle>
          <CardDescription>Choose a new password for your SuperAchiever account.</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading || (!waited && (!user || !recovery)) ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
            </div>
          ) : linkMissing ? (
            <div className="space-y-4 text-center">
              <p className="text-sm text-slate-600 flex items-start gap-2 text-left">
                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
                This reset link is invalid or has expired. Request a new one from the sign-in page.
              </p>
              <Button asChild className="h-11 w-full rounded-xl">
                <Link to="/auth">Back to sign in</Link>
              </Button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="newPassword">New password</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <Input id="newPassword" type="password" autoComplete="new-password" className="h-11 rounded-xl pl-10"
                    value={password} onChange={(e) => setPassword(e.target.value)} />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirmNewPassword">Confirm new password</Label>
                <div className="relative">
                  <CheckCircle2 className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <Input id="confirmNewPassword" type="password" autoComplete="new-password" className="h-11 rounded-xl pl-10"
                    value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                </div>
              </div>
              {error && (
                <p className="text-xs text-destructive flex items-center gap-1">
                  <AlertCircle className="h-3 w-3" /> {error}
                </p>
              )}
              <Button type="submit" disabled={saving} className="h-11 w-full rounded-xl">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save new password"}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
