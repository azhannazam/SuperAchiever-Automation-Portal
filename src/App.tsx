import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/hooks/useAuth";
import { ProtectedRoute, AdminRoute } from "@/components/auth/RouteGuards";
import { lazy, Suspense } from "react";
import { Loader2 } from "lucide-react";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";
import { PageLoadBoundary } from "@/components/PageLoadBoundary";

// Each page is loaded the first time it's opened, so the first visit downloads far less.
const Auth = lazy(() => import("./pages/Auth"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Cases = lazy(() => import("./pages/Cases"));
const Contests = lazy(() => import("./pages/Contests"));
const Leaderboards = lazy(() => import("./pages/Leaderboards"));
const Alerts = lazy(() => import("./pages/Alerts"));
const Reports = lazy(() => import("./pages/Reports"));
const NAIS = lazy(() => import("./pages/NAIS"));
const ContestMemo = lazy(() => import("./pages/ContestMemo"));
const TodayCases = lazy(() => import("./pages/TodayCases"));
const ProductInformation = lazy(() => import("./pages/Product"));

const PageLoading = () => (
  <div className="flex min-h-dvh items-center justify-center" role="status" aria-label="Loading">
    <Loader2 className="h-8 w-8 animate-spin text-primary" />
  </div>
);

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <PageLoadBoundary>
          <Suspense fallback={<PageLoading />}>
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/auth" element={<Auth />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
            <Route path="/dashboard/cases" element={<ProtectedRoute><Cases /></ProtectedRoute>} />
            <Route path="/dashboard/contests" element={<ProtectedRoute><Contests /></ProtectedRoute>} />
            <Route path="/dashboard/leaderboards" element={<ProtectedRoute><Leaderboards /></ProtectedRoute>} />
            <Route path="/dashboard/alerts" element={<ProtectedRoute><Alerts /></ProtectedRoute>} />
            <Route path="/dashboard/reports" element={<AdminRoute><Reports /></AdminRoute>} />
            <Route path="/dashboard/today-cases" element={<ProtectedRoute><TodayCases /></ProtectedRoute>} />
            <Route path="/dashboard/product" element={<ProtectedRoute><ProductInformation /></ProtectedRoute>} />
            <Route path="/dashboard/nais" element={<ProtectedRoute><NAIS /></ProtectedRoute>} />
            <Route path="/contest-memo" element={<ProtectedRoute><ContestMemo /></ProtectedRoute>} />
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
          </PageLoadBoundary>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;