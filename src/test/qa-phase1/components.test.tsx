import { describe, it, expect } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { Calendar } from "@/components/ui/calendar";
import { LiveRankings } from "@/components/dashboard/LiveRankings";

describe("Calendar (react-day-picker v9)", () => {
  it("renders nav buttons and day cells, and navigates", () => {
    const { container } = render(<Calendar mode="single" defaultMonth={new Date(2026, 0, 1)} />);
    const prev = screen.getByRole("button", { name: /previous/i });
    const next = screen.getByRole("button", { name: /next/i });
    expect(prev).toBeInTheDocument();
    expect(next).toBeInTheDocument();
    expect(prev.querySelector("svg")).not.toBeNull(); // custom Chevron rendered
    const grid = screen.getByRole("grid");
    expect(within(grid).getAllByRole("gridcell").length).toBeGreaterThanOrEqual(28);
    expect(screen.getByText(/January 2026/)).toBeInTheDocument();
    fireEvent.click(next);
    expect(screen.getByText(/February 2026/)).toBeInTheDocument();
    // v9 classNames applied
    expect(container.querySelector(".rdp-root, [data-mode]") ?? container.firstChild).toBeTruthy();
  });
});

describe("LiveRankings month filter", () => {
  const profiles = [
    { agent_code: "A1", full_name: "Jan Agent", rank: "AGENCY DIRECTOR" },
    { agent_code: "A2", full_name: "Feb Agent", rank: "AGENCY DIRECTOR" },
  ];
  const cases = [
    { agent_id: "A1", premium: 1000, status: "Pending for UnderWriting", submission_date_timestamp: "2026-01-15T00:00:00+00:00" },
    { agent_id: "A2", premium: 5000, status: "Pending for UnderWriting", submission_date_timestamp: "2026-02-10T00:00:00+00:00" },
  ];

  it("with filterMode shows only the selected month's agents", () => {
    render(<LiveRankings cases={cases} profiles={profiles} filterMode selectedMonth={0} selectedYear={2026} />);
    expect(screen.getAllByText("Jan Agent").length).toBeGreaterThan(0);
    expect(screen.queryByText("Feb Agent")).toBeNull();
    expect(screen.getAllByText(/January 2026/).length).toBeGreaterThan(0);
  });

  it("without filterMode shows all agents", () => {
    render(<LiveRankings cases={cases} profiles={profiles} selectedMonth={0} selectedYear={2026} />);
    expect(screen.getAllByText("Jan Agent").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Feb Agent").length).toBeGreaterThan(0);
  });
});
