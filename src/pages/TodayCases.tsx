import { API_BASE_URL } from "@/lib/api";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { 
  Download, 
  FileText, 
  Loader2, 
  Calendar,
  Sparkles,
  TrendingUp,
  CheckCircle2,
  Clock,
  CreditCard,
  RefreshCw,
  Zap,
  FileSpreadsheet,
  AlertCircle,
  HelpCircle,
} from "lucide-react";
import { format, isValid } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { classifyStatus, isAFYCEligible, isPostponed, statusLabel, type StatusCategory } from "@/lib/caseStatus";
import { agentCasesOrFilter, countByStatus, creditedAgent, premiumOf, submissionDate, totalAFYC } from "@/lib/caseRules";
import { formatMytDate, mytDayRange, parseDbDate } from "@/lib/myTime";
import { fetchAll } from "@/lib/fetchAll";
import { downloadCsv, mytIsoDate, toCsv } from "@/lib/csv";

type CaseRow = Database["public"]["Tables"]["cases"]["Row"];
// agent_id is nullable in the DB; the shared rules expect a string.
type Case = Omit<CaseRow, "agent_id"> & { agent_id: string };
const toCase = (row: CaseRow): Case => ({ ...row, agent_id: row.agent_id ?? "" });

// Format a DB date for display in Malaysia time
const formatDisplayDate = (dateString: string | null): string => formatMytDate(parseDbDate(dateString), "-");

// Format AFYC with suffix for display
const formatAFYC = (value: number | null): string => {
  if (!value) return "0 AFYC";
  return `${value.toLocaleString('en-MY', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  })} AFYC`;
};

const statusStyles: Record<StatusCategory, string> = {
  approved: "bg-emerald-100 text-emerald-700 border-emerald-200",
  pending: "bg-amber-100 text-amber-700 border-amber-200",
  declined: "bg-rose-100 text-rose-700 border-rose-200",
  other: "bg-slate-100 text-slate-700 border-slate-200",
};

const statusIcons: Record<StatusCategory, JSX.Element> = {
  approved: <CheckCircle2 className="h-3 w-3 mr-1" />,
  pending: <Clock className="h-3 w-3 mr-1" />,
  declined: <AlertCircle className="h-3 w-3 mr-1" />,
  other: <HelpCircle className="h-3 w-3 mr-1" />,
};

// Status badge coloured by the shared status category (Postponed keeps its own colour)
const StatusBadge = ({ status }: { status: string | null }) => {
  const category = classifyStatus(status);
  const style = isPostponed(status) ? "bg-orange-100 text-orange-700 border-orange-200" : statusStyles[category];
  return (
    <Badge variant="outline" className={cn("font-medium", style)}>
      {statusIcons[category]}
      {statusLabel(status)}
    </Badge>
  );
};

