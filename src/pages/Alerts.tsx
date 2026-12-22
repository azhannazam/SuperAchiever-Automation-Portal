import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { 
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { 
  Bell, 
  CheckCircle2, 
  Loader2, 
  Clock, 
  Calendar, 
  ShieldCheck, 
  AlertTriangle, 
  AlertOctagon, 
  Send,
  Sparkles,
  TrendingUp,
  Zap,
  RefreshCw,
  Mail,
  MailCheck,
  MailOpen,
  X,
  Hourglass,
  Flame,
  Trash2,
} from "lucide-react";
import { format, differenceInDays } from "date-fns";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { Tables } from "@/integrations/supabase/types";
import { isPending } from "@/lib/caseStatus";
import { creditedAgent } from "@/lib/caseRules";
import { parseDbDate, formatMytDate } from "@/lib/myTime";
import { fetchAll } from "@/lib/fetchAll";

type CaseRow = Tables<"cases">;
type AlertRow = Tables<"alerts">;
/** Admins see pending cases, agents see their alerts; both share one list. */
type ListItem = Partial<CaseRow> & Partial<AlertRow> & { id: string };

/** Whole days since a DB date, or null when the date is missing/invalid. */
const daysSince = (value: string | null | undefined): number | null => {
  const d = parseDbDate(value);
  return d ? differenceInDays(new Date(), d) : null;
};

const STAT_TONES: Record<string, { card: string; iconBg: string; icon: string; value: string; label: string }> = {
  blue: { card: "bg-gradient-to-br from-blue-50 to-white", iconBg: "bg-blue-100", icon: "text-blue-600", value: "text-blue-900", label: "text-blue-500" },
  orange: { card: "bg-gradient-to-br from-orange-50 to-white", iconBg: "bg-orange-100", icon: "text-orange-600", value: "text-orange-900", label: "text-orange-500" },
  amber: { card: "bg-gradient-to-br from-amber-50 to-white", iconBg: "bg-amber-100", icon: "text-amber-600", value: "text-amber-900", label: "text-amber-500" },
  red: { card: "bg-gradient-to-br from-red-50 to-white", iconBg: "bg-red-100", icon: "text-red-600", value: "text-red-900", label: "text-red-500" },
  emerald: { card: "bg-gradient-to-br from-emerald-50 to-white", iconBg: "bg-emerald-100", icon: "text-emerald-600", value: "text-emerald-900", label: "text-emerald-500" },
};

// Info icon component
const InfoIcon = ({ className }: { className?: string }) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
);

