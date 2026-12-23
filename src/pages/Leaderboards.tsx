import { useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { PROFILE_COLUMNS } from "@/lib/profiles";
import type { Database } from "@/integrations/supabase/types";
import { 
  Trophy, 
  Medal, 
  Award, 
  Crown, 
  Loader2, 
  Users, 
  Download,
  Calendar,
  ChevronRight,
  Building2,
  AlertCircle,
  Info,
  UserCircle,
  UserPlus,
  FileSpreadsheet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer
} from 'recharts';
import { toast } from "sonner";
import { isAFYCEligible } from "@/lib/caseStatus";
import { afycByAgent, creditedAgent, inPeriod, premiumOf, totalAFYC } from "@/lib/caseRules";
import { mytMidnight, mytMonthRange, mytParts, mytToday, mytYearRange } from "@/lib/myTime";
import { isActiveAgent, normalizeName, rankCategory } from "@/lib/ranks";
import { fetchAll } from "@/lib/fetchAll";

// --- TYPES & INTERFACES ---
// Agents can't read emails (see lib/profiles.ts).
type Profile = Omit<Database["public"]["Tables"]["profiles"]["Row"], "email">;
type CaseRow = Pick<
  Database["public"]["Tables"]["cases"]["Row"],
  "id" | "premium" | "status" | "agent_id" | "credited_agent_id" | "submission_date_timestamp" | "enforce_date"
>;
type TimeFilter = "day" | "month" | "year";

interface LeaderboardEntry {
  rank: number;
  name: string;
  agentCode: string;
  cases: number;
  premium: number;
  rank_title: string;
  isCurrentUser: boolean;
  leader_name?: string | null;
  introducer_name?: string | null;
}

interface AgentEntry {
  name: string;
  agentCode: string;
  cases: number;
  premium: number;
  rank: string;
  recruited_by?: string | null;
}

interface AGMEntry {
  name: string;
  agentCode: string;
  premium: number;
  cases: number;
  agents: AgentEntry[];
  recruited_by?: string | null;
}

interface ADProduction {
  adName: string;
  adCode: string;
  totalPremium: number;
  totalCases: number;
  agms: AGMEntry[];
  agents: AgentEntry[];
  recruited_by?: string | null;
}

interface ProductionData {
  period: string;
  total: number;
}

const rankCategories = [
  { id: "GAD", label: "GAD", description: "SuperAchiever Group Statistics" },
  { id: "AD", label: "AD", description: "Agency Director (Includes recruited AGMs + Agents)" },
  { id: "AGM", label: "AGM", description: "Agency Group Manager (Includes recruited Agents)" },
  { id: "Agt", label: "Agent", description: "Insurance Agent" },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function getRankIcon(rank: number) {
  switch (rank) {
    case 1: return <Crown className="h-5 w-5 text-yellow-500" />;
    case 2: return <Medal className="h-5 w-5 text-gray-400" />;
    case 3: return <Award className="h-5 w-5 text-orange-400" />;
    default: return <span className="w-5 h-5 flex items-center justify-center text-sm font-bold text-muted-foreground">{rank}</span>;
  }
}

// Helper to format AFYC
const formatAFYC = (value: number): string => {
  return value.toLocaleString('en-MY', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  });
};

const byPremium = <T extends { premium: number }>(a: T, b: T) => b.premium - a.premium;
const withRanks = (list: LeaderboardEntry[]) => [...list].sort(byPremium).map((item, index) => ({ ...item, rank: index + 1 }));

/**
 * Builds every leaderboard number from one profiles + cases snapshot, so all
 * tabs (and the group total) agree. Production = AFYC-eligible cases credited
 * via credited_agent_id (fallback agent_id). All-time, as before.
 */
function buildLeaderboards(profiles: Profile[], cases: CaseRow[], currentUserCode: string) {
  const codeOf = (p: Profile) => (p.agent_code ?? "").trim();
  const profileCodes = new Set(profiles.map(codeOf));
  const stats = afycByAgent(cases);

  let orphanedCases = 0;
  let orphanedPremium = 0;
  let totalGroupCases = 0;
  for (const c of cases) {
    if (!isAFYCEligible(c.status)) continue;
    totalGroupCases += 1;
    if (!profileCodes.has(creditedAgent(c))) {
      orphanedCases += 1;
      orphanedPremium += premiumOf(c);
    }
  }

  const entries: LeaderboardEntry[] = profiles.map((p) => {
    const s = stats.get(codeOf(p)) ?? { afyc: 0, cases: 0 };
    return {
      rank: 0,
      name: p.full_name || "Unknown",
      agentCode: p.agent_code || "",
      cases: s.cases,
      premium: s.afyc,
      rank_title: p.rank || "Agent",
      isCurrentUser: !!currentUserCode && codeOf(p) === currentUserCode.trim(),
      leader_name: p.leader_name,
      introducer_name: p.introducer_name,
    };
  });

  // --- Hierarchy: each person has ONE parent (leader first, else introducer),
  // matched by agent code or normalised name, so nobody is counted twice. ---
  const nameToCode = new Map<string, string>();
  profiles.forEach((p) => {
    const n = normalizeName(p.full_name);
    if (n && !nameToCode.has(n)) nameToCode.set(n, codeOf(p));
  });
  const resolve = (ref: string | null | undefined): string | null => {
    const t = (ref ?? "").trim();
    if (!t) return null;
    if (profileCodes.has(t)) return t;
    return nameToCode.get(normalizeName(t)) ?? null;
  };
  const childrenOf = new Map<string, Profile[]>();
  profiles.forEach((p) => {
    const parent = resolve(p.leader_name) ?? resolve(p.introducer_name);
    if (!parent || parent === codeOf(p)) return;
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), p]);
  });

  const entryByCode = new Map(entries.map((e) => [e.agentCode.trim(), e]));
  const recruitedBy = (p: Profile) => p.introducer_name || p.leader_name;
  const toAgentEntry = (p: Profile): AgentEntry => {
    const e = entryByCode.get(codeOf(p))!;
    return { name: e.name, agentCode: e.agentCode, premium: e.premium, cases: e.cases, rank: e.rank_title, recruited_by: recruitedBy(p) };
  };
  const childrenIn = (code: string, cat: ReturnType<typeof rankCategory>) =>
    (childrenOf.get(code) ?? []).filter((c) => rankCategory(c.rank) === cat);

  // Individual rankings list ACTIVE people only (same rule as Live Rankings);
  // team totals below still include production by members who have since left.
  const activeIdx = new Set(profiles.map((p, i) => (isActiveAgent(p) ? i : -1)).filter((i) => i >= 0));
  const agmProfiles = profiles.filter((p) => rankCategory(p.rank) === "AGM" && isActiveAgent(p));
  const adProfiles = profiles.filter((p) => rankCategory(p.rank) === "AD" && isActiveAgent(p));

  const agmProductionList: AGMEntry[] = agmProfiles
    .map((p) => {
      const own = entryByCode.get(codeOf(p))!;
      const agents = childrenIn(codeOf(p), "AGENT").map(toAgentEntry);
      return {
        name: own.name,
        agentCode: own.agentCode,
        premium: own.premium + agents.reduce((s, a) => s + a.premium, 0),
        cases: own.cases + agents.reduce((s, a) => s + a.cases, 0),
        agents,
        recruited_by: recruitedBy(p),
      };
    })
    .sort(byPremium);

  const adProduction: ADProduction[] = adProfiles
    .map((p) => {
      const own = entryByCode.get(codeOf(p))!;
      // AGM entries here carry the AGM's OWN production; their agents are listed separately.
      const agms: AGMEntry[] = childrenIn(codeOf(p), "AGM").map((agm) => {
        const a = toAgentEntry(agm);
        return { name: a.name, agentCode: a.agentCode, premium: a.premium, cases: a.cases, agents: childrenIn(codeOf(agm), "AGENT").map(toAgentEntry), recruited_by: a.recruited_by };
      });
      const agents = childrenIn(codeOf(p), "AGENT").map(toAgentEntry);
      const agmsTotal = agms.reduce((sum, agm) => sum + agm.premium + agm.agents.reduce((s, a) => s + a.premium, 0), 0);
      const agmsCases = agms.reduce((sum, agm) => sum + agm.cases + agm.agents.reduce((s, a) => s + a.cases, 0), 0);
      return {
        adName: own.name,
        adCode: own.agentCode,
        totalPremium: own.premium + agents.reduce((s, a) => s + a.premium, 0) + agmsTotal,
        totalCases: own.cases + agents.reduce((s, a) => s + a.cases, 0) + agmsCases,
        agms,
        agents,
        recruited_by: recruitedBy(p),
      };
    })
    .sort((a, b) => b.totalPremium - a.totalPremium);

  const leaderboardData: Record<string, LeaderboardEntry[]> = {
    GAD: withRanks(entries.filter((_e, i) => activeIdx.has(i))),
    // AD tab shows each AD with their whole hierarchy's production.
    AD: adProduction.map((ad, index) => ({
      rank: index + 1,
      name: ad.adName,
      agentCode: ad.adCode,
      cases: ad.totalCases,
      premium: ad.totalPremium,
      rank_title: "AD",
      isCurrentUser: !!currentUserCode && currentUserCode.trim() === ad.adCode.trim(),
    })),
    AGM: withRanks(entries.filter((_e, i) => activeIdx.has(i) && rankCategory(profiles[i].rank) === "AGM")),
    Agt: withRanks(entries.filter((_e, i) => activeIdx.has(i) && rankCategory(profiles[i].rank) === "AGENT")),
  };

  return {
    leaderboardData,
    adProduction,
    agmProductionList,
    totalGroupProduction: totalAFYC(cases),
    totalGroupCases,
    orphanedCases,
    orphanedPremium,
    dbStats: {
      total: cases.length,
      withPremium: cases.filter((c) => premiumOf(c) > 0).length,
      withoutPremium: cases.filter((c) => premiumOf(c) <= 0).length,
    },
    activeMembersCount: profiles.filter(isActiveAgent).length,
  };
}

