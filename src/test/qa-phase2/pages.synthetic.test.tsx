// QA Phase 2 - page behaviour with SYNTHETIC data (no real names / codes).
/* eslint-disable @typescript-eslint/no-explicit-any */
import "./tz";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { resetFake, queryLog, type Row } from "./fakeSupabase";
import { refMytDayBoundsIso, refMyt } from "./reference";
import { toCsv } from "@/lib/csv";

const auth = vi.hoisted(() => ({ current: {} as any }));
vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("./fakeSupabase")).fakeSupabase }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth.current }));
vi.mock("@/components/layout/DashboardLayout", () => ({ default: ({ children }: any) => children }));

import Dashboard from "@/pages/Dashboard";
import Cases from "@/pages/Cases";
import TodayCases from "@/pages/TodayCases";

// ---- synthetic world ----
const profiles: Row[] = [
  { id: "u-1", email: "qa1@example.invalid", agent_code: "QA001", full_name: "Test Agent One", rank: "AGENT", status: "active" },
  { id: "u-2", email: "qa2@example.invalid", agent_code: "QA002", full_name: "Test Agent Two", rank: "AGENT", status: "active" },
  { id: "u-3", email: "qa3@example.invalid", agent_code: "QA003", full_name: "Test Agent Three", rank: "AGENT ", status: "active" },
  { id: "u-4", email: "qa4@example.invalid", agent_code: "QA004", full_name: "Test Left Agent", rank: "AGENT", status: "terminated" },
  { id: "u-5", email: "qa5@example.invalid", agent_code: "QA005", full_name: "Test Group Director", rank: "GROUP AGENCY DIRECTOR ", status: "active" },
];
const d = (s: string) => `${s}T00:00:00+00:00`;
let n = 0;
const mk = (agent: string, credited: string | null, status: string, premium: number, sub: string, enf: string | null = null): Row => ({
  id: `case-${String(++n).padStart(4, "0")}`, client_name: `Client ${n}`, policy_number: `P${n}`, premium, product_type: "X",
  status, agent_id: agent, credited_agent_id: credited, submission_date_timestamp: d(sub), enforce_date: enf ? d(enf) : null,
  payment_frequency: "Monthly", entry_month: null, created_at: "2026-12-01T00:00:00Z",
});
const cases: Row[] = [
  // QA001 owns (credited) 3 cases; one was submitted by QA002 but credited to QA001.
  mk("QA001", null, "Inforce", 1000, "2026-05-31", "2026-06-02"), // submitted May, enforced June -> counts June
  mk("QA002", "QA001", "Pending for UnderWriting", 2000, "2026-06-10"),
  mk("QA001", "QA001", "Declined", 9999, "2026-06-11"),
  // A case submitted by QA001 but transferred away -> must NOT be QA001's
  mk("QA001", "QA003", "Inforce", 4000, "2026-06-05", "2026-06-06"),
  mk("QA002", null, "Postponed", 5000, "2026-06-15"),
  mk("QA004", null, "Inforce", 7000, "2026-06-15", "2026-06-16"), // left agent
  mk("QA005", null, "Inforce", 300, "2026-06-20", "2026-06-21"),
];

beforeAll(() => {
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  (globalThis as any).fetch = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve([]) }));
});

const asAgent = (i: number) => {
  const p = profiles[i];
  auth.current = { user: { id: p.id, email: p.email }, isLoading: false, isAdmin: false, role: "agent" };
};
const asAdmin = () => {
  auth.current = { user: { id: "qa-admin", email: "admin@example.invalid" }, isLoading: false, isAdmin: true, role: "admin" };
};

beforeEach(() => {
  cleanup();
  resetFake({ cases, profiles });
});

const casesQueries = () => queryLog.filter((q) => q.table === "cases");

