import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  AlertTriangle, CalendarDays, CheckCircle2, CircleHelp, ExternalLink, FileSpreadsheet, Info, Link2Off,
  RefreshCw, Trophy, Upload, Users, XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { fetchAll } from "@/lib/fetchAll";
import type { CaseLike } from "@/lib/caseRules";
import { formatMytDate, parseDbDate } from "@/lib/myTime";
import {
  CONTESTS, ContestData, parseQualityRow, summarize,
  type ContestDef, type ContestId, type ContestProfile, type ContestResult, type QualityData, type Requirement, type Unit,
} from "@/lib/contests";
import { loadQualityData, saveQualityUpload } from "@/lib/contestUploads";

// Card artwork per contest (files in public/contests).
const IMAGES: Record<ContestId, string> = {
  enac: "/contests/enac.jpeg",
  experience: "/contests/hanoi.webp",
  risingstar: "/contests/yogya.jpg",
  allstars: "/contests/allstars.jpg",
  aspirant: "/contests/allstars.jpg",
  consistent: "/contests/consistent.jpg",
  consistent_rookie: "/contests/consistent.jpg",
  growbig: "/contests/growbig.jpg",
};

type Summary = ReturnType<typeof summarize>;

const formatValue = (n: number | null, unit: Unit) => {
  if (n === null) return "N/A";
  if (unit === "RM") return `RM${Math.round(n).toLocaleString("en-MY")}`;
  if (unit === "%") return `${Math.round(n * 10) / 10}%`;
  if (unit === "check") return n >= 1 ? "Yes" : "No";
  return Math.round(n).toLocaleString("en-MY");
};

/** "RM12,000 left" etc. (never negative). */
const remaining = (current: number, target: number, unit: Unit) =>
  `${formatValue(Math.max(0, target - current), unit)} ${unit === "cases" ? "cases " : ""}left`;

