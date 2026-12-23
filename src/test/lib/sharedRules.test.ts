import { describe, it, expect, vi } from "vitest";
import { classifyStatus, isAFYCEligible, statusLabel, isPostponed } from "@/lib/caseStatus";
import { parseDbDate, mytDayRange, mytMonthRange, inRange, mytParts, formatMytDate } from "@/lib/myTime";
import { creditedAgent, productionDate, totalAFYC, countByStatus, afycByAgent, agentCasesOrFilter, belongsTo } from "@/lib/caseRules";
import { rankCategory, normalizeName, isActiveAgent } from "@/lib/ranks";
import { fetchAll } from "@/lib/fetchAll";

describe("classifyStatus", () => {
  it.each([
    // real values from the live DB
    ["Inforce", "approved"],
    ["Pending for UnderWriting", "pending"],
    ["Pending for Counter Offer", "pending"],
    ["Declined", "declined"],
    ["Postponed", "pending"],
    // other known variants
    ["INFORCE", "approved"],
    ["In Force", "approved"],
    ["Approved", "approved"],
    ["Issued", "approved"],
    ["Pending for Payment", "pending"],
    ["entered", "pending"],
    ["Rejected by UW", "declined"],
    ["Cancelled", "declined"],
    ["Withdrawn", "declined"],
    ["NTU", "declined"],
    ["Not Taken Up", "declined"],
    ["Lapsed", "other"],
    ["Surrendered", "other"],
    ["Not Inforce", "other"],
    ["something unknown", "other"],
    ["", "pending"],
    [null, "pending"],
  ])("%s -> %s", (status, expected) => {
    expect(classifyStatus(status as string | null)).toBe(expected);
  });

  it("puts 'Pending Cancellation' in exactly one bucket (declined)", () => {
    expect(classifyStatus("Pending Cancellation")).toBe("declined");
  });

  it("AFYC eligibility = approved + pending (incl. postponed) only", () => {
    expect(isAFYCEligible("Inforce")).toBe(true);
    expect(isAFYCEligible("Postponed")).toBe(true);
    expect(isAFYCEligible("Declined")).toBe(false);
    expect(isAFYCEligible("Lapsed")).toBe(false);
  });

  it("labels", () => {
    expect(statusLabel("Postponed")).toBe("Postponed");
    expect(statusLabel("Pending for UnderWriting")).toBe("Pending Underwriting");
    expect(statusLabel("Inforce")).toBe("Inforce");
    expect(statusLabel("Rejected")).toBe("Rejected");
    expect(statusLabel("lapsed")).toBe("Lapsed");
    expect(isPostponed(" postponed ")).toBe(true);
  });
});

describe("Malaysia time", () => {
  it("DB calendar dates stored at UTC midnight stay on the same MYT day", () => {
    const d = parseDbDate("2026-01-05T00:00:00+00:00")!;
    expect(mytParts(d)).toEqual({ year: 2026, month: 0, day: 5 });
    expect(formatMytDate(d)).toBe("05 Jan 2026");
  });

  it("date-only values are MYT calendar dates", () => {
    expect(mytParts(parseDbDate("2026-03-01")!)).toEqual({ year: 2026, month: 2, day: 1 });
  });

  it("invalid / empty / epoch values are null", () => {
    expect(parseDbDate(null)).toBeNull();
    expect(parseDbDate("")).toBeNull();
    expect(parseDbDate("not a date")).toBeNull();
    expect(parseDbDate("1970-01-01T00:00:00+00:00")).toBeNull();
  });

  it("'today' is the MYT day even late at night UTC", () => {
    // 2026-03-15 17:30 UTC = 2026-03-16 01:30 MYT
    const r = mytDayRange(new Date("2026-03-15T17:30:00Z"));
    expect(r.start.toISOString()).toBe("2026-03-15T16:00:00.000Z");
    expect(r.end.toISOString()).toBe("2026-03-16T16:00:00.000Z");
  });

  it("month ranges are end-exclusive and include the whole last day", () => {
    const june = mytMonthRange(2026, 5);
    expect(inRange(parseDbDate("2026-06-30T00:00:00+00:00"), june)).toBe(true);
    expect(inRange(parseDbDate("2026-06-30T15:59:59+00:00"), june)).toBe(true); // 23:59:59 MYT
    expect(inRange(parseDbDate("2026-07-01T00:00:00+00:00"), june)).toBe(false);
    expect(inRange(parseDbDate("2026-05-31T16:00:00+00:00"), june)).toBe(true); // 00:00 MYT 1 Jun
  });

  it("December rolls over to next year", () => {
    const dec = mytMonthRange(2026, 11);
    expect(dec.end.toISOString()).toBe("2026-12-31T16:00:00.000Z");
  });
});