/** AFYC trend in Malaysia time: last 7 days, last 6 months or last 3 years. */
function buildProductionTrend(cases: CaseRow[], timeFilter: TimeFilter): ProductionData[] {
  const eligible = cases.filter((c) => isAFYCEligible(c.status));
  const today = mytToday();
  const buckets: { period: string; range: { start: Date; end: Date } }[] = [];

  if (timeFilter === "month") {
    for (let i = 5; i >= 0; i--) {
      const range = mytMonthRange(today.year, today.month - i);
      const p = mytParts(range.start);
      buckets.push({ period: `${MONTHS[p.month]} ${p.year}`, range });
    }
  } else if (timeFilter === "day") {
    for (let i = 6; i >= 0; i--) {
      const range = { start: mytMidnight(today.year, today.month, today.day - i), end: mytMidnight(today.year, today.month, today.day - i + 1) };
      const p = mytParts(range.start);
      buckets.push({ period: `${String(p.day).padStart(2, "0")} ${MONTHS[p.month]}`, range });
    }
  } else {
    for (let i = 2; i >= 0; i--) {
      const year = today.year - i;
      buckets.push({ period: year.toString(), range: mytYearRange(year) });
    }
  }

  return buckets.map(({ period, range }) => ({
    period,
    total: totalAFYC(eligible.filter((c) => inPeriod(c, range))),
  }));
}

