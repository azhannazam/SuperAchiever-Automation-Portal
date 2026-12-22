import { useCallback, useEffect, useState, useMemo, useRef, type ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { 
  Users, UserPlus, Trophy, Award, CheckCircle2, 
  Info, Search, ChevronDown, User, RefreshCw 
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Tables } from "@/integrations/supabase/types";
import { fetchAll } from "@/lib/fetchAll";
import { afycByAgent } from "@/lib/caseRules";
import { isActiveAgent } from "@/lib/ranks";
import { SEGMENTS, SEGMENT_MIN, joinedWithinDays, segmentFor, type Segment } from "@/lib/nais";
import { toast } from "sonner";

// --- 1. TYPESCRIPT INTERFACES ---
type Profile = Pick<Tables<"profiles">, "id" | "agent_code" | "full_name" | "rank" | "status" | "join_date">;
type CaseRow = Pick<
  Tables<"cases">,
  "id" | "agent_id" | "credited_agent_id" | "status" | "premium" | "submission_date_timestamp" | "enforce_date"
>;

interface Contestant {
  name: string;
  agentCode: string;
  designation: string;
  afyc: number;
  joinDate: string | null;
}

// --- 2. SKELETON COMPONENT ---
function NAISSkeleton() {
  return (
    <div className="p-6 space-y-6 max-w-[1600px] mx-auto animate-pulse">
      <div className="flex justify-between items-end">
        <div className="space-y-2">
          <div className="h-10 w-48 bg-slate-200 rounded-lg" />
          <div className="h-4 w-64 bg-slate-100 rounded-md" />
        </div>
        <div className="h-11 w-32 bg-slate-100 rounded-2xl" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-40 bg-white rounded-3xl border border-slate-100 p-6 space-y-4">
            <div className="h-12 w-12 bg-slate-100 rounded-2xl" />
            <div className="h-8 w-24 bg-slate-200 rounded-md" />
            <div className="h-3 w-32 bg-slate-50 rounded-md" />
          </div>
        ))}
      </div>
      <div className="h-48 bg-white rounded-3xl border border-slate-100 grid md:grid-cols-2 divide-x divide-slate-100">
        <div className="p-8 space-y-4"><div className="h-4 w-1/3 bg-slate-100 rounded" /><div className="space-y-2"><div className="h-4 w-full bg-slate-50 rounded" /><div className="h-4 w-full bg-slate-50 rounded" /></div></div>
        <div className="p-8 space-y-4"><div className="h-4 w-1/3 bg-slate-100 rounded" /><div className="space-y-2"><div className="h-4 w-full bg-slate-50 rounded" /><div className="h-4 w-full bg-slate-50 rounded" /></div></div>
      </div>
    </div>
  );
}

