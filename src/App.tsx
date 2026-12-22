import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/hooks/useAuth";
import { ProtectedRoute, AdminRoute } from "@/components/auth/RouteGuards";
import Index from "./pages/Index";
import Auth from "./pages/Auth";
import Dashboard from "./pages/Dashboard";
import Cases from "./pages/Cases";
import Contests from "./pages/Contests";
import Leaderboards from "./pages/Leaderboards";
import Alerts from "./pages/Alerts";
import Reports from "./pages/Reports";
import NAIS from "./pages/NAIS";
import NotFound from "./pages/NotFound";
import ContestMemo from "./pages/ContestMemo";
import TodayCases from "./pages/TodayCases";
import ProductInformation from "./pages/Product";
import ResetPassword from "./pages/ResetPassword";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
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
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;