export default function Leaderboards() {
  const { user, isLoading, isAdmin, profile } = useAuth();
  const [activeCategory, setActiveCategory] = useState("GAD");
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [selectedAD, setSelectedAD] = useState<ADProduction | null>(null);
  const [selectedAGM, setSelectedAGM] = useState<AGMEntry | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [agmDialogOpen, setAgmDialogOpen] = useState(false);
  const [timeFilter, setTimeFilter] = useState<TimeFilter>("month");
  // The agent code linked to this login (profiles.id = auth user id), if any.
  const currentUserCode = profile?.agent_code?.trim() ?? "";
  const [exporting, setExporting] = useState(false);

  // Load profiles + cases ONCE (all pages) after auth settles; ignore stale responses.
  useEffect(() => {
    if (isLoading || !user) return;
    let cancelled = false;

    const fetchRealLeaderboard = async () => {
      try {
        setLoadingData(true);
        const [profilesData, casesData] = await Promise.all([
          fetchAll(() => supabase.from('profiles').select(PROFILE_COLUMNS).order('id')),
          fetchAll(() =>
            supabase
              .from('cases')
              .select('id, premium, status, agent_id, credited_agent_id, submission_date_timestamp, enforce_date')
              .order('id'),
          ),
        ]);
        if (cancelled) return;
        setProfiles(profilesData);
        setCases(casesData);
      } catch (err) {
        console.error("Error fetching leaderboard:", err);
        if (!cancelled) toast.error(`Could not load leaderboard: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        if (!cancelled) setLoadingData(false);
      }
    };

    fetchRealLeaderboard();
    return () => {
      cancelled = true;
    };
  }, [user, isLoading]);

  // Everything below is derived, so it updates when currentUserCode arrives.
  const {
    leaderboardData,
    adProduction,
    agmProductionList,
    totalGroupProduction,
    totalGroupCases,
    orphanedCases,
    orphanedPremium,
    dbStats,
    activeMembersCount,
  } = useMemo(() => buildLeaderboards(profiles, cases, currentUserCode), [profiles, cases, currentUserCode]);

  const productionData = useMemo(() => buildProductionTrend(cases, timeFilter), [cases, timeFilter]);

  const scrollToUser = () => {
    const userElement = document.getElementById(`user-${currentUserCode}`);
    if (!userElement) {
      toast.info("You are not listed in this tab and period. Try another rank tab or time period.");
      return;
    }
    {
      userElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
      userElement.classList.add('ring-2', 'ring-primary', 'ring-offset-2');
      setTimeout(() => {
        userElement.classList.remove('ring-2', 'ring-primary', 'ring-offset-2');
      }, 2000);
    }
  };

  const handleExportStyledExcel = async () => {
    setExporting(true);

    try {
      const XLSX = await import("xlsx"); // loaded only when exporting
      const wb = XLSX.utils.book_new();
      const currentData = leaderboardData[activeCategory] || [];
      const categoryLabel = rankCategories.find(c => c.id === activeCategory)?.label || activeCategory;
      const categoryDesc = rankCategories.find(c => c.id === activeCategory)?.description || "";

      // ===== SHEET 1: Cover Page =====
      const coverData = [
        ["SUPERACHIEVER"],
        [`${categoryLabel} Leaderboard Report`],
        [""],
        [`Report Generated: ${format(new Date(), "dd MMMM yyyy, HH:mm:ss")}`],
        [""],
        ["Report Information"],
        [`Category: ${categoryLabel}`],
        [`Description: ${categoryDesc}`],
        [`Total Participants: ${currentData.length}`],
        [`Total Cases: ${currentData.reduce((sum, entry) => sum + entry.cases, 0)}`],
        [`Total AFYC: ${formatAFYC(currentData.reduce((sum, entry) => sum + entry.premium, 0))}`],
        [""],
        ["Prepared by: SuperAchiever System"],
        ["This report is auto-generated by SuperAchiever Data Management System"],
      ];
      
      const wsCover = XLSX.utils.aoa_to_sheet(coverData);
      wsCover['!cols'] = [{ wch: 50 }];
      XLSX.utils.book_append_sheet(wb, wsCover, "Cover");

      // ===== SHEET 2: Leaderboard Data =====
      const exportData = currentData.map((entry, index) => ({
        "Rank": entry.rank,
        "Name": entry.name,
        "Agent Code": entry.agentCode,
        "Rank Title": entry.rank_title,
        "Total Cases": entry.cases,
        "Total AFYC (RM)": entry.premium.toFixed(0),
        "Recruited By": entry.leader_name || entry.introducer_name || "N/A",
      }));

      const wsData = XLSX.utils.json_to_sheet(exportData);
      wsData['!cols'] = [
        { wch: 8 },   // Rank
        { wch: 30 },  // Name
        { wch: 15 },  // Agent Code
        { wch: 20 },  // Rank Title
        { wch: 12 },  // Total Cases
        { wch: 18 },  // Total AFYC
        { wch: 25 },  // Recruited By
      ];
      XLSX.utils.book_append_sheet(wb, wsData, `${categoryLabel} Leaderboard`);

      // ===== SHEET 3: Summary Statistics =====
      const topPerformers = currentData.slice(0, 10);
      const summaryData = [
        { "Metric": "Leaderboard Summary", "Value": "" },
        { "Metric": "Report Date", "Value": format(new Date(), "dd MMMM yyyy") },
        { "Metric": "Category", "Value": categoryLabel },
        { "Metric": "", "Value": "" },
        { "Metric": "Overall Statistics", "Value": "" },
        { "Metric": "Total Participants", "Value": currentData.length },
        { "Metric": "Total Cases", "Value": currentData.reduce((sum, entry) => sum + entry.cases, 0) },
        { "Metric": "Total AFYC", "Value": formatAFYC(currentData.reduce((sum, entry) => sum + entry.premium, 0)) },
        { "Metric": "Average Cases per Participant", "Value": (currentData.reduce((sum, entry) => sum + entry.cases, 0) / currentData.length).toFixed(1) },
        { "Metric": "Average AFYC per Participant", "Value": formatAFYC(currentData.reduce((sum, entry) => sum + entry.premium, 0) / currentData.length) },
        { "Metric": "", "Value": "" },
        { "Metric": "Top 10 Performers", "Value": "" },
      ];
      
      topPerformers.forEach((performer, idx) => {
        summaryData.push(
          { "Metric": `  #${performer.rank} ${performer.name}`, "Value": `${formatAFYC(performer.premium)} AFYC (${performer.cases} cases)` }
        );
      });
      
      const wsSummary = XLSX.utils.json_to_sheet(summaryData);
      wsSummary['!cols'] = [{ wch: 35 }, { wch: 30 }];
      XLSX.utils.book_append_sheet(wb, wsSummary, "Summary");

      // ===== SHEET 4: Performance Distribution (if data available) =====
      if (currentData.length > 0) {
        const premiumRanges = [
          { range: "0 - 10,000", min: 0, max: 10000, count: 0 },
          { range: "10,001 - 50,000", min: 10001, max: 50000, count: 0 },
          { range: "50,001 - 100,000", min: 50001, max: 100000, count: 0 },
          { range: "100,001 - 500,000", min: 100001, max: 500000, count: 0 },
          { range: "500,001+", min: 500001, max: Infinity, count: 0 },
        ];
        
        currentData.forEach(entry => {
          for (const range of premiumRanges) {
            if (entry.premium >= range.min && entry.premium <= range.max) {
              range.count++;
              break;
            }
          }
        });
        
        const distributionData = premiumRanges.map(range => ({
          "AFYC Range": range.range,
          "Number of Participants": range.count,
          "Percentage": `${((range.count / currentData.length) * 100).toFixed(1)}%`,
        }));
        
        const wsDistribution = XLSX.utils.json_to_sheet(distributionData);
        wsDistribution['!cols'] = [{ wch: 25 }, { wch: 20 }, { wch: 15 }];
        XLSX.utils.book_append_sheet(wb, wsDistribution, "Performance Distribution");
      }

      // Generate filename
      const dateStr = format(new Date(), "yyyyMMdd_HHmm");
      const filename = `SuperAchiever_${categoryLabel}_Leaderboard_${dateStr}.xlsx`;

      XLSX.writeFile(wb, filename);
      
      toast.success(`Exported ${categoryLabel} leaderboard to beautifully formatted Excel`);
    } catch (error) {
      console.error("Export error:", error);
      toast.error("Failed to export leaderboard");
    } finally {
      setExporting(false);
    }
  };

  const handleExportCSV = () => {
    const currentData = leaderboardData[activeCategory] || [];
    const headers = ["Rank", "Name", "Agent Code", "Rank Title", "Total Cases", "Total AFYC"];
    const csvContent = [
      headers.join(","),
      ...currentData.map(entry => [
        entry.rank, 
        `"${entry.name}"`, 
        entry.agentCode, 
        `"${entry.rank_title}"`,
        entry.cases, 
        entry.premium.toFixed(0),
      ].join(","))
    ].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${activeCategory}_Leaderboard_${format(new Date(), "yyyyMMdd")}.csv`;
    link.click();
    toast.success(`Exported ${categoryLabel} leaderboard to CSV`);
  };

  if (isLoading) return <div className="min-h-screen flex items-center justify-center bg-background"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  if (!user) return <Navigate to="/auth" replace />;

  const currentData = leaderboardData[activeCategory] || [];
  const categoryLabel = rankCategories.find(c => c.id === activeCategory)?.label || activeCategory;

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <PageHeader
          title="Leaderboards"
          icon={Trophy}
          description="Rankings from the latest uploaded cases, with production credited up the hierarchy"
          actions={
            <>
              {currentUserCode && (
                <Button variant="outline" onClick={scrollToUser} className="gap-2" aria-label="Jump to me">
                  <UserCircle className="h-4 w-4 text-primary" />
                  Jump to Me
                </Button>
              )}
              {isAdmin && currentData.length > 0 && (
                <>
                  <Button onClick={handleExportStyledExcel} disabled={exporting} className="gap-2" aria-label="Export Excel">
                    {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
                    <span className="hidden sm:inline">Export Excel</span>
                  </Button>
                  <Button onClick={handleExportCSV} variant="outline" className="gap-2" aria-label="Export CSV">
                    <Download className="h-4 w-4" />
                    <span className="hidden sm:inline">Export CSV</span>
                  </Button>
                </>
              )}
            </>
          }
        />

        <Tabs value={activeCategory} onValueChange={setActiveCategory}>
          <TabsList className="grid w-full grid-cols-4 lg:w-auto lg:inline-flex">
            {rankCategories.map((cat) => (
              <TabsTrigger key={cat.id} value={cat.id} className="gap-2 px-2 sm:px-3">
                {cat.id === "GAD" ? <Building2 className="hidden h-4 w-4 sm:block" /> : <Users className="hidden h-4 w-4 sm:block" />}
                {cat.label}
              </TabsTrigger>
            ))}
          </TabsList>

          {rankCategories.map((cat) => (
            <TabsContent key={cat.id} value={cat.id} className="mt-6">
              {loadingData ? (
                <div className="flex flex-col items-center justify-center py-20">
                  <Loader2 className="h-10 w-10 animate-spin text-primary mb-4" />
                  <p className="text-muted-foreground">Calculating rankings...</p>
                </div>
              ) : cat.id === "GAD" ? (
                <div className="space-y-6">
                  {/* Database Statistics */}
                  <Card className="rounded-2xl bg-blue-50 border-blue-200">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-lg flex items-center gap-2 text-blue-700">
                        <Info className="h-5 w-5" />
                        Database Statistics
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="grid grid-cols-3 gap-2 text-xs sm:gap-4 sm:text-sm">
                        <div><p className="text-blue-600 font-medium">Total Cases</p><p className="text-xl font-bold text-blue-800">{dbStats.total}</p></div>
                        <div><p className="text-green-600 font-medium">With Premium</p><p className="text-xl font-bold text-green-800">{dbStats.withPremium}</p></div>
                        <div><p className="text-orange-600 font-medium">Zero Premium</p><p className="text-xl font-bold text-orange-800">{dbStats.withoutPremium}</p></div>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Total Production Card - Now only shows Approved + Pending (excludes Declined/Cancelled) */}
                  <Card className="rounded-2xl bg-gradient-to-br from-primary/10 to-primary/5 border-primary/20">
                    <CardContent className="p-4 sm:p-8">
                      <div className="grid gap-4 md:grid-cols-2 md:gap-8">
                        <div>
                          <p className="text-sm font-medium text-primary/80 mb-2">Total Group Production</p>
                          <p className="break-words text-2xl font-bold text-primary sm:text-4xl">{formatAFYC(totalGroupProduction)} AFYC</p>
                          <p className="text-sm text-muted-foreground mt-2">Across {totalGroupCases} active cases (Approved + Pending)</p>
                        </div>
                        <div>
                          <p className="text-sm font-medium text-primary/80 mb-2">Active Members</p>
                          <p className="text-2xl font-bold text-primary sm:text-4xl">{activeMembersCount}</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Unattributed Production */}
                  {orphanedCases > 0 && (
                    <Card className="rounded-2xl border-2 border-orange-200 bg-orange-50/50">
                      <CardHeader className="pb-2"><CardTitle className="text-lg flex items-center gap-2 text-orange-700"><AlertCircle className="h-5 w-5" />Unattributed Production</CardTitle></CardHeader>
                      <CardContent><div className="flex flex-col gap-2 rounded-xl bg-white/50 p-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-sm font-medium text-orange-700">Cases without Agent Profiles</p><p className="text-xs text-orange-600 mt-1">These cases exist but are not linked to any agent profile</p></div><div className="sm:text-right"><p className="text-lg font-bold text-orange-700">{formatAFYC(orphanedPremium)} AFYC</p><p className="text-xs text-orange-600">{orphanedCases} cases</p></div></div></CardContent>
                    </Card>
                  )}

                  {/* Production Graph */}
                  <Card className="rounded-2xl">
                    <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
                      <CardTitle className="text-lg">Production Trend</CardTitle>
                      <Select value={timeFilter} onValueChange={(value) => setTimeFilter(value as TimeFilter)}>
                        <SelectTrigger className="w-[120px]"><Calendar className="h-4 w-4 mr-2" /><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="day">Daily</SelectItem><SelectItem value="month">Monthly</SelectItem><SelectItem value="year">Yearly</SelectItem></SelectContent>
                      </Select>
                    </CardHeader>
                    <CardContent className="px-2 sm:px-6"><div className="h-64 lg:h-80"><ResponsiveContainer width="100%" height="100%"><LineChart data={productionData} margin={{ left: -12, right: 8 }}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="period" tick={{ fontSize: 11 }} minTickGap={12} /><YAxis tick={{ fontSize: 11 }} width={56} /><Tooltip formatter={(value: number | string) => [`${formatAFYC(Number(value))} AFYC`, 'Production']} /><Legend /><Line type="monotone" dataKey="total" stroke="#8884d8" name="Total Production" strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} /></LineChart></ResponsiveContainer></div></CardContent>
                  </Card>

                  {/* AD Production List */}
                  <Card className="rounded-2xl">
                    <CardHeader><CardTitle className="text-lg">AD Production Summary (Includes recruited AGMs + Agents)</CardTitle></CardHeader>
                    <CardContent>
                      <div className="space-y-3">
                        {adProduction.length === 0 ? <div className="text-center py-8 text-muted-foreground">No AD data available</div> : 
                          adProduction.map((ad, index) => (
                            <div key={ad.adCode} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") { setSelectedAD(ad); setDialogOpen(true); } }} className="flex items-center gap-3 p-3 sm:gap-4 sm:p-4 rounded-xl border bg-card hover:bg-accent/5 cursor-pointer transition-all" onClick={() => { setSelectedAD(ad); setDialogOpen(true); }}>
                              <div className="flex w-8 shrink-0 items-center justify-center">{getRankIcon(index + 1)}</div>
                              <div className="hidden h-10 w-10 shrink-0 rounded-full bg-primary/10 items-center justify-center font-bold text-primary sm:flex">{ad.adName.charAt(0)}</div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-bold">{ad.adName}</p>
                                <p className="text-xs text-muted-foreground font-mono">{ad.adCode}</p>
                              </div>
                              <div className="shrink-0 text-right">
                                <p className="text-sm font-bold text-primary">{formatAFYC(ad.totalPremium)} AFYC</p>
                                <p className="text-xs text-muted-foreground">{ad.totalCases} cases<span className="hidden sm:inline"> • {ad.agms.length} AGMs • {ad.agents.length} agents</span></p>
                              </div>
                              <ChevronRight className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block" />
                            </div>
                          ))
                        }
                      </div>
                    </CardContent>
                  </Card>
                </div>
              ) : cat.id === "AD" ? (
                <div className="grid gap-6 lg:grid-cols-3">
                  <div className="lg:col-span-3">
                    <Card className="rounded-2xl shadow-soft overflow-hidden border-none bg-gradient-to-br from-slate-50 to-slate-100">
                      <div className="bg-primary/5 p-4 border-b"><h3 className="font-semibold text-primary">{cat.description} Rankings</h3></div>
                      <CardContent className="p-4 sm:p-8">
                        <div className="mb-4 flex flex-row items-end justify-center gap-3 sm:gap-8">
                          {currentData[1] && (
                            <div className="flex min-w-0 flex-col items-center">
                              <div className="h-14 w-14 sm:h-20 sm:w-20 rounded-full bg-slate-200 flex items-center justify-center text-slate-700 font-bold text-lg sm:text-xl mb-2 border-4 border-white shadow-md">
                                {currentData[1].name.charAt(0)}
                              </div>
                              <Medal className="h-6 w-6 text-slate-400 mb-1" />
                              <p className="font-semibold text-sm truncate max-w-[84px] sm:max-w-[120px]">{currentData[1].name}</p>
                              <p className="text-[10px] font-bold text-slate-400 mb-2">{currentData[1].agentCode}</p>
                              <div className="bg-white/80 backdrop-blur px-3 py-1 rounded-full text-[11px] sm:text-xs font-bold border whitespace-nowrap">
                                {formatAFYC(currentData[1].premium)} AFYC
                              </div>
                            </div>
                          )}

                          {currentData[0] && (
                            <div className="flex min-w-0 flex-col items-center pb-6">
                              <div className="h-20 w-20 sm:h-28 sm:w-28 rounded-full bg-primary flex items-center justify-center text-white font-bold text-2xl sm:text-3xl mb-2 border-4 border-white shadow-xl ring-4 ring-primary/10">
                                {currentData[0].name.charAt(0)}
                              </div>
                              <Crown className="h-8 w-8 sm:h-10 sm:w-10 text-yellow-500 mb-1" />
                              <p className="font-bold text-lg truncate max-w-[100px] sm:max-w-[150px]">{currentData[0].name}</p>
                              <p className="text-xs font-bold text-slate-400 mb-3">{currentData[0].agentCode}</p>
                              <div className="bg-primary px-3 py-1.5 sm:px-4 sm:py-2 rounded-xl text-xs sm:text-sm font-bold text-white shadow-lg whitespace-nowrap">
                                {formatAFYC(currentData[0].premium)} AFYC
                              </div>
                            </div>
                          )}

                          {currentData[2] && (
                            <div className="flex min-w-0 flex-col items-center">
                              <div className="h-14 w-14 sm:h-20 sm:w-20 rounded-full bg-orange-50 flex items-center justify-center text-orange-700 font-bold text-lg sm:text-xl mb-2 border-4 border-white shadow-md">
                                {currentData[2].name.charAt(0)}
                              </div>
                              <Award className="h-6 w-6 text-orange-400 mb-1" />
                              <p className="font-semibold text-sm truncate max-w-[84px] sm:max-w-[120px]">{currentData[2].name}</p>
                              <p className="text-[10px] font-bold text-slate-400 mb-2">{currentData[2].agentCode}</p>
                              <div className="bg-white/80 backdrop-blur px-3 py-1 rounded-full text-[11px] sm:text-xs font-bold border whitespace-nowrap">
                                {formatAFYC(currentData[2].premium)} AFYC
                              </div>
                            </div>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  </div>

                  <Card className="rounded-2xl lg:col-span-3 shadow-soft border-none">
                    <CardHeader><CardTitle className="text-lg">Full AD Leaderboard (Includes Hierarchy)</CardTitle></CardHeader>
                    <CardContent className="space-y-3">
                      {currentData.length === 0 ? (
                        <div className="text-center py-8 text-muted-foreground">No AD data available</div>
                      ) : (
                        currentData.map((entry) => (
                          <div
                            id={`user-${entry.agentCode}`}
                            key={entry.agentCode}
                            className={cn(
                              "flex items-center gap-3 rounded-xl border p-3 sm:gap-4 sm:p-4 transition-all hover:translate-x-1 scroll-mt-20",
                              entry.isCurrentUser ? "bg-primary/10 border-primary ring-1 ring-primary/20" : "bg-card border-slate-100",
                              entry.rank <= 3 && !entry.isCurrentUser && "bg-primary/[0.02] border-primary/10"
                            )}
                          >
                            <div className="flex w-7 shrink-0 items-center justify-center text-sm font-bold text-muted-foreground">
                              {entry.rank}.
                            </div>
                            <div className="hidden h-10 w-10 shrink-0 rounded-full bg-muted items-center justify-center font-bold text-muted-foreground sm:flex">
                              {entry.name.charAt(0)}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className={cn("font-bold truncate text-sm uppercase", entry.isCurrentUser && "text-primary")}>
                                {entry.name} {entry.isCurrentUser && "(You)"}
                              </p>
                              <div className="flex items-center gap-2">
                                <p className="text-[10px] text-muted-foreground font-bold uppercase tracking-widest">{entry.agentCode}</p>
                                <span className="text-[10px] bg-primary/10 text-primary px-1.5 py-0.5 rounded-full">{entry.rank_title}</span>
                              </div>
                            </div>
                            <div className="shrink-0 text-right">
                              <p className="text-sm font-bold">
                                {formatAFYC(entry.premium)} <span className="text-[10px] text-primary">AFYC</span>
                              </p>
                              <p className="text-[10px] text-muted-foreground font-bold uppercase">{entry.cases} cases</p>
                            </div>
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>
                </div>
              ) : cat.id === "AGM" ? (
                <div className="grid gap-6 lg:grid-cols-3">
                  <div className="lg:col-span-3">
                    <Card className="rounded-2xl shadow-soft overflow-hidden border-none bg-gradient-to-br from-slate-50 to-slate-100">
                      <div className="bg-primary/5 p-4 border-b"><h3 className="font-semibold text-primary">{cat.description}</h3></div>
                      <CardContent className="p-4 sm:p-8">
                        <div className="mb-4 flex flex-row items-end justify-center gap-3 sm:gap-8">
                          {agmProductionList[1] && (<div className="flex min-w-0 flex-col items-center"><div className="h-14 w-14 sm:h-20 sm:w-20 rounded-full bg-slate-200 flex items-center justify-center text-slate-700 font-bold text-lg sm:text-xl mb-2 border-4 border-white shadow-md">{agmProductionList[1].name.charAt(0)}</div><Medal className="h-6 w-6 text-slate-400 mb-1" /><p className="font-semibold text-sm truncate max-w-[84px] sm:max-w-[120px]">{agmProductionList[1].name}</p><p className="text-[10px] font-bold text-slate-400 mb-2">{agmProductionList[1].agentCode}</p><div className="bg-white/80 backdrop-blur px-3 py-1 rounded-full text-[11px] sm:text-xs font-bold border whitespace-nowrap">{formatAFYC(agmProductionList[1].premium)} AFYC</div></div>)}
                          {agmProductionList[0] && (<div className="flex min-w-0 flex-col items-center pb-6"><div className="h-20 w-20 sm:h-28 sm:w-28 rounded-full bg-primary flex items-center justify-center text-white font-bold text-2xl sm:text-3xl mb-2 border-4 border-white shadow-xl ring-4 ring-primary/10">{agmProductionList[0].name.charAt(0)}</div><Crown className="h-8 w-8 sm:h-10 sm:w-10 text-yellow-500 mb-1" /><p className="font-bold text-lg truncate max-w-[100px] sm:max-w-[150px]">{agmProductionList[0].name}</p><p className="text-xs font-bold text-slate-400 mb-3">{agmProductionList[0].agentCode}</p><div className="bg-primary px-3 py-1.5 sm:px-4 sm:py-2 rounded-xl text-xs sm:text-sm font-bold text-white shadow-lg whitespace-nowrap">{formatAFYC(agmProductionList[0].premium)} AFYC</div></div>)}
                          {agmProductionList[2] && (<div className="flex min-w-0 flex-col items-center"><div className="h-14 w-14 sm:h-20 sm:w-20 rounded-full bg-orange-50 flex items-center justify-center text-orange-700 font-bold text-lg sm:text-xl mb-2 border-4 border-white shadow-md">{agmProductionList[2].name.charAt(0)}</div><Award className="h-6 w-6 text-orange-400 mb-1" /><p className="font-semibold text-sm truncate max-w-[84px] sm:max-w-[120px]">{agmProductionList[2].name}</p><p className="text-[10px] font-bold text-slate-400 mb-2">{agmProductionList[2].agentCode}</p><div className="bg-white/80 backdrop-blur px-3 py-1 rounded-full text-[11px] sm:text-xs font-bold border whitespace-nowrap">{formatAFYC(agmProductionList[2].premium)} AFYC</div></div>)}
                        </div>
                      </CardContent>
                    </Card>
                  </div>

                  <Card className="rounded-2xl lg:col-span-3 shadow-soft border-none">
                    <CardHeader><CardTitle className="text-lg">Full AGM Leaderboard (Includes recruited Agents)</CardTitle></CardHeader>
                    <CardContent className="space-y-3">
                      {agmProductionList.length === 0 ? (
                        <div className="text-center py-8 text-muted-foreground">No AGM data available</div>
                      ) : (
                        agmProductionList.map((agm, index) => (
                          <div key={agm.agentCode} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") { setSelectedAGM(agm); setAgmDialogOpen(true); } }} className="flex items-center gap-3 rounded-xl border p-3 sm:gap-4 sm:p-4 transition-all hover:translate-x-1 cursor-pointer" onClick={() => { setSelectedAGM(agm); setAgmDialogOpen(true); }}>
                            <div className="flex w-7 shrink-0 items-center justify-center text-sm font-bold text-muted-foreground">{index + 1}.</div>
                            <div className="hidden h-10 w-10 shrink-0 rounded-full bg-emerald-100 items-center justify-center font-bold text-emerald-700 sm:flex">{agm.name.charAt(0)}</div>
                            <div className="flex-1 min-w-0">
                              <p className="font-bold truncate text-sm uppercase">{agm.name}</p>
                              <div className="flex items-center gap-2">
                                <p className="text-[10px] text-muted-foreground font-bold uppercase tracking-widest">{agm.agentCode}</p>
                                <span className="text-[10px] bg-primary/10 text-primary px-1.5 py-0.5 rounded-full">AGM</span>
                              </div>
                              {agm.recruited_by && (
                                <div className="flex items-center gap-1 mt-0.5">
                                  <UserPlus className="h-2.5 w-2.5 text-emerald-500" />
                                  <p className="truncate text-[10px] text-emerald-600">↑ Recruited by: {agm.recruited_by}</p>
                                </div>
                              )}
                            </div>
                            <div className="shrink-0 text-right">
                              <p className="text-sm font-bold text-emerald-600">{formatAFYC(agm.premium)} AFYC</p>
                              <p className="text-[10px] text-muted-foreground font-bold uppercase">{agm.cases} cases<span className="hidden sm:inline"> • {agm.agents.length} agents</span></p>
                            </div>
                            <ChevronRight className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block" />
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>
                </div>
              ) : currentData.length === 0 ? (
                <div className="text-center py-20 bg-muted/20 rounded-2xl border-2 border-dashed">
                  <Trophy className="h-12 w-12 mx-auto mb-4 opacity-20" />
                  <p className="text-lg font-medium">No records found for this category</p>
                </div>
              ) : (
                <div className="grid gap-6 lg:grid-cols-3">
                  <div className="lg:col-span-3">
                    <Card className="rounded-2xl shadow-soft overflow-hidden border-none bg-gradient-to-br from-slate-50 to-slate-100">
                      <div className="bg-primary/5 p-4 border-b"><h3 className="font-semibold text-primary">{cat.description} Rankings</h3></div>
                      <CardContent className="p-4 sm:p-8">
                        <div className="mb-4 flex flex-row items-end justify-center gap-3 sm:gap-8">
                          {currentData[1] && (<div className="flex min-w-0 flex-col items-center"><div className="h-14 w-14 sm:h-20 sm:w-20 rounded-full bg-slate-200 flex items-center justify-center text-slate-700 font-bold text-lg sm:text-xl mb-2 border-4 border-white shadow-md">{currentData[1].name.charAt(0)}</div><Medal className="h-6 w-6 text-slate-400 mb-1" /><p className="font-semibold text-sm truncate max-w-[84px] sm:max-w-[120px]">{currentData[1].name}</p><p className="text-[10px] font-bold text-slate-400 mb-2">{currentData[1].agentCode}</p><div className="bg-white/80 backdrop-blur px-3 py-1 rounded-full text-[11px] sm:text-xs font-bold border whitespace-nowrap">{formatAFYC(currentData[1].premium)} AFYC</div></div>)}
                          {currentData[0] && (<div className="flex min-w-0 flex-col items-center pb-6"><div className="h-20 w-20 sm:h-28 sm:w-28 rounded-full bg-primary flex items-center justify-center text-white font-bold text-2xl sm:text-3xl mb-2 border-4 border-white shadow-xl ring-4 ring-primary/10">{currentData[0].name.charAt(0)}</div><Crown className="h-8 w-8 sm:h-10 sm:w-10 text-yellow-500 mb-1" /><p className="font-bold text-lg truncate max-w-[100px] sm:max-w-[150px]">{currentData[0].name}</p><p className="text-xs font-bold text-slate-400 mb-3">{currentData[0].agentCode}</p><div className="bg-primary px-3 py-1.5 sm:px-4 sm:py-2 rounded-xl text-xs sm:text-sm font-bold text-white shadow-lg whitespace-nowrap">{formatAFYC(currentData[0].premium)} AFYC</div></div>)}
                          {currentData[2] && (<div className="flex min-w-0 flex-col items-center"><div className="h-14 w-14 sm:h-20 sm:w-20 rounded-full bg-orange-50 flex items-center justify-center text-orange-700 font-bold text-lg sm:text-xl mb-2 border-4 border-white shadow-md">{currentData[2].name.charAt(0)}</div><Award className="h-6 w-6 text-orange-400 mb-1" /><p className="font-semibold text-sm truncate max-w-[84px] sm:max-w-[120px]">{currentData[2].name}</p><p className="text-[10px] font-bold text-slate-400 mb-2">{currentData[2].agentCode}</p><div className="bg-white/80 backdrop-blur px-3 py-1 rounded-full text-[11px] sm:text-xs font-bold border whitespace-nowrap">{formatAFYC(currentData[2].premium)} AFYC</div></div>)}
                        </div>
                      </CardContent>
                    </Card>
                  </div>

                  <Card className="rounded-2xl lg:col-span-3 shadow-soft border-none">
                    <CardHeader><CardTitle className="text-lg">Full Leaderboard</CardTitle></CardHeader>
                    <CardContent className="space-y-3">
                      {currentData.map((entry) => (
                        <div id={`user-${entry.agentCode}`} key={entry.agentCode} className={cn("flex items-center gap-3 rounded-xl border p-3 sm:gap-4 sm:p-4 transition-all hover:translate-x-1 scroll-mt-20", entry.isCurrentUser ? "bg-primary/10 border-primary ring-1 ring-primary/20" : "bg-card border-slate-100", entry.rank <= 3 && !entry.isCurrentUser && "bg-primary/[0.02] border-primary/10")}>
                          <div className="flex w-7 shrink-0 items-center justify-center text-sm font-bold text-muted-foreground">{entry.rank}.</div>
                          <div className="hidden h-10 w-10 shrink-0 rounded-full bg-muted items-center justify-center font-bold text-muted-foreground sm:flex">{entry.name.charAt(0)}</div>
                          <div className="flex-1 min-w-0">
                            <p className={cn("font-bold truncate text-sm uppercase", entry.isCurrentUser && "text-primary")}>{entry.name} {entry.isCurrentUser && "(You)"}</p>
                            <div className="flex items-center gap-2">
                              <p className="text-[10px] text-muted-foreground font-bold uppercase tracking-widest">{entry.agentCode}</p>
                              <span className="text-[10px] bg-primary/10 text-primary px-1.5 py-0.5 rounded-full">{entry.rank_title}</span>
                            </div>
                            {(entry.leader_name || entry.introducer_name) && (
                              <div className="flex items-center gap-1 mt-0.5">
                                <UserPlus className="h-2.5 w-2.5 text-emerald-500" />
                                <p className="truncate text-[10px] text-emerald-600">↑ Recruited by: {entry.leader_name || entry.introducer_name}</p>
                              </div>
                            )}
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="text-sm font-bold">{formatAFYC(entry.premium)} <span className="text-[10px] text-primary">AFYC</span></p>
                            <p className="text-[10px] text-muted-foreground font-bold uppercase">{entry.cases} cases</p>
                          </div>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                </div>
              )}
            </TabsContent>
          ))}
        </Tabs>

        {/* AD Details Dialog */}
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-4xl">
            <DialogHeader><DialogTitle className="flex items-center gap-2 pr-6 text-left"><Building2 className="h-5 w-5 shrink-0" />{selectedAD?.adName} - Agency Details (Includes recruited AGMs + Agents)</DialogTitle></DialogHeader>
            {selectedAD && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:gap-4">
                  <Card className="rounded-2xl"><CardContent className="p-3 sm:p-4"><p className="text-xs text-muted-foreground sm:text-sm">Total Production</p><p className="text-xl font-bold text-primary sm:text-2xl">{formatAFYC(selectedAD.totalPremium)} AFYC</p></CardContent></Card>
                  <Card className="rounded-2xl"><CardContent className="p-3 sm:p-4"><p className="text-xs text-muted-foreground sm:text-sm">Total Cases</p><p className="text-xl font-bold text-primary sm:text-2xl">{selectedAD.totalCases}</p></CardContent></Card>
                </div>
                
                {selectedAD.agms.length > 0 && (
                  <div className="border rounded-lg">
                    <div className="bg-primary/10 p-3 border-b"><h4 className="font-semibold text-primary">AGMs Under {selectedAD.adName}</h4></div>
                    <div className="divide-y max-h-[300px] overflow-y-auto">
                      {selectedAD.agms.map((agm, idx) => (
                        <div key={idx} role="button" tabIndex={0} className="p-3 hover:bg-muted/30 cursor-pointer" onClick={() => { setSelectedAGM(agmProductionList.find((a) => a.agentCode === agm.agentCode) ?? agm); setAgmDialogOpen(true); }}>
                          <div className="flex justify-between items-center">
                            <div>
                              <p className="font-medium">{agm.name}</p>
                              <p className="text-xs text-muted-foreground font-mono">{agm.agentCode}</p>
                              <p className="text-xs text-muted-foreground mt-1">{agm.agents.length} agents under this AGM</p>
                            </div>
                            <div className="text-right">
                              <p className="text-sm font-bold text-primary">{formatAFYC(agm.premium + agm.agents.reduce((s, a) => s + a.premium, 0))} AFYC</p>
                              <p className="text-xs text-muted-foreground">{agm.cases + agm.agents.reduce((s, a) => s + a.cases, 0)} cases</p>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                
                {selectedAD.agents.length > 0 && (
                  <div className="border rounded-lg overflow-x-auto">
                    <div className="min-w-[520px]">
                    <div className="bg-muted/50 p-3 border-b"><div className="grid grid-cols-12 gap-2 text-sm font-medium"><div className="col-span-3">Agent Name</div><div className="col-span-2">Agent Code</div><div className="col-span-2">Rank</div><div className="col-span-2 text-right">Cases</div><div className="col-span-3 text-right">Production</div></div></div>
                    <div className="divide-y max-h-[300px] overflow-y-auto">
                      {selectedAD.agents.map((agent, idx) => (
                        <div key={idx} className="p-3 hover:bg-muted/30">
                          <div className="grid grid-cols-12 gap-2 text-sm">
                            <div className="col-span-3 font-medium truncate">{agent.name}</div>
                            <div className="col-span-2 font-mono text-xs text-muted-foreground">{agent.agentCode}</div>
                            <div className="col-span-2 text-xs"><span className="bg-primary/10 text-primary px-1.5 py-0.5 rounded-full text-[10px]">{agent.rank}</span></div>
                            <div className="col-span-2 text-right font-bold">{agent.cases}</div>
                            <div className="col-span-3 text-right font-bold text-primary">{formatAFYC(agent.premium)}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* AGM Details Dialog */}
        <Dialog open={agmDialogOpen} onOpenChange={setAgmDialogOpen}>
          <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-3xl">
            <DialogHeader><DialogTitle className="flex items-center gap-2 pr-6 text-left"><Building2 className="h-5 w-5 shrink-0 text-emerald-600" />{selectedAGM?.name} - AGM Details (Recruited Agents)</DialogTitle></DialogHeader>
            {selectedAGM && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:gap-4">
                  <Card className="rounded-2xl"><CardContent className="p-3 sm:p-4"><p className="text-xs text-muted-foreground sm:text-sm">Total Production (Including Agents)</p><p className="text-xl font-bold text-emerald-600 sm:text-2xl">{formatAFYC(selectedAGM.premium)} AFYC</p></CardContent></Card>
                  <Card className="rounded-2xl"><CardContent className="p-3 sm:p-4"><p className="text-xs text-muted-foreground sm:text-sm">Total Cases (Including Agents)</p><p className="text-xl font-bold text-emerald-600 sm:text-2xl">{selectedAGM.cases}</p></CardContent></Card>
                </div>
                
                {selectedAGM.recruited_by && (
                  <div className="bg-emerald-50 p-3 rounded-lg border border-emerald-200">
                    <div className="flex items-center gap-2">
                      <UserPlus className="h-4 w-4 text-emerald-600" />
                      <span className="text-sm font-medium text-emerald-800">Recruited by:</span>
                      <span className="text-sm text-emerald-700">{selectedAGM.recruited_by}</span>
                    </div>
                  </div>
                )}
                
                {selectedAGM.agents.length > 0 && (
                  <div className="border rounded-lg overflow-x-auto">
                    <div className="min-w-[520px]">
                    <div className="bg-muted/50 p-3 border-b"><div className="grid grid-cols-12 gap-2 text-sm font-medium"><div className="col-span-3">Agent Name</div><div className="col-span-2">Agent Code</div><div className="col-span-2">Rank</div><div className="col-span-2 text-right">Cases</div><div className="col-span-3 text-right">Production</div></div></div>
                    <div className="divide-y max-h-[300px] overflow-y-auto">
                      {selectedAGM.agents.map((agent, idx) => (
                        <div key={idx} className="p-3 hover:bg-muted/30">
                          <div className="grid grid-cols-12 gap-2 text-sm">
                            <div className="col-span-3 font-medium truncate">{agent.name}</div>
                            <div className="col-span-2 font-mono text-xs text-muted-foreground">{agent.agentCode}</div>
                            <div className="col-span-2 text-xs"><span className="bg-primary/10 text-primary px-1.5 py-0.5 rounded-full text-[10px]">{agent.rank}</span></div>
                            <div className="col-span-2 text-right font-bold">{agent.cases}</div>
                            <div className="col-span-3 text-right font-bold text-primary">{formatAFYC(agent.premium)}</div>
                          </div>
                          {agent.recruited_by && (
                            <div className="flex items-center gap-1 mt-1">
                              <UserPlus className="h-2 w-2 text-emerald-500" />
                              <p className="text-[11px] text-emerald-600">Recruited by: {agent.recruited_by}</p>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                    </div>
                  </div>
                )}
                
                {selectedAGM.agents.length === 0 && (
                  <div className="text-center py-8 text-muted-foreground">No direct agents recruited by this AGM</div>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </DashboardLayout>
  );
}