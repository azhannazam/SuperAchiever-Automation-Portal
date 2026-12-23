// Contest / campaign rules for 2026, taken from the memo PDFs in public/memos/.
//
// Everything here is a pure function of: cases, agent profiles, and the admin's
// uploaded quality data (PR13 / CYPR / CPD hours / VB101). When a rule needs data
// the portal doesn't have, the requirement is "unknown" (met = null) and the agent
// is never shown as qualified because of it.
//
// Counting rules (from the memos): only business that is IN FORCE ("berkuat kuasa")
// counts, credited to the agent holding the case after transfers, dated by its
// production date (enforce date for in-force cases), in Malaysia time.
import { classifyStatus, isApproved } from "./caseStatus";
import { creditedAgent, premiumOf, productionDate, submissionDate, type CaseLike } from "./caseRules";
import { inRange, mytMidnight, mytParts, parseDbDate } from "./myTime";
import { isActiveAgent, normalizeName, rankCategory, type RankCategory } from "./ranks";

export type Range = { start: Date; end: Date };
/** true = met, false = not met, null = can't tell (data missing). */
export type Met = boolean | null;
export type Unit = "cases" | "RM" | "%" | "hours" | "people" | "check";

export interface ContestProfile {
  agent_code: string;
  full_name?: string | null;
  rank?: string | null;
  status?: string | null;
  join_date?: string | null;
  leader_name?: string | null;
  introducer_name?: string | null;
}

/** Per-agent data the admin uploads (not in the case reports). */
export interface QualityData {
  pr13?: number | null;
  cypr?: number | null;
  cpd_hours?: number | null;
  vb101?: boolean | null;
}

export interface Requirement {
  label: string;
  current: number | null;
  target: number;
  unit: Unit;
  met: Met;
  /** "below" = current must be lower than target (e.g. lapse ratio). */
  direction?: "atLeast" | "below";
  note?: string;
}

export interface Tier {
  name: string;
  reward: string;
  requirements: Requirement[];
  qualified: Met;
}

export interface ContestResult {
  contestId: ContestId;
  agentCode: string;
  eligible: boolean;
  reason?: string;
  category: string;
  tiers: Tier[];
  /** Best tier reached (qualified === true). */
  achieved: Tier | null;
  /** Headline number for cards: the main measure vs. the next tier's target. */
  headline: { label: string; current: number; target: number; unit: Unit } | null;
  notes: string[];
}

export type ContestId =
  | "enac" | "experience" | "risingstar" | "allstars" | "aspirant"
  | "consistent" | "consistent_rookie" | "growbig";

export interface ContestDef {
  id: ContestId;
  title: string;
  subtitle: string;
  period: Range;
  periodLabel: string;
  memo: string;
  memoRef: string;
  evaluate: (data: ContestData, profile: ContestProfile) => ContestResult;
}

// ------------------------------------------------------------------ helpers

const range = (y1: number, m1: number, d1: number, y2: number, m2: number, d2: number): Range => ({
  start: mytMidnight(y1, m1, d1),
  end: mytMidnight(y2, m2, d2),
});

/** Overall verdict: any unmet -> false; otherwise any unknown -> null; else true. */
export function allMet(reqs: Requirement[]): Met {
  if (reqs.some((r) => r.met === false)) return false;
  if (reqs.some((r) => r.met === null)) return null;
  return true;
}

export function atLeast(label: string, current: number | null, target: number, unit: Unit, note?: string): Requirement {
  return { label, current, target, unit, met: current === null ? null : current >= target, direction: "atLeast", note };
}

export function below(label: string, current: number | null, limit: number, unit: Unit, note?: string): Requirement {
  return { label, current, target: limit, unit, met: current === null ? null : current < limit, direction: "below", note };
}

const positive = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null);

/** PR13 replaces CYPR when available (all memos). 0 / blank = not available. */
export function persistencyOf(q: QualityData | undefined): number | null {
  return positive(q?.pr13) ?? positive(q?.cypr);
}

export function persistencyReq(q: QualityData | undefined, min: number): Requirement {
  const v = persistencyOf(q);
  return atLeast("Persistency (PR13 / CYPR)", v, min, "%", v === null ? "Not uploaded yet" : undefined);
}

export function cpdReq(q: QualityData | undefined, hours: number): Requirement {
  const v = typeof q?.cpd_hours === "number" && Number.isFinite(q.cpd_hours) ? q.cpd_hours : null;
  return atLeast("CPD hours (incl. mandatory courses)", v, hours, "hours", v === null ? "Not uploaded yet" : undefined);
}

export function vb101Req(q: QualityData | undefined): Requirement {
  const v = q?.vb101;
  return {
    label: "Attended VB101",
    current: v === true ? 1 : v === false ? 0 : null,
    target: 1,
    unit: "check",
    met: v === undefined || v === null ? null : v,
    note: v === undefined || v === null ? "Not uploaded yet" : undefined,
  };
}

/** Minimum persistency by rank: Agent 90%, AD 85%, GAD 80% (eNAC, Experience, Consistent Club). */
export const persistencyMinByRank = (cat: RankCategory) => (cat === "GAD" ? 80 : cat === "AD" ? 85 : 90);

/** Start of the MYT month `offset` months after `date`'s month. */
export function monthStart(date: Date, offset = 0): Date {
  const p = mytParts(date);
  return mytMidnight(p.year, p.month + offset, 1);
}

/** Calendar months (MYT) overlapping `r`, only those that have started by `now`. */
export function monthsIn(r: Range, now: Date): Range[] {
  const out: Range[] = [];
  for (let s = monthStart(r.start); s < r.end && s <= now; s = monthStart(s, 1)) {
    const e = monthStart(s, 1);
    out.push({ start: s < r.start ? r.start : s, end: e > r.end ? r.end : e });
  }
  return out;
}

const isLapsed = (status: string | null | undefined) =>
  classifyStatus(status) === "other" && /lapse|surrender|terminat/i.test(status ?? "");

/** Lapse ratio requirement; says so when the data can't show lapses at all. */
function lapseReq(data: ContestData, code: string, window: Range): Requirement {
  return below("Lapse ratio", data.lapseRatio(code, window), 20, "%",
    data.hasLapseData ? undefined : "No lapsed or surrendered policies appear in the uploaded data, so 0% is assumed");
}

