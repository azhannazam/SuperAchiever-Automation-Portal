// QA Phase 2 - cross-page consistency against a LIVE read-only snapshot.
// The snapshot (personal data) lives OUTSIDE the repo; pass its path via QA_SNAPSHOT:
//   QA_SNAPSHOT=/path/to/snapshot.json npx vitest run src/test/qa-phase2/liveConsistency.test.tsx
// Without QA_SNAPSHOT the suite is skipped. Assertions never print names/codes.
/* eslint-disable @typescript-eslint/no-explicit-any */
import "./tz";
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "fs";
import { refTotals, refByMonth, refYtd, refRanking, refIsActive, refMonthKey, type RefCase, type RefProfile } from "./reference";
import { resetFake, type Row } from "./fakeSupabase";

const auth = vi.hoisted(() => ({ current: {} as any }));
vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("./fakeSupabase")).fakeSupabase }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth.current }));
vi.mock("@/components/layout/DashboardLayout", () => ({ default: ({ children }: any) => children }));

import Dashboard from "@/pages/Dashboard";
import Cases from "@/pages/Cases";
import Leaderboards from "@/pages/Leaderboards";
import NAIS from "@/pages/NAIS";

const SNAP = process.env.QA_SNAPSHOT;
const snapshot: { cases: Row[]; profiles: Row[] } | null = SNAP && fs.existsSync(SNAP) ? JSON.parse(fs.readFileSync(SNAP, "utf8")) : null;

const en = (n: number) => n.toLocaleString("en-MY", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const cardText = (title: string) => (screen.getAllByText(title)[0].closest(".cursor-pointer") as HTMLElement).textContent ?? "";

/** Aggregates collected for the QA report (no names/codes). */
export const figures: Record<string, unknown> = {};

beforeAll(() => {
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  (globalThis as any).fetch = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve([]) }));
});
afterAll(() => {
  if (snapshot && process.env.QA_FIGURES_OUT) fs.writeFileSync(process.env.QA_FIGURES_OUT, JSON.stringify(figures, null, 2));
});

