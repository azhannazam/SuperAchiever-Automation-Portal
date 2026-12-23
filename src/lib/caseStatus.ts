// Single source of truth for interpreting a case's free-text status
// (the original value from Report 316, e.g. "Inforce", "Pending for UnderWriting").
//
// Business rules (agreed with the agency):
//  - Every status belongs to exactly ONE category.
//  - Postponed counts as Pending.
//  - AFYC counts Approved + Pending (incl. Postponed). Declined / Other do not count.

export type StatusCategory = "approved" | "pending" | "declined" | "other";

const norm = (status: string | null | undefined) => (status ?? "").trim().toLowerCase().replace(/\s+/g, " ");

export function classifyStatus(status: string | null | undefined): StatusCategory {
  const s = norm(status);
  if (!s) return "pending"; // backend stores missing status as "pending"

  // Negations / terminal states first so substrings below can't misfire
  // ("not inforce", "pending cancellation" must not count as approved/pending).
  if (/\bnot (in ?force|approved|issued)\b/.test(s)) return "other";
  if (/declin|reject|cancel|withdr[ae]w|\bntu\b|not taken/.test(s)) return "declined";
  if (/lapse|surrender|terminat|matur|death claim|expired/.test(s)) return "other";

  if (s.includes("postpon")) return "pending";
  if (/pending|underwrit|counter|payment|\bentered\b|in progress|review|requirement/.test(s)) return "pending";

  if (/in ?force|approved|issued/.test(s)) return "approved";

  return "other";
}

export const isApproved = (status: string | null | undefined) => classifyStatus(status) === "approved";
export const isPending = (status: string | null | undefined) => classifyStatus(status) === "pending";
export const isDeclined = (status: string | null | undefined) => classifyStatus(status) === "declined";
export const isPostponed = (status: string | null | undefined) => norm(status).includes("postpon");

/** Does this case's premium count towards AFYC production? */
export const isAFYCEligible = (status: string | null | undefined) => {
  const c = classifyStatus(status);
  return c === "approved" || c === "pending";
};

/** Short human label for a raw status. */
export function statusLabel(status: string | null | undefined): string {
  const s = norm(status);
  if (!s) return "Pending";
  if (s.includes("postpon")) return "Postponed";
  if (s.includes("pending for underwriting") || s.includes("underwrit")) return "Pending Underwriting";
  if (s.includes("pending for payment") || s.includes("payment")) return "Pending Payment";
  if (s.includes("counter")) return "Pending Counter Offer";
  const cat = classifyStatus(status);
  if (cat === "declined") {
    if (s.includes("reject")) return "Rejected";
    if (s.includes("cancel")) return "Cancelled";
    if (/withdr[ae]w/.test(s)) return "Withdrawn";
    return "Declined";
  }
  if (cat === "approved") {
    if (s.includes("approved")) return "Approved";
    if (s.includes("issued")) return "Issued";
    return "Inforce";
  }
  if (cat === "pending") return "Pending";
  // Title-case the raw text for anything unrecognised.
  return (status ?? "").trim().replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
}
