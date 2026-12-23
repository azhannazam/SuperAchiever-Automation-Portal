/**
 * Was this page opened from a password-reset email? Supabase puts `type=recovery`
 * in the link and clears it as soon as it signs the user in, so this is captured
 * when the app first loads (before the Supabase client reads the URL) and kept for
 * this browser tab only.
 */
const KEY = "sa-password-recovery";

export function captureRecoveryFromUrl(): void {
  try {
    // A real reset link carries both the recovery type and a session token. A bare
    // "#type=recovery" typed by hand must not unlock the form for an existing session.
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    if (params.get("type") === "recovery" && params.get("access_token")) {
      sessionStorage.setItem(KEY, String(Date.now()));
    }
  } catch {
    /* storage unavailable: the reset page will show the "invalid link" message */
  }
}

export function markRecovery(): void {
  try { sessionStorage.setItem(KEY, String(Date.now())); } catch { /* ignore */ }
}

/** True for 1 hour after following a reset link (Supabase links expire after 1 hour by default). */
export function isRecovery(): boolean {
  try {
    const at = Number(sessionStorage.getItem(KEY));
    return !!at && Date.now() - at < 60 * 60 * 1000;
  } catch {
    return false;
  }
}

export function clearRecovery(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
}
