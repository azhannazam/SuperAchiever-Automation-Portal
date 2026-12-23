// Phase 4 - Product page buttons, header honesty (synthetic data, fake storage).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const auth = vi.hoisted(() => ({ current: {} as any }));
const storage = vi.hoisted(() => ({
  files: [] as { name: string; updated_at: string }[],
  removed: [] as string[][],
  listCalls: 0,
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth.current }));
vi.mock("@/components/layout/DashboardLayout", () => ({ default: ({ children }: any) => children }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: () => ({
        list: async () => { storage.listCalls += 1; return { data: storage.files, error: null }; },
        createSignedUrls: async (paths: string[]) => ({
          data: paths.map((p) => ({ path: p, signedUrl: `https://signed.example.invalid/${encodeURIComponent(p)}`, error: null })),
          error: null,
        }),
        remove: async (paths: string[]) => { storage.removed.push(paths); return { data: [], error: null }; },
        upload: async () => ({ data: {}, error: null }),
      }),
    },
  },
}));

import Product from "@/pages/Product";
import { SuperAchieverHeader } from "@/components/dashboard/SuperAchieverHeader";

beforeEach(() => {
  cleanup();
  storage.files = [
    { name: "eliteplus-slide.pptx", updated_at: "2026-12-01T03:00:00Z" },
    { name: "eliteplus-brochure.pdf", updated_at: "2026-11-01T03:00:00Z" },
  ];
  storage.removed = [];
  storage.listCalls = 0;
});

const renderProduct = () => render(<MemoryRouter><Product /></MemoryRouter>);

describe("Product page", () => {
  it("offers real links for uploaded files with their real extension, and 'Not uploaded' otherwise", async () => {
    auth.current = { user: { id: "u" }, isAdmin: false };
    renderProduct();
    const pptx = await screen.findByText("Download .pptx");
    const link = pptx.closest("a")!;
    expect(link.getAttribute("href")).toContain(encodeURIComponent("Investment Link/eliteplus-slide.pptx"));
    expect(link.getAttribute("target")).toBe("_blank");
    const pdf = screen.getByText("Open PDF").closest("a")!;
    expect(pdf.getAttribute("href")).toContain("eliteplus-brochure.pdf");
    // other products have nothing uploaded: disabled, not a dead "Download" button
    const missing = screen.getAllByText("Not uploaded");
    expect(missing.length).toBeGreaterThan(0);
    expect(missing[0].closest("button")!.hasAttribute("disabled")).toBe(true);
    // no hard-coded date: newest file time is shown
    expect(screen.queryByText("March 2026")).toBeNull();
    expect(screen.getByText("01 Dec 2026", { exact: false })).toBeTruthy();
    // agents get no admin controls
    expect(screen.queryByLabelText("Delete slide")).toBeNull();
  });

  it("delete asks for confirmation and removes the real (.pptx) path", async () => {
    auth.current = { user: { id: "u" }, isAdmin: true };
    renderProduct();
    await screen.findByText("Download .pptx");
    fireEvent.click(screen.getAllByLabelText("Delete slide")[0]);
    expect(await screen.findByText("Delete this file?")).toBeTruthy();
    expect(storage.removed).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(storage.removed).toEqual([["Investment Link/eliteplus-slide.pptx"]]));
  });

  it("admin upload control does not open the product details modal", async () => {
    auth.current = { user: { id: "u" }, isAdmin: true };
    renderProduct();
    await screen.findByText("Download .pptx");
    fireEvent.click(screen.getAllByText("Replace")[0]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("details modal closes with Escape", async () => {
    auth.current = { user: { id: "u" }, isAdmin: false };
    renderProduct();
    await screen.findByText("Download .pptx");
    fireEvent.click(screen.getAllByText("View Details")[0]);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("Dashboard header", () => {
  it("shows no fake live/real-time status and formats the upload time in MYT", () => {
    render(<SuperAchieverHeader lastUploadDate="2026-12-22T17:05:00+00:00" />);
    expect(screen.queryByText(/Real-time/i)).toBeNull();
    expect(screen.queryByText("Online")).toBeNull();
    expect(screen.getByText(/23 Dec 2026, 01:05/)).toBeTruthy();
  });

  it("says when no upload has been recorded", () => {
    render(<SuperAchieverHeader lastUploadDate={null} />);
    expect(screen.getByText("(no upload recorded yet)")).toBeTruthy();
  });
});
