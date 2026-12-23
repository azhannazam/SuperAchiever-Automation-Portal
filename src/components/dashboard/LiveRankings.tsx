import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Crown, Medal, Award, Users, DollarSign, FileText } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMemo, useState } from "react";
import type { Database } from "@/integrations/supabase/types";
import { afycByAgent, productionDate, type CaseLike } from "@/lib/caseRules";
import { inRange, mytMonthRange } from "@/lib/myTime";
import { isActiveAgent, rankCategory, type RankCategory } from "@/lib/ranks";

type CaseRow = Database["public"]["Tables"]["cases"]["Row"];
type ProfileRow = Database["public"]["Tables"]["profiles"]["Row"];

/** Case fields the rankings need (only agent and premium are required). */
export type RankingCase = Pick<CaseRow, "agent_id" | "premium"> &
  Partial<Pick<CaseRow, "status" | "credited_agent_id" | "submission_date_timestamp" | "enforce_date" | "entry_month">>;

export type RankingProfile = Pick<ProfileRow, "agent_code" | "full_name" | "rank"> & Partial<Pick<ProfileRow, "status">>;

interface RankingEntry {
  rank: number;
  name: string;
  agentCode: string;
  cases: number;
  afyc: number;
  rank_title: string;
}

interface LiveRankingsProps {
  cases: RankingCase[];
  profiles: RankingProfile[];
  filterMode?: boolean;
  selectedMonth?: number;
  selectedYear?: number;
  currentUserCode?: string;
}

// Tab ids are the shared rank categories (GAD is checked before AD in rankCategory).
const categories: { id: RankCategory; label: string }[] = [
  { id: "GAD", label: "GAD" },
  { id: "AD", label: "AD" },
  { id: "AGM", label: "AGM" },
  { id: "AGENT", label: "Agent" },
];

const TOP_N = 10;

const monthOptions = [
  { value: 0, label: "January" },
  { value: 1, label: "February" },
  { value: 2, label: "March" },
  { value: 3, label: "April" },
  { value: 4, label: "May" },
  { value: 5, label: "June" },
  { value: 6, label: "July" },
  { value: 7, label: "August" },
  { value: 8, label: "September" },
  { value: 9, label: "October" },
  { value: 10, label: "November" },
  { value: 11, label: "December" },
];

const toCaseLike = (c: RankingCase): CaseLike => ({ ...c, status: c.status ?? null });

function getRankIcon(rank: number) {
  switch (rank) {
    case 1:
      return <Crown className="h-5 w-5 text-yellow-500" />;
    case 2:
      return <Medal className="h-5 w-5 text-slate-400" />;
    case 3:
      return <Award className="h-5 w-5 text-amber-600" />;
    default:
      return (
        <span className="flex h-5 w-5 items-center justify-center text-sm font-bold text-slate-400">
          {rank}
        </span>
      );
  }
}

interface RankingListProps {
  entries: RankingEntry[];
  metric: "afyc" | "cases";
  currentUserCode?: string;
}