describe("agent view: credit-based server-side filtering", () => {
  it("Cases requests .or(credited / fallback) for the agent and shows only credited cases", async () => {
    asAgent(0);
    render(<MemoryRouter><Cases /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Total Cases").parentElement!.textContent).toMatch(/^3/));
    const ors = casesQueries().flatMap((q) => q.ops.filter((o) => o[0] === "or").map((o) => o[1]));
    expect(ors.length).toBeGreaterThan(0);
    expect(ors[0]).toBe("credited_agent_id.eq.QA001,and(credited_agent_id.is.null,agent_id.eq.QA001)");
    // every cases query is paged
    expect(casesQueries().every((q) => q.ops.some((o) => o[0] === "range"))).toBe(true);
  });

  it("TodayCases requests the same .or() filter for agents", async () => {
    asAgent(0);
    render(<MemoryRouter><TodayCases /></MemoryRouter>);
    await waitFor(() => expect(casesQueries().length).toBeGreaterThan(0));
    const ors = casesQueries().flatMap((q) => q.ops.filter((o) => o[0] === "or").map((o) => o[1]));
    expect(ors[0]).toBe("credited_agent_id.eq.QA001,and(credited_agent_id.is.null,agent_id.eq.QA001)");
  });

  it("admin Cases query has no .or() filter", async () => {
    asAdmin();
    render(<MemoryRouter><Cases /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Total Cases").parentElement!.textContent).toMatch(/^7/));
    expect(casesQueries().some((q) => q.ops.some((o) => o[0] === "or"))).toBe(false);
  });

  it("agent Dashboard MTD shows only their credited production", async () => {
    asAgent(0);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-25T04:00:00Z"));
    try {
      render(<MemoryRouter><Dashboard /></MemoryRouter>);
      await waitFor(() => expect(screen.getAllByText("MTD Total AFYC")[0].closest(".cursor-pointer")!.textContent).toContain("3,000 AFYC"));
    } finally {
      vi.useRealTimers();
    }
  });

  // Spec: "Dashboard rankings still include other agents" for an agent viewer.
  it("FIXED: agent Dashboard Live Rankings include OTHER agents", async () => {
    asAgent(0);
    const { container } = render(<MemoryRouter><Dashboard /></MemoryRouter>);
    await waitFor(() => expect(screen.getAllByText("MTD Cases").length).toBeGreaterThan(0));
    fireEvent.mouseDown(screen.getAllByRole("tab", { name: /^Agent$/ })[0], { button: 0 });
    await waitFor(() => expect(container.querySelector('[id^="ranking-afyc-"]')).not.toBeNull());
    const ids = [...container.querySelectorAll('[id^="ranking-afyc-"]')].map((e) => e.id);
    expect(ids).toContain("ranking-afyc-QA002");
    expect(ids).toContain("ranking-afyc-QA003");
  });
});

describe("Live Rankings rules (admin, synthetic)", () => {
  it("active only, credit-based, GAD not under AD", async () => {
    asAdmin();
    const { container } = render(<MemoryRouter><Dashboard /></MemoryRouter>);
    await waitFor(() => expect(screen.getAllByText("MTD Cases").length).toBeGreaterThan(0));
    // Default AD tab: the GAD must not appear there
    await waitFor(() => expect(container.querySelector("#ranking-afyc-QA005")).toBeNull());
    fireEvent.mouseDown(screen.getAllByRole("tab", { name: /^GAD$/ })[0], { button: 0 });
    await waitFor(() => expect(container.querySelector("#ranking-afyc-QA005")).not.toBeNull());
    fireEvent.mouseDown(screen.getAllByRole("tab", { name: /^Agent$/ })[0], { button: 0 });
    await waitFor(() => expect(container.querySelector('[id^="ranking-afyc-QA00"]')).not.toBeNull());
    const ids = [...container.querySelectorAll('[id^="ranking-afyc-"]')].map((e) => e.id.replace("ranking-afyc-", ""));
    expect(ids).not.toContain("QA004"); // terminated
    // QA002 5000 (postponed counts), QA003 4000 (transferred), QA001 3000 (1000+2000)
    expect(ids).toEqual(["QA002", "QA003", "QA001"]);
  });
});

describe("TodayCases queries submission date with MYT day bounds", () => {
  it.each(["America/New_York", "Asia/Kuala_Lumpur"])("device TZ %s (at 01:30 MYT)", async (tz) => {
    const prev = process.env.TZ;
    process.env.TZ = tz;
    asAdmin();
    vi.useFakeTimers({ toFake: ["Date"] });
    // 2026-03-10T17:30Z == 2026-03-11 01:30 MYT (still 10 Mar in New York / UTC)
    vi.setSystemTime(new Date("2026-03-10T17:30:00Z"));
    try {
      render(<MemoryRouter><TodayCases /></MemoryRouter>);
      await waitFor(() => expect(casesQueries().length).toBeGreaterThan(0));
      const ops = casesQueries()[0].ops;
      const ref = refMytDayBoundsIso(2026, 3, 11);
      expect(ops).toContainEqual(["gte", "submission_date_timestamp", ref.start]);
      expect(ops).toContainEqual(["lt", "submission_date_timestamp", ref.end]);
      expect(ops.some((o) => String(o[1]).includes("created_at"))).toBe(false);
      // A case stored as UTC-midnight calendar date 11 Mar is inside the bounds
      const t = Date.parse("2026-03-11T00:00:00+00:00");
      expect(t >= Date.parse(ref.start) && t < Date.parse(ref.end)).toBe(true);
      expect(refMyt(t)).toEqual({ y: 2026, m: 3, d: 11 });
    } finally {
      vi.useRealTimers();
      process.env.TZ = prev;
    }
  });
});

describe("Cases month filter vs Dashboard MTD (spec: approved counts on enforce date)", () => {
  // Case 1 was submitted 31 May but enforced 2 Jun: Dashboard counts it in June.
  it("FIXED: Cases 01.06-30.06 filter total equals Dashboard June MTD case count", async () => {
    asAdmin();
    render(<MemoryRouter><Cases /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Total Cases").parentElement!.textContent).toMatch(/^7/));
    // Prove the date filter is applied (July has no cases)...
    fireEvent.change(screen.getByPlaceholderText("From"), { target: { value: "01.07.2026" } });
    fireEvent.change(screen.getByPlaceholderText("To"), { target: { value: "31.07.2026" } });
    await waitFor(() => expect(screen.getByText("Total Cases").parentElement!.textContent).toMatch(/^0/));
    // ...then June must include the case submitted 31 May but enforced 2 Jun (Dashboard June MTD = 7).
    fireEvent.change(screen.getByPlaceholderText("From"), { target: { value: "01.06.2026" } });
    fireEvent.change(screen.getByPlaceholderText("To"), { target: { value: "30.06.2026" } });
    await waitFor(() => expect(screen.getByText("Total Cases").parentElement!.textContent).toMatch(/^7/));
  });
});

// ---- CSV round trip with an independent RFC 4180 parser ----
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let f = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { f += '"'; i++; }
      else if (ch === '"') q = false;
      else f += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(f); f = ""; }
    else if (ch === "\r" && text[i + 1] === "\n") { row.push(f); rows.push(row); row = []; f = ""; i++; }
    else f += ch;
  }
  row.push(f);
  rows.push(row);
  return rows;
}

