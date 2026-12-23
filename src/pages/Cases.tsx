import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
  Search, 
  Download, 
  FileText, 
  Loader2, 
  Calendar,
  X,
  ChevronDown,
  CreditCard,
  FileSpreadsheet,
  TrendingUp,
  Database as DatabaseIcon,
  Clock,
  CheckCircle2,
  RefreshCw,
  Ban,
  HelpCircle,
} from "lucide-react";
import { format, isValid } from "date-fns";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { classifyStatus, isAFYCEligible, isPostponed, statusLabel, type StatusCategory } from "@/lib/caseStatus";
import { agentCasesOrFilter, countByStatus, creditedAgent, premiumOf, productionDate, submissionDate, totalAFYC } from "@/lib/caseRules";
import { formatMytDate, mytMidnight, mytToday, parseDbDate } from "@/lib/myTime";
import { fetchAll } from "@/lib/fetchAll";
import { downloadCsv, mytIsoDate, toCsv } from "@/lib/csv";

type CaseRow = Database["public"]["Tables"]["cases"]["Row"];
// agent_id is nullable in the DB; the shared rules expect a string.
type Case = Omit<CaseRow, "agent_id"> & { agent_id: string };
const toCase = (row: CaseRow): Case => ({ ...row, agent_id: row.agent_id ?? "" });

interface Filters {
  /** Calendar days (local Date objects as picked); converted to MYT day bounds when filtering. */
  dateRange: {
    from: Date | null;
    to: Date | null;
  };
  status: string;
  search: string;
  datePreset?: string;
  paymentFrequency: string;
}

// Format a DB date for display in Malaysia time
const formatDisplayDate = (dateString: string | null): string => formatMytDate(parseDbDate(dateString), "-");