export default function Contests() {
  const { user, isAdmin, profile, profileStatus } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<ContestProfile[]>([]);
  const [cases, setCases] = useState<CaseLike[]>([]);
  const [quality, setQuality] = useState<Map<string, QualityData>>(new Map());
  const [qualityInfo, setQualityInfo] = useState<{ uploadedAt: string | null; fileName: string | null; error?: string }>({
    uploadedAt: null, fileName: null,
  });
  const [active, setActive] = useState<ContestId | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);

  const loadQuality = useCallback(async () => {
    try {
      const q = await loadQualityData();
      setQuality(q.data);
      setQualityInfo({ uploadedAt: q.uploadedAt, fileName: q.fileName });
    } catch (e) {
      // No access / no uploads: contests still work, persistency & CPD show as N/A.
      setQuality(new Map());
      setQualityInfo({ uploadedAt: null, fileName: null, error: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profileRows, caseRows] = await Promise.all([
        fetchAll<ContestProfile>(() =>
          supabase.from("profiles")
            .select("agent_code, full_name, rank, status, join_date, leader_name, introducer_name")
            .order("agent_code"),
        ),
        fetchAll<CaseLike & { id: string; agent_id: string | null }>(() =>
          supabase.from("cases")
            .select("id, agent_id, credited_agent_id, status, premium, submission_date_timestamp, enforce_date")
            .order("id"),
        ),
        loadQuality(),
      ]);
      setProfiles(profileRows);
      setCases(caseRows.map((c) => ({ ...c, agent_id: c.agent_id ?? "" })));
    } catch (e) {
      console.error("Contests: load failed", e);
      setError(e instanceof Error ? e.message : "Unable to load contest data");
    } finally {
      setLoading(false);
    }
  }, [loadQuality]);

  useEffect(() => {
    if (user) load();
  }, [user, load]);

  const data = useMemo(() => new ContestData(cases, profiles, quality), [cases, profiles, quality]);
  const me = useMemo(() => (profile ? data.profile(profile.agent_code) ?? null : null), [data, profile]);
  const myResults = useMemo(() => {
    const map = new Map<ContestId, ContestResult>();
    if (me) for (const def of CONTESTS) map.set(def.id, def.evaluate(data, me));
    return map;
  }, [data, me]);
  const summaries = useMemo(() => {
    const map = new Map<ContestId, Summary>();
    if (isAdmin) for (const def of CONTESTS) map.set(def.id, summarize(def, data));
    return map;
  }, [data, isAdmin]);

  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      const XLSX = await import("xlsx"); // loaded only when uploading
      const workbook = XLSX.read(await file.arrayBuffer());
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
      const parsed = rows.map(parseQualityRow).filter((r): r is NonNullable<typeof r> => r !== null);
      if (parsed.length === 0) {
        throw new Error("No rows with an AGENT CODE column were found in the first sheet.");
      }
      await saveQualityUpload(parsed, file.name, user?.id);
      await loadQuality();
      const unknown = parsed.filter((r) => !data.profile(r.code)).length;
      toast.success(`Saved persistency / CPD data for ${parsed.length.toLocaleString()} agents.` +
        (unknown ? ` ${unknown} agent codes are not in the master listing.` : ""));
      setUploadOpen(false);
    } catch (e) {
      toast.error(`Upload failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setUploading(false);
    }
  };

  if (loading || profileStatus === "loading") {
    return (
      <DashboardLayout>
        <div className="mx-auto max-w-[1400px] space-y-6">
          <Skeleton className="h-40 rounded-2xl" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-56 rounded-2xl" />)}
          </div>
        </div>
      </DashboardLayout>
    );
  }

  if (error) {
    return (
      <DashboardLayout>
        <div className="mx-auto max-w-[1400px]">
          <Card className="rounded-2xl border border-rose-100 bg-rose-50">
            <CardContent className="space-y-4 p-6 text-center sm:p-8">
              <AlertTriangle className="h-8 w-8 mx-auto text-rose-500" />
              <p className="font-bold text-rose-700">Couldn't load contest data</p>
              <p className="text-sm text-rose-600 break-words">{error}</p>
              <Button variant="outline" onClick={load}><RefreshCw className="h-4 w-4 mr-2" />Try again</Button>
            </CardContent>
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  if (!me && !isAdmin) {
    return (
      <DashboardLayout>
        <div className="mx-auto max-w-[900px]">
          <Card className="rounded-2xl">
            <CardContent className="space-y-3 p-6 text-center sm:p-8">
              <Link2Off className="mx-auto h-10 w-10 text-muted-foreground" />
              <h1 className="text-xl font-semibold">Your login isn't linked to an agent code yet</h1>
              <p className="text-sm text-muted-foreground">
                Contest progress is shown once your account is linked to your agent profile.
                Please contact your admin to link it.
              </p>
            </CardContent>
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  const activeDef = active ? CONTESTS.find((c) => c.id === active) ?? null : null;
  const now = new Date();

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-[1400px] space-y-6">
        {/* Hero: carries the agent card and the admin upload button, so it stays instead of PageHeader */}
        <div className="rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 p-5 text-white shadow-md sm:p-8">
          <div className="flex flex-col justify-between gap-4 md:flex-row">
            <div className="min-w-0 space-y-2">
              <Badge className="bg-primary/20 text-primary border-primary/30">
                <Trophy className="h-3 w-3 mr-1" />{CONTESTS.length} tracked campaigns in 2026
              </Badge>
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Contests & Incentives 2026</h1>
              <p className="text-white/60 text-sm max-w-2xl">
                Progress uses in-force cases credited to each agent, in Malaysia time. Rules come from the official memos.
              </p>
            </div>
            <div className="space-y-1 rounded-2xl border border-white/20 bg-white/10 p-4 md:min-w-[240px]">
              <p className="text-xs uppercase tracking-wider text-white/60">{me ? "Agent" : "Admin overview"}</p>
              <p className="break-words text-lg font-semibold">{me?.full_name ?? "All agents"}</p>
              {me && <p className="text-xs text-white/60">{me.agent_code} · {me.rank?.trim() || "Agent"}</p>}
              <p className="pt-1 text-xs text-white/60">
                Persistency / CPD data: {qualityInfo.uploadedAt
                  ? `uploaded ${formatMytDate(parseDbDate(qualityInfo.uploadedAt))}`
                  : "not uploaded yet (shown as N/A)"}
              </p>
              {isAdmin && (
                <Button variant="secondary" className="mt-2 h-10 w-full" onClick={() => setUploadOpen(true)}>
                  <Upload className="h-4 w-4 mr-2" />Upload persistency & CPD
                </Button>
              )}
            </div>
          </div>
        </div>

        {isAdmin && !me && (
          <p className="text-sm text-muted-foreground flex items-center gap-2">
            <Info className="h-4 w-4 shrink-0" />Your admin login has no agent profile, so this page shows totals for all agents.
          </p>
        )}

        {/* Contest grid */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {CONTESTS.map((def) => (
            <ContestCard
              key={def.id}
              def={def}
              ended={now >= def.period.end}
              result={myResults.get(def.id) ?? null}
              summary={me ? null : summaries.get(def.id) ?? null}
              onOpen={() => setActive(def.id)}
            />
          ))}
          <Card className="rounded-2xl border-dashed">
            <CardContent className="space-y-2 p-5 text-sm text-muted-foreground">
              <p className="font-semibold text-foreground">AIT Summit & AIT Star 2026</p>
              <p>The memos for these campaigns aren't in the portal yet, so progress can't be tracked here.</p>
            </CardContent>
          </Card>
        </div>

        {/* Upload dialog (admin only) */}
        {isAdmin && (
          <Dialog open={uploadOpen} onOpenChange={(o) => !uploading && setUploadOpen(o)}>
            <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-md">
              <DialogTitle>Upload persistency & CPD data</DialogTitle>
              <DialogDescription>
                Excel sheet with an AGENT CODE column and any of: PR13, CYPR, CPD (hours), VB101 (Yes/No).
                The eNAC standings sheet also works. The newest upload replaces the previous one.
              </DialogDescription>
              <label className={cn(
                "block rounded-2xl border-2 border-dashed border-border p-6 text-center transition-colors hover:border-primary focus-within:border-primary",
                uploading ? "opacity-60 cursor-wait" : "cursor-pointer",
              )}>
                <FileSpreadsheet className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">{uploading ? "Uploading..." : "Choose an Excel file (.xlsx, .xls)"}</p>
                <input type="file" accept=".xlsx,.xls" onChange={handleUpload} className="hidden" disabled={uploading} />
              </label>
              {qualityInfo.uploadedAt && (
                <p className="text-xs text-muted-foreground text-center">
                  Current data: {qualityInfo.fileName ?? "upload"} ({formatMytDate(parseDbDate(qualityInfo.uploadedAt))})
                </p>
              )}
              {qualityInfo.error && (
                <p className="text-xs text-rose-600 text-center break-words">Couldn't read uploads: {qualityInfo.error}</p>
              )}
            </DialogContent>
          </Dialog>
        )}

        {/* Contest detail */}
        <Dialog open={!!activeDef} onOpenChange={(o) => !o && setActive(null)}>
          <DialogContent className="w-[calc(100vw-2rem)] gap-0 rounded-2xl p-0 sm:max-w-[1000px]">
            {activeDef && (
              <ContestDetail
                def={activeDef}
                result={myResults.get(activeDef.id) ?? null}
                summary={summaries.get(activeDef.id) ?? null}
                nameOf={(code) => data.profile(code)?.full_name ?? code}
              />
            )}
          </DialogContent>
        </Dialog>
      </div>
    </DashboardLayout>
  );
}

// ------------------------------------------------------------------ card

function ContestCard({ def, result, summary, ended, onOpen }: {
  def: ContestDef;
  result: ContestResult | null;
  summary: Summary | null;
  ended: boolean;
  onOpen: () => void;
}) {
  const headline = result?.eligible ? result.headline : null;
  const pct = headline && headline.target > 0 ? Math.min(100, (headline.current / headline.target) * 100) : 0;
  return (
    <button type="button" onClick={onOpen} className="group rounded-2xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
      <Card className="relative h-full min-h-[220px] overflow-hidden rounded-2xl border-none shadow-md transition-shadow group-hover:shadow-xl">
        <img src={IMAGES[def.id]} alt="" className="absolute inset-0 w-full h-full object-cover" loading="lazy" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/75 to-black/55" />
        <CardContent className="relative z-10 p-5 h-full flex flex-col justify-between gap-4 text-white">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <Badge className={cn("rounded-full border-none text-[11px]", ended ? "bg-slate-500/80" : "bg-emerald-500/80")}>
                {ended ? "Ended" : "Running"}
              </Badge>
              <span className="flex items-center gap-1 text-right text-[11px] text-white/75"><CalendarDays className="h-3 w-3 shrink-0" />{def.periodLabel}</span>
            </div>
            <h3 className="pt-1 text-base font-semibold leading-tight">{def.title}</h3>
            <p className="text-xs text-white/75">{def.subtitle}</p>
          </div>

          {summary ? (
            <div className="pt-3 border-t border-white/20 flex items-center gap-3">
              <Users className="h-5 w-5 shrink-0" />
              <div>
                <p className="text-xl font-bold">{summary.qualified} qualified</p>
                <p className="text-[11px] text-white/75">
                  {summary.possible} more need persistency / CPD data · {summary.eligible} eligible
                </p>
              </div>
            </div>
          ) : result && !result.eligible ? (
            <p className="text-xs text-white/70 pt-3 border-t border-white/20">Not eligible: {result.reason}</p>
          ) : result ? (
            <div className="space-y-2 pt-3 border-t border-white/20">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-white/75">{result.category}</span>
                <StatusPill result={result} />
              </div>
              {headline && (
                <>
                  <div className="flex justify-between items-end">
                    <span className="text-lg font-bold">{formatValue(headline.current, headline.unit)}</span>
                    <span className="text-[11px] text-white/75">/ {formatValue(headline.target, headline.unit)}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/20 overflow-hidden">
                    <div className="h-full bg-white rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                  <p className="text-[11px] text-white/75">{headline.label} · {remaining(headline.current, headline.target, headline.unit)}</p>
                </>
              )}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </button>
  );
}

function StatusPill({ result }: { result: ContestResult }) {
  if (result.achieved) {
    return <Badge className="rounded-full border-none bg-amber-400 text-[11px] text-slate-900">{result.achieved.name}</Badge>;
  }
  if (result.tiers.some((t) => t.qualified === null)) {
    return <Badge className="rounded-full border-none bg-sky-500/80 text-[11px]">Needs data</Badge>;
  }
  return <Badge className="rounded-full border-none bg-white/20 text-[11px]">Not yet</Badge>;
}

// ------------------------------------------------------------------ detail

function ContestDetail({ def, result, summary, nameOf }: {
  def: ContestDef;
  result: ContestResult | null;
  summary: Summary | null;
  nameOf: (code: string) => string;
}) {
  return (
    <div>
      <div className="relative h-40 sm:h-48">
        <img src={IMAGES[def.id]} alt="" className="absolute inset-0 w-full h-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-r from-black/85 to-black/40" />
        <div className="relative z-10 flex h-full flex-col justify-end p-4 pr-12 text-white sm:p-6">
          <DialogTitle className="text-xl font-bold sm:text-2xl">{def.title}</DialogTitle>
          <DialogDescription className="text-white/75 text-sm">{def.subtitle} · {def.periodLabel}</DialogDescription>
          <a
            href={encodeURI(def.memo)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex h-9 w-fit items-center gap-1.5 rounded-full bg-white/15 px-3 text-xs font-medium text-white hover:bg-white/25"
          >
            <ExternalLink className="h-3.5 w-3.5" />Read the memo ({def.memoRef})
          </a>
        </div>
      </div>

      <div className="p-4 sm:p-6 space-y-6">
        {result && !result.eligible && (
          <p className="rounded-2xl bg-muted p-4 text-sm">You are not eligible for this campaign: {result.reason}.</p>
        )}
        {result?.eligible && <MyTiers result={result} />}
        {summary && <AdminTable summary={summary} nameOf={nameOf} />}
        {result?.eligible && result.notes.length > 0 && (
          <ul className="text-xs text-muted-foreground space-y-1 list-disc pl-5">
            {result.notes.map((n) => <li key={n}>{n}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}

function MyTiers({ result }: { result: ContestResult }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-semibold">Your progress</h4>
        <Badge variant="outline">{result.category}</Badge>
        {result.achieved && <Badge className="bg-amber-400 text-slate-900">Qualified: {result.achieved.name}</Badge>}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {result.tiers.map((t) => (
          <div key={t.name} className={cn(
            "space-y-2 rounded-2xl border p-4",
            t.qualified === true ? "border-emerald-300 bg-emerald-50/60" : t.qualified === null ? "border-sky-200" : "",
          )}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold text-sm">{t.name}</p>
                <p className="text-xs text-muted-foreground">{t.reward}</p>
              </div>
              <MetIcon met={t.qualified} />
            </div>
            <ul className="space-y-1.5">
              {t.requirements.map((r) => <RequirementRow key={r.label} r={r} />)}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

function RequirementRow({ r }: { r: Requirement }) {
  return (
    <li className="flex items-start gap-2 text-xs">
      <MetIcon met={r.met} small />
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap justify-between gap-x-2">
          <span className="text-foreground/80">{r.label}</span>
          <span className="font-semibold whitespace-nowrap">
            {formatValue(r.current, r.unit)} {r.direction === "below" ? "<" : "/"} {formatValue(r.target, r.unit)}
          </span>
        </div>
        {r.note && <p className="text-[11px] text-muted-foreground">{r.note}</p>}
      </div>
    </li>
  );
}

function MetIcon({ met, small }: { met: boolean | null; small?: boolean }) {
  const cls = small ? "h-3.5 w-3.5 mt-0.5 shrink-0" : "h-5 w-5 shrink-0";
  if (met === true) return <CheckCircle2 className={cn(cls, "text-emerald-500")} aria-label="Met" />;
  if (met === false) return <XCircle className={cn(cls, "text-slate-300")} aria-label="Not met" />;
  return <CircleHelp className={cn(cls, "text-sky-500")} aria-label="Unknown - data missing" />;
}

function AdminTable({ summary, nameOf }: { summary: Summary; nameOf: (code: string) => string }) {
  const [query, setQuery] = useState("");
  const rows = useMemo(() => {
    const q = query.trim().toUpperCase();
    const score = (r: ContestResult) =>
      (r.achieved ? 2 : r.tiers.some((t) => t.qualified === null) ? 1 : 0) * 1e12 +
      (r.headline ? r.headline.current / Math.max(1, r.headline.target) : 0);
    return summary.results
      .filter((r) => !q || r.agentCode.toUpperCase().includes(q) || nameOf(r.agentCode).toUpperCase().includes(q))
      .sort((a, b) => score(b) - score(a))
      .slice(0, 100);
  }, [summary.results, query, nameOf]);

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <h4 className="font-semibold">All agents ({summary.eligible} eligible, {summary.qualified} qualified)</h4>
        <Input placeholder="Search name or code" value={query} onChange={(e) => setQuery(e.target.value)} className="h-10 w-full sm:w-64" />
      </div>
      <div className="overflow-x-auto rounded-2xl border">
        <table className="w-full min-w-[520px] text-xs">
          <thead className="bg-muted/60 text-left">
            <tr>
              <th className="p-2">Agent</th>
              <th className="p-2">Category</th>
              <th className="p-2">Progress</th>
              <th className="p-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.agentCode} className="border-t">
                <td className="p-2"><p className="font-medium">{nameOf(r.agentCode)}</p><p className="text-muted-foreground">{r.agentCode}</p></td>
                <td className="p-2">{r.category}</td>
                <td className="p-2 whitespace-nowrap">
                  {r.headline ? `${formatValue(r.headline.current, r.headline.unit)} / ${formatValue(r.headline.target, r.headline.unit)}` : "-"}
                </td>
                <td className="p-2">
                  {r.achieved ? <Badge className="rounded-full bg-amber-400 text-slate-900">{r.achieved.name}</Badge>
                    : r.tiers.some((t) => t.qualified === null) ? <Badge variant="outline" className="rounded-full text-sky-600">Needs data</Badge>
                    : <Badge variant="outline" className="rounded-full">Not yet</Badge>}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={4} className="p-4 text-center text-muted-foreground">No agents match.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {summary.results.length > 100 && <p className="text-[11px] text-muted-foreground">Showing the top 100. Search to find others.</p>}
    </div>
  );
}
