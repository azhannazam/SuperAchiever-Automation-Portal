import { supabase } from "@/integrations/supabase/client";

/**
 * Every profile column a signed-in user may read. `email` is deliberately missing:
 * the database refuses it to agents (admins use adminProfileEmails), so a `select("*")`
 * on profiles would fail.
 */
export const PROFILE_COLUMNS =
  "id, agent_code, full_name, rank, role, introducer_name, leader_name, status, join_date, terminated_date" as const;

/** Admin only: agent code -> email from the master listing. */
export async function adminProfileEmails(): Promise<Map<string, string>> {
  const { data, error } = await supabase.rpc("admin_profile_emails");
  if (error) throw error;
  return new Map((data ?? []).map((r) => [r.agent_code, r.email ?? ""]));
}

/** Date and file name of the latest successful Report 316 import, for any signed-in user. */
export async function latestReportUpload(): Promise<{ date: string; fileName: string } | null> {
  const { data, error } = await supabase.rpc("latest_report_upload");
  if (error || !data?.length) return null;
  return { date: data[0].upload_date, fileName: data[0].file_name };
}