const rm = (n: number) => `RM${Math.round(n).toLocaleString("en-MY")}`;

// ------------------------------------------------------------------ data index

/** Cases, people and uploads indexed for fast per-agent / per-team questions. */
export class ContestData {
  readonly now: Date;
  private byCode = new Map<string, ContestProfile>();
  private byName = new Map<string, ContestProfile>();
  private children = new Map<string, ContestProfile[]>();
  private recruitsBy = new Map<string, ContestProfile[]>();
  private casesBy = new Map<string, CaseLike[]>();
  private memo = new Map<string, unknown>();

  /** False when no case in the data has a lapsed/surrendered status (the ratio is then unverifiable). */
  readonly hasLapseData: boolean;

  constructor(
    cases: CaseLike[],
    readonly profiles: ContestProfile[],
    private quality: Map<string, QualityData> = new Map(),
    now: Date = new Date(),
  ) {
    this.now = now;
    this.hasLapseData = cases.some((c) => isLapsed(c.status));
    for (const p of profiles) {
      const code = p.agent_code?.trim().toUpperCase();
      if (!code) continue;
      this.byCode.set(code, p);
      const n = normalizeName(p.full_name);
      const existing = this.byName.get(n);
      if (n && (!existing || (!isActiveAgent(existing) && isActiveAgent(p)))) this.byName.set(n, p);
    }
    for (const p of profiles) {
      const leader = normalizeName(p.leader_name);
      if (leader) this.children.set(leader, [...(this.children.get(leader) ?? []), p]);
      const intro = normalizeName(p.introducer_name);
      if (intro) this.recruitsBy.set(intro, [...(this.recruitsBy.get(intro) ?? []), p]);
    }
    for (const c of cases) {
      const code = creditedAgent(c).toUpperCase();
      if (!code) continue;
      const list = this.casesBy.get(code);
      if (list) list.push(c);
      else this.casesBy.set(code, [c]);
    }
  }

  profile(code: string): ContestProfile | undefined {
    return this.byCode.get(code.trim().toUpperCase());
  }

  qualityOf(code: string): QualityData | undefined {
    return this.quality.get(code.trim().toUpperCase());
  }

  casesOf(code: string): CaseLike[] {
    return this.casesBy.get(code.trim().toUpperCase()) ?? [];
  }

  /** In-force cases credited to `code`, produced in `r`. */
  inforce(code: string, r: Range): CaseLike[] {
    return this.casesOf(code).filter((c) => isApproved(c.status) && inRange(productionDate(c), r));
  }

  inforceCount(code: string, r: Range): number {
    return this.inforce(code, r).length;
  }

  inforceAfyc(code: string, r: Range): number {
    return this.inforce(code, r).reduce((s, c) => s + premiumOf(c), 0);
  }

  /** Cases waiting (pending / postponed) in `r` - shown, never counted. */
  pendingCount(code: string, r: Range): number {
    return this.casesOf(code).filter((c) => classifyStatus(c.status) === "pending" && inRange(productionDate(c), r)).length;
  }

  /** Lapsed / (in force + lapsed) for the business block submitted in `r`, in %. */
  lapseRatio(code: string, r: Range): number {
    const block = this.casesOf(code).filter((c) => inRange(submissionDate(c) ?? productionDate(c), r));
    const lapsed = block.filter((c) => isLapsed(c.status)).length;
    const issued = block.filter((c) => isApproved(c.status)).length + lapsed;
    return issued === 0 ? 0 : (lapsed / issued) * 100;
  }

  /**
   * Agency members (including the leader) found by following LEADER names.
   * "direct": stops at other AD / GAD (their agencies are separate).
   * "group": everyone below.
   */
  team(code: string, kind: "direct" | "group"): ContestProfile[] {
    const key = `team:${kind}:${code}`;
    if (this.memo.has(key)) return this.memo.get(key) as ContestProfile[];
    const root = this.profile(code);
    const out: ContestProfile[] = [];
    if (root) {
      const seen = new Set<string>([root.agent_code]);
      out.push(root);
      const queue = [root];
      while (queue.length) {
        const cur = queue.shift()!;
        for (const child of this.children.get(normalizeName(cur.full_name)) ?? []) {
          if (seen.has(child.agent_code)) continue;
          seen.add(child.agent_code);
          const cat = rankCategory(child.rank);
          if (kind === "direct" && (cat === "AD" || cat === "GAD")) continue;
          out.push(child);
          queue.push(child);
        }
      }
    }
    this.memo.set(key, out);
    return out;
  }

  teamAfyc(members: ContestProfile[], r: Range): number {
    return members.reduce((s, m) => s + this.inforceAfyc(m.agent_code, r), 0);
  }

  /**
   * New recruits introduced by `code`, appointed in `r` and still in service.
   * Owner's decision (Dec 2026): leader tiers count only the leader's own
   * introductions, not everyone who joined their agency.
   */
  recruits(code: string, r: Range): ContestProfile[] {
    const me = this.profile(code);
    if (!me) return [];
    return (this.recruitsBy.get(normalizeName(me.full_name)) ?? []).filter(
      (p) => p.agent_code !== me.agent_code && isActiveAgent(p) && inRange(parseDbDate(p.join_date), r),
    );
  }

  /** Members with >= 1 in-force case in each month of `r` (only months started by now). */
  activeAgentsPerMonth(members: ContestProfile[], r: Range): number[] {
    return monthsIn(r, this.now).map((m) => members.filter((p) => this.inforceCount(p.agent_code, m) > 0).length);
  }

  /** Has this campaign window finished? */
  ended(r: Range): boolean {
    return this.now >= r.end;
  }
}

export function joinDate(p: ContestProfile): Date | null {
  return parseDbDate(p.join_date);
}

function result(
  id: ContestId,
  p: ContestProfile,
  category: string,
  tiers: Tier[],
  headline: ContestResult["headline"],
  notes: string[] = [],
): ContestResult {
  // Tiers are listed lowest -> highest; the achieved tier is the highest qualified one.
  const achieved = [...tiers].reverse().find((t) => t.qualified === true) ?? null;
  return { contestId: id, agentCode: p.agent_code, eligible: true, category, tiers, achieved, headline, notes };
}

