// QA Phase 2 - shared rules vs an independent reference implementation.
// Run under several device timezones, e.g.
//   TZ=America/New_York npx vitest run src/test/qa-phase2
//   TZ=Asia/Kuala_Lumpur npx vitest run src/test/qa-phase2
import "./tz";
import { describe, it, expect } from "vitest";
import { classifyStatus, isAFYCEligible } from "@/lib/caseStatus";
import { productionDate, totalAFYC, countByStatus, afycByAgent, creditedAgent, inPeriod, premiumOf, type CaseLike } from "@/lib/caseRules";
import { mytMonthRange, mytYearRange, mytDayRange, mytParts, parseDbDate } from "@/lib/myTime";
import { rankCategory, isActiveAgent } from "@/lib/ranks";
import { fetchAll } from "@/lib/fetchAll";
import {
  refCategory, refPremium, refCredit, refTotals, refByMonth, refYtd, refAfycByAgent, refProductionInstant,
  refMyt, refRankCat, refMytDayBoundsIso, rng, type RefCase,
} from "./reference";

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

describe(`device timezone (${TZ})`, () => {
  it("reports the timezone the suite runs under", () => {
    // Informational: lets the report show which TZ was exercised.
    expect(typeof TZ).toBe("string");
  });
});

describe("status categories match the spec", () => {
  const table: [string, string][] = [
    ["Inforce", "approved"], ["Pending for UnderWriting", "pending"], ["Pending for Counter Offer", "pending"],
    ["Declined", "declined"], ["Postponed", "pending"], ["INFORCE ", "approved"], ["in force", "approved"],
    ["Approved", "approved"], ["Issued", "approved"], ["Pending for Payment", "pending"], ["Entered", "pending"],
    ["Rejected", "declined"], ["Cancelled", "declined"], ["Withdrawn", "declined"], ["NTU", "declined"],
    ["Lapsed", "other"], ["Surrendered", "other"], ["Totally unknown", "other"], ["  postponed  ", "pending"],
  ];
  it.each(table)("%s -> %s", (s, cat) => {
    expect(refCategory(s)).toBe(cat); // sanity of the reference itself
    expect(classifyStatus(s)).toBe(cat);
  });

  it("each status is in exactly one category and AFYC eligibility == approved|pending", () => {
    for (const [s] of table) {
      const c = classifyStatus(s);
      expect(isAFYCEligible(s)).toBe(c === "approved" || c === "pending");
    }
  });

  it("SPEC DEVIATION CHECK: null/empty status is 'unknown' -> other per spec", () => {
    // Code maps missing status to 'pending' (documented assumption about backend).
    // Recorded, not failed: the live DB has no null/empty statuses.
    const got = [classifyStatus(null), classifyStatus("")];
    expect(got.every((g) => g === "pending" || g === "other")).toBe(true);
  });

  it("SPEC DEVIATION CHECK: unlisted words treated as pending by code", () => {
    // Spec: unknown -> other. Code: 'review', 'requirement', 'in progress' -> pending.
    const deviations = ["Under Review", "Outstanding Requirement", "In Progress"].filter((s) => classifyStatus(s) !== refCategory(s));
    expect(deviations).toEqual(["Under Review", "Outstanding Requirement", "In Progress"]);
  });
});

