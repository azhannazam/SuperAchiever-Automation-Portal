// QA Phase 2: INDEPENDENT reference implementation of the business-rule spec.
// Deliberately does NOT import anything from src/lib.

export type Cat = "approved" | "pending" | "declined" | "other";

export interface RefCase {
  id?: string;
  agent_id: string | null;
  credited_agent_id?: string | null;
  status: string | null;
  premium: number | string | null;
  submission_date_timestamp?: string | null;
  enforce_date?: string | null;
}

export interface RefProfile {
  agent_code: string;
  full_name?: string | null;
  rank?: string | null;
  status?: string | null;
}

/** Spec status categories. Unknown -> other. */
export function refCategory(status: string | null | undefined): Cat {
  const s = (status ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  if (/^(declined|rejected|cancelled|canceled|withdrawn|ntu)$/.test(s) || /^declined\b/.test(s)) return "declined";
  if (/^(inforce|in force|approved|issued)$/.test(s)) return "approved";
  if (/^pending\b/.test(s) || s === "underwriting" || s === "counter offer" || s === "payment" || s === "entered" || s === "postponed")
    return "pending";
  return "other";
}

export const refPremium = (p: number | string | null | undefined): number => {
  if (p === null || p === undefined || p === "") return 0;
  const n = typeof p === "number" ? p : Number(String(p).trim());
  return Number.isFinite(n) ? n : 0;
};

export const refCredit = (c: RefCase): string => (c.credited_agent_id && c.credited_agent_id.trim()) || (c.agent_id ?? "").trim();

const H8 = 8 * 3600 * 1000;

/** Instant (ms) of a DB timestamp with an explicit zone; null if missing/invalid. */
export function refInstant(v: string | null | undefined): number | null {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

/** MYT calendar {y, m(1-12), d} of an instant. */
export function refMyt(ms: number): { y: number; m: number; d: number } {
  const s = new Date(ms + H8).toISOString(); // yyyy-mm-ddT..
  return { y: +s.slice(0, 4), m: +s.slice(5, 7), d: +s.slice(8, 10) };
}

export function refProductionInstant(c: RefCase): number | null {
  if (refCategory(c.status) === "approved") return refInstant(c.enforce_date) ?? refInstant(c.submission_date_timestamp);
  return refInstant(c.submission_date_timestamp);
}

/** "YYYY-MM" key (MYT) the case counts in, or null. */
export function refMonthKey(c: RefCase): string | null {
  const t = refProductionInstant(c);
  if (t === null) return null;
  const p = refMyt(t);
  return `${p.y}-${String(p.m).padStart(2, "0")}`;
}

export interface RefTotals {
  total: number;
  approved: number;
  pending: number;
  declined: number;
  other: number;
  afyc: number;
  approvedPremium: number;
  pendingPremium: number;
}

export function refTotals(cases: RefCase[]): RefTotals {
  const t: RefTotals = { total: 0, approved: 0, pending: 0, declined: 0, other: 0, afyc: 0, approvedPremium: 0, pendingPremium: 0 };
  for (const c of cases) {
    const cat = refCategory(c.status);
    t[cat] += 1;
    t.total += 1;
    const p = refPremium(c.premium);
    if (cat === "approved") t.approvedPremium += p;
    if (cat === "pending") t.pendingPremium += p;
    if (cat === "approved" || cat === "pending") t.afyc += p;
  }
  return t;
}

export function refByMonth(cases: RefCase[], key: string): RefCase[] {
  return cases.filter((c) => refMonthKey(c) === key);
}

/** Cases counting in [Jan 1 .. end of month `key`] of key's year. */
export function refYtd(cases: RefCase[], key: string): RefCase[] {
  const [y, m] = key.split("-").map(Number);
  return cases.filter((c) => {
    const k = refMonthKey(c);
    if (!k) return false;
    const [cy, cm] = k.split("-").map(Number);
    return cy === y && cm <= m;
  });
}

export function refAfycByAgent(cases: RefCase[]): Map<string, { afyc: number; cases: number }> {
  const m = new Map<string, { afyc: number; cases: number }>();
  for (const c of cases) {
    const cat = refCategory(c.status);
    if (cat !== "approved" && cat !== "pending") continue;
    const code = refCredit(c);
    if (!code) continue;
    const cur = m.get(code) ?? { afyc: 0, cases: 0 };
    cur.afyc += refPremium(c.premium);
    cur.cases += 1;
    m.set(code, cur);
  }
  return m;
}

export const refIsActive = (p: RefProfile) => (p.status ?? "").trim().toLowerCase() === "active";

export function refRankCat(rank: string | null | undefined): "GAD" | "AD" | "AGM" | "AGENT" {
  const r = (rank ?? "").trim().toUpperCase().replace(/\s+/g, " ");
  if (r === "GROUP AGENCY DIRECTOR" || r === "GAD") return "GAD";
  if (r === "AGENCY DIRECTOR" || r === "AD") return "AD";
  if (r === "AGENCY GROWTH MANAGER" || r === "SENIOR AGENCY GROWTH MANAGER" || r === "AGM" || r === "SAGM") return "AGM";
  return "AGENT";
}

/** Active agents ranked by AFYC (desc), optional rank category filter. */
export function refRanking(cases: RefCase[], profiles: RefProfile[], cat?: ReturnType<typeof refRankCat>) {
  const by = refAfycByAgent(cases);
  return profiles
    .filter((p) => refIsActive(p) && (!cat || refRankCat(p.rank) === cat))
    .map((p) => ({ code: p.agent_code.trim(), afyc: by.get(p.agent_code.trim())?.afyc ?? 0, cases: by.get(p.agent_code.trim())?.cases ?? 0 }))
    .sort((a, b) => b.afyc - a.afyc);
}

/** MYT day bounds as ISO strings for a given MYT date. */
export function refMytDayBoundsIso(y: number, m: number, d: number) {
  const start = Date.UTC(y, m - 1, d) - H8;
  return { start: new Date(start).toISOString(), end: new Date(start + 24 * 3600 * 1000).toISOString() };
}

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
