// Phase 4 - pure helpers behind Product / NAIS / header export (synthetic data only).
import { describe, it, expect } from "vitest";
import { parseAssetName } from "@/lib/productAssets";
import { segmentFor, joinedWithinDays, SEGMENT_MIN, SEGMENTS } from "@/lib/nais";
import { agentsCsv, casesCsv, exportStamp } from "@/lib/exports";
import type { Tables } from "@/integrations/supabase/types";

describe("product asset names", () => {
  it("reads the real extension (pptx slides are no longer assumed to be pdf)", () => {
    expect(parseAssetName("eliteplus-slide.pptx")).toEqual({ key: "eliteplus-slide", ext: "pptx" });
    expect(parseAssetName("prisma-brochure.PDF")).toEqual({ key: "prisma-brochure", ext: "pdf" });
    expect(parseAssetName("medicedge-slide.pdf")).toEqual({ key: "medicedge-slide", ext: "pdf" });
  });
  it("ignores unrelated files", () => {
    expect(parseAssetName(".emptyFolderPlaceholder")).toBeNull();
    expect(parseAssetName("notes.txt")).toBeNull();
    expect(parseAssetName("prisma-brochure")).toBeNull();
  });
});

describe("NAIS", () => {
  it("tier boundaries are inclusive at the lower bound", () => {
    expect(segmentFor(15000)).toBe("Super Elite 1");
    expect(segmentFor(14999.99)).toBe("Super Elite 2");
    expect(segmentFor(10000)).toBe("Super Elite 2");
    expect(segmentFor(5000)).toBe("Super Elite 3");
    expect(segmentFor(4999)).toBe("Super Elite 4");
    expect(segmentFor(0)).toBe("Super Elite 4");
    for (const s of SEGMENTS) expect(segmentFor(SEGMENT_MIN[s])).toBe(s);
  });

  it("counts joiners in the last N Malaysia calendar days", () => {
    // 23 Dec 2026 01:00 MYT = 22 Dec 17:00 UTC
    const now = new Date(Date.UTC(2026, 11, 22, 17, 0));
    const dates = ["2026-12-23", "2026-11-24", "2026-11-23", "2026-12-24", null, "", "garbage"];
    // last 30 days incl. today = 24 Nov .. 23 Dec
    expect(joinedWithinDays(dates, 30, now)).toBe(2);
    expect(joinedWithinDays(dates, 1, now)).toBe(1);
  });
});

describe("header export CSV", () => {
  const base = {
    id: "c1", policy_number: "P-1", agent_id: "QA001", credited_agent_id: "QA002", original_agent_id: "QA001",
    client_name: "x", premium: 1234.5, status: "Inforce", submission_date_timestamp: "2026-01-05T00:00:00+00:00",
    enforce_date: "2026-01-10T00:00:00+00:00", product_type: "Prod", payment_frequency: "Monthly",
    entry_month: "2026-01-01", created_at: null, updated_at: null,
  } as unknown as Tables<"cases">;

  it("credits the credited agent and keeps numbers numeric", () => {
    const csv = casesCsv([base, { ...base, policy_number: "=cmd", status: "Declined", credited_agent_id: null } as Tables<"cases">],
      new Map([["QA002", "Agent Two"], ["QA001", "Agent One"]]));
    const lines = csv.replace(/^\uFEFF/, "").split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('"QA002","Agent Two","QA001"');
    expect(lines[1]).toContain('"1234.5"');
    expect(lines[1]).toContain('"2026-01-05","2026-01-10"');
    expect(lines[1].endsWith('"Yes"')).toBe(true);
    expect(lines[2]).toContain(`"'=cmd"`); // CSV injection guarded
    expect(lines[2]).toContain('"QA001","Agent One"');
    expect(lines[2].endsWith('"No"')).toBe(true);
  });

  it("agent export trims ranks", () => {
    const csv = agentsCsv([{ agent_code: "QA001", full_name: "A", rank: "AGENT ", status: "active", email: "a@example.invalid",
      leader_name: "", introducer_name: "", join_date: "2026-01-01", terminated_date: null, id: "x", role: "agent" }]);
    expect(csv).toContain('"QA001","A","AGENT","active","a@example.invalid"');
  });

  it("file-name stamp is Malaysia time", () => {
    expect(exportStamp(new Date(Date.UTC(2026, 11, 22, 17, 5)))).toBe("20261223_0105");
  });
});