function ineligible(id: ContestId, p: ContestProfile, reason: string): ContestResult {
  return { contestId: id, agentCode: p.agent_code, eligible: false, reason, category: "-", tiers: [], achieved: null, headline: null, notes: [] };
}

const tier = (name: string, reward: string, requirements: Requirement[]): Tier => ({
  name, reward, requirements, qualified: allMet(requirements),
});

/** Headline toward the first tier not yet reached (or the top tier). */
function headlineFor(tiers: Tier[], pick: (t: Tier) => Requirement | undefined, label: string): ContestResult["headline"] {
  const next = tiers.find((t) => t.qualified !== true) ?? tiers[tiers.length - 1];
  const req = next ? pick(next) : undefined;
  if (!req) return null;
  return { label, current: req.current ?? 0, target: req.target, unit: req.unit };
}

const isActive = (p: ContestProfile) => isActiveAgent(p);

// ------------------------------------------------------------------ eNAC 2026 (memo 006)

export const ENAC_WINDOW = range(2026, 0, 1, 2026, 6, 1);
const ENAC_P1 = range(2026, 0, 1, 2026, 3, 1);
const ENAC_P2 = range(2026, 3, 1, 2026, 6, 1);
const ROOKIE_Y1_H1 = range(2026, 0, 1, 2026, 6, 1);
const YEAR_2025 = range(2025, 0, 1, 2026, 0, 1);

export function rookieYear(p: ContestProfile, y1: Range, y2: Range = YEAR_2025): 1 | 2 | null {
  const d = joinDate(p);
  if (inRange(d, y1)) return 1;
  if (inRange(d, y2)) return 2;
  return null;
}

/** eNAC personal production tiers (rookie Y1/Y2 or everyone else). */
function enacPersonal(data: ContestData, p: ContestProfile): { tiers: Tier[]; category: string } {
  const isRookie = rookieYear(p, ROOKIE_Y1_H1) !== null;
  const p1 = data.inforceCount(p.agent_code, ENAC_P1);
  const p2 = data.inforceCount(p.agent_code, ENAC_P2);
  const q = data.qualityOf(p.agent_code);
  const quality = [
    persistencyReq(q, persistencyMinByRank(rankCategory(p.rank))),
    lapseReq(data, p.agent_code, ENAC_WINDOW),
    cpdReq(q, 15),
  ];
  const levels = isRookie
    ? [{ name: "Ordinary ticket", each: 3, washout: 8 }, { name: "VIP ticket", each: 6, washout: 14 }]
    : [{ name: "Ordinary ticket", each: 12, washout: 26 }, { name: "VIP ticket", each: 24, washout: 50 }];
  const tiers = levels.map((l) => {
    // Either the Jan-Mar AND Apr-Jun minimum, or the total "wash out" number.
    const split = p1 >= l.each && p2 >= l.each;
    const cases: Requirement = {
      label: `Cases: ${l.each} in Jan-Mar and ${l.each} in Apr-Jun, or ${l.washout} in total`,
      current: p1 + p2,
      target: split ? p1 + p2 : l.washout,
      unit: "cases",
      met: split || p1 + p2 >= l.washout,
      note: `Jan-Mar ${p1}, Apr-Jun ${p2}`,
    };
    return tier(l.name, `1 ${l.name.replace(" ticket", "")} ticket`, [cases, ...quality]);
  });
  return { tiers, category: isRookie ? "Rookie" : "Personal production" };
}

const enac: ContestDef = {
  id: "enac",
  title: "eNAC 2026",
  subtitle: "National Achievers Congress - VIP / Ordinary ticket",
  period: ENAC_WINDOW,
  periodLabel: "1 Jan - 30 Jun 2026",
  memo: "/memos/006-enac-2026.pdf",
  memoRef: "FTA/CC/202601-006",
  evaluate(data, p) {
    if (!isActive(p)) return ineligible("enac", p, "Not an active agent");
    const personal = enacPersonal(data, p);
    const cat = rankCategory(p.rank);
    const notes = ["Counts cases in force from 1 Jan to 30 Jun 2026 (EPTL rider rules and top-up limits are not checked)."];
    if (cat !== "AD" && cat !== "GAD") {
      return result("enac", p, personal.category, personal.tiers,
        headlineFor(personal.tiers, (t) => t.requirements[0], "In-force cases"), notes);
    }
    // Leader category: winners in the agency (not counting AD/GAD own personal production).
    const kind = cat === "GAD" ? "group" : "direct";
    const members = data.team(p.agent_code, kind).filter((m) => m.agent_code !== p.agent_code);
    const winners = members.filter((m) => {
      const mc = rankCategory(m.rank);
      if (mc === "AD" || mc === "GAD" || !isActive(m)) return false;
      return enacPersonal(data, m).tiers[0].qualified === true;
    }).length;
    const possible = members.filter((m) => {
      const mc = rankCategory(m.rank);
      return mc !== "AD" && mc !== "GAD" && isActive(m) && enacPersonal(data, m).tiers[0].qualified !== false;
    }).length;
    const active = data.activeAgentsPerMonth(data.team(p.agent_code, kind), ENAC_WINDOW);
    const minActive = active.length ? Math.min(...active) : 0;
    const recruits = data.recruits(p.agent_code, ENAC_WINDOW).length;
    const spec = cat === "GAD"
      ? [{ n: "Ordinary ticket", w: 6, a: 8, r: 6 }, { n: "VIP ticket", w: 12, a: 8, r: 6 }]
      : [{ n: "Ordinary ticket", w: 4, a: 4, r: 3 }, { n: "VIP ticket", w: 8, a: 4, r: 3 }];
    const leaderTiers = spec.map((s) => {
      const winnersReq = atLeast("Winners (Rookie & personal production) in the agency", winners, s.w, "people");
      // Unknown persistency/CPD of members means some may still qualify.
      if (winnersReq.met === false && possible >= s.w) winnersReq.met = null;
      return tier(`${cat === "GAD" ? "Group" : "Direct"} - ${s.n}`, `1 ${s.n.replace(" ticket", "")} ticket`, [
        winnersReq,
        atLeast("Active agents every month (lowest month)", minActive, s.a, "people", "Active = at least 1 in-force case in the month"),
        atLeast("New recruits (appointed Jan-Jun 2026)", recruits, s.r, "people"),
      ]);
    });
    const tiers = [...personal.tiers, ...leaderTiers];
    return result("enac", p, `${cat === "GAD" ? "Group Agency Director" : "Agency Director"}`, tiers,
      headlineFor(leaderTiers, (t) => t.requirements[0], "Qualified winners"), notes);
  },
};

