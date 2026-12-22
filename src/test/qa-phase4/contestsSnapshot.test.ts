// Runs the contest rules over the live-data snapshot (aggregates only, no names printed).
// Skipped unless QA_SNAPSHOT points at the snapshot JSON.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CONTESTS, ContestData, summarize } from "@/lib/contests";

const path = process.env.QA_SNAPSHOT;

describe.skipIf(!path)("contests on the live snapshot", () => {
  it("evaluates every agent without errors and never qualifies without persistency/CPD data", () => {
    const snap = JSON.parse(readFileSync(path!, "utf-8"));
    const data = new ContestData(snap.cases, snap.profiles, new Map());
    for (const def of CONTESTS) {
      const s = summarize(def, data);
      console.log(def.id, { eligible: s.eligible, qualified: s.qualified, possible: s.possible });
      expect(s.qualified).toBe(0);
    }
  });
});
