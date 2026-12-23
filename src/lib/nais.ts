// NAIS (New Agent Incentive Scheme) tiers and summary figures, computed from real data only.
import { mytMidnight, mytParts, parseDbDate } from "@/lib/myTime";

export type Segment = "Super Elite 1" | "Super Elite 2" | "Super Elite 3" | "Super Elite 4";
export const SEGMENTS: Segment[] = ["Super Elite 1", "Super Elite 2", "Super Elite 3", "Super Elite 4"];

/** Tier lower bounds (AFYC, RM): [15000, inf), [10000, 15000), [5000, 10000), [0, 5000). */
export const SEGMENT_MIN: Record<Segment, number> = {
  "Super Elite 1": 15000,
  "Super Elite 2": 10000,
  "Super Elite 3": 5000,
  "Super Elite 4": 0,
};

export const segmentFor = (afyc: number): Segment => {
  if (afyc >= 15000) return "Super Elite 1";
  if (afyc >= 10000) return "Super Elite 2";
  if (afyc >= 5000) return "Super Elite 3";
  return "Super Elite 4";
};

/** Agents whose join (EFFECTIVE) date falls in the last `days` MYT calendar days, today included. */
export function joinedWithinDays(joinDates: (string | null | undefined)[], days: number, now: Date = new Date()): number {
  const t = mytParts(now);
  const start = mytMidnight(t.year, t.month, t.day - (days - 1)).getTime();
  const end = mytMidnight(t.year, t.month, t.day + 1).getTime();
  return joinDates.filter((d) => {
    const parsed = parseDbDate(d ?? null);
    return !!parsed && parsed.getTime() >= start && parsed.getTime() < end;
  }).length;
}