// ------------------------------------------------------------------ AIT Experience 2026 (memo 005)

const EXPERIENCE_WINDOW = range(2026, 0, 1, 2026, 6, 1);

const experience: ContestDef = {
  id: "experience",
  title: "AIT Experience 2026",
  subtitle: "Hanoi, Vietnam",
  period: EXPERIENCE_WINDOW,
  periodLabel: "1 Jan - 30 Jun 2026",
  memo: "/memos/005-ait-experience-2026.pdf",
  memoRef: "FTA/CC/202601-005",
  evaluate(data, p) {
    if (!isActive(p)) return ineligible("experience", p, "Not an active agent");
    const code = p.agent_code;
    const cat = rankCategory(p.rank);
    const q = data.qualityOf(code);
    const quality = [
      persistencyReq(q, persistencyMinByRank(cat)),
      lapseReq(data, code, EXPERIENCE_WINDOW),
      cpdReq(q, 15),
    ];
    const notes = ["Counts AFYC in force from 1 Jan to 30 Jun 2026."];

    if (cat === "AD" || cat === "GAD") {
      const kind = cat === "GAD" ? "group" : "direct";
      const afyc = data.teamAfyc(data.team(code, kind), EXPERIENCE_WINDOW);
      const recruits = data.recruits(code, EXPERIENCE_WINDOW).length;
      const spec = cat === "GAD"
        ? [{ afyc: 500_000, r: 10, reward: "1 ticket" }, { afyc: 1_000_000, r: 15, reward: "1 ticket + RM1,000" }]
        : [{ afyc: 250_000, r: 5, reward: "1 ticket" }, { afyc: 500_000, r: 10, reward: "1 ticket + RM1,000" }];
      const tiers = spec.map((s) => tier(s.reward, s.reward, [
        atLeast(`${kind === "group" ? "Group" : "Direct"} AFYC`, afyc, s.afyc, "RM"),
        atLeast("New recruits (appointed Jan-Jun 2026)", recruits, s.r, "people"),
        ...quality,
      ]));
      return result("experience", p, cat === "GAD" ? "Group Agency Director (Group)" : "Agency Director (Direct)",
        tiers, headlineFor(tiers, (t) => t.requirements[0], `${kind === "group" ? "Group" : "Direct"} AFYC`), notes);
    }

    const isRookie = rookieYear(p, ROOKIE_Y1_H1) !== null;
    const afyc = data.inforceAfyc(code, EXPERIENCE_WINDOW);
    const jan = data.inforceAfyc(code, range(2026, 0, 1, 2026, 1, 1));
    const feb = data.inforceAfyc(code, range(2026, 1, 1, 2026, 2, 1));
    const pre = isRookie ? 5_000 : 10_000;
    const preReqMet = jan >= pre && feb >= pre;
    const months = monthsIn(EXPERIENCE_WINDOW, data.now);
    const monthsWithCase = months.filter((m) => data.inforceCount(code, m) > 0).length;
    const everyMonth: Requirement = {
      label: "At least 1 case every month (Jan-Jun)",
      current: monthsWithCase,
      target: 6,
      unit: "check",
      met: monthsWithCase === 6 ? true : monthsWithCase < months.length || data.ended(EXPERIENCE_WINDOW) ? false : null,
      note: `${monthsWithCase} of ${months.length} months so far`,
    };
    const levels = isRookie
      ? [{ withPre: 75_000, without: 95_000, reward: "1 ticket" }, { withPre: 100_000, without: 120_000, reward: "1 ticket + RM1,000" }]
      : [{ withPre: 100_000, without: 120_000, reward: "1 ticket" }, { withPre: 150_000, without: 170_000, reward: "1 ticket + RM1,000" }];
    const tiers = levels.map((l) => {
      const target = preReqMet ? l.withPre : l.without;
      return tier(l.reward, l.reward, [
        atLeast(`AFYC (${rm(l.withPre)} with Jan & Feb pre-req of ${rm(pre)} each, else ${rm(l.without)})`, afyc, target, "RM",
          `Jan ${rm(jan)}, Feb ${rm(feb)} - pre-req ${preReqMet ? "met" : "not met"}`),
        everyMonth,
        ...quality,
      ]);
    });
    return result("experience", p, isRookie ? "Rookie" : "Personal production", tiers,
      headlineFor(tiers, (t) => t.requirements[0], "AFYC"), notes);
  },
};

// ------------------------------------------------------------------ AIT Rising Star 2026 (memo 002)

const YEAR_2026 = range(2026, 0, 1, 2027, 0, 1);

const risingStar: ContestDef = {
  id: "risingstar",
  title: "AIT Rising Star 2026",
  subtitle: "New agents - iPad voucher / Yogyakarta trip",
  period: YEAR_2026,
  periodLabel: "1 Jan - 31 Dec 2026",
  memo: "/memos/002-ait-rising-star-2026.pdf",
  memoRef: "FTA/CC/202601-002",
  evaluate(data, p) {
    if (!isActive(p)) return ineligible("risingstar", p, "Not an active agent");
    const code = p.agent_code;
    const cat = rankCategory(p.rank);
    const notes = ["Month 0 is the month of appointment. Counts business in force in 2026 only."];

    if (cat === "AD" || cat === "GAD") {
      // Leader category: at least 3 agents in the direct agency reaching Level 2.
      const members = data.team(code, "direct").filter((m) => m.agent_code !== code);
      const results = members.map((m) => risingStarAgent(data, m));
      const l2 = results.filter((r) => r?.[1].qualified === true).length;
      const possible = results.filter((r) => r && r[1].qualified !== false).length;
      const req = atLeast("Agents in your direct agency who reach Rising Star Level 2", l2, 3, "people");
      if (req.met === false && possible >= 3) req.met = null;
      const tiers = [tier("Direct Leader", "1 ticket to Yogyakarta", [req])];
      return result("risingstar", p, "Direct Leader", tiers, headlineFor(tiers, (t) => t.requirements[0], "Level 2 agents"), notes);
    }
    const tiers = risingStarAgent(data, p);
    if (!tiers) return ineligible("risingstar", p, "For agents appointed in 2026 (or late 2025)");
    return result("risingstar", p, "New agent", tiers, headlineFor(tiers, (t) => t.requirements[0], "AFYC"), notes);
  },
};

