import { useMemo, useState } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Plane, Zap, Search, Download, Printer, ExternalLink,
  BookOpen, Clock, CheckCircle2, Award, Star, TrendingUp, Smartphone, Ticket, FilePlus2,
} from "lucide-react";

// Summaries of the official 2026 memos (PDFs in public/memos). The PDF is the authority.
const MEMO_DATA = [
  {
    id: "experience",
    title: "AIT Experience 2026 - Hanoi",
    category: "Overseas Trip",
    ref: "FTA/CC/202601-005",
    icon: <Plane className="w-5 h-5 text-blue-500" />,
    validity: "1 Jan 2026 - 30 Jun 2026",
    pdfLink: "/memos/005-ait-experience-2026.pdf",
    overview: "Explore Hanoi, Vietnam! The first phase before the Agency Incentive Trip Summit / Star 2026.",
    sections: [
      { label: "Rookie", content: "Jan & Feb pre-req of RM5,000 AFYC each: RM75,000 total for 1 ticket, RM100,000 for 1 ticket + RM1,000. Without the pre-req: RM95,000 / RM120,000." },
      { label: "Personal production (non-rookie)", content: "Jan & Feb pre-req of RM10,000 AFYC each: RM100,000 for 1 ticket, RM150,000 for 1 ticket + RM1,000. Without the pre-req: RM120,000 / RM170,000. Rookies and personal producers need at least 1 case every month, Jan - Jun." },
      { label: "Leaders", content: "Agency Director (Direct): RM250,000 AFYC + 5 new recruits (1 ticket) or RM500,000 + 10 (1 ticket + RM1,000). Group Agency Director (Group): RM500,000 + 10 or RM1,000,000 + 15." },
      { label: "Other conditions", content: "Minimum CYPR / PR13: Agent 90%, AD 85%, GAD 80%. Lapse ratio below 20%. At least 15 CPD hours including mandatory courses." },
    ],
  },
  {
    id: "rising-star",
    title: "AIT Rising Star 2026",
    category: "Rookie Reward",
    ref: "FTA/CC/202601-002",
    icon: <Smartphone className="w-5 h-5 text-indigo-500" />,
    validity: "1 Jan 2026 - 31 Dec 2026",
    pdfLink: "/memos/002-ait-rising-star-2026.pdf",
    overview: "Rewards for newly appointed agents, counted from the month of appointment (month 0).",
    sections: [
      { label: "Level 1 (0+3 months)", content: "RM30,000 AFYC, 3 cases, CYPR 90% and VB101 attended within 0+2 months: iPad voucher (RM1,800)." },
      { label: "Level 2 (0+6 months)", content: "RM60,000 AFYC, 6 cases and CYPR 90%: 1 ticket to Yogyakarta. At least 1 in-force case is needed in the first month." },
      { label: "Direct Leader (AD / GAD)", content: "At least 3 agents (not counting yourself) reaching Rising Star Level 2 in the year: 1 ticket to Yogyakarta (one trip per campaign)." },
    ],
  },
  {
    id: "grow-big",
    title: "Grow Big With Quality 2026",
    category: "Leadership Bonus",
    ref: "FTA/CC/202601-008",
    icon: <TrendingUp className="w-5 h-5 text-rose-500" />,
    validity: "1 Jan 2026 - 30 Jun 2026",
    pdfLink: "/memos/008-grow-big-with-quality-2026.pdf",
    overview: "For Agency Directors and Group Agency Directors: AFYC growth with active agents and new recruits.",
    sections: [
      { label: "Direct category (AD / GAD)", content: "Monthly: 20% / 30% / 40% AFYC growth or RM100k / RM200k / RM300k (whichever is higher), with 6 / 8 / 12 active agents and 3 / 6 / 10 recruits: RM10,000 / RM20,000 / RM30,000. Quarterly: RM400k / RM700k / RM1M floors with 10 / 20 / 35 recruits: RM30,000 / RM60,000 / RM90,000." },
      { label: "Group category (GAD)", content: "Monthly: RM200k / RM400k / RM600k floors (8 / 15 / 20 active, 8 / 12 / 20 recruits): RM10,000 / RM20,000 / RM30,000. Quarterly: RM700k / RM1.5M / RM2M floors (20 / 40 / 70 recruits): RM30,000 / RM60,000 / RM90,000." },
      { label: "Other conditions", content: "Minimum CYPR / PR13: AD 85%, GAD 80%. Lapse ratio below 20%. At least 15 CPD hours. Leaders in the NALIS programme are excluded (addendum 008(A))." },
    ],
  },
  {
    id: "grow-big-addendum",
    title: "Grow Big With Quality - Addendum",
    category: "Additional Terms",
    ref: "FTA/CC/202601-008(A)",
    icon: <FilePlus2 className="w-5 h-5 text-rose-400" />,
    validity: "9 Jan 2026, for the whole campaign",
    pdfLink: "/memos/008a-grow-big-with-quality-addendum-2026.pdf",
    overview: "An additional term for the Grow Big With Quality 2026 campaign, read together with the original memo.",
    sections: [
      { label: "NALIS exclusion", content: "Leaders in the New Agency Leaders Incentive Scheme (NALIS) can't take part in or receive rewards from Grow Big With Quality 2026." },
    ],
  },
  {
    id: "enac",
    title: "eNAC 2026",
    category: "Mid-Year Congress",
    ref: "FTA/CC/202601-006",
    icon: <Ticket className="w-5 h-5 text-amber-500" />,
    validity: "1 Jan 2026 - 30 Jun 2026",
    pdfLink: "/memos/006-enac-2026.pdf",
    overview: "eTiQa National Achievers Congress: learning and sharing sessions to inspire agents at mid-year.",
    sections: [
      { label: "Rookie", content: "3 cases in Jan-Mar and 3 in Apr-Jun, or 8 in total: Ordinary ticket. 6 + 6, or 14 in total: VIP ticket." },
      { label: "Personal production (non-rookie)", content: "12 + 12 cases, or 26 in total: Ordinary ticket. 24 + 24, or 50 in total: VIP ticket." },
      { label: "Leaders", content: "AD (Direct): 4 winners (Ordinary) or 8 (VIP) from the Rookie & personal production categories, 4 active agents every month and 3 new recruits. GAD (Group): 6 or 12 winners, 8 active agents every month and 6 new recruits." },
      { label: "Other conditions", content: "Minimum CYPR / PR13: Agent 90%, AD 85%, GAD 80%. Lapse ratio below 20%. At least 15 CPD hours including mandatory courses." },
    ],
  },
  {
    id: "all-stars",
    title: "All-Stars 2026",
    category: "Annual Awards",
    ref: "FTA/CC/202601-003",
    icon: <Star className="w-5 h-5 text-yellow-500" />,
    validity: "1 Jan 2026 - 31 Dec 2026",
    pdfLink: "/memos/003-all-stars-2026.pdf",
    overview: "The most prestigious recognition platform for all agent ranks and achievement categories.",
    sections: [
      { label: "Club categories", content: "Platinum, Gold, Silver and Bronze clubs by rank: e.g. Agent RM250k / RM200k / RM150k / RM80k AFYC, Rookie RM150k / RM110k / RM80k / RM40k. Leaders also need new recruits, and GAD / AD a 30% active agent ratio." },
      { label: "Prestige & builders", content: "Excellence Leadership Circle (up to RM10M group / RM5M direct), Grow Bigger Builder, MDRT Builder, MDRT / COT / TOT and Quality Club. These need Bronze Club as a minimum." },
      { label: "Other conditions", content: "Minimum CYPR / PR13: Group 80%, Direct 85%. Lapse ratio below 20%. At least 30 CPD hours including mandatory courses." },
    ],
  },
  {
    id: "aspirant",
    title: "All-Stars Aspirant 2026",
    category: "New Talent Award",
    ref: "FTA/CC/202601-004",
    icon: <Award className="w-5 h-5 text-purple-500" />,
    validity: "1 Jan 2026 - 31 Jul 2026",
    pdfLink: "/memos/004-all-stars-aspirant-2026.pdf",
    overview: "For new agents, newly promoted leaders and leaders who recruit with quality.",
    sections: [
      { label: "Rookies", content: "Rookie Year 1: at least RM3,000 AFYC every month after month 0. Rookie Year 2: at least RM24,000 AFYC. Each earns 1 ticket to All-Stars Aspirant 2026." },
      { label: "New & promoted leaders", content: "Direct-appointed AGM / AD / GAD: RM6,000 / RM10,000 / RM20,000 AFYC every month after month 0. Promoted AGM / AD / GAD: RM60,000 / RM100,000 / RM300,000. Existing leaders qualify through qualifying agents in their team (AGM 2, AD 2, GAD 6)." },
      { label: "Recognition awards", content: "Highest recruits, cases and AFYC per leader category; first to reach RM50,000 (Rookie Y1) or RM100,000 (Rookie Y2)." },
      { label: "Other conditions", content: "Minimum CYPR / PR13: Agent 90%, Direct 85%, Group 80%. Lapse ratio below 20%. At least 18 CPD hours by 31 Jul 2026." },
    ],
  },
  {
    id: "consistent-agent",
    title: "Consistent Club (Agent)",
    category: "Monthly Cash",
    ref: "FTA/CC/202601-007",
    icon: <CheckCircle2 className="w-5 h-5 text-emerald-500" />,
    validity: "1 Jan 2026 - 30 Jun 2026",
    pdfLink: "/memos/007-consistent-club-agent-2026.pdf",
    overview: "For Rookie Year 2 and existing agents who are not in NAIS, rewarding steady monthly production.",
    sections: [
      { label: "Monthly & quarterly", content: "1 / 4 / 6 / 10 cases in each month of a quarter with 5 / 15 / 21 / 35 cases in the quarter: extra RM100 / RM400 / RM600 / RM1,000." },
      { label: "Per-case reward", content: "Paid per case by AFYC per case: RM2,000 - RM3,000 or RM3,001 and above (RM50 - RM200 per case; see the memo table)." },
      { label: "Other conditions", content: "Minimum CYPR / PR13 90%. Lapse ratio below 20%. At least 15 CPD hours including mandatory courses." },
    ],
  },
  {
    id: "consistent-ry1",
    title: "Consistent Club (RY1)",
    category: "Rookie Cash",
    ref: "FTA/RFG/202601-01",
    icon: <Zap className="w-5 h-5 text-orange-500" />,
    validity: "1 Jan 2026 - 30 Jun 2026",
    pdfLink: "/memos/007-consistent-club-rookie-y1-2026.pdf",
    overview: "Cash incentives for Rookie Year 1 agents (not in NAIS) who stay consistent in their first months.",
    sections: [
      { label: "Tier 1", content: "3 cases in month 0+1, 3 in month 2 and 3 in month 3: RM500 bonus. Plus AFYC RM24,000 / RM30,000 / RM36,000: RM2,500 / RM3,000 / RM3,500." },
      { label: "Tier 2", content: "6 cases from month 0 to month 3 with AFYC RM18,000 / RM24,000 / RM30,000: RM1,500 / RM2,000 / RM2,500." },
      { label: "Other conditions", content: "Minimum CYPR 90%, at least 15 CPD hours by 30 Jun 2026, and VB101 attended." },
    ],
  },
];