// Entries arrive already sorted and ranked.
function RankingList({ entries, metric, currentUserCode }: RankingListProps) {
  return (
    <div className="space-y-2">
      {entries.map((entry, i) => {
        const isCurrentUser = entry.agentCode === currentUserCode;
        return (
          <div
            key={entry.agentCode}
            id={`ranking-${metric}-${entry.agentCode}`}
            className={cn(
              "flex items-center gap-2 rounded-xl border p-2.5 transition-all duration-300 hover:bg-muted/50 hover:shadow-sm animate-fade-in sm:gap-3 sm:p-3",
              entry.rank <= 3 && "border-yellow-200 bg-yellow-50/30",
              isCurrentUser && "ring-2 ring-primary ring-offset-2 bg-primary/5"
            )}
            style={{ animationDelay: `${i * 80}ms`, animationFillMode: "both" }}
          >
            <div className="flex w-6 shrink-0 items-center justify-center sm:w-7">
              {getRankIcon(entry.rank)}
            </div>
            <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary to-primary/70 text-white shadow-lg sm:flex">
              <span className="text-xs font-semibold">{entry.name.charAt(0)}</span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {entry.name} {isCurrentUser && <span className="text-primary text-xs ml-1">(You)</span>}
              </p>
              <div className="flex min-w-0 items-center gap-2">
                <p className="text-xs text-muted-foreground">{entry.agentCode}</p>
                <span className="truncate rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">
                  {entry.rank_title}
                </span>
              </div>
            </div>
            <div className="shrink-0 text-right">
              {metric === "afyc" ? (
                <>
                  <p className="text-sm font-semibold text-primary">{entry.afyc.toLocaleString()} AFYC</p>
                  <p className="text-xs text-muted-foreground">AFYC</p>
                </>
              ) : (
                <>
                  <p className="text-sm font-semibold text-primary">{entry.cases} cases</p>
                  <p className="text-xs text-muted-foreground">Total</p>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface LiveRankingSectionProps {
  title: string;
  icon: React.ReactNode;
  metric: "afyc" | "cases";
  periodCases: RankingCase[];
  profiles: RankingProfile[];
  filterText: string | null;
  currentUserCode?: string;
}

function LiveRankingSection({
  title,
  icon,
  metric,
  periodCases,
  profiles,
  filterText,
  currentUserCode,
}: LiveRankingSectionProps) {
  const [activeCategory, setActiveCategory] = useState<RankCategory>("AD");

  // Full ranked list for the active category (active agents only, AFYC-eligible
  // cases credited via credited_agent_id). Recomputed from props, so it empties
  // when `cases` does.
  const fullRanking = useMemo<RankingEntry[]>(() => {
    const stats = afycByAgent(periodCases.map(toCaseLike));
    const entries: RankingEntry[] = [];
    for (const profile of profiles) {
      if (!isActiveAgent(profile)) continue;
      if (rankCategory(profile.rank) !== activeCategory) continue;
      const s = stats.get((profile.agent_code ?? "").trim());
      if (!s) continue;
      entries.push({
        rank: 0,
        name: profile.full_name || profile.agent_code,
        agentCode: profile.agent_code,
        cases: s.cases,
        afyc: s.afyc,
        rank_title: profile.rank || "Agent",
      });
    }
    entries.sort((a, b) => (metric === "afyc" ? b.afyc - a.afyc : b.cases - a.cases));
    entries.forEach((e, i) => { e.rank = i + 1; });
    return entries;
  }, [periodCases, profiles, activeCategory, metric]);

  const topEntries = fullRanking.slice(0, TOP_N);
  const userEntry = currentUserCode ? fullRanking.find((r) => r.agentCode === currentUserCode) : undefined;
  // Show the user's own row below the top list when they're outside it.
  const visibleEntries = userEntry && userEntry.rank > TOP_N ? [...topEntries, userEntry] : topEntries;

  // Jump to the user's own row: switch to their rank tab first, and say so when
  // they have no ranked row (instead of silently doing nothing).
  const myProfile = currentUserCode ? profiles.find((p) => p.agent_code === currentUserCode) : undefined;
  const handleJumpToUser = () => {
    if (!currentUserCode) return;
    const myCategory = myProfile ? rankCategory(myProfile.rank) : null;
    const hasRow = !!myProfile && isActiveAgent(myProfile) &&
      afycByAgent(periodCases.map(toCaseLike)).has(currentUserCode.trim());
    if (!myCategory || !hasRow) {
      toast.info(filterText ? `You have no ranked cases in ${filterText}.` : "You have no ranked cases in this period.");
      return;
    }
    if (myCategory !== activeCategory) setActiveCategory(myCategory);
    setTimeout(() => {
      const element = document.getElementById(`ranking-${metric}-${currentUserCode}`);
      if (!element) return;
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      element.classList.add('ring-2', 'ring-primary', 'ring-offset-2', 'bg-primary/10');
      setTimeout(() => {
        element.classList.remove('ring-2', 'ring-primary', 'ring-offset-2', 'bg-primary/10');
      }, 3000);
    }, myCategory !== activeCategory ? 150 : 0);
  };

  return (
    <Card className="min-w-0 overflow-hidden rounded-2xl border-none shadow-soft">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 bg-gradient-to-r from-slate-50 to-white p-4 pb-2 sm:p-6 sm:pb-2">
        <div className="flex min-w-0 flex-col">
          <CardTitle className="flex items-center gap-2 text-lg font-semibold">
            {icon}
            {title}
          </CardTitle>
          {filterText && (
            <p className="text-xs text-muted-foreground mt-1">
              Filtered: {filterText}
            </p>
          )}
          {userEntry && (
            <p className="text-xs text-primary mt-1">
              Your rank: #{userEntry.rank} in {categories.find((c) => c.id === activeCategory)?.label}
            </p>
          )}
        </div>
        {currentUserCode && (
          <button
            onClick={handleJumpToUser}
            className="min-h-9 rounded-full bg-primary/10 px-3 py-1 text-xs text-primary transition-colors hover:bg-primary/20"
          >
            Jump to Me
          </button>
        )}
      </CardHeader>
      <CardContent className="p-4 sm:p-6">
        <Tabs value={activeCategory} onValueChange={(v) => setActiveCategory(v as RankCategory)}>
          <TabsList className="mb-4 grid w-full grid-cols-4 gap-2 bg-slate-100 p-1">
            {categories.map((cat) => (
              <TabsTrigger key={cat.id} value={cat.id} className="gap-1 text-xs data-[state=active]:bg-white data-[state=active]:shadow-sm transition-all duration-300">
                <Users className="hidden h-3.5 w-3.5 sm:block" />
                {cat.label}
              </TabsTrigger>
            ))}
          </TabsList>
          {categories.map((cat) => (
            <TabsContent key={cat.id} value={cat.id} className="mt-0">
              {visibleEntries.length > 0 ? (
                <RankingList entries={visibleEntries} metric={metric} currentUserCode={currentUserCode} />
              ) : (
                <div className="py-8 text-center">
                  <Users className="mx-auto h-8 w-8 text-slate-300" />
                  <p className="mt-2 text-xs text-slate-400">
                    {filterText ? `No data available for ${cat.label} in ${filterText}` : `No data available for ${cat.label}`}
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    Total cases in period: {periodCases.length}
                  </p>
                </div>
              )}
            </TabsContent>
          ))}
        </Tabs>
      </CardContent>
    </Card>
  );
}

export function LiveRankings({ cases, profiles, filterMode = false, selectedMonth, selectedYear, currentUserCode }: LiveRankingsProps) {
  const monthSelected = filterMode && selectedMonth !== undefined && selectedYear !== undefined;

  // Filter mode: cases counting in the selected MYT month (production date —
  // enforce date for approved, submission date otherwise; same rule as the
  // Dashboard cards). Otherwise: all cases.
  const periodCases = useMemo(() => {
    if (!monthSelected) return cases;
    const range = mytMonthRange(selectedYear, selectedMonth);
    return cases.filter((c) => inRange(productionDate(toCaseLike(c)), range));
  }, [cases, monthSelected, selectedMonth, selectedYear]);

  const filterText = monthSelected ? `${monthOptions[selectedMonth]?.label} ${selectedYear}` : null;

  return (
    <div className="grid gap-6 md:grid-cols-2 lg:col-span-2 lg:grid-cols-1 xl:grid-cols-2">
      <LiveRankingSection
        title="Rankings by AFYC"
        icon={<DollarSign className="h-5 w-5 text-emerald-500" />}
        metric="afyc"
        periodCases={periodCases}
        profiles={profiles}
        filterText={filterText}
        currentUserCode={currentUserCode}
      />
      <LiveRankingSection
        title="Rankings by Cases"
        icon={<FileText className="h-5 w-5 text-blue-500" />}
        metric="cases"
        periodCases={periodCases}
        profiles={profiles}
        filterText={filterText}
        currentUserCode={currentUserCode}
      />
    </div>
  );
}