describe("CSV export round trip", () => {
  it("commas, quotes, CRLF/newlines, null, Malay/Chinese/emoji survive; BOM present", () => {
    const rows: unknown[][] = [
      ["Tan, Ah Kow", 'Said "hi"', "line1\nline2", null],
      ["Nur Aisyah binti Abdullah", "陈美玲", "line\r\nCRLF", undefined],
      ["Siti Nurhaliza bt. Tarudin", "李伟 (Lee Wei)", "", 0],
      ["=SUM(A1:A2)", "+60123", "-5", "@x"],
    ];
    const csv = toCsv(["a", "b", "c", "d"], rows);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const back = parseCsv(csv.slice(1));
    expect(back[0]).toEqual(["a", "b", "c", "d"]);
    const expected = rows.map((r) =>
      r.map((v) => {
        const t = v === null || v === undefined ? "" : String(v);
        // formula-like text is neutralised with a leading apostrophe (CSV injection guard)
        return typeof v !== "number" && /^[=+\-@]/.test(t) ? `'${t}` : t;
      }),
    );
    expect(back.slice(1)).toEqual(expected);
  });

  it("formula-like values are neutralised (CSV injection guard); real numbers untouched", () => {
    const csv = toCsv(["n", "m"], [["=HYPERLINK(\"x\")", -5]]);
    expect(csv.slice(1).split("\r\n")[1]).toBe(`"'=HYPERLINK(""x"")","-5"`);
  });
});
