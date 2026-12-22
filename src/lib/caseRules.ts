// Shared business rules for cases: who gets credit, which date a case counts on,
// and how AFYC is totalled. Use these everywhere instead of page-local logic.
import { classifyStatus, isAFYCEligible } from "./caseStatus";
import { parseDbDate, inRange } from "./myTime";

export interface CaseLike {
  agent_id: string;
  credited_agent_id?: string | null;
  status: string | null;
  premium: number | string | null;
  submission_date_timestamp?: string | null;
  enforce_date?: string | null;
}

/** The agent who gets credit for a case (after transfers). */
export const creditedAgent = (c: Pick<CaseLike, "agent_id" | "credited_agent_id">): string =>
  (c.credited_agent_id || c.agent_id || "").trim();

/** Does this case belong to the given agent (credit-based)? */
export const belongsTo = (c: Pick<CaseLike, "agent_id" | "credited_agent_id">, agentCode: string | null | undefined) =>
  !!agentCode && creditedAgent(c) === agentCode.trim();

/**
 * PostgREST `.or()` filter selecting an agent's credited cases server-side:
 * credited to them, or (no credited agent recorded and) submitted by them.
 */
export const agentCasesOrFilter = (agentCode: string) => {
  const code = agentCode.replace(/[,()"]/g, "");
  return `credited_agent_id.eq.${code},and(credited_agent_id.is.null,agent_id.eq.${code})`;
};

export const premiumOf = (c: Pick<CaseLike, "premium">): number => {
  const n = typeof c.premium === "string" ? parseFloat(c.premium) : c.premium ?? 0;
  return Number.isFinite(n) ? (n as number) : 0;
};

export const submissionDate = (c: Pick<CaseLike, "submission_date_timestamp">) => parseDbDate(c.submission_date_timestamp);

/**
 * The date a case counts on for production periods:
 * approved cases count on their enforce date (falling back to submission date
 * when the enforce date is missing); everything else on its submission date.
 */
export const productionDate = (c: CaseLike): Date | null => {
  if (classifyStatus(c.status) === "approved") {
    return parseDbDate(c.enforce_date) ?? submissionDate(c);
  }
  return submissionDate(c);
};

/** Total AFYC of the cases that count (approved + pending incl. postponed). */
export const totalAFYC = (cases: CaseLike[]): number =>
  cases.reduce((sum, c) => (isAFYCEligible(c.status) ? sum + premiumOf(c) : sum), 0);

export const inPeriod = (c: CaseLike, range: { start: Date; end: Date }) => inRange(productionDate(c), range);

export interface StatusCounts {
  total: number;
  approved: number;
  pending: number;
  declined: number;
  other: number;
}

export const countByStatus = (cases: Pick<CaseLike, "status">[]): StatusCounts =>
  cases.reduce<StatusCounts>(
    (acc, c) => {
      acc[classifyStatus(c.status)] += 1;
      acc.total += 1;
      return acc;
    },
    { total: 0, approved: 0, pending: 0, declined: 0, other: 0 },
  );

/** AFYC per credited agent. */
export const afycByAgent = (cases: CaseLike[]): Map<string, { afyc: number; cases: number }> => {
  const map = new Map<string, { afyc: number; cases: number }>();
  for (const c of cases) {
    if (!isAFYCEligible(c.status)) continue;
    const code = creditedAgent(c);
    if (!code) continue;
    const cur = map.get(code) ?? { afyc: 0, cases: 0 };
    cur.afyc += premiumOf(c);
    cur.cases += 1;
    map.set(code, cur);
  }
  return map;
};
