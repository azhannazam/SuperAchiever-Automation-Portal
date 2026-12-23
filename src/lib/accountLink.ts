import { supabase } from "@/integrations/supabase/client";

/** Normalise an agent code the same way the importer does (trim, no spaces, upper-case). */
export function normalizeAgentCode(code: string): string {
  return code.replace(/\s+/g, "").toUpperCase();
}

const MESSAGES: Record<string, string> = {
  not_signed_in: "Please sign in first.",
  email_not_confirmed: "Please confirm your email address first (check your inbox), then sign in again.",
  agent_code_not_found: "That agent code isn't in the master listing. Check the code or contact your admin.",
  email_mismatch:
    "Your email doesn't match the email on file for that agent code. Ask your admin to update the master listing or link your account.",
  profile_already_linked: "That agent code is already linked to another login. Contact your admin.",
  login_already_linked: "This login is already linked to a different agent code. Contact your admin.",
  login_not_found: "No login exists with that email. The agent must sign up first.",
  not_admin: "Only admins can do this.",
};

/** True when the account-linking database functions haven't been installed yet. */
export function isMissingFunction(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "PGRST202" || /could not find the function|does not exist/i.test(error.message ?? "");
}

/** Plain-language message for an error raised by the linking functions. */
export function linkErrorMessage(error: { code?: string; message?: string } | null): string {
  if (!error) return "Something went wrong. Please try again.";
  if (isMissingFunction(error)) return "Account linking isn't set up on the server yet. Please contact your admin.";
  const key = Object.keys(MESSAGES).find((k) => (error.message ?? "").includes(k));
  return key ? MESSAGES[key] : error.message || "Something went wrong. Please try again.";
}

export interface LinkResult { ok: boolean; agentCode?: string; fullName?: string; message?: string; alreadyLinked?: boolean }

/** Link the signed-in user to their agent profile (email must match the master listing). */
export async function linkMyAgentProfile(agentCode: string): Promise<LinkResult> {
  const { data, error } = await supabase.rpc("link_my_agent_profile", { p_agent_code: normalizeAgentCode(agentCode) });
  if (error) return { ok: false, message: linkErrorMessage(error) };
  const row = Array.isArray(data) ? data[0] : null;
  if (!row) return { ok: false, message: "Linking failed. Please try again." };
  return { ok: true, agentCode: row.agent_code, fullName: row.full_name };
}

/**
 * Sign-up pre-check. Returns "ok", "mismatch", or "unavailable" (functions not
 * installed / network error), in which case sign-up continues and linking is
 * retried after the first sign-in.
 */
export async function checkAgentSignup(agentCode: string, email: string): Promise<"ok" | "mismatch" | "unavailable"> {
  const { data, error } = await supabase.rpc("check_agent_signup", {
    p_agent_code: normalizeAgentCode(agentCode),
    p_email: email.trim(),
  });
  if (error) return "unavailable";
  return data ? "ok" : "mismatch";
}

/** Admin: link an agent code to the login with this email. `force` moves a profile
 * that is already linked to another login (the caller must confirm first). */
export async function adminLinkAgent(agentCode: string, userEmail: string, force = false): Promise<LinkResult> {
  const { data, error } = await supabase.rpc("admin_link_agent", {
    p_agent_code: normalizeAgentCode(agentCode),
    p_user_email: userEmail.trim(),
    p_force: force,
  });
  if (error) {
    return { ok: false, message: linkErrorMessage(error), alreadyLinked: (error.message ?? "").includes("profile_already_linked") };
  }
  const row = Array.isArray(data) ? data[0] : null;
  if (!row) return { ok: false, message: "Linking failed. Please try again." };
  return { ok: true, agentCode: row.agent_code, fullName: row.full_name };
}

/** Admin: unlink an agent code from its login. */
export async function adminUnlinkAgent(agentCode: string): Promise<{ ok: boolean; message?: string }> {
  const { error } = await supabase.rpc("admin_unlink_agent", { p_agent_code: normalizeAgentCode(agentCode) });
  return error ? { ok: false, message: linkErrorMessage(error) } : { ok: true };
}