/** Level 1 (0+3 months) and Level 2 (0+6 months) for one new agent, or null if not new. */
function risingStarAgent(data: ContestData, p: ContestProfile): Tier[] | null {
  const joined = joinDate(p);
  if (!joined) return null;
  const m0 = monthStart(joined);
  const level2Window = { start: m0, end: monthStart(joined, 7) };
  if (level2Window.end <= YEAR_2026.start || m0 >= YEAR_2026.end) return null;
  const clip = (r: Range): Range => ({ start: r.start < YEAR_2026.start ? YEAR_2026.start : r.start, end: r.end > YEAR_2026.end ? YEAR_2026.end : r.end });
  const q = data.qualityOf(p.agent_code);
  const firstMonth = data.inforceCount(p.agent_code, clip({ start: m0, end: monthStart(joined, 1) }));
  const firstMonthReq = atLeast("In-force case in month 0", firstMonth, 1, "cases");
  const level = (months: number, afyc: number, noc: number, name: string, reward: string, extra: Requirement[]) => {
    const w = clip({ start: m0, end: monthStart(joined, months + 1) });
    return tier(name, reward, [
      atLeast(`AFYC within month 0 + ${months}`, data.inforceAfyc(p.agent_code, w), afyc, "RM"),
      atLeast(`Cases (NOC) within month 0 + ${months}`, data.inforceCount(p.agent_code, w), noc, "cases"),
      firstMonthReq,
      atLeast("CYPR", positive(q?.cypr) ?? positive(q?.pr13), 90, "%", persistencyOf(q) === null ? "Not uploaded yet" : undefined),
      ...extra,
    ]);
  };
  return [
    level(3, 30_000, 3, "Level 1", "iPad voucher (RM1,800)", [vb101Req(q)]),
    level(6, 60_000, 6, "Level 2", "1 ticket to Yogyakarta", []),
  ];
}

// ------------------------------------------------------------------ All-Stars 2026 (memo 003)

const ALLSTARS_WINDOW = YEAR_2026;

/** Platinum / Gold / Silver / Bronze clubs: [AFYC, recruits, active ratio %] per category. */
const CLUBS: Record<string, Array<[string, number, number | null, number | null]>> = {
  GAD: [["Bronze", 500_000, 12, 30], ["Silver", 1_000_000, 18, 30], ["Gold", 2_000_000, 22, 30], ["Platinum", 3_000_000, 26, 30]],
  AD: [["Bronze", 170_000, 6, 30], ["Silver", 340_000, 10, 30], ["Gold", 680_000, 12, 30], ["Platinum", 1_000_000, 14, 30]],
  AGM: [["Bronze", 100_000, 4, null], ["Silver", 180_000, 6, null], ["Gold", 280_000, 8, null], ["Platinum", 350_000, 10, null]],
  AGENT: [["Bronze", 80_000, null, null], ["Silver", 150_000, null, null], ["Gold", 200_000, null, null], ["Platinum", 250_000, null, null]],
  ROOKIE: [["Bronze", 40_000, null, null], ["Silver", 80_000, null, null], ["Gold", 110_000, null, null], ["Platinum", 150_000, null, null]],
};

const allStars: ContestDef = {
  id: "allstars",
  title: "All-Stars 2026",
  subtitle: "Award & recognition clubs",
  period: ALLSTARS_WINDOW,
  periodLabel: "1 Jan - 31 Dec 2026",
  memo: "/memos/003-all-stars-2026.pdf",
  memoRef: "FTA/CC/202601-003",
  evaluate(data, p) {
    if (!isActive(p)) return ineligible("allstars", p, "Not an active agent");
    const code = p.agent_code;
    const cat = rankCategory(p.rank);
    const rookie = cat === "AGENT" && rookieYear(p, YEAR_2026) === 1;
    const key = rookie ? "ROOKIE" : cat;
    const group = cat === "GAD" || cat === "AGM";
    const members = cat === "AGENT" ? [p] : data.team(code, group ? "group" : "direct");
    const afyc = data.teamAfyc(members, ALLSTARS_WINDOW);
    const recruits = data.recruits(code, ALLSTARS_WINDOW).length;
    const perMonth = data.activeAgentsPerMonth(members, ALLSTARS_WINDOW);
    const activeMembers = members.filter(isActive).length;
    const ratio = perMonth.length && activeMembers
      ? (perMonth.reduce((s, n) => s + n, 0) / perMonth.length / activeMembers) * 100
      : null;
    const q = data.qualityOf(code);
    const quality = [
      persistencyReq(q, group ? 80 : 85),
      lapseReq(data, code, ALLSTARS_WINDOW),
      cpdReq(q, 30),
    ];
    const label = cat === "AGENT" ? "AFYC" : group ? "Group AFYC" : "Direct AFYC";
    const tiers = CLUBS[key].map(([name, target, r, active]) => {
      const reqs = [atLeast(label, afyc, target, "RM")];
      if (r !== null) reqs.push(atLeast("New recruits (appointed in 2026)", recruits, r, "people"));
      if (active !== null) {
        reqs.push(atLeast("Active agent ratio (estimate)", ratio === null ? null : Math.round(ratio * 10) / 10, active, "%",
          "Average share of the agency with an in-force case each month"));
      }
      return tier(`${name} Club`, `${name} Club recognition`, [...reqs, ...quality]);
    });
    const names: Record<string, string> = {
      GAD: "Group Agency Director (Group)", AD: "Agency Director (Direct)", AGM: "Agency Growth Manager (Group)",
      AGENT: "Agent", ROOKIE: "Rookie",
    };
    return result("allstars", p, names[key], tiers, headlineFor(tiers, (t) => t.requirements[0], label), [
      "Persistency minimum: Group 80%, Direct 85%. Prestige, MDRT and Quality Club categories are not tracked here.",
    ]);
  },
};

