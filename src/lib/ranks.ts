// Agent rank + status helpers. Ranks in the master listing are free text with
// stray spaces (e.g. "AGENCY DIRECTOR "), so always go through these.

export type RankCategory = "GAD" | "AD" | "AGM" | "AGENT";

export const normalizeRank = (rank: string | null | undefined) =>
  (rank ?? "").trim().toUpperCase().replace(/\s+/g, " ");

/** GAD is checked before AD because "GROUP AGENCY DIRECTOR" contains "AGENCY DIRECTOR". */
export function rankCategory(rank: string | null | undefined): RankCategory {
  const r = normalizeRank(rank);
  if (r.includes("GROUP AGENCY DIRECTOR") || r === "GAD") return "GAD";
  if (r.includes("AGENCY DIRECTOR") || r === "AD") return "AD";
  if (r.includes("AGENCY GROWTH MANAGER") || r === "AGM" || r === "SAGM") return "AGM";
  return "AGENT";
}

export const isLeaderRank = (rank: string | null | undefined) => rankCategory(rank) !== "AGENT";

/** Normalise a person's name for matching leader/introducer names. */
export const normalizeName = (name: string | null | undefined) =>
  (name ?? "").trim().toUpperCase().replace(/\s+/g, " ");

export const isActiveAgent = (p: { status?: string | null }) => (p.status ?? "active").trim().toLowerCase() === "active";