export default function TodayCases() {
  const { user, isLoading, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [cases, setCases] = useState<Case[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastUploadInfo, setLastUploadInfo] = useState<{ date: string; fileName: string } | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [exporting, setExporting] = useState(false);
  // Ignore responses from superseded requests.
  const requestId = useRef(0);
  const userId = user?.id;

  /**
   * Cases SUBMITTED today (Malaysia time). `created_at` is not used because the
   * backend rewrites it on every upload.
   * @param silent  background refresh: keep the table on screen, no spinner.
   */
  const fetchTodayCases = useCallback(async ({ silent = false, showToast = false } = {}) => {
    if (!userId) return;
    const thisRequest = ++requestId.current;
    try {
      if (!silent) setLoading(true);

      let agentCode: string | null = null;
      if (!isAdmin) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('agent_code')
          .eq('id', userId)
          .maybeSingle();

        if (!profile?.agent_code) {
          if (thisRequest === requestId.current) setCases([]);
          return;
        }
        agentCode = profile.agent_code;
      }

      const { start, end } = mytDayRange();
      const rows = await fetchAll<CaseRow>(() => {
        let query = supabase
          .from("cases")
          .select("*")
          .gte("submission_date_timestamp", start.toISOString())
          .lt("submission_date_timestamp", end.toISOString());
        if (agentCode) query = query.or(agentCasesOrFilter(agentCode));
        return query.order("id");
      });

      if (thisRequest !== requestId.current) return;
      const todayCases = rows.map(toCase);
      todayCases.sort((x, y) => (submissionDate(y)?.getTime() ?? 0) - (submissionDate(x)?.getTime() ?? 0));
      setCases(todayCases);

      if (showToast) {
        toast.success(`Found ${todayCases.length} cases for today`);
      }
    } catch (error) {
      console.error("Error fetching today's cases:", error);
      if (showToast) {
        toast.error("Failed to load today's cases");
      }
    } finally {
      if (thisRequest === requestId.current) setLoading(false);
    }
  }, [userId, isAdmin]);

  const fetchLastUploadInfo = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/history?limit=1&status=success&type=report_316`);
      if (response.ok) {
        const historyData = await response.json();
        if (historyData && historyData.length > 0) {
          setLastUploadInfo({
            date: historyData[0].uploadDate,
            fileName: historyData[0].fileName
          });
        }
      }
    } catch (error) {
      console.error("Error fetching last upload info:", error);
    }
  }, []);

  useEffect(() => {
    if (userId) {
      fetchTodayCases();
      fetchLastUploadInfo();
    }
  }, [userId, fetchTodayCases, fetchLastUploadInfo]);

  // Auto-refresh every 30 seconds if enabled (silent: no loading flash)
  useEffect(() => {
    if (!autoRefresh) return;
    
    const interval = setInterval(() => {
      fetchTodayCases({ silent: true });
    }, 30000);
    
    return () => clearInterval(interval);
  }, [autoRefresh, fetchTodayCases]);

  const counts = useMemo(() => countByStatus(cases), [cases]);
  const totalPremium = useMemo(() => totalAFYC(cases), [cases]);
  const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

  const handleExportStyledExcel = async () => {
    if (cases.length === 0) {
      toast.error("No data to export");
      return;
    }

    setExporting(true);

    try {
      const XLSX = await import("xlsx"); // loaded only when exporting
      const wb = XLSX.utils.book_new();

      const coverData = [
        ["SUPERACHIEVER"],
        ["Daily Submissions Report"],
        [""],
        [`Report Date: ${format(new Date(), "dd MMMM yyyy")}`],
        [`Generated Time: ${format(new Date(), "HH:mm:ss")}`],
        [""],
        ["Report Summary"],
        [`Total Cases: ${counts.total}`],
        [`Total AFYC (Approved + Pending + Postponed): ${totalPremium.toLocaleString()}`],
        [`Approved Cases: ${counts.approved}`],
        [`Pending Cases (incl. Postponed): ${counts.pending}`],
        [`Declined/Cancelled Cases: ${counts.declined}`],
        [`Other Cases: ${counts.other}`],
        [""],
        ["Prepared by: SuperAchiever System"],
        ["This report is auto-generated by SuperAchiever Data Management System"],
      ];
      
      const wsCover = XLSX.utils.aoa_to_sheet(coverData);
      wsCover['!cols'] = [{ wch: 50 }];
      XLSX.utils.book_append_sheet(wb, wsCover, "Cover");

      const exportData = cases.map((c, index) => ({
        "No.": index + 1,
        "Policy Number": c.policy_number,
        "Agent ID": creditedAgent(c),
        "Agent Name": c.client_name ?? "",
        "Product": c.product_type || "N/A",
        "AFYC (RM)": premiumOf(c).toFixed(0),
        "Status": statusLabel(c.status),
        "Submission Date": formatMytDate(submissionDate(c), "N/A"),
        "Enforce Date": formatMytDate(parseDbDate(c.enforce_date), "N/A"),
        "Payment Frequency": c.payment_frequency || "N/A",
        "Included in AFYC": isAFYCEligible(c.status) ? "Yes" : "No",
      }));

      const wsData = XLSX.utils.json_to_sheet(exportData);
      wsData['!cols'] = [
        { wch: 6 }, { wch: 18 }, { wch: 12 }, { wch: 30 }, { wch: 15 },
        { wch: 15 }, { wch: 12 }, { wch: 15 }, { wch: 15 }, { wch: 18 }, { wch: 12 },
      ];
      XLSX.utils.book_append_sheet(wb, wsData, "Daily Submissions");

      const total = counts.total;
      const summaryData: { Metric: string; Value: string | number }[] = [
        { "Metric": "Report Information", "Value": "" },
        { "Metric": "Report Date", "Value": format(new Date(), "dd MMMM yyyy") },
        { "Metric": "Report Time", "Value": format(new Date(), "HH:mm:ss") },
        { "Metric": "Generated By", "Value": user?.email || "System" },
        { "Metric": "", "Value": "" },
        { "Metric": "Production Summary", "Value": "" },
        { "Metric": "Total Cases", "Value": total },
        { "Metric": "Total AFYC (Approved + Pending + Postponed)", "Value": `RM ${totalPremium.toLocaleString()}` },
        { "Metric": "Average AFYC per Case", "Value": total > 0 ? `RM ${Math.round(totalPremium / total).toLocaleString()}` : "RM 0" },
        { "Metric": "", "Value": "" },
        { "Metric": "Status Breakdown", "Value": "" },
        { "Metric": "Approved/Inforce Cases", "Value": `${counts.approved} (${pct(counts.approved, total)}%)` },
        { "Metric": "Pending Cases (incl. Postponed)", "Value": `${counts.pending} (${pct(counts.pending, total)}%)` },
        { "Metric": "Rejected/Declined/Cancelled Cases", "Value": `${counts.declined} (${pct(counts.declined, total)}%)` },
        { "Metric": "Other Cases", "Value": `${counts.other} (${pct(counts.other, total)}%)` },
        { "Metric": "", "Value": "" },
        { "Metric": "Payment Frequency Breakdown", "Value": "" },
      ];
      
      const frequencyMap = new Map<string, number>();
      cases.forEach(c => {
        const freq = c.payment_frequency || "Not Specified";
        frequencyMap.set(freq, (frequencyMap.get(freq) || 0) + 1);
      });
      
      frequencyMap.forEach((count, freq) => {
        summaryData.push({ "Metric": `  ${freq}`, "Value": `${count} cases` });
      });
      
      summaryData.push(
        { "Metric": "", "Value": "" },
        { "Metric": "Last Upload Information", "Value": "" },
        { "Metric": "Last Upload Date", "Value": lastUploadInfo && isValid(new Date(lastUploadInfo.date)) ? format(new Date(lastUploadInfo.date), "dd MMMM yyyy, HH:mm") : "N/A" },
        { "Metric": "Last File Name", "Value": lastUploadInfo?.fileName || "N/A" },
      );
      
      const wsSummary = XLSX.utils.json_to_sheet(summaryData);
      wsSummary['!cols'] = [{ wch: 35 }, { wch: 30 }];
      XLSX.utils.book_append_sheet(wb, wsSummary, "Summary");

      // Per credited agent: all cases counted, AFYC from eligible cases only.
      const agentPerformance = new Map<string, { name: string; cases: number; afyc: number }>();
      cases.forEach(c => {
        const code = creditedAgent(c);
        const perf = agentPerformance.get(code) ?? { name: c.client_name ?? "", cases: 0, afyc: 0 };
        perf.cases += 1;
        if (isAFYCEligible(c.status)) perf.afyc += premiumOf(c);
        agentPerformance.set(code, perf);
      });
      
      const agentData = Array.from(agentPerformance.entries())
        .sort(([, a], [, b]) => b.afyc - a.afyc)
        .map(([id, data], idx) => ({
          "Rank": idx + 1,
          "Agent ID": id,
          "Agent Name": data.name,
          "Total Cases": data.cases,
          "Total AFYC": `RM ${data.afyc.toLocaleString()}`,
          "Average AFYC": `RM ${Math.round(data.afyc / data.cases).toLocaleString()}`,
        }));
      
      const wsAgents = XLSX.utils.json_to_sheet(agentData);
      wsAgents['!cols'] = [
        { wch: 8 }, { wch: 12 }, { wch: 30 }, { wch: 12 }, { wch: 15 }, { wch: 15 },
      ];
      XLSX.utils.book_append_sheet(wb, wsAgents, "Agent Performance");

      const dateStr = format(new Date(), "yyyyMMdd");
      const filename = `SuperAchiever_Daily_Submissions_${dateStr}.xlsx`;

      XLSX.writeFile(wb, filename);
      
      toast.success(`Exported ${cases.length} cases to beautifully formatted Excel`);
    } catch (error) {
      console.error("Export error:", error);
      toast.error("Failed to export data");
    } finally {
      setExporting(false);
    }
  };

  const handleExportCSV = () => {
    if (cases.length === 0) {
      toast.error("No data to export");
      return;
    }

    const headers = [
      "Policy Number", "Agent ID", "Agent Name", "Product", "AFYC", 
      "Status", "Submission Date", "Enforce Date", "Payment Frequency", "Included in AFYC"
    ];
    
    const csvContent = toCsv(
      headers,
      cases.map(c => [
        c.policy_number,
        creditedAgent(c),
        c.client_name,
        c.product_type || "N/A",
        premiumOf(c).toFixed(0),
        statusLabel(c.status),
        mytIsoDate(submissionDate(c)),
        mytIsoDate(parseDbDate(c.enforce_date)),
        c.payment_frequency || "N/A",
        isAFYCEligible(c.status) ? "Yes" : "No",
      ])
    );

    const dateStr = format(new Date(), "yyyyMMdd");
    downloadCsv(`Daily_Submissions_${dateStr}.csv`, csvContent);
    
    toast.success(`Exported ${cases.length} cases to CSV`);
  };

  if (isLoading) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="animate-spin" /></div>;
  if (!user) return <Navigate to="/auth" replace />;

  return (
    <DashboardLayout>
      <div className="space-y-6 animate-fade-in">
        <PageHeader
          title={<>Today's Cases <Badge className="ml-1 border-green-200 bg-green-100 align-middle text-green-700">Daily View</Badge></>}
          description="Cases submitted today (Malaysia time) - resets at midnight"
          icon={Calendar}
          actions={
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setAutoRefresh(!autoRefresh)}
                className={cn(
                  "h-10 gap-2 transition-all duration-300 sm:h-9",
                  autoRefresh && "bg-green-50 text-green-700 border-green-200"
                )}
              >
                <RefreshCw className={cn("h-4 w-4", autoRefresh && "animate-spin-slow")} />
                Auto-refresh {autoRefresh ? "ON" : "OFF"}
              </Button>

              {isAdmin && cases.length > 0 && (
                <>
                  <Button
                    onClick={handleExportStyledExcel}
                    disabled={exporting}
                    className="h-10 gap-2 bg-gradient-to-r from-green-500 to-emerald-500 shadow-lg transition-all duration-300 hover:from-green-600 hover:to-emerald-600"
                  >
                    {exporting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="h-4 w-4" />
                    )}
                    Export Excel
                  </Button>
                  <Button
                    onClick={handleExportCSV}
                    variant="outline"
                    className="h-10 gap-2"
                  >
                    <Download className="h-4 w-4" />
                    Export CSV
                  </Button>
                </>
              )}
            </>
          }
        />

        {/* Last Upload Info */}
        {lastUploadInfo && (
          <Card className="rounded-2xl border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50 animate-fade-in">
            <CardContent className="p-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="shrink-0 rounded-full bg-blue-100 p-2">
                    <RefreshCw className="h-4 w-4 text-blue-600" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-blue-800">Last Upload</p>
                    <p className="break-all text-xs text-blue-600">{lastUploadInfo.fileName}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-blue-500" />
                  <span className="text-sm text-blue-700">
                    {isValid(new Date(lastUploadInfo.date)) ? format(new Date(lastUploadInfo.date), "dd MMM yyyy, HH:mm") : "-"}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Stats Cards - Fixed to show correct counts */}
        <div className={cn("grid grid-cols-2 gap-4", counts.other > 0 ? "lg:grid-cols-3 xl:grid-cols-6" : "lg:grid-cols-5")}>
          <Card className="bg-gradient-to-br from-blue-50 to-white rounded-2xl border-none shadow-sm hover:shadow-md transition-all duration-300 animate-fade-in-up">
            <CardContent className="p-4 sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-blue-600 sm:text-sm">Total Cases</p>
                  <p className="text-2xl font-bold text-blue-900 sm:text-3xl">{counts.total}</p>
                  <p className="text-xs text-blue-500 mt-1">Today</p>
                </div>
                <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-full bg-blue-100 sm:flex">
                  <FileText className="h-6 w-6 text-blue-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-gradient-to-br from-purple-50 to-white rounded-2xl border-none shadow-sm hover:shadow-md transition-all duration-300 animate-fade-in-up" style={{ animationDelay: "0.1s" }}>
            <CardContent className="p-4 sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-purple-600 sm:text-sm">Total AFYC</p>
                  <p className="whitespace-nowrap text-lg font-bold tabular-nums text-purple-900 sm:text-2xl lg:text-lg xl:text-2xl">{formatAFYC(totalPremium)}</p>
                  <p className="text-xs text-purple-500 mt-1">Today's value</p>
                </div>
                <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-full bg-purple-100 sm:flex">
                  <TrendingUp className="h-6 w-6 text-purple-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-gradient-to-br from-emerald-50 to-white rounded-2xl border-none shadow-sm hover:shadow-md transition-all duration-300 animate-fade-in-up" style={{ animationDelay: "0.2s" }}>
            <CardContent className="p-4 sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-emerald-600 sm:text-sm">Approved/Inforce</p>
                  <p className="text-2xl font-bold text-emerald-900 sm:text-3xl">{counts.approved}</p>
                  <p className="text-xs text-emerald-500 mt-1">Cases</p>
                </div>
                <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-100 sm:flex">
                  <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-gradient-to-br from-amber-50 to-white rounded-2xl border-none shadow-sm hover:shadow-md transition-all duration-300 animate-fade-in-up" style={{ animationDelay: "0.3s" }}>
            <CardContent className="p-4 sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-amber-600 sm:text-sm">Pending (incl. Postponed)</p>
                  <p className="text-2xl font-bold text-amber-900 sm:text-3xl">{counts.pending}</p>
                  <p className="text-xs text-amber-500 mt-1">Cases</p>
                </div>
                <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-full bg-amber-100 sm:flex">
                  <Clock className="h-6 w-6 text-amber-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-gradient-to-br from-rose-50 to-white rounded-2xl border-none shadow-sm hover:shadow-md transition-all duration-300 animate-fade-in-up" style={{ animationDelay: "0.35s" }}>
            <CardContent className="p-4 sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-rose-600 sm:text-sm">Declined / Cancelled</p>
                  <p className="text-2xl font-bold text-rose-900 sm:text-3xl">{counts.declined}</p>
                  <p className="text-xs text-rose-500 mt-1">Cases</p>
                </div>
                <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-full bg-rose-100 sm:flex">
                  <AlertCircle className="h-6 w-6 text-rose-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          {counts.other > 0 && (
            <Card className="bg-gradient-to-br from-slate-50 to-white rounded-2xl border-none shadow-sm hover:shadow-md transition-all duration-300 animate-fade-in-up" style={{ animationDelay: "0.4s" }}>
              <CardContent className="p-4 sm:p-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-600 sm:text-sm">Other</p>
                    <p className="text-2xl font-bold text-slate-900 sm:text-3xl">{counts.other}</p>
                    <p className="text-xs text-slate-500 mt-1">Cases</p>
                  </div>
                  <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-full bg-slate-100 sm:flex">
                    <HelpCircle className="h-6 w-6 text-slate-600" />
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Cases Table */}
        <Card className="overflow-hidden rounded-2xl border-none shadow-xl animate-fade-in-up" style={{ animationDelay: "0.4s" }}>
          <CardHeader className="bg-gradient-to-r from-slate-50 to-white p-4 pb-4 sm:p-6 sm:pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Sparkles className="h-5 w-5 text-green-500" />
                Today's Submissions
              </CardTitle>
              <Button 
                variant="ghost" 
                size="sm" 
                onClick={() => fetchTodayCases({ showToast: true })}
                className="h-10 gap-2 sm:h-9"
              >
                <RefreshCw className="h-4 w-4" />
                Refresh
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <div className="py-20 text-center">
                <Loader2 className="animate-spin mx-auto h-8 w-8 text-primary" />
                <p className="text-sm text-muted-foreground mt-2">Loading today's cases...</p>
              </div>
            ) : cases.length === 0 ? (
              <div className="py-20 text-center">
                <div className="relative w-24 h-24 mx-auto mb-4">
                  <Calendar className="h-16 w-16 mx-auto text-slate-300 opacity-30" />
                  <div className="absolute inset-0 animate-ping rounded-full bg-slate-200/50" />
                </div>
                <p className="text-lg font-semibold text-slate-400">No Cases Today</p>
                <p className="text-sm text-slate-400 mt-1">Upload a report to see today's submissions</p>
                {isAdmin && (
                  <Button 
                    variant="outline" 
                    className="mt-4 gap-2"
                    onClick={() => navigate("/dashboard/reports")}
                  >
                    <Zap className="h-4 w-4" />
                    Go to Reports
                  </Button>
                )}
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <Table className="min-w-[620px] md:min-w-[860px]">
                    <TableHeader>
                      <TableRow className="bg-slate-50/50">
                        <TableHead className="font-bold">Submission Date</TableHead>
                        <TableHead className="font-bold">Proposal No #</TableHead>
                        {isAdmin && <TableHead className="font-bold">Agent ID</TableHead>}
                        <TableHead className="font-bold">Agent Name</TableHead>
                        <TableHead className="font-bold">Product</TableHead>
                        <TableHead className="text-right font-bold">AFYC</TableHead>
                        <TableHead className="hidden font-bold md:table-cell">Frequency</TableHead>
                        <TableHead className="font-bold">Status</TableHead>
                        <TableHead className="hidden font-bold md:table-cell">Enforce Date</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {cases.map((item, index) => (
                        <TableRow 
                          key={item.id} 
                          className="group transition-colors hover:bg-slate-50/50 animate-fade-in"
                          style={{ animationDelay: `${Math.min(index, 10) * 20}ms` }}
                        >
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                            {formatDisplayDate(item.submission_date_timestamp)}
                          </TableCell>
                          <TableCell className="font-mono text-xs font-bold">
                            {item.policy_number}
                          </TableCell>
                          {isAdmin && (
                            <TableCell className="text-xs">
                              <span className="bg-primary/10 text-primary px-2 py-0.5 rounded font-bold uppercase">
                                {creditedAgent(item)}
                              </span>
                            </TableCell>
                          )}
                          <TableCell className="min-w-[140px] font-medium">{item.client_name || "-"}</TableCell>
                          <TableCell className="text-muted-foreground text-xs">
                            {item.product_type || "N/A"}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right font-bold">
                            {formatAFYC(item.premium)}
                          </TableCell>
                          <TableCell className="hidden md:table-cell">
                            {item.payment_frequency ? (
                              <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">
                                <CreditCard className="h-3 w-3 mr-1" />
                                {item.payment_frequency}
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground text-xs">-</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={item.status} />
                          </TableCell>
                          <TableCell className="hidden whitespace-nowrap text-xs text-muted-foreground md:table-cell">
                            {formatDisplayDate(item.enforce_date)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                
                <div className="p-4 border-t bg-slate-50/30">
                  <div className="flex justify-between items-center flex-wrap gap-3">
                    <p className="text-sm text-muted-foreground">
                      Total Cases Today: <span className="font-bold text-primary">{counts.total}</span>
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Total AFYC: <span className="font-bold text-primary">{formatAFYC(totalPremium)}</span>
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Approved: <span className="font-bold text-emerald-600">{counts.approved}</span> | 
                      Pending: <span className="font-bold text-amber-600">{counts.pending}</span> | 
                      Declined: <span className="font-bold text-rose-600">{counts.declined}</span>
                      {counts.other > 0 && (
                        <> | Other: <span className="font-bold text-slate-600">{counts.other}</span></>
                      )}
                    </p>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <style>{`
        @keyframes fade-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes fade-in-up {
          from {
            opacity: 0;
            transform: translateY(20px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        @keyframes slide-in-right {
          from {
            opacity: 0;
            transform: translateX(20px);
          }
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }
        @keyframes spin-slow {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .animate-fade-in {
          animation: fade-in 0.6s ease-out;
        }
        .animate-fade-in-up {
          animation: fade-in-up 0.6s ease-out forwards;
          opacity: 0;
        }
        .animate-slide-in-right {
          animation: slide-in-right 0.5s ease-out forwards;
          opacity: 0;
        }
        .animate-spin-slow {
          animation: spin-slow 2s linear infinite;
        }
      `}</style>
    </DashboardLayout>
  );
}