describe.skipIf(!snapshot)("live snapshot: cross-page consistency (admin)", () => {
  const cases = (snapshot?.cases ?? []) as RefCase[];
  const profiles = (snapshot?.profiles ?? []) as RefProfile[];
  // Pick the month of 2026 with the most production (the data month).
  const monthCounts = new Map<string, number>();
  cases.forEach((c) => {
    const k = refMonthKey(c);
    if (k?.startsWith("2026-")) monthCounts.set(k, (monthCounts.get(k) ?? 0) + 1);
  });
  const month = [...monthCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "2026-01";
  const [Y, M] = month.split("-").map(Number);

  const refMonth = refTotals(refByMonth(cases, month));
  const refYtdT = refTotals(refYtd(cases, month));
  const refAll = refTotals(cases);
  const rankAll = refRanking(cases, profiles);
  const rankAgentCat = refRanking(cases, profiles, "AGENT");
  const rankMonthAgentCat = refRanking(refByMonth(cases, month), profiles, "AGENT");
  const activeCount = profiles.filter(refIsActive).length;

  figures.reference = {
    month,
    perMonth2026: Object.fromEntries([...monthCounts.keys()].sort().map((k) => [k, refTotals(refByMonth(cases, k))])),
    monthTotals: refMonth,
    ytdTotals: refYtdT,
    allTime: refAll,
    top5ActiveAfyc: rankAll.slice(0, 5).map((r) => r.afyc),
    activeAgents: activeCount,
  };

  beforeEach(() => {
    cleanup();
    resetFake({ cases: snapshot!.cases, profiles: snapshot!.profiles });
    auth.current = { user: { id: "qa-admin", email: "qa-admin@example.invalid" }, isLoading: false, isAdmin: true, role: "admin" };
  });

  it("Dashboard MTD/YTD (filter mode) == reference; Live Rankings top agent == reference", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.UTC(Y, M - 1, 15, 4))); // mid-month, MYT noon
    try {
      const { container } = render(<MemoryRouter><Dashboard /></MemoryRouter>);
      await waitFor(() => expect(screen.getAllByText("MTD Cases").length).toBeGreaterThan(0));
      await waitFor(() => expect(cardText("YTD Total AFYC")).not.toContain(" 0 AFYC"), { timeout: 4000 }).catch(() => {});
      fireEvent.click(screen.getByLabelText(/Filter \(Select Month/));
      await waitFor(() => expect(screen.getByText(/Filtering:/)).toBeInTheDocument());

      const shown = {
        mtdCases: cardText("MTD Cases"),
        mtdApproved: cardText("MTD Approved"),
        mtdPending: cardText("MTD Pending"),
        mtdAfyc: cardText("MTD Total AFYC"),
        ytdCases: cardText("YTD Cases"),
        ytdAfyc: cardText("YTD Total AFYC"),
      };
      figures.dashboard = shown;
      // Dashboard "Cases" = approved + pending + declined (excludes 'other').
      expect(shown.mtdCases).toContain(en(refMonth.approved + refMonth.pending + refMonth.declined));
      expect(shown.mtdApproved).toContain(`${en(refMonth.approvedPremium)} AFYC`);
      expect(shown.mtdPending).toContain(`${en(refMonth.pendingPremium)} AFYC`);
      expect(shown.mtdAfyc).toContain(`${en(refMonth.afyc)} AFYC`);
      expect(shown.ytdCases).toContain(en(refYtdT.approved + refYtdT.pending + refYtdT.declined));
      expect(shown.ytdAfyc).toContain(`${en(refYtdT.afyc)} AFYC`);

      // Live Rankings (filter mode = same month), Agent tab of the AFYC section.
      const agentTabs = screen.getAllByRole("tab", { name: /^Agent$/ });
      fireEvent.mouseDown(agentTabs[0], { button: 0 });
      await waitFor(() => expect(container.querySelector('[id^="ranking-afyc-"]')).not.toBeNull());
      const first = container.querySelector('[id^="ranking-afyc-"]') as HTMLElement;
      const top = rankMonthAgentCat[0];
      figures.liveRankingsTopAgentAfyc = Number((first.textContent ?? "").match(/([\d,.]+) AFYC/)?.[1].replace(/,/g, ""));
      expect(first.id === `ranking-afyc-${top.code}`).toBe(true);
      expect(first.textContent).toContain(`${top.afyc.toLocaleString()} AFYC`);
      // Only active agents are listed
      const ids = [...container.querySelectorAll('[id^="ranking-afyc-"]')].map((e) => e.id.replace("ranking-afyc-", ""));
      const activeCodes = new Set(profiles.filter(refIsActive).map((p) => p.agent_code.trim()));
      expect(ids.every((c) => activeCodes.has(c))).toBe(true);
      // Admin "Active Agents" quick stat
      expect(screen.getByText("Active Agents").parentElement!.textContent).toContain(en(activeCount));
    } finally {
      vi.useRealTimers();
    }
  });

  it("Cases page all-time stat cards == reference all-time", async () => {
    render(<MemoryRouter><Cases /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Total Cases").parentElement!.textContent).toContain(String(refAll.total)), { timeout: 4000 });
    const val = (label: string) => screen.getByText(label).parentElement!.textContent ?? "";
    figures.casesAllTime = { total: val("Total Cases"), afyc: val("Total AFYC*") };
    expect(val("Total AFYC*")).toContain(refAll.afyc.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  });

  it("FIXED: Cases page month date filter == Dashboard MTD for the same month (spec: month filters count approved on enforce date)", async () => {
    render(<MemoryRouter><Cases /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Total Cases").parentElement!.textContent).toContain(String(refAll.total)), { timeout: 4000 });
    const lastDay = new Date(Date.UTC(Y, M, 0)).getUTCDate();
    const val = (label: string) => screen.getByText(label).parentElement!.textContent ?? "";
    // Prove the date filter is applied first: a month far in the future has no cases.
    fireEvent.change(screen.getByPlaceholderText("From"), { target: { value: `01.01.${Y + 5}` } });
    fireEvent.change(screen.getByPlaceholderText("To"), { target: { value: `31.01.${Y + 5}` } });
    await waitFor(() => expect(val("Total Cases")).toMatch(/^0/));
    fireEvent.change(screen.getByPlaceholderText("From"), { target: { value: `01.${String(M).padStart(2, "0")}.${Y}` } });
    fireEvent.change(screen.getByPlaceholderText("To"), { target: { value: `${lastDay}.${String(M).padStart(2, "0")}.${Y}` } });
    await waitFor(() => expect(val("Total Cases")).not.toMatch(/^0Total/));
    figures.casesMonthFilter = { total: val("Total Cases"), afyc: val("Total AFYC*") };
    const shownTotal = Number(val("Total Cases").replace(/\D/g, ""));
    figures.casesMonthFilterMatchesDashboard = shownTotal === refMonth.total;
    // Approved cases count on their enforce date, same as the Dashboard.
    expect(shownTotal).toBe(refMonth.approved + refMonth.pending + refMonth.declined + refMonth.other);
  });

  it("Leaderboards group total + top agent == reference", async () => {
    render(<MemoryRouter><Leaderboards /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Total Group Production")).toBeInTheDocument(), { timeout: 4000 });
    const groupText = screen.getByText("Total Group Production").parentElement!.textContent ?? "";
    figures.leaderboardsGroup = groupText.replace(/[^\d,.A-Za-z ()+]/g, "");
    expect(groupText).toContain(`${en(refAll.afyc)} AFYC`);
    expect(groupText).toContain(`${refAll.approved + refAll.pending} active cases`);
    expect(screen.getByText("Active Members").parentElement!.textContent).toContain(String(activeCount));

    fireEvent.mouseDown(screen.getByRole("tab", { name: /Agent/ }), { button: 0 });
    const panel = await screen.findByRole("tabpanel");
    const top = rankAgentCat[0];
    await waitFor(() => expect(within(panel).getAllByText(top.code).length).toBeGreaterThan(0));
    expect(panel.textContent).toContain(`${en(top.afyc)} AFYC`);
    figures.leaderboardsTopAgentAfyc = Math.round(top.afyc);
  });

  it("NAIS top agent AFYC + participants == reference (active only)", async () => {
    render(<MemoryRouter><NAIS /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Total Participants")).toBeInTheDocument(), { timeout: 4000 });
    const withCode = profiles.filter((p) => refIsActive(p) && !!p.agent_code).length;
    expect(screen.getByText("Total Participants").parentElement!.textContent).toContain(withCode.toLocaleString());
    const rows = screen.getAllByRole("row").slice(1);
    const top = rankAll[0];
    expect(rows[0].textContent).toContain(top.afyc.toLocaleString(undefined, { minimumFractionDigits: 2 }));
    expect(rows[0].textContent?.includes(top.code)).toBe(true);
    figures.naisTopAfyc = top.afyc;
  });
});
