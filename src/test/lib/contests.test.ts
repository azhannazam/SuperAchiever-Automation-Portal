import { describe, expect, it } from "vitest";
import {
  allMet, atLeast, CONTESTS, ContestData, contestById, monthsIn, parseQualityRow, persistencyOf, summarize,
  type ContestProfile, type QualityData,
} from "@/lib/contests";
import type { CaseLike } from "@/lib/caseRules";
import { mytMidnight } from "@/lib/myTime";

// Synthetic people and cases only (no real names / codes).
const NOW = mytMidnight(2026, 11, 20); // 20 Dec 2026 MYT: all Jan-Jul campaigns have ended

const person = (code: string, extra: Partial<ContestProfile> = {}): ContestProfile => ({
  agent_code: code, full_name: `Person ${code}`, rank: "AGENT", status: "active", join_date: "2020-01-01", ...extra,
});

/** An in-force case enforced on the given MYT calendar day (stored as UTC midnight like the backend). */
const inforce = (agent: string, y: number, m: number, d: number, premium = 1000, extra: Partial<CaseLike> = {}): CaseLike => {
  const iso = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}T00:00:00+00:00`;
  return { agent_id: agent, status: "Inforce", premium, submission_date_timestamp: iso, enforce_date: iso, ...extra };
};

const manyCases = (agent: string, n: number, y: number, m: number, premium = 1000) =>
  Array.from({ length: n }, (_, i) => inforce(agent, y, m, 1 + (i % 27), premium));

const fullQuality: QualityData = { pr13: 95, cypr: 95, cpd_hours: 40, vb101: true };

describe("requirements", () => {
  it("unknown data never counts as met", () => {
    expect(allMet([atLeast("a", 5, 3, "cases"), atLeast("b", null, 1, "%")])).toBeNull();
    expect(allMet([atLeast("a", 1, 3, "cases"), atLeast("b", null, 1, "%")])).toBe(false);
    expect(allMet([atLeast("a", 3, 3, "cases")])).toBe(true);
  });

  it("PR13 replaces CYPR; 0 / blank means not available", () => {
    expect(persistencyOf({ pr13: 88, cypr: 95 })).toBe(88);
    expect(persistencyOf({ pr13: 0, cypr: 91 })).toBe(91);
    expect(persistencyOf({ pr13: null, cypr: 0 })).toBeNull();
    expect(persistencyOf(undefined)).toBeNull();
  });

  it("months are MYT calendar months and stop at 'now'", () => {
    const months = monthsIn({ start: mytMidnight(2026, 0, 1), end: mytMidnight(2026, 6, 1) }, mytMidnight(2026, 2, 15));
    expect(months).toHaveLength(3);
  });
});

describe("eNAC 2026", () => {
  const enac = contestById("enac");

  it("rookie washout 8 cases + quality data qualifies Ordinary; without uploads it is only 'possible'", () => {
    const p = person("R1", { join_date: "2025-06-10" }); // rookie year 2
    const cases = manyCases("R1", 8, 2026, 4);
    const withQ = enac.evaluate(new ContestData(cases, [p], new Map([["R1", fullQuality]]), NOW), p);
    expect(withQ.category).toBe("Rookie");
    expect(withQ.achieved?.name).toBe("Ordinary ticket");

    const noQ = enac.evaluate(new ContestData(cases, [p], new Map(), NOW), p);
    expect(noQ.achieved).toBeNull();
    expect(noQ.tiers[0].qualified).toBeNull(); // persistency + CPD unknown -> never qualified
  });

  it("period edges: 1 Jan and 30 Jun count (MYT), 31 Dec 2025 and 1 Jul do not", () => {
    const p = person("E1");
    const cases = [
      inforce("E1", 2026, 0, 1), inforce("E1", 2026, 5, 30),
      inforce("E1", 2025, 11, 31), inforce("E1", 2026, 6, 1),
    ];
    const r = enac.evaluate(new ContestData(cases, [p], new Map(), NOW), p);
    expect(r.tiers[0].requirements[0].current).toBe(2);
  });

  it("counts by credited agent (after transfers), not the original agent", () => {
    const a = person("A1"); const b = person("B1");
    const cases = manyCases("A1", 30, 2026, 2).map((c) => ({ ...c, credited_agent_id: "B1" }));
    const data = new ContestData(cases, [a, b], new Map([["B1", fullQuality]]), NOW);
    expect(enac.evaluate(data, a).tiers[0].requirements[0].current).toBe(0);
    expect(enac.evaluate(data, b).tiers[0].requirements[0].current).toBe(30);
  });

  it("only in-force cases count (pending, postponed and declined don't)", () => {
    const p = person("S1");
    const cases = [
      inforce("S1", 2026, 1, 1),
      inforce("S1", 2026, 1, 2, 1000, { status: "Pending Underwriting" }),
      inforce("S1", 2026, 1, 3, 1000, { status: "Postponed" }),
      inforce("S1", 2026, 1, 4, 1000, { status: "Declined" }),
    ];
    const r = enac.evaluate(new ContestData(cases, [p], new Map(), NOW), p);
    expect(r.tiers[0].requirements[0].current).toBe(1);
  });

  it("low persistency fails even with enough cases", () => {
    const p = person("L1");
    const data = new ContestData(manyCases("L1", 30, 2026, 2), [p], new Map([["L1", { ...fullQuality, pr13: 70 }]]), NOW);
    expect(enac.evaluate(data, p).tiers[0].qualified).toBe(false);
  });

  it("rank abbreviations: 'AD' gets the Agency Director leader tiers", () => {
    const ad = person("AD1", { rank: "AD" });
    const r = enac.evaluate(new ContestData([], [ad], new Map(), NOW), ad);
    expect(r.category).toBe("Agency Director");
    expect(r.tiers.some((t) => t.name.startsWith("Direct"))).toBe(true);
  });
});

describe("other contests", () => {
  it("AIT Experience uses the pre-requisite target when Jan & Feb are met", () => {
    const p = person("X1");
    const months = [0, 1, 2, 3, 4, 5].flatMap((m) => manyCases("X1", 2, 2026, m, 9000)); // 18k/month, 108k total
    const data = new ContestData(months, [p], new Map([["X1", fullQuality]]), NOW);
    const r = contestById("experience").evaluate(data, p);
    expect(r.tiers[0].requirements[0].target).toBe(100_000);
    expect(r.achieved?.name).toBe("1 ticket");
  });

  it("Rising Star: only for new agents; level windows run from the appointment month", () => {
    const old = person("O1");
    expect(contestById("risingstar").evaluate(new ContestData([], [old], new Map(), NOW), old).eligible).toBe(false);
    const p = person("N1", { join_date: "2026-03-10" });
    const cases = [...manyCases("N1", 2, 2026, 2, 10_000), ...manyCases("N1", 2, 2026, 5, 10_000), ...manyCases("N1", 5, 2026, 9, 10_000)];
    const r = contestById("risingstar").evaluate(new ContestData(cases, [p], new Map([["N1", fullQuality]]), NOW), p);
    expect(r.tiers[0].requirements[0].current).toBe(40_000); // Mar-Jun (0+3), Oct excluded
    expect(r.tiers[0].qualified).toBe(true);
    expect(r.tiers[1].requirements[0].current).toBe(40_000); // Mar-Sep (0+6)
  });

  it("Consistent Club excludes Rookie Year 1 and leaders", () => {
    const y1 = person("Y1", { join_date: "2026-02-01" });
    const agm = person("M1", { rank: "AGENCY GROWTH MANAGER" });
    const data = new ContestData([], [y1, agm], new Map(), NOW);
    expect(contestById("consistent").evaluate(data, y1).eligible).toBe(false);
    expect(contestById("consistent").evaluate(data, agm).eligible).toBe(false);
    expect(contestById("consistent_rookie").evaluate(data, y1).eligible).toBe(true);
  });

  it("Grow Big never confirms qualification without last year's AFYC", () => {
    const ad = person("D1", { rank: "AGENCY DIRECTOR" });
    const team = Array.from({ length: 12 }, (_, i) => person(`T${i}`, { leader_name: "Person D1" }));
    const cases = team.flatMap((t) => [0, 1, 2].flatMap((m) => manyCases(t.agent_code, 2, 2026, m, 20_000)));
    const data = new ContestData(cases, [ad, ...team], new Map([["D1", fullQuality]]), NOW);
    const r = contestById("growbig").evaluate(data, ad);
    expect(r.achieved).toBeNull();
    expect(r.tiers[0].requirements[0].current).toBe(12 * 6 * 20_000);
    expect(r.tiers[0].requirements[0].met).toBeNull();
  });

  it("direct agency stops at other ADs; group includes them", () => {
    const gad = person("G1", { rank: "GAD" });
    const ad = person("AD2", { rank: "AGENCY DIRECTOR", leader_name: "Person G1" });
    const agent = person("A2", { leader_name: "Person AD2" });
    const data = new ContestData([], [gad, ad, agent], new Map(), NOW);
    expect(data.team("G1", "direct").map((p) => p.agent_code)).toEqual(["G1"]);
    expect(data.team("G1", "group").map((p) => p.agent_code).sort()).toEqual(["A2", "AD2", "G1"]);
  });

  it("leader cycles don't loop forever", () => {
    const a = person("C1", { rank: "AD", leader_name: "Person C2" });
    const b = person("C2", { leader_name: "Person C1" });
    const data = new ContestData([], [a, b], new Map(), NOW);
    expect(data.team("C1", "group")).toHaveLength(2);
  });

  it("every contest evaluates every kind of person without throwing", () => {
    const people = [
      person("P1"), person("P2", { rank: "AGM" }), person("P3", { rank: "AD" }), person("P4", { rank: "GAD" }),
      person("P5", { join_date: "2026-01-01" }), person("P6", { status: "terminated" }), person("P7", { join_date: null }),
    ];
    const data = new ContestData(manyCases("P1", 3, 2026, 0), people, new Map(), NOW);
    for (const def of CONTESTS) {
      for (const p of people) expect(() => def.evaluate(data, p)).not.toThrow();
      const s = summarize(def, data);
      expect(s.qualified).toBe(0); // nobody has persistency/CPD uploaded
    }
  });

  it("terminated agents are not eligible", () => {
    const p = person("Z1", { status: "terminated" });
    expect(contestById("enac").evaluate(new ContestData([], [p], new Map(), NOW), p).eligible).toBe(false);
  });
});

describe("quality upload parsing", () => {
  it("accepts eNAC sheet headers and percentages as fractions", () => {
    expect(parseQualityRow({ AGENT_CODE: " ab12 ", PR13: "0.92", CYPR: "", CPD: 16, VB101: "Yes" })).toEqual({
      code: "AB12", data: { pr13: 92, cypr: null, cpd_hours: 16, vb101: true },
    });
    expect(parseQualityRow({ NAME: "no code" })).toBeNull();
  });
});

describe("Phase 4 QA follow-ups", () => {
  it("Grow Big Group excludes the Direct agency (memo 008 Nota 3)", () => {
    const gad = person("G1", { rank: "GROUP AGENCY DIRECTOR" });
    const dAgent = person("D1", { leader_name: "Person G1" });
    const ad = person("A1", { rank: "AGENCY DIRECTOR", leader_name: "Person G1" });
    const gAgent = person("X1", { leader_name: "Person A1" });
    const cases = [inforce("D1", 2026, 0, 10, 200_000), inforce("X1", 2026, 0, 10, 50_000)];
    const r = contestById("growbig").evaluate(new ContestData(cases, [gad, dAgent, ad, gAgent], new Map(), NOW), gad);
    const directQ1 = r.tiers.find((t) => t.name.startsWith("Direct Q1"))!;
    const groupQ1 = r.tiers.find((t) => t.name.startsWith("Group Q1"))!;
    expect(directQ1.requirements[0].current).toBe(200_000);
    expect(groupQ1.requirements[0].current).toBe(50_000); // not 250k
  });

  it("lapse ratio says when the data has no lapsed policies", () => {
    const p = person("L1");
    const noLapse = new ContestData([inforce("L1", 2026, 1, 1)], [p], new Map(), NOW);
    const r = contestById("enac").evaluate(noLapse, p);
    const lapse = r.tiers[0].requirements.find((q) => q.label === "Lapse ratio")!;
    expect(lapse.note).toMatch(/assumed/);
    const withLapse = new ContestData([inforce("L1", 2026, 1, 1), inforce("L1", 2026, 1, 2, 1000, { status: "Lapsed" })], [p], new Map(), NOW);
    expect(withLapse.hasLapseData).toBe(true);
  });

  it("All-Stars Aspirant Year 1 appointed in the last month is not left 'possible' after the campaign", () => {
    const p = person("J1", { join_date: "2026-07-05" });
    const r = contestById("aspirant").evaluate(new ContestData([], [p], new Map([["J1", fullQuality]]), NOW), p);
    if (r.tiers.length) {
      const req = r.tiers[0].requirements.find((q) => q.label === "AFYC every month after month 0");
      if (req) expect(req.met).toBe(false);
    }
  });
});
