import { describe, it, expect } from "vitest";
import { csvEscape, toCsv, mytIsoDate } from "@/lib/csv";
import { parseDbDate } from "@/lib/myTime";

describe("csvEscape", () => {
  it("quotes every field and doubles inner quotes", () => {
    expect(csvEscape("plain")).toBe('"plain"');
    expect(csvEscape('Ali "Boy", Jr')).toBe('"Ali ""Boy"", Jr"');
    expect(csvEscape("line1\nline2")).toBe('"line1\nline2"');
    expect(csvEscape(1500)).toBe('"1500"');
  });

  it("does not crash on null/undefined", () => {
    expect(csvEscape(null)).toBe('""');
    expect(csvEscape(undefined)).toBe('""');
  });
});

describe("toCsv", () => {
  it("starts with a BOM and keeps columns aligned", () => {
    const csv = toCsv(["Name", "AFYC"], [["Tan, Mei", 100], [null, 0]]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv.slice(1).split("\r\n")).toEqual(['"Name","AFYC"', '"Tan, Mei","100"', '"","0"']);
  });
});

describe("mytIsoDate", () => {
  it("formats in Malaysia time and falls back for invalid dates", () => {
    expect(mytIsoDate(parseDbDate("2026-01-05T00:00:00+00:00"))).toBe("2026-01-05");
    expect(mytIsoDate(parseDbDate("2026-01-05T16:30:00+00:00"))).toBe("2026-01-06");
    expect(mytIsoDate(parseDbDate("garbage"))).toBe("N/A");
    expect(mytIsoDate(null, "-")).toBe("-");
  });
});