describe("case rules", () => {
  const base = { agent_id: "A1", credited_agent_id: null, premium: 1000, submission_date_timestamp: "2026-02-10T00:00:00+00:00", enforce_date: null };

  it("credit goes to credited agent, falling back to submitting agent", () => {
    expect(creditedAgent({ agent_id: "A1", credited_agent_id: "AD9" })).toBe("AD9");
    expect(creditedAgent({ agent_id: "A1", credited_agent_id: null })).toBe("A1");
    expect(belongsTo({ agent_id: "A1", credited_agent_id: "AD9" }, "A1")).toBe(false);
    expect(belongsTo({ agent_id: "A1", credited_agent_id: "AD9" }, "AD9")).toBe(true);
  });

  it("approved cases count on enforce date, falling back to submission date", () => {
    expect(mytParts(productionDate({ ...base, status: "Inforce", enforce_date: "2026-03-02T00:00:00+00:00" })!).month).toBe(2);
    expect(mytParts(productionDate({ ...base, status: "Inforce" })!).month).toBe(1);
    expect(mytParts(productionDate({ ...base, status: "Postponed", enforce_date: "2026-03-02T00:00:00+00:00" })!).month).toBe(1);
  });

  it("totals and counts agree", () => {
    const cases = [
      { ...base, status: "Inforce", premium: 1000 },
      { ...base, status: "Postponed", premium: "500.50" },
      { ...base, status: "Declined", premium: 9999 },
      { ...base, status: "Lapsed", premium: 7 },
      { ...base, status: "Pending for UnderWriting", premium: null },
      { ...base, credited_agent_id: "AD9", status: "Inforce", premium: 200 },
    ];
    expect(totalAFYC(cases)).toBeCloseTo(1700.5);
    expect(countByStatus(cases)).toEqual({ total: 6, approved: 2, pending: 2, declined: 1, other: 1 });
    const byAgent = afycByAgent(cases);
    expect(byAgent.get("A1")).toEqual({ afyc: 1500.5, cases: 3 });
    expect(byAgent.get("AD9")).toEqual({ afyc: 200, cases: 1 });
  });

  it("server-side agent filter is well-formed and strips injection characters", () => {
    expect(agentCasesOrFilter("4ET123")).toBe("credited_agent_id.eq.4ET123,and(credited_agent_id.is.null,agent_id.eq.4ET123)");
    expect(agentCasesOrFilter("A1),or(x")).not.toMatch(/[()]x/);
  });
});

describe("ranks", () => {
  it.each([
    ["GROUP AGENCY DIRECTOR ", "GAD"],
    ["AGENCY DIRECTOR ", "AD"],
    ["SENIOR AGENCY GROWTH MANAGER", "AGM"],
    ["AGENCY GROWTH MANAGER", "AGM"],
    ["AGENT", "AGENT"],
    ["LEADER", "AGENT"],
    [null, "AGENT"],
  ])("%s -> %s", (rank, cat) => expect(rankCategory(rank as string | null)).toBe(cat));

  it("names and status", () => {
    expect(normalizeName("  ahmad   bin  ali ")).toBe("AHMAD BIN ALI");
    expect(isActiveAgent({ status: "Active " })).toBe(true);
    expect(isActiveAgent({ status: "terminated" })).toBe(false);
  });
});

describe("fetchAll", () => {
  it("pages past the 1000-row limit and stops on a short page", async () => {
    const total = 2345;
    const range = vi.fn(async (from: number, to: number) => ({
      data: Array.from({ length: Math.max(0, Math.min(to, total - 1) - from + 1) }, (_, i) => from + i),
      error: null,
    }));
    const rows = await fetchAll<number>(() => ({ range }));
    expect(rows).toHaveLength(total);
    expect(rows[1000]).toBe(1000);
    expect(range).toHaveBeenCalledTimes(3);
  });

  it("throws on error", async () => {
    await expect(fetchAll(() => ({ range: async () => ({ data: null, error: { message: "boom" } as never }) }))).rejects.toBeTruthy();
  });
});