// ------------------------------------------------------------------ All-Stars Aspirant 2026 (memo 004)

const ASPIRANT_WINDOW = range(2026, 0, 1, 2026, 7, 1);
const ASPIRANT_ROOKIE_Y1 = range(2026, 0, 1, 2026, 7, 1);

function aspirantRookie(data: ContestData, p: ContestProfile): { tiers: Tier[]; category: string } | null {
  const year = rookieYear(p, ASPIRANT_ROOKIE_Y1);
  if (!year) return null;
  const code = p.agent_code;
  const q = data.qualityOf(code);
  const quality = [
    persistencyReq(q, 90),
    lapseReq(data, code, ASPIRANT_WINDOW),
    cpdReq(q, 18),
  ];
  if (year === 2) {
    return {
      category: "Rookie Year 2",
      tiers: [tier("Qualifier", "1 ticket to All-Stars Aspirant 2026", [
        atLeast("AFYC (Jan-Jul 2026)", data.inforceAfyc(code, ASPIRANT_WINDOW), 24_000, "RM"), ...quality])],
    };
  }
  // Year 1: at least RM3,000 AFYC in every month after month 0.
  const joined = joinDate(p)!;
  const after = { start: monthStart(joined, 1), end: ASPIRANT_WINDOW.end };
  const months = monthsIn(after, data.now);
  const amounts = months.map((m) => data.inforceAfyc(code, m));
  const lowest = amounts.length ? Math.min(...amounts) : null;
  const req: Requirement = {
    label: "AFYC every month after month 0",
    current: lowest,
    target: 3_000,
    unit: "RM",
    // Appointed in the window's last month: no month after month 0 exists, so it can't be met.
    met: lowest === null ? (data.ended(ASPIRANT_WINDOW) ? false : null) : lowest >= 3_000,
    note: amounts.length
      ? `Lowest month ${rm(lowest ?? 0)} over ${amounts.length} month(s)`
      : data.ended(ASPIRANT_WINDOW) ? "No month after month 0 fell inside the campaign" : "No full month after month 0 yet",
  };
  return { category: "Rookie Year 1", tiers: [tier("Qualifier", "1 ticket to All-Stars Aspirant 2026", [req, ...quality])] };
}

const aspirant: ContestDef = {
  id: "aspirant",
  title: "All-Stars Aspirant 2026",
  subtitle: "Rookies & new leaders",
  period: ASPIRANT_WINDOW,
  periodLabel: "1 Jan - 31 Jul 2026",
  memo: "/memos/004-all-stars-aspirant-2026.pdf",
  memoRef: "FTA/CC/202601-004",
  evaluate(data, p) {
    if (!isActive(p)) return ineligible("aspirant", p, "Not an active agent");
    const cat = rankCategory(p.rank);
    const notes = ["Counts business in force from 1 Jan to 31 Jul 2026."];
    if (cat === "AGENT") {
      const r = aspirantRookie(data, p);
      if (!r) return ineligible("aspirant", p, "For Rookie Year 1 / Year 2 agents (appointed 2025-2026)");
      return result("aspirant", p, r.category, r.tiers, headlineFor(r.tiers, (t) => t.requirements[0], "AFYC"), notes);
    }
    // Existing leaders: qualifiers from the rookie categories in the direct agency.
    const need = cat === "GAD" ? 6 : 2;
    const members = data.team(p.agent_code, cat === "GAD" ? "group" : "direct").filter((m) => m.agent_code !== p.agent_code);
    const evaluated = members.map((m) => (rankCategory(m.rank) === "AGENT" ? aspirantRookie(data, m) : null)).filter(Boolean);
    const q = evaluated.filter((r) => r!.tiers[0].qualified === true).length;
    const possible = evaluated.filter((r) => r!.tiers[0].qualified !== false).length;
    const req = atLeast("Qualifiers (rookie categories) in your agency", q, need, "people");
    if (req.met === false && possible >= need) req.met = null;
    const tiers = [tier("Existing leader", "1 ticket to All-Stars Aspirant 2026", [req])];
    return result("aspirant", p, `Existing ${cat === "GAD" ? "Group Agency Director" : cat === "AD" ? "Agency Director" : "Agency Growth Manager"}`,
      tiers, headlineFor(tiers, (t) => t.requirements[0], "Qualifiers"),
      [...notes, "Newly appointed / promoted leader categories need promotion dates, which the portal doesn't have."]);
  },
};

// ------------------------------------------------------------------ Consistent Club 2026 (memo 007, agents)

const CONSISTENT_WINDOW = range(2026, 0, 1, 2026, 6, 1);
const QUARTERS: Array<[string, Range[]]> = [
  ["Q1 (Jan-Mar)", [range(2026, 0, 1, 2026, 1, 1), range(2026, 1, 1, 2026, 2, 1), range(2026, 2, 1, 2026, 3, 1)]],
  ["Q2 (Apr-Jun)", [range(2026, 3, 1, 2026, 4, 1), range(2026, 4, 1, 2026, 5, 1), range(2026, 5, 1, 2026, 6, 1)]],
];
const CONSISTENT_LEVELS: Array<[number, number, number]> = [[1, 5, 100], [4, 15, 400], [6, 21, 600], [10, 35, 1000]];

