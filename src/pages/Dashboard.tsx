import { API_BASE_URL } from "@/lib/api";
import { useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { StatCard } from "@/components/ui/stat-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { PROFILE_COLUMNS } from "@/lib/profiles";
import type { Database } from "@/integrations/supabase/types";
import {
  FileText,
  CheckCircle2,
  Clock,
  TrendingUp,
  Loader2,
  Bell,
  Trophy,
  BarChart3,
  DollarSign,
  AlertCircle,
  Timer,
  Users,
  Zap,
  Calendar,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  AlertOctagon,
} from "lucide-react";
import { differenceInDays } from "date-fns";
import { SuperAchieverHeader } from "@/components/dashboard/SuperAchieverHeader";
import { StatCardDetail } from "@/components/dashboard/StatCardDetail";
import { LiveRankings } from "@/components/dashboard/LiveRankings";
import { isApproved, isDeclined, isPending } from "@/lib/caseStatus";
import { belongsTo, inPeriod, premiumOf, totalAFYC } from "@/lib/caseRules";
import { mytMonthRange, mytToday, mytYearRange, parseDbDate } from "@/lib/myTime";
import { isActiveAgent } from "@/lib/ranks";
import { fetchAll } from "@/lib/fetchAll";
import { CONTESTS, ContestData, type ContestResult, type QualityData, type Unit } from "@/lib/contests";
import { loadQualityData } from "@/lib/contestUploads";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type CaseData = Database["public"]["Tables"]["cases"]["Row"];
// Agents can't read emails (see lib/profiles.ts).
type Profile = Omit<Database["public"]["Tables"]["profiles"]["Row"], "email">;

interface Alert {
  id: string;
  policy_number: string;
  client_name: string;
  agent_id: string;
  status: string;
  remark: string | null;
  submission_date_timestamp: string;
  created_at: string;
}

interface StatDetail {
  title: string;
  value: string | number;
  subtitle?: string;
  details: { label: string; value: string | number }[];
}

// Helper functions
const formatAFYC = (value: number | null): string => {
  if (!value || value === 0) return "0 AFYC";
  return `${value.toLocaleString('en-MY', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  })} AFYC`;
};

const formatNumber = (value: number): string => {
  return value.toLocaleString('en-MY');
};

const sumPremium = (list: CaseData[]) => list.reduce((s, c) => s + premiumOf(c), 0);

/** Approved / pending / declined split of the cases that count in a period. */
function summarizePeriod(cases: CaseData[], range: { start: Date; end: Date }) {
  const inRangeCases = cases.filter((c) => inPeriod(c, range));
  const approvedCases = inRangeCases.filter((c) => isApproved(c.status));
  const pendingCases = inRangeCases.filter((c) => isPending(c.status));
  const declinedCases = inRangeCases.filter((c) => isDeclined(c.status));
  return {
    // Total = every case in the period (approved + pending + declined + other),
    // matching "Total Cases" on the Cases page.
    totalCount: inRangeCases.length,
    approved: approvedCases.length,
    pending: pendingCases.length,
    declined: declinedCases.length,
    approvedPremium: sumPremium(approvedCases),
    pendingPremium: sumPremium(pendingCases),
    // AFYC = approved + pending only.
    totalPremium: totalAFYC(inRangeCases),
  };
}

const profileStatus = (p: Profile) => (p.status ?? "").trim().toLowerCase();

// Month options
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

export default function Dashboard() {
  const { user, isLoading, isAdmin } = useAuth();
  const navigate = useNavigate();
  // Every case (rankings need everyone); "my cases" are derived below.
  const [allCases, setAllCases] = useState<CaseData[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [contestQuality, setContestQuality] = useState<Map<string, QualityData>>(new Map());
  const [loadingData, setLoadingData] = useState(true);
  const [lastUploadDate, setLastUploadDate] = useState<string | null>(null);
  const [selectedStat, setSelectedStat] = useState<StatDetail | null>(null);
  const [apiConnected, setApiConnected] = useState(false);
  
  // Filter mode
  const [filterMode, setFilterMode] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState<number>(mytToday().month);
  const [selectedYear, setSelectedYear] = useState<number>(mytToday().year);
  
  const [currentUserCode, setCurrentUserCode] = useState<string>("");

  // Reporting period (Malaysia time). Filter mode = selected month/year.
  const today = mytToday();
  const currentYear = filterMode ? selectedYear : today.year;
  const currentMonth = filterMode ? selectedMonth : today.month;

  // Load data once auth (incl. role) is settled. Everyone gets the full case list;
  // responses for a previous user are ignored.
  useEffect(() => {
    if (isLoading || !user) return;
    let cancelled = false;

    const fetchDashboardData = async () => {
      try {
        setLoadingData(true);
        const [{ data: me }, casesData, profilesData] = await Promise.all([
          supabase.from("profiles").select("agent_code").eq("id", user.id).maybeSingle(),
          fetchAll(() => supabase.from("cases").select("*").order("id")),
          fetchAll(() => supabase.from("profiles").select(PROFILE_COLUMNS).order("id")),
        ]);
        if (cancelled) return;
        // Persistency / CPD uploads for contest progress (optional: missing -> shown as "needs data").
        loadQualityData()
          .then((q) => { if (!cancelled) setContestQuality(q.data); })
          .catch(() => undefined);
        setCurrentUserCode(me?.agent_code ?? "");
        setAllCases(casesData);
        setProfiles(profilesData);
      } catch (error) {
        console.error(error);
      } finally {
        if (!cancelled) setLoadingData(false);
      }
    };

    fetchDashboardData();
    return () => {
      cancelled = true;
    };
  }, [user, isLoading]);

  useEffect(() => {
    if (!user) return;

    const fetchLastUploadDateFromAPI = async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/api/history?limit=1&status=success&type=report_316`);
        
        if (response.ok) {
          const historyData = await response.json();
          if (historyData && historyData.length > 0) {
            setLastUploadDate(historyData[0].uploadDate);
            setApiConnected(true);
            return;
          }
        }
        // (A Supabase fallback used to query "reports_history", which does not exist.
        //  Upload history moves into Supabase in Phase 3.)
      } catch (error) {
        console.error("Error fetching last upload date:", error);
      }
    };

    fetchLastUploadDateFromAPI();
  }, [user]);

  // Admin sees every case; an agent sees the cases credited to them.
  const cases = useMemo(
    () => (isAdmin ? allCases : allCases.filter((c) => belongsTo(c, currentUserCode))),
    [allCases, isAdmin, currentUserCode],
  );

  // Real contest progress for the logged-in agent (rules in src/lib/contests.ts):
  // running campaigns first, then the most recently ended ones.
  const myContests = useMemo(() => {
    if (!currentUserCode) return [];
    const data = new ContestData(allCases, profiles, contestQuality);
    const me = data.profile(currentUserCode);
    if (!me) return [];
    const now = new Date();
    return CONTESTS
      .map((def) => ({ def, result: def.evaluate(data, me), ended: now >= def.period.end }))
      .filter((c) => c.result.eligible)
      .sort((a, b) => Number(a.ended) - Number(b.ended) || b.def.period.end.getTime() - a.def.period.end.getTime())
      .slice(0, 3);
  }, [allCases, profiles, contestQuality, currentUserCode]);

  const alerts = useMemo<Alert[]>(
    () =>
      cases
        .filter((c) => isPending(c.status))
        .map((c) => ({
          id: c.id,
          policy_number: c.policy_number,
          client_name: c.client_name,
          agent_id: c.agent_id,
          status: c.status,
          remark: (c as CaseData & { remark?: string | null }).remark ?? null,
          submission_date_timestamp: c.submission_date_timestamp,
          created_at: c.created_at,
        })),
    [cases],
  );

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/auth" replace />;
  }

  // Agent Stats
  const totalAgents = profiles.length;
  const activeAgents = profiles.filter(isActiveAgent).length;
  const terminatedAgents = profiles.filter(p => profileStatus(p) === 'terminated').length;
  const suspendedAgents = profiles.filter(p => profileStatus(p) === 'suspended').length;

  // ============================================
  // MTD / YTD (Malaysia time). Approved cases count on their enforce date
  // (falling back to submission date); others on submission date.
  // YTD = 1 Jan .. end of the reporting month.
  // ============================================
  const mtdRange = mytMonthRange(currentYear, currentMonth);
  const ytdRange = { start: mytYearRange(currentYear).start, end: mtdRange.end };
  const periodLabel = `${monthOptions[currentMonth]?.label} ${currentYear}`;

  const {
    totalCount: mtdTotalCount,
    approved: mtdApproved,
    pending: mtdPending,
    declined: mtdDeclined,
    approvedPremium: mtdApprovedPremium,
    pendingPremium: mtdPendingPremium,
    totalPremium: mtdTotalPremium,
  } = summarizePeriod(cases, mtdRange);

  const {
    totalCount: ytdTotalCount,
    approved: ytdApproved,
    pending: ytdPending,
    declined: ytdDeclined,
    approvedPremium: ytdApprovedPremium,
    pendingPremium: ytdPendingPremium,
    totalPremium: ytdTotalPremium,
  } = summarizePeriod(cases, ytdRange);

  const mtdStats = [
    {
      title: "MTD Cases",
      value: formatNumber(mtdTotalCount),
      subtitle: filterMode ? `${monthOptions[currentMonth]?.label} ${currentYear} (Filtered)` : periodLabel,
      icon: <FileText className="h-6 w-6" />,
      variant: "default" as const,
      details: [
        { label: "Approved/Inforce", value: formatNumber(mtdApproved) },
        { label: "Pending", value: formatNumber(mtdPending) },
        { label: "Declined/Cancelled", value: formatNumber(mtdDeclined) },
        { label: "Total AFYC (Approved+Pending)", value: formatAFYC(mtdTotalPremium) },
        { label: "Approval Rate", value: mtdTotalCount ? `${Math.round((mtdApproved / mtdTotalCount) * 100)}%` : "0%" },
        { label: "Filter Period", value: periodLabel },
      ],
    },
    {
      title: "MTD Approved",
      value: formatAFYC(mtdApprovedPremium),
      subtitle: filterMode ? `${monthOptions[currentMonth]?.label} ${currentYear} (Filtered)` : periodLabel,
      icon: <CheckCircle2 className="h-6 w-6" />,
      variant: "success" as const,
      details: [
        { label: "Number of Cases", value: formatNumber(mtdApproved) },
        { label: "Total AFYC", value: formatAFYC(mtdApprovedPremium) },
        { label: "Average per Case", value: mtdApproved ? formatAFYC(mtdApprovedPremium / mtdApproved) : "0 AFYC" },
        { label: "Approval Rate", value: mtdTotalCount ? `${Math.round((mtdApproved / mtdTotalCount) * 100)}%` : "0%" },
      ],
    },
    {
      title: "MTD Pending",
      value: formatAFYC(mtdPendingPremium),
      subtitle: filterMode ? `${monthOptions[currentMonth]?.label} ${currentYear} (Filtered)` : periodLabel,
      icon: <Clock className="h-6 w-6" />,
      variant: "warning" as const,
      details: [
        { label: "Number of Cases", value: formatNumber(mtdPending) },
        { label: "Total AFYC", value: formatAFYC(mtdPendingPremium) },
        { label: "Average per Case", value: mtdPending ? formatAFYC(mtdPendingPremium / mtdPending) : "0 AFYC" },
        { label: "Pending Rate", value: mtdTotalCount ? `${Math.round((mtdPending / mtdTotalCount) * 100)}%` : "0%" },
      ],
    },
    {
      title: "MTD Total AFYC",
      value: formatAFYC(mtdTotalPremium),
      subtitle: filterMode ? `${monthOptions[currentMonth]?.label} ${currentYear} (Filtered)` : periodLabel,
      icon: <DollarSign className="h-6 w-6" />,
      variant: "primary" as const,
      details: [
        { label: "Approved AFYC", value: formatAFYC(mtdApprovedPremium) },
        { label: "Pending AFYC", value: formatAFYC(mtdPendingPremium) },
        { label: "Total Cases (Approved+Pending)", value: formatNumber(mtdApproved + mtdPending) },
      ],
    },
  ];

  // YTD Stats - Total Cases card shows total including declined, Total AFYC card shows only approved+pending
  const ytdStats = [
    {
      title: "YTD Cases",
      value: formatNumber(ytdTotalCount),
      subtitle: filterMode ? `Year-to-Date to ${periodLabel} (Filtered)` : `${currentYear} Year-to-Date`,
      icon: <BarChart3 className="h-6 w-6" />,
      variant: "default" as const,
      details: [
        { label: "Approved/Inforce", value: formatNumber(ytdApproved) },
        { label: "Pending", value: formatNumber(ytdPending) },
        { label: "Declined/Cancelled", value: formatNumber(ytdDeclined) },
        { label: "Total AFYC (Approved+Pending)", value: formatAFYC(ytdTotalPremium) },
        { label: "Approval Rate", value: ytdTotalCount ? `${Math.round((ytdApproved / ytdTotalCount) * 100)}%` : "0%" },
        { label: "Filter Period", value: `January – ${periodLabel}` },
      ],
    },
    {
      title: "YTD Approved",
      value: formatAFYC(ytdApprovedPremium),
      subtitle: filterMode ? `Year-to-Date to ${periodLabel} (Filtered)` : `${currentYear} Year-to-Date`,
      icon: <CheckCircle2 className="h-6 w-6" />,
      variant: "success" as const,
      details: [
        { label: "Number of Cases", value: formatNumber(ytdApproved) },
        { label: "Total AFYC", value: formatAFYC(ytdApprovedPremium) },
        { label: "Average per Case", value: ytdApproved ? formatAFYC(ytdApprovedPremium / ytdApproved) : "0 AFYC" },
        { label: "Monthly Average", value: formatAFYC(ytdApprovedPremium / (currentMonth + 1)) },
      ],
    },
    {
      title: "YTD Pending",
      value: formatAFYC(ytdPendingPremium),
      subtitle: filterMode ? `Year-to-Date to ${periodLabel} (Filtered)` : `${currentYear} Year-to-Date`,
      icon: <Clock className="h-6 w-6" />,
      variant: "warning" as const,
      details: [
        { label: "Number of Cases", value: formatNumber(ytdPending) },
        { label: "Total AFYC", value: formatAFYC(ytdPendingPremium) },
        { label: "Average per Case", value: ytdPending ? formatAFYC(ytdPendingPremium / ytdPending) : "0 AFYC" },
        { label: "Pending Rate", value: ytdTotalCount ? `${Math.round((ytdPending / ytdTotalCount) * 100)}%` : "0%" },
      ],
    },
    {
      title: "YTD Total AFYC",
      value: formatAFYC(ytdTotalPremium),
      subtitle: filterMode ? `Year-to-Date to ${periodLabel} (Filtered)` : `${currentYear} Year-to-Date`,
      icon: <TrendingUp className="h-6 w-6" />,
      variant: "primary" as const,
      details: [
        { label: "Approved AFYC", value: formatAFYC(ytdApprovedPremium) },
        { label: "Pending AFYC", value: formatAFYC(ytdPendingPremium) },
        { label: "Total Cases (Approved+Pending)", value: formatNumber(ytdApproved + ytdPending) },
      ],
    },
  ];

  // Custom Alert Component with color coding based on days pending
  const AlertItem = ({ alert }: { alert: Alert }) => {
    const submissionDate = alert.submission_date_timestamp ? parseDbDate(alert.submission_date_timestamp) : null;
    const daysPending = submissionDate ? differenceInDays(new Date(), submissionDate) : 0;
    const isUrgent = daysPending > 7;
    const isWarning = daysPending >= 3 && daysPending <= 7;
    
    const getAlertStyles = () => {
      if (isUrgent) {
        return {
          border: "border-red-300",
          bg: "bg-red-50/50",
          hover: "hover:border-red-400",
          badge: "bg-red-100 text-red-700 border-red-200",
          icon: <AlertOctagon className="h-4 w-4 text-red-500" />
        };
      } else if (isWarning) {
        return {
          border: "border-amber-300",
          bg: "bg-amber-50/50",
          hover: "hover:border-amber-400",
          badge: "bg-amber-100 text-amber-700 border-amber-200",
          icon: <AlertTriangle className="h-4 w-4 text-amber-500" />
        };
      } else {
        return {
          border: "border-warning/30",
          bg: "bg-warning/5",
          hover: "hover:border-warning/50",
          badge: "bg-amber-100 text-amber-700 border-amber-200",
          icon: <Clock className="h-4 w-4 text-amber-500" />
        };
      }
    };
    
    const styles = getAlertStyles();
    
    return (
      <div
        className={`cursor-pointer rounded-lg border ${styles.border} ${styles.bg} p-2.5 transition-all duration-300 hover:shadow-sm ${styles.hover}`}
        onClick={() => navigate("/dashboard/alerts")}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {styles.icon}
            <Badge className={styles.badge}>
              {daysPending} {daysPending === 1 ? "day" : "days"} pending
            </Badge>
          </div>
          {isUrgent && (
            <Badge className="bg-red-500 text-white text-[10px] font-bold uppercase px-1.5 py-0.5">
              URGENT
            </Badge>
          )}
        </div>
        <p className="mt-1.5 break-words text-sm font-medium">{alert.policy_number}</p>
        <p className="truncate text-xs text-muted-foreground">{alert.client_name}</p>
        <p className="text-xs text-muted-foreground mt-0.5">Agent: {alert.agent_id}</p>
        {alert.remark && (
          <p className="mt-1 text-xs text-warning flex items-center gap-1">
            <AlertCircle className="h-3 w-3" />
            {alert.remark}
          </p>
        )}
      </div>
    );
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <SuperAchieverHeader lastUploadDate={lastUploadDate} />

        {/* Filter Toggle and Month Selector */}
        <div className="flex flex-col gap-3 rounded-2xl border bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex min-h-10 items-center gap-2">
              <input
                type="checkbox"
                id="filterMode"
                checked={filterMode}
                onChange={(e) => setFilterMode(e.target.checked)}
                className="h-5 w-5 rounded border-input text-primary"
              />
              <label htmlFor="filterMode" className="text-sm font-medium">
                Filter (Select Month / Year)
              </label>
            </div>
            
            {filterMode && (
              <div className="flex flex-wrap items-center gap-3 sm:ml-2">
                <Select
                  value={selectedMonth.toString()}
                  onValueChange={(value) => setSelectedMonth(parseInt(value))}
                >
                  <SelectTrigger className="h-10 w-36 text-sm sm:h-8 sm:w-32" aria-label="Month">
                    <SelectValue placeholder="Month" />
                  </SelectTrigger>
                  <SelectContent>
                    {monthOptions.map((month) => (
                      <SelectItem key={month.value} value={month.value.toString()}>
                        {month.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <div className="flex items-center gap-1">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setSelectedYear(selectedYear - 1)}
                    className="h-10 w-10 p-0 sm:h-8 sm:w-8"
                    aria-label="Previous year"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="text-sm font-medium w-16 text-center">{selectedYear}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setSelectedYear(selectedYear + 1)}
                    className="h-10 w-10 p-0 sm:h-8 sm:w-8"
                    aria-label="Next year"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </div>
          
          {filterMode && (
            <Badge variant="outline" className="self-start border-blue-300 bg-blue-50 text-blue-700 sm:self-auto">
              Filtering: {monthOptions[selectedMonth]?.label} {selectedYear}
            </Badge>
          )}
        </div>

        {/* Quick Stats Row for Admin */}
        {isAdmin && (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Card className="rounded-2xl bg-gradient-to-br from-blue-50 to-white">
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-blue-600 sm:text-sm">Total Agents</p>
                    <p className="text-2xl font-bold text-blue-900 sm:text-3xl">{formatNumber(totalAgents)}</p>
                  </div>
                  <Users className="hidden h-8 w-8 shrink-0 text-blue-500 opacity-50 sm:block" />
                </div>
              </CardContent>
            </Card>
            <Card className="rounded-2xl bg-gradient-to-br from-emerald-50 to-white">
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-emerald-600 sm:text-sm">Active Agents</p>
                    <p className="text-2xl font-bold text-emerald-900 sm:text-3xl">{formatNumber(activeAgents)}</p>
                  </div>
                  <Zap className="hidden h-8 w-8 shrink-0 text-emerald-500 opacity-50 sm:block" />
                </div>
              </CardContent>
            </Card>
            <Card className="rounded-2xl bg-gradient-to-br from-rose-50 to-white">
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-rose-600 sm:text-sm">Terminated</p>
                    <p className="text-2xl font-bold text-rose-900 sm:text-3xl">{formatNumber(terminatedAgents)}</p>
                  </div>
                  <AlertCircle className="hidden h-8 w-8 shrink-0 text-rose-500 opacity-50 sm:block" />
                </div>
              </CardContent>
            </Card>
            <Card className="rounded-2xl bg-gradient-to-br from-amber-50 to-white">
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-amber-600 sm:text-sm">Suspended</p>
                    <p className="text-2xl font-bold text-amber-900 sm:text-3xl">{formatNumber(suspendedAgents)}</p>
                  </div>
                  <Clock className="hidden h-8 w-8 shrink-0 text-amber-500 opacity-50 sm:block" />
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* MTD Stats */}
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Calendar className="h-4 w-4 text-primary" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Month-to-Date Performance
            </h2>
            <Badge variant="outline" className="text-xs">
              {mtdTotalCount > 0 ? `${mtdTotalCount} Cases` : 'No Data'}
            </Badge>
          </div>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {mtdStats.map((stat, i) => (
              <div
                key={stat.title}
                className="h-full cursor-pointer transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98]"
                style={{ animationDelay: `${i * 100}ms` }}
                onClick={() =>
                  setSelectedStat({
                    title: stat.title,
                    value: stat.value,
                    subtitle: stat.subtitle,
                    details: stat.details,
                  })
                }
              >
                <StatCard
                  title={stat.title}
                  value={stat.value}
                  subtitle={stat.subtitle}
                  icon={stat.icon}
                  variant={stat.variant}
                />
              </div>
            ))}
          </div>
        </div>

        {/* YTD Stats */}
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <TrendingUp className="h-4 w-4 text-primary" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Year-to-Date Performance
            </h2>
            <Badge variant="outline" className="text-xs">
              {ytdTotalCount > 0 ? `${ytdTotalCount} Cases` : 'No Data'}
            </Badge>
          </div>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {ytdStats.map((stat, i) => (
              <div
                key={stat.title}
                className="h-full cursor-pointer transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98]"
                style={{ animationDelay: `${i * 100}ms` }}
                onClick={() =>
                  setSelectedStat({
                    title: stat.title,
                    value: stat.value,
                    subtitle: stat.subtitle,
                    details: stat.details,
                  })
                }
              >
                <StatCard
                  title={stat.title}
                  value={stat.value}
                  subtitle={stat.subtitle}
                  icon={stat.icon}
                  variant={stat.variant}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Live Rankings + Alerts & Contests */}
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="min-w-0 lg:col-span-2">
            <LiveRankings 
              cases={allCases} 
              profiles={profiles} 
              filterMode={filterMode} 
              selectedMonth={selectedMonth} 
              selectedYear={selectedYear}
              currentUserCode={currentUserCode}
            />
          </div>

          <div className="space-y-6">
            {/* Alerts Card with Color Coding */}
            <Card className="rounded-2xl shadow-soft">
              <CardHeader className="flex flex-row items-center gap-2 pb-3">
                <Bell className="h-5 w-5 text-warning" />
                <CardTitle className="text-lg font-semibold">Alerts</CardTitle>
                {alerts.length > 0 && (
                  <span className="ml-auto rounded-full bg-destructive px-2 py-0.5 text-xs font-medium text-destructive-foreground">
                    {alerts.length}
                  </span>
                )}
              </CardHeader>
              <CardContent>
                {alerts.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-6">
                    <CheckCircle2 className="h-10 w-10 mx-auto text-success opacity-50" />
                    <p className="text-sm text-muted-foreground mt-2">No new alerts</p>
                    <p className="text-xs text-muted-foreground">All cases are processed</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {alerts.slice(0, 3).map((alert) => (
                      <AlertItem key={alert.id} alert={alert} />
                    ))}
                    {alerts.length > 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => navigate("/dashboard/alerts")}
                        className="w-full text-xs mt-1"
                      >
                        View All Alerts ({alerts.length})
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Active Contests Card */}
            <Card className="rounded-2xl shadow-soft">
              <CardHeader className="flex flex-row items-center gap-2 pb-3">
                <Trophy className="h-5 w-5 text-warning" />
                <CardTitle className="text-lg font-semibold">Active Contests</CardTitle>
              </CardHeader>
              <CardContent>
                {loadingData ? (
                  <p className="text-sm text-muted-foreground">Loading...</p>
                ) : myContests.length > 0 ? (
                  <div className="space-y-2">
                    {myContests.map(({ def, result, ended }) => (
                      <ContestProgressRow
                        key={def.id}
                        title={def.title}
                        periodLabel={def.periodLabel}
                        ended={ended}
                        result={result}
                        onClick={() => navigate("/dashboard/contests")}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="space-y-3 text-sm text-muted-foreground">
                    <p>
                      {isAdmin
                        ? "See how many agents qualify for each 2026 campaign."
                        : currentUserCode
                          ? "You aren't eligible for any tracked campaign right now."
                          : "Contest progress appears once your login is linked to your agent code."}
                    </p>
                    <Button variant="outline" size="sm" onClick={() => navigate("/dashboard/contests")}>
                      Open contests
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>

      <StatCardDetail
        open={!!selectedStat}
        onOpenChange={(open) => !open && setSelectedStat(null)}
        title={selectedStat?.title || ""}
        value={selectedStat?.value || ""}
        subtitle={selectedStat?.subtitle}
        details={selectedStat?.details || []}
      />
    </DashboardLayout>
  );
}

const formatContestValue = (n: number, unit: Unit) =>
  unit === "RM" ? `RM${Math.round(n).toLocaleString("en-MY")}` : unit === "%" ? `${Math.round(n)}%` : Math.round(n).toLocaleString("en-MY");

function ContestProgressRow({ title, periodLabel, ended, result, onClick }: {
  title: string;
  periodLabel: string;
  ended: boolean;
  result: ContestResult;
  onClick: () => void;
}) {
  const h = result.headline;
  const pct = h && h.target > 0 ? Math.min(100, Math.round((h.current / h.target) * 100)) : 0;
  const status = result.achieved
    ? result.achieved.name
    : result.tiers.some((t) => t.qualified === null) ? "Needs data" : "Not yet";
  return (
    <button
      type="button"
      className="w-full text-left rounded-lg border p-2.5 transition-all duration-300 hover:bg-muted/50 hover:shadow-sm"
      onClick={onClick}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-sm">{title}</p>
          <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
            <Timer className="h-3 w-3" />{ended ? "Ended" : "Running"} · {periodLabel}
          </p>
        </div>
        <Badge variant={result.achieved ? "default" : "outline"} className="shrink-0 text-[10px]">{status}</Badge>
      </div>
      {h && (
        <div className="mt-2">
          <div className="flex justify-between text-xs mb-0.5">
            <span className="text-muted-foreground">{h.label}</span>
            <span className="font-medium text-primary">{pct}%</span>
          </div>
          <Progress value={pct} className="h-1" />
          <p className="text-xs text-muted-foreground mt-0.5">
            {formatContestValue(h.current, h.unit)} / {formatContestValue(h.target, h.unit)}
          </p>
        </div>
      )}
    </button>
  );
}