// Format AFYC/premium values
const formatAFYC = (value: number | null): string => {
  if (!value) return "0";
  return `${value.toLocaleString('en-MY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
};

// Date format for inputs
const formatDateInput = (date: Date | null): string => {
  if (!date) return "";
  return format(date, "dd.MM.yyyy");
};

const parseDateInput = (dateString: string): Date | null => {
  if (!dateString) return null;
  const parts = dateString.split('.');
  if (parts.length === 3) {
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const year = parseInt(parts[2], 10);
    const date = new Date(year, month, day);
    return isValid(date) ? date : null;
  }
  return null;
};

/** Does a case match the status dropdown value? Uses the shared status categories. */
const matchesStatusFilter = (status: string | null, filter: string): boolean => {
  const category = classifyStatus(status);
  switch (filter) {
    case "all":
      return true;
    case "inforce":
      return category === "approved";
    case "pending": // Pending includes Postponed (business rule)
      return category === "pending";
    case "postponed":
      return isPostponed(status);
    case "declined":
      return category === "declined" && statusLabel(status) !== "Cancelled";
    case "cancelled":
      return category === "declined" && statusLabel(status) === "Cancelled";
    case "other":
      return category === "other";
    default:
      return true;
  }
};

/** Apply all filters. Date bounds are whole MYT calendar days, end exclusive. */
const filterCases = (cases: Case[], filters: Filters): Case[] => {
  const searchLower = filters.search.toLowerCase();
  const { from, to } = filters.dateRange;
  const start = from ? mytMidnight(from.getFullYear(), from.getMonth(), from.getDate()) : null;
  const end = to ? mytMidnight(to.getFullYear(), to.getMonth(), to.getDate() + 1) : null;

  return cases.filter((c) => {
    if (
      searchLower &&
      !(
        c.policy_number?.toLowerCase().includes(searchLower) ||
        c.client_name?.toLowerCase().includes(searchLower) ||
        c.agent_id.toLowerCase().includes(searchLower) ||
        creditedAgent(c).toLowerCase().includes(searchLower)
      )
    ) {
      return false;
    }
    if (!matchesStatusFilter(c.status, filters.status)) return false;
    if (filters.paymentFrequency !== "all" && c.payment_frequency !== filters.paymentFrequency) return false;
    if (start || end) {
      // Same period rule as the Dashboard: approved cases count on their enforce
      // date (fallback submission date), others on their submission date.
      const d = productionDate(c);
      if (!d) return false;
      if (start && d.getTime() < start.getTime()) return false;
      if (end && d.getTime() >= end.getTime()) return false;
    }
    return true;
  });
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
  declined: <Ban className="h-3 w-3 mr-1" />,
  other: <HelpCircle className="h-3 w-3 mr-1" />,
};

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

const paymentFrequencyOptions = ["all", "Monthly", "Yearly", "Quarterly"];

export default function Cases() {
  const { user, isLoading, isAdmin } = useAuth();
  const [allCases, setAllCases] = useState<Case[]>([]); // ALL cases for stats
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [filters, setFilters] = useState<Filters>({
    dateRange: { from: null, to: null },
    status: "all",
    search: "",
    datePreset: "any",
    paymentFrequency: "all"
  });
  const [dateInputs, setDateInputs] = useState({
    from: "",
    to: ""
  });
  const [fromCalendarOpen, setFromCalendarOpen] = useState(false);
  const [toCalendarOpen, setToCalendarOpen] = useState(false);
  // Ignore responses from superseded requests (e.g. role resolving mid-fetch).
  const requestId = useRef(0);

  const PAGE_SIZE = 50;
  const userId = user?.id;

  const fetchAllCases = useCallback(async () => {
    if (!userId) return;
    const thisRequest = ++requestId.current;
    try {
      setLoading(true);
      setCurrentPage(1);

      let agentCode: string | null = null;
      if (!isAdmin) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('agent_code')
          .eq('id', userId)
          .maybeSingle();

        if (!profile?.agent_code) {
          if (thisRequest === requestId.current) setAllCases([]);
          return;
        }
        agentCode = profile.agent_code;
      }

      // Paged fetch (PostgREST caps each request at 1000 rows); agents get their
      // credited cases server-side so transferred cases follow the credited agent.
      const rows = await fetchAll<CaseRow>(() => {
        let query = supabase.from("cases").select("*");
        if (agentCode) query = query.or(agentCasesOrFilter(agentCode));
        return query.order("id");
      });

      if (thisRequest !== requestId.current) return;
      const cases = rows.map(toCase);
      // Newest submission first; cases without a valid date last.
      cases.sort((x, y) => (submissionDate(y)?.getTime() ?? -Infinity) - (submissionDate(x)?.getTime() ?? -Infinity));
      setAllCases(cases);
    } catch (error) {
      console.error("Error fetching cases:", error);
      toast.error("Failed to load cases");
    } finally {
      if (thisRequest === requestId.current) setLoading(false);
    }
  }, [userId, isAdmin]);

  useEffect(() => {
    fetchAllCases();
  }, [fetchAllCases]);

  useEffect(() => {
    if (filters.dateRange.from) {
      setDateInputs(prev => ({ ...prev, from: formatDateInput(filters.dateRange.from) }));
    } else {
      setDateInputs(prev => ({ ...prev, from: "" }));
    }
    
    if (filters.dateRange.to) {
      setDateInputs(prev => ({ ...prev, to: formatDateInput(filters.dateRange.to) }));
    } else {
      setDateInputs(prev => ({ ...prev, to: "" }));
    }
  }, [filters.dateRange]);

  // Derived from data + filters so an empty refresh never leaves stale rows on screen.
  const filteredCases = useMemo(() => filterCases(allCases, filters), [allCases, filters]);
  const displayCases = useMemo(() => filteredCases.slice(0, currentPage * PAGE_SIZE), [filteredCases, currentPage]);
  const hasMore = filteredCases.length > displayCases.length;
  const counts = useMemo(() => countByStatus(filteredCases), [filteredCases]);
  const totalPremiumSum = useMemo(() => totalAFYC(filteredCases), [filteredCases]);

  const updateFilters = (patch: Partial<Filters>) => {
    setFilters(prev => ({ ...prev, ...patch }));
    setCurrentPage(1);
  };

  const refreshData = async () => {
    setRefreshing(true);
    await fetchAllCases();
    toast.success("Data refreshed");
    setRefreshing(false);
  };

  const loadMoreCases = () => {
    if (loadingMore) return;
    setLoadingMore(true);
    setCurrentPage(prev => prev + 1);
    setTimeout(() => setLoadingMore(false), 300);
  };

  // Presets are Malaysia calendar days, whatever the device timezone.
  const handleDatePreset = (preset: string) => {
    const t = mytToday();
    const day = (offsetMonths: number, d: number) => new Date(t.year, t.month + offsetMonths, d);
    let from: Date | null = null;
    let to: Date | null = null;

    switch (preset) {
      case "today":
        from = day(0, t.day);
        to = day(0, t.day);
        break;
      case "yesterday":
        from = day(0, t.day - 1);
        to = day(0, t.day - 1);
        break;
      case "thisMonth":
        from = day(0, 1);
        to = day(1, 0);
        break;
      case "pastMonth":
        from = day(-1, 1);
        to = day(0, 0);
        break;
      case "past3Months":
        from = day(-3, t.day);
        to = day(0, t.day);
        break;
      default:
        from = null;
        to = null;
    }

    updateFilters({ dateRange: { from, to }, datePreset: preset });
  };

  const handleDateInputChange = (type: 'from' | 'to', value: string) => {
    setDateInputs(prev => ({ ...prev, [type]: value }));
    
    const date = parseDateInput(value);
    if (date) {
      updateFilters({ dateRange: { ...filters.dateRange, [type]: date }, datePreset: "custom" });
    }
  };

  const handleDateInputBlur = (type: 'from' | 'to') => {
    if (!dateInputs[type]) {
      updateFilters({ dateRange: { ...filters.dateRange, [type]: null }, datePreset: "custom" });
    }
  };

  const handleFromDateSelect = (date: Date | undefined) => {
    if (date) {
      updateFilters({ dateRange: { ...filters.dateRange, from: date }, datePreset: "custom" });
    }
    setFromCalendarOpen(false);
  };

  const handleToDateSelect = (date: Date | undefined) => {
    if (date) {
      updateFilters({ dateRange: { ...filters.dateRange, to: date }, datePreset: "custom" });
    }
    setToCalendarOpen(false);
  };

  const clearFilters = () => {
    setFilters({
      dateRange: { from: null, to: null },
      status: "all",
      search: "",
      datePreset: "any",
      paymentFrequency: "all"
    });
    setDateInputs({ from: "", to: "" });
    setCurrentPage(1);
  };

  const getActiveFilterCount = () => {
    let count = 0;
    if (filters.search) count++;
    if (filters.status !== "all") count++;
    if (filters.paymentFrequency !== "all") count++;
    if (filters.dateRange.from || filters.dateRange.to) count++;
    return count;
  };

  const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

  const handleExportStyledExcel = async () => {
    const filteredForExport = filteredCases;
    
    if (filteredForExport.length === 0) {
      toast.error("No data to export based on current filters.");
      return;
    }

    setExporting(true);

    try {
      const XLSX = await import("xlsx"); // loaded only when exporting
      const wb = XLSX.utils.book_new();
      const exportCounts = countByStatus(filteredForExport);
      const exportAFYC = totalAFYC(filteredForExport);

      const coverData = [
        ["SUPERACHIEVER"],
        ["All Cases Report"],
        [""],
        [`Report Generated: ${format(new Date(), "dd MMMM yyyy, HH:mm:ss")}`],
        [""],
        ["Filter Information"],
        [`Date Range: ${filters.dateRange.from ? format(filters.dateRange.from, "dd MMM yyyy") : "All"} - ${filters.dateRange.to ? format(filters.dateRange.to, "dd MMM yyyy") : "All"}`],
        [`Status: ${filters.status === "all" ? "All Status" : filters.status}`],
        [`Payment Frequency: ${filters.paymentFrequency === "all" ? "All Frequencies" : filters.paymentFrequency}`],
        [`Search Query: ${filters.search || "None"}`],
        [""],
        ["Report Summary"],
        [`Total Cases: ${exportCounts.total}`],
        [`Total AFYC (Approved + Pending + Postponed): ${exportAFYC.toLocaleString()}`],
        [`Approved/Inforce Cases: ${exportCounts.approved}`],
        [`Pending Cases (incl. Postponed): ${exportCounts.pending}`],
        [`Declined/Cancelled Cases: ${exportCounts.declined}`],
        [`Other Cases: ${exportCounts.other}`],
        [""],
        ["Prepared by: SuperAchiever System"],
        ["This report is auto-generated by SuperAchiever Data Management System"],
      ];
      
      const wsCover = XLSX.utils.aoa_to_sheet(coverData);
      wsCover['!cols'] = [{ wch: 50 }];
      XLSX.utils.book_append_sheet(wb, wsCover, "Cover");

      const exportData = filteredForExport.map((c, index) => ({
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
        "Included in AFYC": isAFYCEligible(c.status) ? "Yes" : "No"
      }));

      const wsData = XLSX.utils.json_to_sheet(exportData);
      wsData['!cols'] = [
        { wch: 6 }, { wch: 18 }, { wch: 12 }, { wch: 30 }, { wch: 15 },
        { wch: 15 }, { wch: 12 }, { wch: 15 }, { wch: 15 }, { wch: 18 }, { wch: 12 }
      ];
      XLSX.utils.book_append_sheet(wb, wsData, "All Cases");

      const total = exportCounts.total;
      const summaryData = [
        { "Metric": "Report Information", "Value": "" },
        { "Metric": "Report Date", "Value": format(new Date(), "dd MMMM yyyy") },
        { "Metric": "Report Time", "Value": format(new Date(), "HH:mm:ss") },
        { "Metric": "Generated By", "Value": user?.email || "System" },
        { "Metric": "", "Value": "" },
        { "Metric": "Production Summary", "Value": "" },
        { "Metric": "Total Cases", "Value": total },
        { "Metric": "Total AFYC (Approved + Pending + Postponed)", "Value": `RM ${exportAFYC.toLocaleString()}` },
        { "Metric": "Average AFYC per Case", "Value": total > 0 ? `RM ${Math.round(exportAFYC / total).toLocaleString()}` : "RM 0" },
        { "Metric": "", "Value": "" },
        { "Metric": "Status Breakdown", "Value": "" },
        { "Metric": "Approved/Inforce Cases", "Value": `${exportCounts.approved} (${pct(exportCounts.approved, total)}%)` },
        { "Metric": "Pending Cases (incl. Postponed)", "Value": `${exportCounts.pending} (${pct(exportCounts.pending, total)}%)` },
        { "Metric": "Declined/Cancelled Cases", "Value": `${exportCounts.declined} (${pct(exportCounts.declined, total)}%)` },
        { "Metric": "Other Cases", "Value": `${exportCounts.other} (${pct(exportCounts.other, total)}%)` },
      ];
      
      const wsSummary = XLSX.utils.json_to_sheet(summaryData);
      wsSummary['!cols'] = [{ wch: 40 }, { wch: 30 }];
      XLSX.utils.book_append_sheet(wb, wsSummary, "Summary");

      const dateStr = format(new Date(), "yyyyMMdd_HHmm");
      const filterStr = filters.status !== "all" ? `_${filters.status}` : "";
      const filename = `SuperAchiever_Cases_Report${filterStr}_${dateStr}.xlsx`;

      XLSX.writeFile(wb, filename);
      
      toast.success(`Exported ${filteredForExport.length} cases to beautifully formatted Excel`);
    } catch (error) {
      console.error("Export error:", error);
      toast.error("Failed to export data");
    } finally {
      setExporting(false);
    }
  };

  const handleExportCSV = () => {
    const filteredForExport = filteredCases;
    
    if (filteredForExport.length === 0) {
      toast.error("No data to export based on current filters.");
      return;
    }

    const headers = [
      "Policy Number", "Agent ID", "Agent Name", "Product", "AFYC", 
      "Status", "Submission Date", "Enforce Date", "Payment Frequency", "Included in AFYC"
    ];
    
    const csvContent = toCsv(
      headers,
      filteredForExport.map(c => [
        c.policy_number,
        creditedAgent(c),
        c.client_name,
        c.product_type || "N/A",
        premiumOf(c).toFixed(0),
        statusLabel(c.status),
        mytIsoDate(submissionDate(c)),
        mytIsoDate(parseDbDate(c.enforce_date)),
        c.payment_frequency || "N/A",
        isAFYCEligible(c.status) ? "Yes" : "No"
      ])
    );

    const dateStr = format(new Date(), "yyyyMMdd_HHmm");
    const filterStr = filters.status !== "all" ? `_${filters.status}` : "";
    downloadCsv(`Cases_Report${filterStr}_${dateStr}.csv`, csvContent);
    
    toast.success(`Exported ${filteredForExport.length} cases to CSV`);
  };

  if (isLoading) return (
    <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-slate-50 to-slate-100">
      <div className="text-center space-y-4 animate-fade-in">
        <div className="relative">
          <Loader2 className="h-16 w-16 animate-spin text-primary mx-auto" />
          <div className="absolute inset-0 animate-ping rounded-full bg-primary/20" />
        </div>
        <p className="text-slate-500 font-medium animate-pulse">Loading Cases...</p>
      </div>
    </div>
  );
  
  if (!user) return <Navigate to="/auth" replace />;

  return (
    <DashboardLayout>
      <div className="space-y-6 animate-fade-in">
        <PageHeader
          title={isAdmin ? "Global Case Management" : "My Cases"}
          description={isAdmin ? "Full archive of all cases with advanced filtering" : "Your case history"}
          icon={DatabaseIcon}
          actions={
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={refreshData}
                disabled={refreshing}
                className="h-10 gap-2 sm:h-9"
              >
                <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
                Refresh
              </Button>
              {filteredCases.length > 0 && (
                <>
                  <Button
                    onClick={handleExportStyledExcel}
                    disabled={exporting}
                    className="h-10 gap-2 bg-gradient-to-r from-emerald-500 to-green-500 shadow-lg transition-all duration-300 hover:from-emerald-600 hover:to-green-600 active:scale-95"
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
                    CSV
                  </Button>
                </>
              )}
            </>
          }
        />

        {/* Stats Cards - Now showing accurate counts from all cases */}
        <div className={cn("grid grid-cols-2 gap-4", counts.other > 0 ? "lg:grid-cols-3 xl:grid-cols-6" : "lg:grid-cols-5")}>
          <Card className="rounded-2xl border-none shadow-lg hover:shadow-xl transition-all duration-300 animate-fade-in-up bg-gradient-to-br from-blue-50 to-white">
            <CardContent className="flex items-center gap-3 p-4 sm:gap-4 sm:p-5">
              <div className="hidden shrink-0 rounded-xl bg-blue-100 p-3 sm:block">
                <DatabaseIcon className="h-6 w-6 text-blue-600" />
              </div>
              <div className="min-w-0">
                <p className="break-words text-xl font-bold text-blue-900 sm:text-2xl">{counts.total.toLocaleString()}</p>
                <p className="text-xs font-semibold uppercase tracking-wide text-blue-500">Total Cases</p>
              </div>
            </CardContent>
          </Card>
          
          <Card className="rounded-2xl border-none shadow-lg hover:shadow-xl transition-all duration-300 animate-fade-in-up bg-gradient-to-br from-emerald-50 to-white" style={{ animationDelay: "0.1s" }}>
            <CardContent className="flex items-center gap-3 p-4 sm:gap-4 sm:p-5">
              <div className="hidden shrink-0 rounded-xl bg-emerald-100 p-3 sm:block">
                <CheckCircle2 className="h-6 w-6 text-emerald-600" />
              </div>
              <div className="min-w-0">
                <p className="break-words text-xl font-bold text-emerald-900 sm:text-2xl">{counts.approved.toLocaleString()}</p>
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-500">Approved/Inforce</p>
              </div>
            </CardContent>
          </Card>
          
          <Card className="rounded-2xl border-none shadow-lg hover:shadow-xl transition-all duration-300 animate-fade-in-up bg-gradient-to-br from-amber-50 to-white" style={{ animationDelay: "0.2s" }}>
            <CardContent className="flex items-center gap-3 p-4 sm:gap-4 sm:p-5">
              <div className="hidden shrink-0 rounded-xl bg-amber-100 p-3 sm:block">
                <Clock className="h-6 w-6 text-amber-600" />
              </div>
              <div className="min-w-0">
                <p className="break-words text-xl font-bold text-amber-900 sm:text-2xl">{counts.pending.toLocaleString()}</p>
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-500">Pending (incl. Postponed)</p>
              </div>
            </CardContent>
          </Card>
          
          <Card className="rounded-2xl border-none shadow-lg hover:shadow-xl transition-all duration-300 animate-fade-in-up bg-gradient-to-br from-rose-50 to-white" style={{ animationDelay: "0.3s" }}>
            <CardContent className="flex items-center gap-3 p-4 sm:gap-4 sm:p-5">
              <div className="hidden shrink-0 rounded-xl bg-rose-100 p-3 sm:block">
                <Ban className="h-6 w-6 text-rose-600" />
              </div>
              <div className="min-w-0">
                <p className="break-words text-xl font-bold text-rose-900 sm:text-2xl">{counts.declined.toLocaleString()}</p>
                <p className="text-xs font-semibold uppercase tracking-wide text-rose-500">Declined / Cancelled</p>
              </div>
            </CardContent>
          </Card>

          {counts.other > 0 && (
            <Card className="rounded-2xl border-none shadow-lg hover:shadow-xl transition-all duration-300 animate-fade-in-up bg-gradient-to-br from-slate-50 to-white" style={{ animationDelay: "0.35s" }}>
              <CardContent className="flex items-center gap-3 p-4 sm:gap-4 sm:p-5">
                <div className="hidden shrink-0 rounded-xl bg-slate-100 p-3 sm:block">
                  <HelpCircle className="h-6 w-6 text-slate-600" />
                </div>
                <div className="min-w-0">
                  <p className="break-words text-xl font-bold text-slate-900 sm:text-2xl">{counts.other.toLocaleString()}</p>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Other</p>
                </div>
              </CardContent>
            </Card>
          )}
          
          {/* With five cards the AFYC card takes a full row on phones instead of leaving a gap. */}
          <Card className={cn("rounded-2xl border-none shadow-lg hover:shadow-xl transition-all duration-300 animate-fade-in-up bg-gradient-to-br from-purple-50 to-white", counts.other === 0 && "col-span-2 lg:col-span-1")} style={{ animationDelay: "0.4s" }}>
            <CardContent className="flex items-center gap-3 p-4 sm:gap-4 sm:p-5">
              <div className="hidden shrink-0 rounded-xl bg-purple-100 p-3 sm:block">
                <TrendingUp className="h-6 w-6 text-purple-600" />
              </div>
              <div className="min-w-0">
                <p className="whitespace-nowrap text-lg font-bold tabular-nums text-purple-900 sm:text-2xl lg:text-lg xl:text-2xl">{formatAFYC(totalPremiumSum)}</p>
                <p className="text-xs font-semibold uppercase tracking-wide text-purple-500">Total AFYC*</p>
                <p className="mt-0.5 text-[10px] text-purple-400">*Approved + Pending + Postponed</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Search and Filter Bar */}
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-gradient-to-r from-slate-50 to-white p-4 animate-fade-in-up" style={{ animationDelay: "0.5s" }}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="w-full gap-2 sm:w-auto">
                <Calendar className="h-4 w-4" />
                Date Range
                <ChevronDown className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-48">
              <DropdownMenuLabel>Presets</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => handleDatePreset("any")}>Any Date</DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleDatePreset("today")}>Today</DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleDatePreset("yesterday")}>Yesterday</DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleDatePreset("thisMonth")}>This Month</DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleDatePreset("pastMonth")}>Past Month</DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleDatePreset("past3Months")}>Past 3 Months</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Popover open={fromCalendarOpen} onOpenChange={setFromCalendarOpen}>
            <PopoverTrigger asChild>
              <div className="relative w-[calc(50%-0.375rem)] sm:w-auto">
                <Input
                  placeholder="From"
                  value={dateInputs.from}
                  onChange={(e) => handleDateInputChange('from', e.target.value)}
                  onBlur={() => handleDateInputBlur('from')}
                  className="w-full pr-8 sm:w-32"
                />
                <Calendar className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
              </div>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <CalendarComponent
                mode="single"
                selected={filters.dateRange.from || undefined}
                onSelect={handleFromDateSelect}
                initialFocus
              />
            </PopoverContent>
          </Popover>

          <Popover open={toCalendarOpen} onOpenChange={setToCalendarOpen}>
            <PopoverTrigger asChild>
              <div className="relative w-[calc(50%-0.375rem)] sm:w-auto">
                <Input
                  placeholder="To"
                  value={dateInputs.to}
                  onChange={(e) => handleDateInputChange('to', e.target.value)}
                  onBlur={() => handleDateInputBlur('to')}
                  className="w-full pr-8 sm:w-32"
                />
                <Calendar className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
              </div>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <CalendarComponent
                mode="single"
                selected={filters.dateRange.to || undefined}
                onSelect={handleToDateSelect}
                initialFocus
              />
            </PopoverContent>
          </Popover>

          {(filters.dateRange.from || filters.dateRange.to) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => updateFilters({ dateRange: { from: null, to: null }, datePreset: "any" })}
              className="h-10 w-10"
              aria-label="Clear dates"
            >
              <X className="h-4 w-4" />
            </Button>
          )}

          <div className="relative w-full sm:w-auto sm:min-w-[200px] sm:flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input 
              placeholder="Search by Policy, Client, or Agent ID..." 
              className="pl-10"
              value={filters.search}
              onChange={(e) => updateFilters({ search: e.target.value })}
            />
          </div>

          <Select value={filters.status} onValueChange={(value) => updateFilters({ status: value })}>
            <SelectTrigger className="w-[calc(50%-0.375rem)] sm:w-36" aria-label="Status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="inforce">Inforce / Approved</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="postponed">Postponed</SelectItem>
              <SelectItem value="declined">Declined</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
              <SelectItem value="other">Other</SelectItem>
            </SelectContent>
          </Select>

          <Select value={filters.paymentFrequency} onValueChange={(value) => updateFilters({ paymentFrequency: value })}>
            <SelectTrigger className="w-[calc(50%-0.375rem)] sm:w-36" aria-label="Payment frequency">
              <SelectValue placeholder="Payment Frequency" />
            </SelectTrigger>
            <SelectContent>
              {paymentFrequencyOptions.map((freq) => (
                <SelectItem key={freq} value={freq}>
                  {freq === "all" ? "All Frequencies" : freq}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {getActiveFilterCount() > 0 && (
            <Button variant="ghost" size="sm" onClick={clearFilters} className="gap-2">
              <X className="h-4 w-4" />
              Clear ({getActiveFilterCount()})
            </Button>
          )}
        </div>

        {/* Results Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 animate-fade-in-up" style={{ animationDelay: "0.6s" }}>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <Badge variant="outline" className="px-3 py-1 text-sm font-bold">
              <FileText className="h-3 w-3 mr-1" />
              {displayCases.length} of {filteredCases.length} cases
            </Badge>
            <Badge variant="outline" className="px-3 py-1 text-sm font-bold bg-emerald-50 text-emerald-700 border-emerald-200">
              <TrendingUp className="h-3 w-3 mr-1" />
              {formatAFYC(totalPremiumSum)}
            </Badge>
            <Badge variant="outline" className="border-purple-200 bg-purple-50 px-3 py-1 text-[10px] font-bold text-purple-600">
              *AFYC includes Approved + Pending + Postponed only
            </Badge>
          </div>
          {filters.dateRange.from && filters.dateRange.to && (
            <div className="text-sm text-muted-foreground flex items-center gap-1">
              <Calendar className="h-3 w-3" />
              {format(filters.dateRange.from, "dd MMM yyyy")} - {format(filters.dateRange.to, "dd MMM yyyy")}
            </div>
          )}
        </div>

        {/* Cases Table */}
        <Card className="overflow-hidden rounded-2xl border-none shadow-xl animate-fade-in-up" style={{ animationDelay: "0.7s" }}>
          <CardContent className="p-0">
            {loading ? (
              <div className="py-20 text-center">
                <Loader2 className="animate-spin mx-auto h-8 w-8 text-primary" />
                <p className="text-sm text-muted-foreground mt-2">Loading cases...</p>
              </div>
            ) : displayCases.length === 0 ? (
              <div className="py-20 text-center">
                <div className="relative w-24 h-24 mx-auto mb-4">
                  <FileText className="h-16 w-16 mx-auto text-slate-300 opacity-30" />
                  <div className="absolute inset-0 animate-ping rounded-full bg-slate-200/50" />
                </div>
                <p className="text-lg font-semibold text-slate-400">No cases found</p>
                <p className="text-sm text-slate-400 mt-1">Try adjusting your filters</p>
                {getActiveFilterCount() > 0 && (
                  <Button variant="link" onClick={clearFilters} className="mt-2">
                    Clear all filters
                  </Button>
                )}
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <Table className="min-w-[620px] md:min-w-[860px]">
                    <TableHeader>
                      <TableRow className="bg-gradient-to-r from-slate-50 to-white">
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
                      {displayCases.map((item, index) => (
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

                {hasMore && (
                  <div className="flex justify-center py-6 border-t">
                    <Button
                      variant="outline"
                      onClick={loadMoreCases}
                      disabled={loadingMore}
                      className="min-w-[200px] gap-2"
                    >
                      {loadingMore ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Loading...
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-4 w-4" />
                          Load More Cases
                        </>
                      )}
                    </Button>
                  </div>
                )}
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
        @keyframes slide-in-left {
          from {
            opacity: 0;
            transform: translateX(-20px);
          }
          to {
            opacity: 1;
            transform: translateX(0);
          }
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
        .animate-slide-in-left {
          animation: slide-in-left 0.5s ease-out forwards;
          opacity: 0;
        }
      `}</style>
    </DashboardLayout>
  );
}