const consistent: ContestDef = {
  id: "consistent",
  title: "Consistent Club 2026",
  subtitle: "Rookie Year 2 & agents - monthly / quarterly bonus",
  period: CONSISTENT_WINDOW,
  periodLabel: "1 Jan - 30 Jun 2026",
  memo: "/memos/007-consistent-club-agent-2026.pdf",
  memoRef: "FTA/CC/202601-007",
  evaluate(data, p) {
    if (!isActive(p)) return ineligible("consistent", p, "Not an active agent");
    if (rankCategory(p.rank) !== "AGENT") return ineligible("consistent", p, "Agent rank only");
    if (rookieYear(p, ROOKIE_Y1_H1) === 1) return ineligible("consistent", p, "Rookie Year 1 agents have their own Consistent Club");
    const code = p.agent_code;
    const q = data.qualityOf(code);
    const quality = [
      persistencyReq(q, 90),
      lapseReq(data, code, CONSISTENT_WINDOW),
      cpdReq(q, 15),
    ];
    const tiers: Tier[] = [];
    for (const [qName, months] of QUARTERS) {
      const counts = months.map((m) => data.inforceCount(code, m));
      const total = counts.reduce((s, n) => s + n, 0);
      for (const [monthly, quarterly, bonus] of CONSISTENT_LEVELS) {
        tiers.push(tier(`${qName}: ${monthly} case${monthly > 1 ? "s" : ""}/month`, `Extra RM${bonus.toLocaleString()}`, [
          atLeast(`Cases in the lowest month (${monthly} needed each month)`, Math.min(...counts), monthly, "cases",
            `Months: ${counts.join(" / ")}`),
          atLeast("Cases in the quarter", total, quarterly, "cases"),
          ...quality,
        ]));
      }
    }
    const done = tiers.filter((t) => t.qualified === true);
    const achieved = done.length ? done[done.length - 1] : null;
    const res = result("consistent", p, rookieYear(p, ROOKIE_Y1_H1) === 2 ? "Rookie Year 2" : "Agent", tiers,
      headlineFor(tiers.slice(0, CONSISTENT_LEVELS.length), (t) => t.requirements[1], "Q1 cases"),
      ["Not for agents in the NAIS programme (NAIS membership isn't tracked).",
        "Per-case payouts (RM50-RM200 by AFYC per case) are not calculated here."]);
    return { ...res, achieved };
  },
};

// ------------------------------------------------------------------ Consistent Club Rookie Y1 (memo FTA/RFG/202601-01)

const consistentRookie: ContestDef = {
  id: "consistent_rookie",
  title: "Consistent Club 2026 (Rookie Y1)",
  subtitle: "Bonus for new agents' first months",
  period: CONSISTENT_WINDOW,
  periodLabel: "1 Jan - 30 Jun 2026",
  memo: "/memos/007-consistent-club-rookie-y1-2026.pdf",
  memoRef: "FTA/RFG/202601-01",
  evaluate(data, p) {
    if (!isActive(p)) return ineligible("consistent_rookie", p, "Not an active agent");
    if (rookieYear(p, ROOKIE_Y1_H1) !== 1) return ineligible("consistent_rookie", p, "For agents appointed 1 Jan - 30 Jun 2026");
    const code = p.agent_code;
    const joined = joinDate(p)!;
    const clip = (r: Range): Range => ({ start: r.start, end: r.end > CONSISTENT_WINDOW.end ? CONSISTENT_WINDOW.end : r.end });
    const m01 = clip({ start: monthStart(joined), end: monthStart(joined, 2) });
    const m2 = clip({ start: monthStart(joined, 2), end: monthStart(joined, 3) });
    const m3 = clip({ start: monthStart(joined, 3), end: monthStart(joined, 4) });
    const all = clip({ start: monthStart(joined), end: monthStart(joined, 4) });
    const c = [m01, m2, m3].map((r) => (r.start < r.end ? data.inforceCount(code, r) : 0));
    const afyc = data.inforceAfyc(code, all);
    const total = data.inforceCount(code, all);
    const q = data.qualityOf(code);
    const quality = [
      atLeast("CYPR", positive(q?.cypr) ?? positive(q?.pr13), 90, "%", persistencyOf(q) === null ? "Not uploaded yet" : undefined),
      cpdReq(q, 15),
      vb101Req(q),
    ];
    const tier1Cases = atLeast("3 cases in each of: month 0+1, month 2, month 3", Math.min(...c), 3, "cases",
      `Cases: ${c.join(" / ")}`);
    const tiers = [
      ...[[24_000, "RM2,500"], [30_000, "RM3,000"], [36_000, "RM3,500"]].map(([a, reward]) =>
        tier(`Tier 1 - AFYC ${rm(a as number)}`, `${reward} + RM500 bonus`, [tier1Cases,
          atLeast("AFYC month 0 - month 3", afyc, a as number, "RM"), ...quality])),
      ...[[18_000, "RM1,500"], [24_000, "RM2,000"], [30_000, "RM2,500"]].map(([a, reward]) =>
        tier(`Tier 2 - AFYC ${rm(a as number)}`, reward as string, [
          atLeast("Cases month 0 - month 3", total, 6, "cases"),
          atLeast("AFYC month 0 - month 3", afyc, a as number, "RM"), ...quality])),
    ];
    // Best reward first among the qualified tiers.
    const order = [2, 1, 5, 0, 4, 3];
    const achieved = order.map((i) => tiers[i]).find((t) => t.qualified === true) ?? null;
    const res = result("consistent_rookie", p, "Rookie Year 1", tiers,
      { label: "AFYC month 0 - 3", current: afyc, target: 24_000, unit: "RM" },
      ["Month 0 is the month of appointment. Not for agents in the NAIS programme (not tracked)."]);
    return { ...res, achieved };
  },
};

// ------------------------------------------------------------------ Grow Big With Quality 2026 (memo 008 + 008(A))

const GROWBIG_WINDOW = range(2026, 0, 1, 2026, 6, 1);
// [growth %, AFYC floor, active agents each month, new recruits, reward]
const GROWBIG_DIRECT_Q: Array<[number, number, number, number, string]> = [
  [20, 400_000, 6, 10, "RM30,000"], [30, 700_000, 8, 20, "RM60,000"], [40, 1_000_000, 12, 35, "RM90,000"],
];
const GROWBIG_GROUP_Q: Array<[number, number, number, number, string]> = [
  [20, 700_000, 8, 20, "RM30,000"], [30, 1_500_000, 15, 40, "RM60,000"], [40, 2_000_000, 20, 70, "RM90,000"],
];

