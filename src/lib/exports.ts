// Whole-database CSV exports offered from the admin header "Export" menu.
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { fetchAll } from "@/lib/fetchAll";
import { PROFILE_COLUMNS, adminProfileEmails } from "@/lib/profiles";
import { creditedAgent, premiumOf, submissionDate } from "@/lib/caseRules";
import { isAFYCEligible, statusLabel } from "@/lib/caseStatus";
import { downloadCsv, mytIsoDate, toCsv } from "@/lib/csv";
import { parseDbDate, mytParts } from "@/lib/myTime";

type CaseRow = Tables<"cases">;
type ProfileRow = Tables<"profiles">;

/** "20261223_1405" in Malaysia time, for file names. */
export function exportStamp(now: Date = new Date()): string {
  const p = mytParts(now);
  const myt = new Date(now.getTime() + 8 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}${pad(p.month + 1)}${pad(p.day)}_${pad(myt.getUTCHours())}${pad(myt.getUTCMinutes())}`;
}

export function casesCsv(cases: CaseRow[], names: Map<string, string>): string {
  return toCsv(
    ["Policy Number", "Credited Agent", "Credited Agent Name", "Original Agent", "Product", "AFYC", "Status",
      "Submission Date", "Enforce Date", "Payment Frequency", "Entry Month", "Included in AFYC"],
    cases.map((c) => {
      const credited = creditedAgent(c);
      return [
        c.policy_number, credited, names.get(credited) ?? "", c.agent_id ?? "", c.product_type ?? "",
        premiumOf(c), statusLabel(c.status), mytIsoDate(submissionDate(c)), mytIsoDate(parseDbDate(c.enforce_date)),
        c.payment_frequency ?? "", c.entry_month ?? "", isAFYCEligible(c.status) ? "Yes" : "No",
      ];
    }),
  );
}

export function agentsCsv(profiles: ProfileRow[]): string {
  return toCsv(
    ["Agent Code", "Name", "Rank", "Status", "Email", "Leader", "Introducer", "Join Date", "Terminated Date"],
    profiles.map((p) => [
      p.agent_code, p.full_name ?? "", (p.rank ?? "").trim(), p.status ?? "", p.email ?? "", p.leader_name ?? "",
      p.introducer_name ?? "", p.join_date ?? "", p.terminated_date ?? "",
    ]),
  );
}

/** Download every case (all pages past the 1000-row cap). Returns the row count. */
export async function exportAllCases(): Promise<number> {
  const [cases, profiles] = await Promise.all([
    fetchAll<CaseRow>(() => supabase.from("cases").select("*").order("policy_number", { ascending: true })),
    fetchAll<Pick<ProfileRow, "agent_code" | "full_name">>(() =>
      supabase.from("profiles").select("agent_code, full_name").order("agent_code", { ascending: true })),
  ]);
  const names = new Map(profiles.map((p) => [p.agent_code.trim(), p.full_name ?? ""]));
  downloadCsv(`All_Cases_${exportStamp()}.csv`, casesCsv(cases, names));
  return cases.length;
}

/** Download the agent list (master listing as stored). Returns the row count. */
export async function exportAllAgents(): Promise<number> {
  const [rows, emails] = await Promise.all([
    fetchAll<Omit<ProfileRow, "email">>(() =>
      supabase.from("profiles").select(PROFILE_COLUMNS).order("agent_code", { ascending: true })),
    adminProfileEmails(),
  ]);
  const profiles: ProfileRow[] = rows.map((p) => ({ ...p, email: emails.get(p.agent_code) ?? null }));
  downloadCsv(`Agents_${exportStamp()}.csv`, agentsCsv(profiles));
  return profiles.length;
}