export default function Alerts() {
  const { user, role, isLoading, isAdmin } = useAuth();
  const [alerts, setAlerts] = useState<ListItem[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [activeTab, setActiveTab] = useState("all");
  const [refreshing, setRefreshing] = useState(false);

  // --- POPUP STATES ---
  const [isNotifyOpen, setIsNotifyOpen] = useState(false);
  const [selectedCase, setSelectedCase] = useState<ListItem | null>(null);
  const [customMessage, setCustomMessage] = useState("");

  

  // Calculate word count
  const currentWordCount = customMessage.trim() === "" ? 0 : customMessage.trim().split(/\s+/).length;

  const fetchAlerts = useCallback(async (showToast = false) => {
    try {
      setLoadingData(true);
      if (isAdmin) {
        // Fetch every case (paged past the 1000-row cap), then keep the ones the
        // shared classifier calls pending (includes postponed).
        const data = await fetchAll<CaseRow>(() =>
          supabase.from("cases").select("*").order("id", { ascending: true }),
        );
        const pendingCases = data
          .filter((caseItem) => isPending(caseItem.status))
          // Newest submission first; cases without a valid date go last.
          .sort(
            (a, b) =>
              (parseDbDate(b.submission_date_timestamp)?.getTime() ?? -Infinity) -
              (parseDbDate(a.submission_date_timestamp)?.getTime() ?? -Infinity),
          );
        setAlerts(pendingCases);
        
        if (showToast) toast.success(`Found ${pendingCases.length} pending cases`);
      } else {
        const { data, error } = await supabase
          .from("alerts")
          .select("*")
          .eq("user_id", user?.id ?? "")
          .order("created_at", { ascending: false });

        if (error) throw error;
        setAlerts(data || []);
        if (showToast) toast.success(`${data?.length || 0} alerts loaded`);
      }
    } catch (error) {
      console.error("Fetch error:", error);
      toast.error(`Failed to load alerts: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setLoadingData(false);
    }
  }, [isAdmin, user?.id]);

  // Wait until the role is known, otherwise an admin would first load the agent view.
  useEffect(() => {
    if (user && !isLoading) fetchAlerts();
  }, [user, isLoading, fetchAlerts]);

  const refreshAlerts = async () => {
    setRefreshing(true);
    await fetchAlerts(true);
    setRefreshing(false);
  };

  const markAsRead = async (alertId: string) => {
    try {
      const { data, error } = await supabase.from("alerts").update({ is_read: true }).eq("id", alertId).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Alert not found");
      setAlerts(prev => prev.map(a => a.id === alertId ? { ...a, is_read: true } : a));
      toast.success("Marked as read");
    } catch (error) {
      console.error("Mark as read error:", error);
      toast.error("Update failed");
    }
  };

  const markAllAsRead = async () => {
    const unreadAlerts = alerts.filter(a => !a.is_read);
    if (unreadAlerts.length === 0) {
      toast.info("No unread alerts");
      return;
    }
    
    try {
      const ids = unreadAlerts.map((a) => a.id);
      const { data, error } = await supabase.from("alerts").update({ is_read: true }).in("id", ids).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("No alerts were updated");
      const idSet = new Set(ids);
      setAlerts(prev => prev.map(a => (idSet.has(a.id) ? { ...a, is_read: true } : a)));
      toast.success(`Marked ${unreadAlerts.length} alerts as read`);
    } catch (error) {
      console.error("Mark all read error:", error);
      toast.error("Failed to mark all as read");
    }
  };

  const deleteAlert = async (alertId: string) => {
    try {
      const { data, error } = await supabase.from("alerts").delete().eq("id", alertId).select("id");
      if (error) throw error;
      // RLS can silently match 0 rows: only report success when a row was really removed.
      if (!data || data.length === 0) throw new Error("You can only delete your own alerts.");
      setAlerts(prev => prev.filter(a => a.id !== alertId));
      toast.success("Alert deleted");
    } catch (error) {
      console.error("Delete alert error:", error);
      toast.error(`Delete failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const openNotifyPopup = (caseItem: ListItem) => {
    setSelectedCase(caseItem);
    setCustomMessage("");
    setIsNotifyOpen(true);
  };

  const handleSendNotification = async () => {
    if (currentWordCount > 50) return toast.error("Message exceeds 50 words!");
    if (!selectedCase) return;

    // Notify the agent who currently holds credit for the case (after transfers).
    const agentCode = creditedAgent({
      agent_id: selectedCase.agent_id ?? "",
      credited_agent_id: selectedCase.credited_agent_id,
    });
    if (!agentCode) return toast.error("This case has no agent code");

    try {
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("id")
        .eq("agent_code", agentCode)
        .maybeSingle();
      if (profileError) throw profileError;
      if (!profile?.id) {
        toast.error(`Agent ${agentCode} is not in the agent list, so no alert was sent.`);
        return;
      }

      const days = daysSince(selectedCase.submission_date_timestamp);
      const age = days === null ? "" : ` after ${days} days`;

      const { error: insertError } = await supabase.from("alerts").insert({
        user_id: profile.id,
        title: `⚠️ Admin Follow-up: ${selectedCase.policy_number ?? "-"}`,
        message: customMessage || `Proposal for ${selectedCase.client_name ?? "your client"} is still ${selectedCase.status || "pending"}${age}.`,
        is_read: false
      });
      if (insertError) {
        // alerts.user_id must be a real login: an agent who hasn't signed up and linked
        // their agent code yet can't receive alerts.
        if (insertError.code === "23503" || /foreign key/i.test(insertError.message)) {
          toast.error(`Agent ${agentCode} hasn't linked their login yet — they can't receive alerts.`);
          return;
        }
        throw insertError;
      }

      toast.success(`Reminder sent to Agent ${agentCode}. They will see it after signing in with their linked login.`);
      setIsNotifyOpen(false);
    } catch (err) {
      console.error("Notify agent error:", err);
      toast.error(`Failed to notify agent: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Calculate stats for admin dashboard
  const totalPending = alerts.length;
  const pendingLessThan3Days = alerts.filter(item => {
    const daysPending = daysSince(item.submission_date_timestamp);
    return daysPending !== null && daysPending < 3;
  }).length;
  const urgentCases = alerts.filter(item => {
    const daysPending = daysSince(item.submission_date_timestamp);
    return daysPending !== null && daysPending > 7;
  }).length;
  const midCases = alerts.filter(item => {
    const daysPending = daysSince(item.submission_date_timestamp);
    return daysPending !== null && daysPending >= 3 && daysPending <= 7;
  }).length;

  const unreadCount = alerts.filter(a => !a.is_read).length;

  if (isLoading) return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 to-slate-100">
      <div className="text-center space-y-4 animate-fade-in">
        <div className="relative">
          <Loader2 className="h-16 w-16 animate-spin text-primary mx-auto" />
          <div className="absolute inset-0 animate-ping rounded-full bg-primary/20" />
        </div>
        <p className="text-slate-500 font-medium animate-pulse">Loading Alerts Center...</p>
      </div>
    </div>
  );
  
  if (!user) return <Navigate to="/auth" replace />;

  const filteredAlerts = activeTab === "unread" ? alerts.filter(a => !a.is_read) : alerts;

  return (
    <DashboardLayout>
      <div className="space-y-6 animate-fade-in">
        {/* Header with Animation */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1 animate-slide-in-right">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-gradient-to-br from-amber-500/10 to-amber-500/5">
                <Bell className="h-8 w-8 text-amber-500" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
                  {isAdmin ? "Stale Case Monitor" : "My Alerts"}
                </h1>
                <p className="text-muted-foreground text-sm">
                  {isAdmin ? "Tracking cases requiring agent follow-up" : "Personal policy updates and notifications"}
                </p>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 animate-slide-in-left">
            <Badge className="px-4 py-2 text-xs font-black bg-gradient-to-r from-slate-800 to-slate-900 text-white uppercase tracking-wider shadow-lg">
              <ShieldCheck className="h-3 w-3 mr-1" />
              {isAdmin ? "Admin" : "Agent"}
            </Badge>
          </div>
        </div>

        {/* --- STATS CARDS (real counts; admins: pending cases, agents: their alerts) --- */}
        <div className="grid gap-4 grid-cols-2 md:grid-cols-4">
          {(isAdmin
            ? [
                { label: "Total Pending Cases", value: totalPending, icon: Bell, tone: "blue" },
                { label: "Under 3 Days", value: pendingLessThan3Days, icon: Hourglass, tone: "orange" },
                { label: "3 to 7 Days", value: midCases, icon: Clock, tone: "amber" },
                { label: "Urgent (> 7 days)", value: urgentCases, icon: Flame, tone: "red" },
              ]
            : [
                { label: "All Alerts", value: alerts.length, icon: Bell, tone: "blue" },
                { label: "Unread", value: unreadCount, icon: MailOpen, tone: "orange" },
                { label: "Read", value: alerts.length - unreadCount, icon: MailCheck, tone: "emerald" },
                { label: "Follow-ups", value: alerts.filter((a) => (a.title ?? "").includes("Admin Follow-up")).length, icon: Send, tone: "red" },
              ]
          ).map((stat, i) => (
            <Card
              key={stat.label}
              className={cn("border-none shadow-lg animate-fade-in-up", STAT_TONES[stat.tone].card)}
              style={{ animationDelay: `${i * 0.1}s` }}
            >
              <CardContent className="flex items-center gap-4 p-5">
                <div className={cn("rounded-xl p-3", STAT_TONES[stat.tone].iconBg)}>
                  <stat.icon className={cn("h-6 w-6", STAT_TONES[stat.tone].icon)} />
                </div>
                <div>
                  <p className={cn("text-2xl font-black", STAT_TONES[stat.tone].value)}>{stat.value}</p>
                  <p className={cn("text-[10px] font-bold uppercase tracking-widest", STAT_TONES[stat.tone].label)}>{stat.label}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* --- MAIN CONTENT --- */}
        <Card className="shadow-xl border-none overflow-hidden animate-fade-in-up" style={{ animationDelay: "0.4s" }}>
          <CardHeader className="bg-gradient-to-r from-slate-50 to-white pb-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full sm:w-auto">
                <TabsList className="bg-slate-100/50 p-1">
                  <TabsTrigger value="all" className="font-bold data-[state=active]:bg-white data-[state=active]:shadow-sm transition-all duration-300">
                    <Mail className="h-4 w-4 mr-2" />
                    All {isAdmin ? "Pending" : "Alerts"}
                  </TabsTrigger>
                  {!isAdmin && (
                    <TabsTrigger value="unread" className="font-bold data-[state=active]:bg-white data-[state=active]:shadow-sm transition-all duration-300">
                      <MailOpen className="h-4 w-4 mr-2" />
                      Unread ({unreadCount})
                    </TabsTrigger>
                  )}
                </TabsList>
              </Tabs>
              
              <div className="flex items-center gap-2">
                {!isAdmin && unreadCount > 0 && (
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={markAllAsRead}
                    className="gap-2 hover:bg-primary/5 transition-all duration-300"
                  >
                    <MailCheck className="h-4 w-4" />
                    Mark All Read
                  </Button>
                )}
                <Button 
                  variant="outline" 
                  size="sm" 
                  onClick={refreshAlerts}
                  disabled={refreshing}
                  className="gap-2 hover:bg-primary/5 transition-all duration-300"
                >
                  <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
                  Refresh
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-6">
            {loadingData ? (
              <div className="flex flex-col items-center justify-center py-20">
                <Loader2 className="h-10 w-10 animate-spin text-primary mb-4" />
                <p className="text-sm text-muted-foreground">Loading alerts...</p>
              </div>
            ) : filteredAlerts.length === 0 ? (
              <div className="text-center py-20 animate-fade-in">
                <div className="relative w-24 h-24 mx-auto mb-4">
                  <ShieldCheck className="h-16 w-16 mx-auto text-emerald-300 opacity-30" />
                  <div className="absolute inset-0 animate-ping rounded-full bg-emerald-200/50" />
                </div>
                <p className="text-lg font-semibold text-slate-400">All Clear!</p>
                <p className="text-sm text-slate-400 mt-1">No {isAdmin ? "pending cases" : "unread alerts"} at this time</p>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredAlerts.map((item, index) => {
                  const itemDate = isAdmin ? item.submission_date_timestamp : item.created_at;
                  const daysPending = daysSince(itemDate);
                  const isCritical = daysPending !== null && daysPending >= 7;
                  const isWarning = daysPending !== null && daysPending >= 3 && daysPending < 7;
                  const createdAt = parseDbDate(item.created_at);

                  // Get display status
                  const statusLabel = isAdmin ? 
                    (item.status || "Pending").charAt(0).toUpperCase() + (item.status || "pending").slice(1) : 
                    "Alert";

                  return (
                    <div 
                      key={item.id} 
                      className={cn(
                        "group relative overflow-hidden rounded-xl border p-5 transition-all duration-500 hover:shadow-xl animate-slide-in-right",
                        isCritical ? 'border-red-200 bg-gradient-to-r from-red-50/50 to-white' : 
                        isWarning ? 'border-amber-200 bg-gradient-to-r from-amber-50/50 to-white' : 
                        'border-slate-100 bg-white hover:border-primary/20',
                        "hover:scale-[1.01]"
                      )}
                      style={{ animationDelay: `${index * 50}ms` }}
                    >
                      <div className="absolute inset-0 bg-gradient-to-r from-primary/0 via-primary/5 to-primary/0 opacity-0 group-hover:opacity-100 transition-opacity duration-700" />
                      
                      <div className="relative flex flex-col sm:flex-row sm:items-center gap-4">
                        <div className="flex items-start gap-4 flex-1">
                          <div className={cn(
                            "p-3 rounded-xl transition-all duration-300 group-hover:scale-110",
                            isCritical ? 'bg-red-100' : isWarning ? 'bg-amber-100' : 'bg-amber-50'
                          )}>
                            {isCritical ? 
                              <AlertOctagon className="h-5 w-5 text-red-600 animate-pulse" /> : 
                              isWarning ? 
                              <AlertTriangle className="h-5 w-5 text-amber-600" /> : 
                              <Clock className="h-5 w-5 text-amber-500" />
                            }
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-3 mb-2">
                              <p className="font-black text-base text-slate-800 uppercase tracking-tight">
                                {isAdmin ? `Prop: ${item.policy_number}` : item.title}
                              </p>
                              <Badge className={cn(
                                "text-[10px] font-black uppercase px-2 py-0.5",
                                isCritical ? 'bg-red-100 text-red-700' : 
                                isWarning ? 'bg-amber-100 text-amber-700' : 
                                'bg-slate-100 text-slate-600'
                              )}>
                                {daysPending === null ? "-" : daysPending} Days {isAdmin ? 'Pending' : 'Ago'}
                              </Badge>
                              {isAdmin && (
                                <Badge className="bg-amber-100 text-amber-700 text-[10px] font-black uppercase px-2 py-0.5">
                                  {statusLabel}
                                </Badge>
                              )}
                            </div>
                            {isAdmin ? (
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-2 text-sm">
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] font-bold text-slate-400 uppercase">Client Name:</span>
                                  <span className="font-medium text-slate-700">{item.client_name}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] font-bold text-slate-400 uppercase">Agent Code:</span>
                                  <span className="font-mono text-xs font-bold text-primary">
                                    {creditedAgent({ agent_id: item.agent_id ?? "", credited_agent_id: item.credited_agent_id }) || "-"}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <Calendar className="h-3 w-3 text-slate-400" />
                                  <span className="text-[10px] font-bold text-slate-400 uppercase">Submission:</span>
                                  <span className="text-xs text-slate-600">
                                    {formatMytDate(parseDbDate(item.submission_date_timestamp))}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <AlertTriangle className="h-3 w-3 text-amber-500" />
                                  <span className="text-[10px] font-bold text-amber-500 uppercase">Status:</span>
                                  <span className="text-xs font-medium text-amber-600">{item.status || "Pending"}</span>
                                </div>
                              </div>
                            ) : (
                              <div>
                                <p className="text-sm text-slate-600 leading-relaxed">{item.message}</p>
                                <p className="text-[10px] text-slate-400 mt-2 flex items-center gap-1">
                                  <Calendar className="h-3 w-3" />
                                  {createdAt ? format(createdAt, "dd MMM yyyy, hh:mm a") : "-"}
                                </p>
                              </div>
                            )}
                          </div>
                        </div>
                        {isAdmin ? (
                          <Button 
                            size="sm" 
                            onClick={() => openNotifyPopup(item)} 
                            className="font-bold gap-2 bg-gradient-to-r from-primary to-primary/80 hover:from-primary/90 hover:to-primary shadow-lg transition-all duration-300 transform hover:scale-105 active:scale-95"
                          >
                            <Send className="h-4 w-4" /> 
                            Notify Agent
                          </Button>
                        ) : (
                          <div className="flex items-center gap-2">
                            {!item.is_read && (
                              <Button 
                                size="sm" 
                                onClick={() => markAsRead(item.id)} 
                                variant="outline"
                                className="font-bold gap-2 border-primary/20 text-primary hover:bg-primary/5 transition-all duration-300"
                              >
                                <CheckCircle2 className="h-4 w-4" /> 
                                Mark Read
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => deleteAlert(item.id)}
                              aria-label="Delete alert"
                              className="text-rose-500 hover:bg-rose-50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* --- NOTIFY DIALOG - Fixed to center on screen using portal --- */}
        <Dialog open={isNotifyOpen} onOpenChange={setIsNotifyOpen}>
          <DialogContent 
            className="sm:max-w-[425px] w-full max-w-[425px] bg-white shadow-xl rounded-xl animate-in zoom-in-95 fade-in-0 duration-300"
            style={{
              position: 'fixed',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              zIndex: 9999,
              margin: 0,
            }}
          >
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-xl">
                <div className="h-1 w-8 rounded-full bg-gradient-to-r from-primary to-primary/40" />
                <Send className="h-5 w-5 text-primary" />
                Notify {selectedCase?.client_name}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="bg-primary/5 rounded-lg p-3 border border-primary/10">
                <p className="text-xs text-slate-500 flex items-center gap-2">
                  <InfoIcon className="h-3 w-3" />
                  Case: {selectedCase?.policy_number}
                </p>
                <p className="text-xs text-slate-500 flex items-center gap-2 mt-1">
                  <AlertTriangle className="h-3 w-3 text-amber-500" />
                  Status: {selectedCase?.status}
                </p>
              </div>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2">
                <Mail className="h-3 w-3" />
                Follow-up Message
              </p>
              <Textarea 
                placeholder="Type your message to the agent..."
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                className="min-h-[120px] resize-none focus:ring-2 focus:ring-primary/20 transition-all duration-300"
              />
              <div className="flex justify-between items-center">
                <p className={cn(
                  "text-[10px] font-bold transition-colors duration-300",
                  currentWordCount > 50 ? 'text-red-500' : 'text-slate-400'
                )}>
                  Words: {currentWordCount} / 50
                </p>
                {currentWordCount > 0 && (
                  <Badge variant="outline" className="text-[8px]">
                    {50 - currentWordCount} remaining
                  </Badge>
                )}
              </div>
            </div>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setIsNotifyOpen(false)} className="gap-2">
                <X className="h-4 w-4" />
                Cancel
              </Button>
              <Button 
                onClick={handleSendNotification} 
                disabled={currentWordCount > 50}
                className="gap-2 bg-gradient-to-r from-primary to-primary/80 hover:from-primary/90 hover:to-primary shadow-lg transition-all duration-300"
              >
                <Send className="h-4 w-4" />
                Send Notification
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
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
        @keyframes zoom-in {
          from {
            opacity: 0;
            transform: scale(0.95);
          }
          to {
            opacity: 1;
            transform: scale(1);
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
        .animate-in {
          animation: zoom-in 0.3s ease-out;
        }
        .zoom-in-95 {
          transform: scale(0.95);
          animation: zoom-in 0.3s ease-out forwards;
        }
        .fade-in-0 {
          opacity: 0;
          animation: fade-in 0.3s ease-out forwards;
        }
      `}</style>
    </DashboardLayout>
  );
}