const growBig: ContestDef = {
  id: "growbig",
  title: "Grow Big With Quality 2026",
  subtitle: "Agency Directors & Group Agency Directors",
  period: GROWBIG_WINDOW,
  periodLabel: "1 Jan - 30 Jun 2026",
  memo: "/memos/008-grow-big-with-quality-2026.pdf",
  memoRef: "FTA/CC/202601-008 & 008(A)",
  evaluate(data, p) {
    if (!isActive(p)) return ineligible("growbig", p, "Not an active agent");
    const cat = rankCategory(p.rank);
    if (cat !== "AD" && cat !== "GAD") return ineligible("growbig", p, "Agency Directors and Group Agency Directors only");
    const code = p.agent_code;
    const q = data.qualityOf(code);
    const quality = [
      persistencyReq(q, cat === "GAD" ? 80 : 85),
      lapseReq(data, code, GROWBIG_WINDOW),
      cpdReq(q, 15),
    ];
    const tiers: Tier[] = [];
    const kinds: Array<["direct" | "group", typeof GROWBIG_DIRECT_Q]> = cat === "GAD"
      ? [["direct", GROWBIG_DIRECT_Q], ["group", GROWBIG_GROUP_Q]]
      : [["direct", GROWBIG_DIRECT_Q]];
    const direct = data.team(code, "direct");
    const directCodes = new Set(direct.map((m) => m.agent_code));
    for (const [kind, spec] of kinds) {
      // Memo 008 Nota 3: Direct achievement is deducted from the Group calculation.
      const members = kind === "direct" ? direct : data.team(code, "group").filter((m) => !directCodes.has(m.agent_code));
      for (const [qName, months] of QUARTERS) {
        const quarter = { start: months[0].start, end: months[2].end };
        const afyc = data.teamAfyc(members, quarter);
        const started = months.filter((m) => m.start <= data.now);
        const active = started.map((m) => members.filter((x) => data.inforceCount(x.agent_code, m) > 0).length);
        const lowestActive = active.length ? Math.min(...active) : null;
        const recruits = data.recruits(code, quarter).length;
        for (const [growth, floor, a, r, reward] of spec) {
          const activeReq = atLeast("Active agents every month (lowest month)", lowestActive, a, "people");
          // Months still to come could change the outcome.
          if (activeReq.met === true && started.length < months.length) activeReq.met = null;
          // The target is the HIGHER of growth on last year or the floor. Last year's AFYC
          // isn't in the portal, so reaching the floor alone can't confirm qualification.
          const afycReq = atLeast(`${kind === "group" ? "Group" : "Direct"} AFYC: ${growth}% growth or ${rm(floor)}, whichever is higher`,
            afyc, floor, "RM", "Growth on 2025 can't be checked (no 2025 data)");
          if (afycReq.met === true) afycReq.met = null;
          tiers.push(tier(`${kind === "group" ? "Group" : "Direct"} ${qName} - ${reward}`, reward, [
            afycReq,
            activeReq,
            atLeast("New recruits in the quarter", recruits, r, "people"),
            ...quality,
          ]));
        }
      }
    }
    return result("growbig", p, cat === "GAD" ? "Group Agency Director" : "Agency Director", tiers,
      headlineFor(tiers.slice(0, 3), (t) => t.requirements[0], "Direct AFYC (Q1)"),
      ["Leaders in the NALIS programme are excluded (memo 008(A)); NALIS membership isn't tracked.",
        "Monthly-category tiers are not shown; quarterly tiers only."]);
  },
};

export const CONTESTS: ContestDef[] = [enac, experience, risingStar, allStars, aspirant, consistent, consistentRookie, growBig];

export const contestById = (id: ContestId) => CONTESTS.find((c) => c.id === id)!;

/** Summary for admins: how many agents qualified / might qualify once data is uploaded. */
export function summarize(def: ContestDef, data: ContestData): { eligible: number; qualified: number; possible: number; results: ContestResult[] } {
  const results = data.profiles.filter(isActive).map((p) => def.evaluate(data, p)).filter((r) => r.eligible);
  const qualified = results.filter((r) => r.achieved).length;
  const possible = results.filter((r) => !r.achieved && r.tiers.some((t) => t.qualified === null)).length;
  return { eligible: results.length, qualified, possible, results };
}

/** Parse an uploaded quality row (accepts the eNAC sheet headers and simple ones). */
export function parseQualityRow(row: Record<string, unknown>): { code: string; data: QualityData } | null {
  const get = (...keys: string[]) => {
    for (const k of Object.keys(row)) {
      const norm = k.trim().toUpperCase().replace(/[\s_-]+/g, " ");
      if (keys.includes(norm)) return row[k];
    }
    return undefined;
  };
  const code = String(get("AGENT CODE", "AGENTCODE", "CODE") ?? "").trim().toUpperCase();
  if (!code) return null;
  const num = (v: unknown) => {
    if (v === undefined || v === null || String(v).trim() === "") return null;
    const n = Number(String(v).replace(/[%,\s]/g, ""));
    if (!Number.isFinite(n)) return null;
    return n > 0 && n <= 1 ? n * 100 : n; // 0.92 -> 92%
  };
  const hours = (v: unknown) => {
    if (v === undefined || v === null || String(v).trim() === "") return null;
    const n = Number(String(v).replace(/[,\s]/g, ""));
    return Number.isFinite(n) ? n : null;
  };
  const yes = (v: unknown) => {
    if (v === undefined || v === null || String(v).trim() === "") return null;
    const s = String(v).trim().toUpperCase();
    if (["Y", "YES", "TRUE", "1", "DONE", "ATTENDED", "HADIR", "YA"].includes(s)) return true;
    if (["N", "NO", "FALSE", "0", "TIDAK"].includes(s)) return false;
    return null;
  };
  return {
    code,
    data: {
      pr13: num(get("PR13", "PR 13")),
      cypr: num(get("CYPR")),
      cpd_hours: hours(get("CPD", "CPD HOURS", "CPD HOUR")),
      vb101: yes(get("VB101", "VB 101")),
    },
  };
}