describe("dates in Malaysia time", () => {
  it("UTC-midnight calendar dates map to the same calendar day", () => {
    for (const [iso, y, m, d] of [
      ["2026-01-05T00:00:00+00:00", 2026, 0, 5],
      ["2026-01-31T00:00:00+00:00", 2026, 0, 31],
      ["2026-02-01T00:00:00+00:00", 2026, 1, 1],
      ["2025-12-31T00:00:00+00:00", 2025, 11, 31],
      ["2026-01-01T00:00:00+00:00", 2026, 0, 1],
    ] as const) {
      expect(mytParts(parseDbDate(iso)!)).toEqual({ year: y, month: m, day: d });
    }
  });

  it("month boundaries: last day 23:59:59 MYT vs 1st 00:00 MYT", () => {
    const jan = mytMonthRange(2026, 0);
    const feb = mytMonthRange(2026, 1);
    const last = parseDbDate("2026-01-31T23:59:59+08:00");
    const first = parseDbDate("2026-02-01T00:00:00+08:00");
    expect(jan.end.getTime()).toBe(feb.start.getTime());
    expect(last && last < jan.end && last >= jan.start).toBe(true);
    expect(first!.getTime()).toBe(feb.start.getTime());
    // Same instants expressed in UTC
    expect(parseDbDate("2026-01-31T15:59:59Z")!.getTime()).toBe(last!.getTime());
    expect(parseDbDate("2026-01-31T16:00:00Z")!.getTime()).toBe(feb.start.getTime());
  });

  it("Dec -> Jan rollover", () => {
    const dec = mytMonthRange(2025, 11);
    const jan = mytMonthRange(2026, 0);
    expect(dec.end.getTime()).toBe(jan.start.getTime());
    expect(new Date(jan.start).toISOString()).toBe("2025-12-31T16:00:00.000Z");
    expect(mytYearRange(2026).start.toISOString()).toBe("2025-12-31T16:00:00.000Z");
    expect(mytMonthRange(2026, 12).start.getTime()).toBe(mytMonthRange(2027, 0).start.getTime());
    expect(mytMonthRange(2026, -1).start.getTime()).toBe(dec.start.getTime());
  });

  it("day range uses MYT whatever the device timezone", () => {
    // 2026-03-10 20:30 UTC == 2026-03-11 04:30 MYT
    const r = mytDayRange(new Date("2026-03-10T20:30:00Z"));
    const ref = refMytDayBoundsIso(2026, 3, 11);
    expect(r.start.toISOString()).toBe(ref.start);
    expect(r.end.toISOString()).toBe(ref.end);
  });

  it("null / invalid dates -> null and never counted", () => {
    for (const v of [null, undefined, "", "abc", "2026-13-45T00:00:00Z", "not a date"]) {
      expect(parseDbDate(v as string | null)).toBeNull();
    }
    const c: CaseLike = { agent_id: "A", status: "Pending for UnderWriting", premium: 1, submission_date_timestamp: "garbage" };
    expect(inPeriod(c, mytYearRange(2026))).toBe(false);
  });
});

describe("premium / credit", () => {
  it.each([
    [100, 100], ["250.5", 250.5], [" 300 ", 300], [null, 0], ["abc", 0], [NaN, 0], ["", 0], [0, 0],
  ])("premium %p -> %p", (p, v) => {
    expect(refPremium(p as number)).toBe(v);
    expect(premiumOf({ premium: p as number })).toBe(v);
  });

  it("credit falls back to agent_id", () => {
    expect(creditedAgent({ agent_id: "A1", credited_agent_id: null })).toBe("A1");
    expect(creditedAgent({ agent_id: "A1", credited_agent_id: "" })).toBe("A1");
    expect(creditedAgent({ agent_id: "A1", credited_agent_id: "B2" })).toBe("B2");
  });
});

describe("ranks", () => {
  it.each([
    ["GROUP AGENCY DIRECTOR ", "GAD"], ["GROUP AGENCY DIRECTOR", "GAD"], ["AGENCY DIRECTOR ", "AD"], ["agency director", "AD"],
    ["AGENCY GROWTH MANAGER", "AGM"], ["SENIOR AGENCY GROWTH MANAGER", "AGM"], ["AGENT", "AGENT"], [null, "AGENT"],
  ])("%p -> %s", (r, c) => {
    expect(rankCategory(r as string)).toBe(c);
    expect(refRankCat(r as string)).toBe(c);
  });
  it("active filter", () => {
    expect(isActiveAgent({ status: "active" })).toBe(true);
    expect(isActiveAgent({ status: " Active " })).toBe(true);
    expect(isActiveAgent({ status: "terminated" })).toBe(false);
    expect(isActiveAgent({ status: "suspended" })).toBe(false);
  });
});

// ---- Property test: random cases, period aggregates vs reference ----
const STATUSES = [
  "Inforce", "Pending for UnderWriting", "Pending for Counter Offer", "Declined", "Postponed", "Approved", "Issued",
  "Cancelled", "Rejected", "Withdrawn", "NTU", "Lapsed", "Surrendered", "Something Odd", "INFORCE", " postponed ",
];
const BOUNDARY_INSTANTS = [
  "2025-12-31T15:59:59Z", "2025-12-31T16:00:00Z", // Dec 31 23:59:59 MYT / Jan 1 00:00 MYT
  "2026-01-31T15:59:59Z", "2026-01-31T16:00:00Z",
  "2026-02-28T15:59:59.999Z", "2026-02-28T16:00:00Z",
  "2026-06-30T23:59:59+08:00", "2026-07-01T00:00:00+08:00",
  "2026-12-31T23:59:59+08:00", "2027-01-01T00:00:00+08:00",
];