/** Print a same-site PDF via a hidden iframe; falls back to opening it in a new tab. */
function printPdf(url: string, fallbackWindow: Window | null) {
  const coarse = window.matchMedia?.("(pointer: coarse)").matches;
  if (coarse) {
    // Phones/tablets can't print from an iframe: show the PDF, the viewer has print/share.
    if (fallbackWindow) fallbackWindow.location.href = url;
    else window.location.href = url;
    return;
  }
  fallbackWindow?.close();
  const frame = document.createElement("iframe");
  frame.style.position = "fixed";
  frame.style.right = "0";
  frame.style.bottom = "0";
  frame.style.width = "0";
  frame.style.height = "0";
  frame.style.border = "0";
  frame.src = url;
  frame.onload = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } catch {
      window.open(url, "_blank", "noopener");
    }
    setTimeout(() => frame.remove(), 60_000);
  };
  document.body.appendChild(frame);
}

export default function ContestMemo() {
  const [selectedId, setSelectedId] = useState("experience");
  const [searchTerm, setSearchTerm] = useState("");

  const filteredMemos = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return MEMO_DATA;
    return MEMO_DATA.filter((m) =>
      [m.title, m.category, m.ref, m.overview, ...m.sections.map((s) => s.content)].some((t) => t.toLowerCase().includes(q)),
    );
  }, [searchTerm]);

  // Never show a memo that the search has filtered out.
  const activeMemo = filteredMemos.find((m) => m.id === selectedId) ?? filteredMemos[0] ?? null;
  const pdfUrl = activeMemo ? encodeURI(activeMemo.pdfLink) : "";
  const fileName = activeMemo ? activeMemo.pdfLink.split("/").pop() : undefined;

  const handlePrint = () => {
    if (!activeMemo) return;
    const coarse = window.matchMedia?.("(pointer: coarse)").matches;
    // Open the tab synchronously in the click (iOS blocks pop-ups opened later).
    const win = coarse ? window.open("", "_blank") : null;
    printPdf(pdfUrl, win);
  };

  return (
    <DashboardLayout>
      <div className="flex flex-col lg:flex-row h-full min-h-[calc(100vh-120px)] gap-6 p-4 md:p-8 bg-slate-50/30">
        {/* SIDEBAR NAVIGATION */}
        <aside className="w-full lg:w-80 space-y-6">
          <div className="space-y-2">
            <h1 className="text-3xl font-black text-slate-900 tracking-tighter uppercase italic">
              Contest <span className="text-blue-600">Memos</span>
            </h1>
            <p className="text-slate-500 text-xs font-bold uppercase tracking-widest">Official Circulars 2026</p>
          </div>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <Input
              placeholder="Search memos..."
              className="pl-10 bg-white rounded-2xl border-slate-200 shadow-sm"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <nav className="space-y-2 lg:max-h-[60vh] overflow-y-auto pr-2">
            {filteredMemos.map((memo) => {
              const selected = activeMemo?.id === memo.id;
              return (
                <button
                  key={memo.id}
                  onClick={() => setSelectedId(memo.id)}
                  className={`w-full flex flex-col p-4 rounded-3xl transition-all border ${
                    selected
                      ? "bg-slate-900 border-slate-900 text-white shadow-xl"
                      : "bg-white border-slate-100 text-slate-600 hover:border-blue-200"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className={`p-2 rounded-xl ${selected ? "bg-white/10" : "bg-slate-50"}`}>{memo.icon}</div>
                    <div className="text-left">
                      <p className="text-xs font-black uppercase tracking-tight leading-none mb-1">{memo.title}</p>
                      <p className={`text-[10px] font-bold ${selected ? "text-blue-400" : "text-slate-400"}`}>{memo.category}</p>
                    </div>
                  </div>
                </button>
              );
            })}
            {filteredMemos.length === 0 && (
              <p className="text-sm text-slate-500 p-4">No memo matches "{searchTerm}".</p>
            )}
          </nav>
        </aside>

        {/* DOCUMENT CONTENT VIEWER */}
        <main className="flex-1 min-w-0">
          {activeMemo ? (
            <Card className="shadow-2xl rounded-[2rem] md:rounded-[3rem] overflow-hidden bg-white flex flex-col h-full border border-slate-100">
              <div className="p-6 md:p-12 bg-slate-50 border-b border-slate-100">
                <div className="flex flex-col md:flex-row justify-between items-start gap-6">
                  <div className="space-y-4 min-w-0">
                    <div className="flex flex-wrap items-center gap-3">
                      <Badge className="bg-blue-600 px-4 py-1 text-[10px] font-black uppercase tracking-widest">{activeMemo.ref}</Badge>
                      <div className="flex items-center gap-1.5 text-slate-400 text-[10px] font-bold uppercase">
                        <Clock className="w-3 h-3" /> {activeMemo.validity}
                      </div>
                    </div>
                    <h2 className="text-3xl md:text-5xl font-black text-slate-900 tracking-tighter uppercase leading-none break-words">
                      {activeMemo.title}
                    </h2>
                  </div>

                  <div className="grid grid-cols-3 md:flex gap-2 w-full md:w-auto">
                    <Button variant="outline" onClick={handlePrint} className="rounded-2xl h-12 border-slate-200 text-xs font-bold uppercase">
                      <Printer className="w-4 h-4 mr-2" /> Print
                    </Button>
                    <Button asChild variant="outline" className="rounded-2xl h-12 border-slate-200 text-xs font-bold uppercase">
                      <a href={pdfUrl} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="w-4 h-4 mr-2" /> Open
                      </a>
                    </Button>
                    <Button asChild className="rounded-2xl h-12 bg-slate-900 hover:bg-slate-800 font-black text-xs uppercase shadow-lg">
                      <a href={pdfUrl} download={fileName}>
                        <Download className="w-4 h-4 mr-2" /> PDF
                      </a>
                    </Button>
                  </div>
                </div>
              </div>

              <CardContent className="p-6 md:p-12 space-y-10">
                <div className="max-w-4xl space-y-8">
                  <section className="space-y-4">
                    <div className="flex items-center gap-2 text-blue-600">
                      <BookOpen className="w-5 h-5" />
                      <h3 className="text-xs font-black uppercase tracking-[0.2em]">Summary</h3>
                    </div>
                    <p className="text-lg md:text-xl text-slate-700 leading-relaxed font-medium border-l-4 border-slate-200 pl-6">
                      {activeMemo.overview}
                    </p>
                    <p className="text-xs text-slate-400">This page is a summary. The PDF memo is the official reference.</p>
                  </section>

                  <div className="grid gap-4">
                    {activeMemo.sections.map((section, index) => (
                      <div key={section.label} className="p-6 md:p-8 bg-slate-50/50 rounded-[2rem] border border-slate-100">
                        <div className="flex items-start gap-5">
                          <div className="w-10 h-10 rounded-2xl bg-white shadow-sm text-slate-900 flex items-center justify-center text-xs font-black shrink-0 border border-slate-100">
                            {index + 1}
                          </div>
                          <div className="space-y-3 w-full pt-1">
                            <h4 className="text-sm font-black text-slate-900 uppercase tracking-widest leading-none">{section.label}</h4>
                            <div className="text-slate-600 leading-relaxed text-sm md:text-base">{section.content}</div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Inline preview on larger screens (phones use Open / PDF). */}
                  <iframe
                    key={pdfUrl}
                    src={pdfUrl}
                    title={`${activeMemo.title} PDF`}
                    className="hidden md:block w-full h-[75vh] rounded-2xl border border-slate-200"
                  />
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="rounded-3xl"><CardContent className="p-10 text-center text-slate-500">No memo matches your search.</CardContent></Card>
          )}
        </main>
      </div>
    </DashboardLayout>
  );
}
