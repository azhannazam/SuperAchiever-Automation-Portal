// Admin-uploaded contest quality data (PR13 / CYPR / CPD hours / VB101 per agent),
// stored in the `contest_uploads` table. The newest upload wins.
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { parseQualityRow, type QualityData } from "./contests";

/** contest_id used for new uploads; "enac" is the older eNAC sheet (same columns). */
export const QUALITY_UPLOAD_ID = "quality";
const READ_IDS = [QUALITY_UPLOAD_ID, "enac"];

export interface QualityUpload {
  data: Map<string, QualityData>;
  uploadedAt: string | null;
  fileName: string | null;
}

export function qualityMapFromRows(rows: unknown): Map<string, QualityData> {
  const map = new Map<string, QualityData>();
  if (!Array.isArray(rows)) return map;
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const parsed = parseQualityRow(row as Record<string, unknown>);
    if (parsed) map.set(parsed.code, parsed.data);
  }
  return map;
}

/** Latest quality upload, or an empty map when there is none (or the table is missing). */
export async function loadQualityData(): Promise<QualityUpload> {
  const { data, error } = await supabase
    .from("contest_uploads")
    .select("data, uploaded_at, file_name")
    .in("contest_id", READ_IDS)
    .order("uploaded_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  const latest = data?.[0];
  return {
    data: qualityMapFromRows(latest?.data),
    uploadedAt: latest?.uploaded_at ?? null,
    fileName: latest?.file_name ?? null,
  };
}

/** Save parsed rows as a new upload. Throws with the database's message on failure. */
export async function saveQualityUpload(
  rows: Array<{ code: string; data: QualityData }>,
  fileName: string,
  userId: string | undefined,
): Promise<void> {
  const payload = rows.map((r) => ({ agent_code: r.code, ...r.data }));
  const { error } = await supabase.from("contest_uploads").insert({
    contest_id: QUALITY_UPLOAD_ID,
    data: payload as unknown as Tables<"contest_uploads">["data"],
    file_name: fileName,
    uploaded_by: userId ?? null,
  });
  if (error) throw new Error(error.message);
}