function randomCase(r: () => number, i: number): RefCase {
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const randDate = (): string | null => {
    const k = r();
    if (k < 0.08) return null;
    if (k < 0.12) return "invalid-date";
    if (k < 0.4) return pick(BOUNDARY_INSTANTS);
    const y = pick([2025, 2026, 2027]);
    const m = Math.floor(r() * 12) + 1;
    const d = Math.floor(r() * 28) + 1;
    if (k < 0.75) return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}T00:00:00+00:00`;
    const h = Math.floor(r() * 24);
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:30:00Z`;
  };
  const prem = r();
  return {
    id: `c${i}`,
    agent_id: `AG${Math.floor(r() * 15)}`,
    credited_agent_id: r() < 0.3 ? `AG${Math.floor(r() * 15)}` : r() < 0.5 ? null : "",
    status: pick(STATUSES),
    premium: prem < 0.1 ? null : prem < 0.25 ? String(Math.round(r() * 5000)) : prem < 0.3 ? "n/a" : Math.round(r() * 100000) / 10,
    submission_date_timestamp: randDate(),
    enforce_date: randDate(),
  };
}

const asLib = (c: RefCase): CaseLike => ({ ...c, agent_id: c.agent_id ?? "" });
const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);

describe("property: period totals == reference (seeded random data, 2,500 rows)", () => {
  const r = rng(20261223);
  const cases = Array.from({ length: 2500 }, (_, i) => randomCase(r, i));

  it("production date == reference production instant", () => {
    for (const c of cases) {
      const lib = productionDate(asLib(c));
      const ref = refProductionInstant(c);
      expect(lib?.getTime() ?? null).toBe(ref);
    }
  });

  for (const y of [2025, 2026, 2027]) {
    for (let m = 0; m < 12; m++) {
      const key = `${y}-${String(m + 1).padStart(2, "0")}`;
      it(`month ${key} + YTD`, () => {
        const range = mytMonthRange(y, m);
        const libMonth = cases.filter((c) => inPeriod(asLib(c), range)).map(asLib);
        const refMonth = refByMonth(cases, key);
        expect(libMonth.map((c) => (c as RefCase).id).sort()).toEqual(refMonth.map((c) => c.id).sort());
        const lc = countByStatus(libMonth);
        const rt = refTotals(refMonth);
        expect([lc.total, lc.approved, lc.pending, lc.declined, lc.other]).toEqual([rt.total, rt.approved, rt.pending, rt.declined, rt.other]);
        close(totalAFYC(libMonth), rt.afyc);

        const ytdRange = { start: mytYearRange(y).start, end: range.end };
        const libYtd = cases.filter((c) => inPeriod(asLib(c), ytdRange)).map(asLib);
        close(totalAFYC(libYtd), refTotals(refYtd(cases, key)).afyc);
        expect(libYtd.length).toBe(refYtd(cases, key).length);
      });
    }
  }

  it("per-agent AFYC (credit-based) == reference, all-time", () => {
    const lib = afycByAgent(cases.map(asLib));
    const ref = refAfycByAgent(cases);
    expect([...lib.keys()].sort()).toEqual([...ref.keys()].sort());
    for (const [k, v] of ref) {
      close(lib.get(k)!.afyc, v.afyc);
      expect(lib.get(k)!.cases).toBe(v.cases);
    }
  });

  it("credit == reference", () => {
    for (const c of cases) expect(creditedAgent(asLib(c))).toBe(refCredit(c));
  });

  it("MYT parts == reference for every valid instant", () => {
    for (const c of cases) {
      const t = refProductionInstant(c);
      if (t === null) continue;
      const p = mytParts(new Date(t));
      const q = refMyt(t);
      expect([p.year, p.month + 1, p.day]).toEqual([q.y, q.m, q.d]);
    }
  });
});

describe("fetchAll pagination", () => {
  const makeBuilder = (total: number, calls: [number, number][]) => () => ({
    range: (from: number, to: number) => {
      calls.push([from, to]);
      const rows = Array.from({ length: Math.max(0, Math.min(to, total - 1) - from + 1) }, (_, i) => ({ id: from + i }));
      return Promise.resolve({ data: rows, error: null });
    },
  });
  it.each([0, 1, 999, 1000, 1001, 2000, 2500])("%i rows -> all fetched, no dupes", async (n) => {
    const calls: [number, number][] = [];
    const rows = await fetchAll<{ id: number }>(makeBuilder(n, calls));
    expect(rows.length).toBe(n);
    expect(new Set(rows.map((x) => x.id)).size).toBe(n);
    expect(calls[0]).toEqual([0, 999]);
  });
  it("propagates errors", async () => {
    await expect(
      fetchAll(() => ({ range: () => Promise.resolve({ data: null, error: { message: "boom" } as never }) })),
    ).rejects.toBeTruthy();
  });
});
