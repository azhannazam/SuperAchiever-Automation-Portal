import { ReactNode, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  LayoutDashboard,
  FileText,
  Trophy,
  Bell,
  Users,
  Upload,
  Download,
  LogOut,
  Menu,
  X,
  ChevronDown,
  ChevronRight,
  Award,
  Newspaper,
  Calendar,
  Archive,
  Info,
  Loader2,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { exportAllAgents, exportAllCases } from "@/lib/exports";
import { LinkAccountBanner } from "@/components/auth/LinkAccountBanner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Badge } from "@/components/ui/badge";

interface DashboardLayoutProps {
  children: ReactNode;
}

export default function DashboardLayout({ children }: DashboardLayoutProps) {
  const { user, role, signOut, isAdmin } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [contestsOpen, setContestsOpen] = useState(
    location.pathname.includes("/contests") || location.pathname.includes("/contest-memo")
  );
  const [casesOpen, setCasesOpen] = useState(
    location.pathname.includes("/cases") || location.pathname.includes("/today-cases")
  );
  const [exporting, setExporting] = useState<null | "cases" | "agents">(null);

  // Close the phone menu whenever the page changes (back button, links inside pages).
  useEffect(() => { setSidebarOpen(false); }, [location.pathname]);

  const runExport = async (what: "cases" | "agents") => {
    setExporting(what);
    try {
      const n = what === "cases" ? await exportAllCases() : await exportAllAgents();
      toast.success(`Exported ${n.toLocaleString()} ${what === "cases" ? "cases" : "agents"} to CSV`);
    } catch (error) {
      toast.error(`Export failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setExporting(null);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    navigate("/auth");
  };

  return (
    <div className="min-h-dvh bg-background">
      {/* Mobile sidebar overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-foreground/20 backdrop-blur-sm z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed top-0 left-0 z-50 h-full w-64 bg-sidebar transform transition-transform duration-200 ease-in-out lg:translate-x-0",
          // Keep clear of the iPhone notch / home bar (the page uses viewport-fit=cover).
          "pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]",
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="flex h-full flex-col">
          {/* Logo */}
          <div className="flex h-16 shrink-0 items-center gap-3 px-6 border-b border-sidebar-border">
            <div className="rounded-lg bg-white/10 p-1">
              <img 
                src="/logo.png" 
                alt="SuperAchiever Logo" 
                className="h-10 w-auto object-contain" 
              />
            </div>
            <span className="font-bold text-lg text-sidebar-foreground">SuperAchiever</span>
            <button
              className="ml-auto -mr-2 flex h-10 w-10 items-center justify-center rounded-lg lg:hidden text-sidebar-foreground"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Navigation */}
          <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-3 py-4">
            <NavItem href="/dashboard" icon={LayoutDashboard} label="Dashboard" currentPath={location.pathname} setSidebarOpen={setSidebarOpen} />
            
            {/* Cases Dropdown/Collapsible */}
            <Collapsible open={casesOpen} onOpenChange={setCasesOpen} className="w-full">
              <CollapsibleTrigger asChild>
                <button
                  className={cn(
                    "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors hover:bg-sidebar-accent/50 hover:text-sidebar-foreground",
                    (location.pathname.includes("/cases") || location.pathname.includes("/today-cases")) 
                      ? "text-sidebar-foreground" 
                      : "text-sidebar-foreground/70"
                  )}
                >
                  <FileText className="h-5 w-5" />
                  <span className="flex-1 text-left">Cases</span>
                  <ChevronDown className={cn("h-4 w-4 transition-transform", casesOpen ? "rotate-0" : "-rotate-90")} />
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-1 px-4 pt-1">
                <Link
                  to="/dashboard/today-cases"
                  onClick={() => setSidebarOpen(false)}
                  className={cn(
                    "flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition-colors",
                    location.pathname === "/dashboard/today-cases"
                      ? "bg-sidebar-accent text-sidebar-accent-foreground"
                      : "text-sidebar-foreground/70 hover:bg-sidebar-accent/30 hover:text-sidebar-foreground"
                  )}
                >
                  <div className="flex items-center gap-3">
                    <Calendar className="h-4 w-4" />
                    <span>Today's Cases</span>
                  </div>
                  <Badge variant="outline" className="px-1.5 py-0 text-[10px] bg-green-500/15 text-green-300 border-green-400/40">
                    Daily
                  </Badge>
                </Link>
                <Link
                  to="/dashboard/cases"
                  onClick={() => setSidebarOpen(false)}
                  className={cn(
                    "flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition-colors",
                    location.pathname === "/dashboard/cases"
                      ? "bg-sidebar-accent text-sidebar-accent-foreground"
                      : "text-sidebar-foreground/70 hover:bg-sidebar-accent/30 hover:text-sidebar-foreground"
                  )}
                >
                  <div className="flex items-center gap-3">
                    <Archive className="h-4 w-4" />
                    <span>All Cases</span>
                  </div>
                  <Badge variant="outline" className="px-1.5 py-0 text-[10px] bg-white/10 text-sidebar-foreground/80 border-white/20">
                    Archive
                  </Badge>
                </Link>
              </CollapsibleContent>
            </Collapsible>

            {/* Contests Dropdown/Collapsible */}
            <Collapsible open={contestsOpen} onOpenChange={setContestsOpen} className="w-full">
              <CollapsibleTrigger asChild>
                <button
                  className={cn(
                    "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors hover:bg-sidebar-accent/50 hover:text-sidebar-foreground",
                    (location.pathname.includes("/contests") || location.pathname.includes("/contest-memo")) 
                      ? "text-sidebar-foreground" 
                      : "text-sidebar-foreground/70"
                  )}
                >
                  <Trophy className="h-5 w-5" />
                  <span className="flex-1 text-left">Contests</span>
                  <ChevronDown className={cn("h-4 w-4 transition-transform", contestsOpen ? "rotate-0" : "-rotate-90")} />
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-1 px-4 pt-1">
                <Link
                  to="/dashboard/contests"
                  onClick={() => setSidebarOpen(false)}
                  className={cn(
                    "flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition-colors",
                    location.pathname === "/dashboard/contests"
                      ? "bg-sidebar-accent text-sidebar-accent-foreground"
                      : "text-sidebar-foreground/70 hover:bg-sidebar-accent/30 hover:text-sidebar-foreground"
                  )}
                >
                  <Trophy className="h-4 w-4" />
                  Contest Standings
                </Link>
                <Link
                  to="/contest-memo"
                  onClick={() => setSidebarOpen(false)}
                  className={cn(
                    "flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition-colors",
                    location.pathname === "/contest-memo"
                      ? "bg-sidebar-accent text-sidebar-accent-foreground"
                      : "text-sidebar-foreground/70 hover:bg-sidebar-accent/30 hover:text-sidebar-foreground"
                  )}
                >
                  <Newspaper className="h-4 w-4" />
                  Contest Memos
                </Link>
              </CollapsibleContent>
            </Collapsible>

            <NavItem href="/dashboard/nais" icon={Award} label="NAIS 2026" currentPath={location.pathname} setSidebarOpen={setSidebarOpen} />
            <NavItem href="/dashboard/leaderboards" icon={Users} label="Leaderboards" currentPath={location.pathname} setSidebarOpen={setSidebarOpen} />
            <NavItem href="/dashboard/alerts" icon={Bell} label="Alerts" currentPath={location.pathname} setSidebarOpen={setSidebarOpen} />
            <NavItem href="/dashboard/product" icon={Info} label="Product Info" currentPath={location.pathname} setSidebarOpen={setSidebarOpen} />
            
            
            {isAdmin && (
              <NavItem href="/dashboard/reports" icon={Upload} label="Reports" currentPath={location.pathname} setSidebarOpen={setSidebarOpen} />
            )}
          </nav>

          {/* User section */}
          <div className="shrink-0 border-t border-sidebar-border p-4">
            <div className="flex items-center gap-3 rounded-lg bg-sidebar-accent/50 px-3 py-2">
              <div className="h-8 w-8 rounded-full bg-sidebar-primary flex items-center justify-center">
                <span className="text-xs font-semibold text-sidebar-primary-foreground">
                  {user?.email?.charAt(0).toUpperCase()}
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-sidebar-foreground truncate">
                  {user?.email}
                </p>
                <p className="text-xs text-sidebar-foreground/60 capitalize">
                  {isAdmin ? "Admin Access" : role}
                </p>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <div className="min-w-0 lg:pl-64">
        <header className="sticky top-0 z-30 border-b border-border bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur supports-[backdrop-filter]:bg-background/60">
          <div className="flex h-16 items-center gap-2 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:gap-4 lg:px-6">
            <button
              className="-ml-2 flex h-10 w-10 items-center justify-center rounded-lg lg:hidden text-foreground"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-6 w-6" />
            </button>
            <div className="flex-1" />
            {isAdmin && (
              <div className="flex items-center gap-2">
                {/* Icon-only on phones so admins can still upload and export there. */}
                <Button variant="outline" size="sm" className="h-10 px-3 sm:h-9" asChild>
                  <Link to="/dashboard/reports" aria-label="Upload report">
                    <Upload className="h-4 w-4 sm:mr-2" /><span className="hidden sm:inline">Upload Report</span>
                  </Link>
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="h-10 px-3 sm:h-9" disabled={exporting !== null} aria-label="Export">
                      {exporting ? <Loader2 className="h-4 w-4 sm:mr-2 animate-spin" /> : <Download className="h-4 w-4 sm:mr-2" />}
                      <span className="hidden sm:inline">Export</span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => runExport("cases")}>All cases (CSV)</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => runExport("agents")}>All agents (CSV)</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
            <UserMenu user={user} isAdmin={isAdmin} role={role} handleSignOut={handleSignOut} />
          </div>
        </header>
        <main className="pt-4 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom))] lg:p-6">
          {/* Agents whose login isn't linked to an agent code would otherwise just see empty pages. */}
          <LinkAccountBanner />
          {children}
        </main>
      </div>
    </div>
  );
}

// Helper component for Navigation Items
interface NavItemProps {
  href: string;
  icon: LucideIcon;
  label: string;
  currentPath: string;
  setSidebarOpen: (open: boolean) => void;
}

function NavItem({ href, icon: Icon, label, currentPath, setSidebarOpen }: NavItemProps) {
  const isActive = currentPath === href;
  return (
    <Link
      to={href}
      className={cn(
        "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
        isActive
          ? "bg-sidebar-accent text-sidebar-accent-foreground"
          : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
      )}
      onClick={() => setSidebarOpen(false)}
    >
      <Icon className="h-5 w-5" />
      {label}
    </Link>
  );
}

// Helper component for User Dropdown
interface UserMenuProps {
  user: { email?: string | null } | null;
  isAdmin: boolean;
  role: string | null;
  handleSignOut: () => void;
}

function UserMenu({ user, isAdmin, role, handleSignOut }: UserMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-10 gap-2 px-2" aria-label="Account menu">
          <div className="h-7 w-7 rounded-full gradient-primary flex items-center justify-center">
            <span className="text-xs font-semibold text-primary-foreground">
              {user?.email?.charAt(0).toUpperCase()}
            </span>
          </div>
          <ChevronDown className="h-4 w-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56 max-w-[calc(100vw-2rem)]">
        <div className="px-2 py-1.5">
          <p className="truncate text-sm font-medium">{user?.email}</p>
          <p className="text-xs text-muted-foreground capitalize">{isAdmin ? "Admin" : role} Portal</p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={handleSignOut} className="text-destructive">
          <LogOut className="mr-2 h-4 w-4" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}