// --- 3. MAIN PAGE COMPONENT ---
export default function NAIS() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [contestants, setContestants] = useState<Contestant[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [visibleCount, setVisibleCount] = useState(20);
  const [activeSegment, setActiveSegment] = useState<Segment>("Super Elite 1");
  const [currentAgentCode, setCurrentAgentCode] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  
  const myRowRef = useRef<HTMLTableRowElement>(null);

  const fetchNAISData = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      if (user) {
        const { data: myProfile, error: myError } = await supabase.from("profiles").select("agent_code").eq("id", user.id).maybeSingle();
        if (myError) throw myError;
        if (myProfile) setCurrentAgentCode(myProfile.agent_code);
      }
      const [profiles, cases] = await Promise.all([
        fetchAll<Profile>(() =>
          supabase.from("profiles").select("id, agent_code, full_name, rank, status, join_date").order("id", { ascending: true }),
        ),
        fetchAll<CaseRow>(() =>
          supabase
            .from("cases")
            .select("id, agent_id, credited_agent_id, status, premium, submission_date_timestamp, enforce_date")
            .order("id", { ascending: true }),
        ),
      ]);

      // Shared rule: AFYC = approved + pending (incl. postponed), credited agent gets it.
      const totals = afycByAgent(cases.map((c) => ({ ...c, agent_id: c.agent_id ?? "" })));

      const ranked: Contestant[] = profiles
        .filter((p) => isActiveAgent(p) && !!p.agent_code)
        .map((p) => ({
          name: p.full_name ?? "",
          agentCode: p.agent_code,
          designation: p.rank?.trim() || "PP",
          afyc: totals.get(p.agent_code.trim())?.afyc ?? 0,
          joinDate: p.join_date,
        }))
        .sort((a, b) => b.afyc - a.afyc);

      setContestants(ranked);
      setLoadedAt(new Date());
    } catch (error) {
      console.error("NAIS Fetch Error:", error);
      setLoadError(error instanceof Error ? error.message : "Could not load NAIS data");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { fetchNAISData(); }, [fetchNAISData]);

  const filteredBySegment = useMemo(
    () => contestants.filter((agent) => segmentFor(agent.afyc) === activeSegment),
    [contestants, activeSegment],
  );

  const finalParticipants = useMemo(() => {
    const term = searchTerm.toLowerCase();
    return filteredBySegment.filter(c =>
      (c.name ?? "").toLowerCase().includes(term) ||
      (c.agentCode ?? "").toLowerCase().includes(term)
    );
  }, [filteredBySegment, searchTerm]);

  const displayedParticipants = finalParticipants.slice(0, visibleCount);

  const newLast30Days = useMemo(() => joinedWithinDays(contestants.map((c) => c.joinDate), 30), [contestants]);
  const topTierCount = useMemo(() => contestants.filter((c) => segmentFor(c.afyc) === "Super Elite 1").length, [contestants]);

  const handleJumpToMe = () => {
    if (!currentAgentCode) {
      toast.info("Your login is not linked to an agent code yet, so there is no row to jump to.");
      return;
    }
    const me = contestants.find(c => c.agentCode === currentAgentCode);
    if (!me) {
      toast.info("You are not in the NAIS standings (only active agents are listed).");
      return;
    }

    // 1. Determine target segment and my position in it (computed from the
    //    full list, not the currently displayed segment, which may be stale).
    const targetSegment = segmentFor(me.afyc);
    const myIdx = contestants
      .filter((c) => segmentFor(c.afyc) === targetSegment)
      .findIndex((c) => c.agentCode === currentAgentCode);
    if (myIdx === -1) return;

    setActiveSegment(targetSegment);
    setSearchTerm("");
    setVisibleCount((v) => Math.max(v, myIdx + 1));

    // 2. Wait for the table to re-render, then scroll
    setTimeout(() => {
      requestAnimationFrame(() => {
        if (myRowRef.current) {
          myRowRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      });
    }, 100);
  };

  return (
    <DashboardLayout>
      {loading ? (
        <NAISSkeleton />
      ) : loadError ? (
        <div className="p-6 max-w-[1600px] mx-auto">
          <Card className="border border-rose-100 bg-rose-50 rounded-3xl">
            <CardContent className="p-8 text-center space-y-4">
              <p className="font-bold text-rose-700">Could not load NAIS standings.</p>
              <p className="text-sm text-rose-600">{loadError}</p>
              <Button variant="outline" onClick={() => fetchNAISData()}>Try again</Button>
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="p-6 space-y-6 max-w-[1600px] mx-auto transition-opacity duration-500">
          <div className="flex justify-between items-end">
            <div>
              <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              NAIS Dashboard
            </h1>
              <p className="text-slate-500 font-medium">New Agent Incentive Scheme Overview</p>
            </div>
            <div className="flex flex-wrap gap-3 items-center">
               {loadedAt && (
                 <span className="text-[11px] text-slate-400 font-medium">
                   Updated {loadedAt.toLocaleTimeString("en-MY", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" })}
                 </span>
               )}
               <Button onClick={() => fetchNAISData()} variant="outline" className="rounded-2xl h-11 gap-2" aria-label="Refresh">
                  <RefreshCw className="h-4 w-4" /> Refresh
               </Button>
               <Button onClick={handleJumpToMe} variant="outline" className="rounded-2xl border-blue-200 text-blue-600 font-bold bg-blue-50 hover:bg-blue-100 gap-2 h-11 px-6">
                  <User className="h-4 w-4" /> Jump to Me
               </Button>
               <div className="flex items-center gap-2 bg-amber-50 border border-amber-100 px-4 py-2 rounded-2xl shadow-sm">
                  <Trophy className="h-5 w-5 text-amber-500" />
                  <span className="text-[10px] font-black text-amber-700 uppercase tracking-widest">Elite Contest</span>
               </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <StatBox title="Total Participants" value={contestants.length} icon={<Users className="text-blue-500" />} subtitle="Active agents in the master listing" />
            <StatBox title="Joined In Last 30 Days" value={newLast30Days} icon={<UserPlus className="text-emerald-500" />} subtitle="By effective (join) date" />
            <StatBox title="In Super Elite 1" value={topTierCount} icon={<Award className="text-amber-500" />} subtitle={`RM ${SEGMENT_MIN["Super Elite 1"].toLocaleString()}+ AFYC`} />
          </div>

          <Card className="border-none shadow-md overflow-hidden rounded-3xl bg-white border border-slate-100">
            <div className="grid md:grid-cols-2 divide-x divide-slate-100">
              <div className="p-8 space-y-4">
                <div className="flex items-center gap-2 mb-2"><Info className="h-5 w-5 text-slate-400" /><h3 className="text-sm font-black text-slate-400 uppercase tracking-[0.2em]">How Tiers Work</h3></div>
                <ul className="space-y-3">
                  <RequirementItem text="Agents are grouped by total AFYC (approved + pending cases, credited agent)." />
                  <RequirementItem text="Only active agents in the latest master listing are ranked." />
                  <RequirementItem text="Figures update whenever a new Report 316 is uploaded." />
                </ul>
              </div>
              <div className="p-8 space-y-4 bg-slate-50/30">
                <div className="flex items-center gap-2 mb-2"><Trophy className="h-5 w-5 text-amber-400" /><h3 className="text-sm font-black text-slate-400 uppercase tracking-[0.2em]">Tier Thresholds</h3></div>
                <ul className="space-y-3">
                  {SEGMENTS.map((seg, i) => (
                    <RequirementItem
                      key={seg}
                      text={i === 0
                        ? `${seg}: RM ${SEGMENT_MIN[seg].toLocaleString()} and above`
                        : `${seg}: RM ${SEGMENT_MIN[seg].toLocaleString()} to below RM ${SEGMENT_MIN[SEGMENTS[i - 1]].toLocaleString()}`}
                    />
                  ))}
                </ul>
                <p className="text-[11px] text-slate-400 italic">Refer to the official NAIS memo for full eligibility rules.</p>
              </div>
            </div>
          </Card>

          <div className="flex flex-wrap gap-2 p-2 bg-[#F8FAFC] rounded-full w-fit border border-slate-200/60 shadow-sm mx-auto">
            {SEGMENTS.map((seg) => (
              <Button
                key={seg}
                variant="ghost"
                onClick={() => { setActiveSegment(seg); setVisibleCount(20); }}
                className={`rounded-full px-8 font-black text-[11px] uppercase tracking-[0.1em] transition-all h-10 ${
                  activeSegment === seg 
                    ? "bg-white text-[#0F172A] shadow-md border border-slate-100" 
                    : "text-slate-400 hover:text-slate-600"
                }`}
              >
                {seg}
              </Button>
            ))}
          </div>

          <Card className="border-none shadow-xl rounded-3xl overflow-hidden bg-white border border-slate-100">
            <CardHeader className="bg-[#0F172A] text-white flex flex-row items-center justify-between p-6">
              <CardTitle className="text-lg flex items-center gap-2 font-bold"><Trophy className="h-5 w-5 text-amber-400" />Ranking Standings</CardTitle>
              <div className="relative w-72">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input 
                  placeholder="Search agent..." 
                  className="bg-white/10 border-white/20 text-white rounded-xl pl-10 h-10 text-sm focus-visible:ring-0"
                  value={searchTerm}
                  onChange={(e) => { setSearchTerm(e.target.value); setVisibleCount(20); }}
                />
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader className="bg-slate-50 border-b">
                  <TableRow>
                    <TableHead className="w-24 text-center font-bold text-slate-900">RANK</TableHead>
                    <TableHead className="font-bold text-slate-900">AGENT DETAILS</TableHead>
                    <TableHead className="font-bold text-slate-900">DESIGNATION</TableHead>
                    <TableHead className="text-right font-bold pr-8 text-slate-900">TOTAL AFYC</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {displayedParticipants.length > 0 ? displayedParticipants.map((agent, index) => {
                    const segmentRank = index + 1;
                    const isMe = currentAgentCode === agent.agentCode;
                    return (
                      <TableRow key={agent.agentCode} ref={isMe ? myRowRef : null} className={`border-l-4 transition-colors ${isMe ? "bg-blue-50 border-l-blue-500 shadow-inner" : "hover:bg-slate-50/50 border-l-transparent"}`}>
                        <TableCell className="text-center font-black">
                           {segmentRank <= 3 ? (segmentRank === 1 ? "🥇" : segmentRank === 2 ? "🥈" : "🥉") : <span className="text-slate-400">#{segmentRank}</span>}
                        </TableCell>
                        <TableCell>
                          <div className={`font-bold uppercase text-sm ${isMe ? "text-blue-900" : "text-slate-900"}`}>{agent.name} {isMe && <Badge className="ml-2 bg-blue-500 text-white text-[8px] h-4">YOU</Badge>}</div>
                          <div className="text-[10px] text-slate-400 font-mono tracking-tighter">{agent.agentCode}</div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className={`text-[10px] font-bold uppercase ${isMe ? "bg-blue-100 border-blue-200 text-blue-700" : "text-slate-600"}`}>
                            {agent.designation} 
                          </Badge>
                        </TableCell>
                        <TableCell className={`text-right font-black pr-8 text-base ${isMe ? "text-blue-700" : "text-slate-900"}`}>{agent.afyc.toLocaleString(undefined, { minimumFractionDigits: 2 })}</TableCell>
                      </TableRow>
                    );
                  }) : (
                    <TableRow><TableCell colSpan={4} className="h-32 text-center text-slate-300 italic">No agents found in this tier.</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
              {visibleCount < finalParticipants.length && (
                <div className="p-8 flex justify-center border-t bg-slate-50/50">
                  <Button onClick={() => setVisibleCount(v => v + 20)} variant="outline" className="rounded-xl px-12 h-11"><ChevronDown className="h-4 w-4 mr-2" />Show More</Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </DashboardLayout>
  );
}

// --- SUB-COMPONENTS ---
interface StatBoxProps {
  title: string;
  value: number;
  icon: ReactNode;
  subtitle: string;
}

function StatBox({ title, value, icon, subtitle }: StatBoxProps) {
  return (
    <Card className="border-none shadow-md bg-white rounded-3xl overflow-hidden group hover:shadow-lg transition-all border border-slate-100">
      <CardContent className="p-6">
        <div className="flex justify-between items-start mb-4">
          <div className="p-3 bg-slate-50 rounded-2xl group-hover:scale-110 transition-transform">{icon}</div>
        </div>
        <div><p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">{title}</p><div className="flex items-baseline gap-2"><h2 className="text-4xl font-black text-slate-900">{value.toLocaleString()}</h2></div><p className="text-[11px] text-slate-400 mt-1 font-medium italic">{subtitle}</p></div>
      </CardContent>
    </Card>
  );
}

function RequirementItem({ text }: { text: string }) {
  return (
    <li className="flex items-start gap-3 group">
      <div className="mt-1 bg-emerald-50 text-emerald-500 p-0.5 rounded-full group-hover:bg-emerald-500 group-hover:text-white transition-colors"><CheckCircle2 className="h-3.5 w-3.5" /></div>
      <span className="text-sm font-bold text-slate-600 leading-tight">{text}</span>
    </li>
  );
}