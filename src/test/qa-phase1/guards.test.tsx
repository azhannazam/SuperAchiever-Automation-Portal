import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { authState, mockSupabase, makeSession, reset } from "./supabaseMock";

vi.mock("@/integrations/supabase/client", () => ({ supabase: mockSupabase }));

import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { ProtectedRoute, AdminRoute } from "@/components/auth/RouteGuards";

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname}|{JSON.stringify(loc.state)}</div>;
}
function AdminFlag() {
  const { isAdmin, isLoading } = useAuth();
  return <div data-testid="flag">{isLoading ? "loading" : isAdmin ? "admin" : "notadmin"}</div>;
}

const PROTECTED = [
  "/dashboard", "/dashboard/cases", "/dashboard/contests", "/dashboard/leaderboards",
  "/dashboard/alerts", "/dashboard/today-cases", "/dashboard/product", "/dashboard/nais", "/contest-memo",
];

function renderAt(path: string) {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/auth" element={<Where />} />
          {PROTECTED.map((p) => (
            <Route key={p} path={p} element={<ProtectedRoute><div>PAGE {p}</div><Where /></ProtectedRoute>} />
          ))}
          <Route path="/dashboard/reports" element={<AdminRoute><div>REPORTS</div></AdminRoute>} />
        </Routes>
        <AdminFlag />
      </MemoryRouter>
    </AuthProvider>,
  );
}

beforeEach(() => reset());

describe("route guards (logged out)", () => {
  it.each([...PROTECTED, "/dashboard/reports"])("redirects %s to /auth with from-state", async (path) => {
    renderAt(path);
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe(`/auth|${JSON.stringify({ from: path })}`));
    expect(screen.queryByText(/PAGE|REPORTS/)).toBeNull();
  });
});

describe("route guards (logged in)", () => {
  it("agent can open protected page but not /dashboard/reports", async () => {
    authState.session = makeSession("agent@example.com");
    authState.roleResult = Promise.resolve({ data: { role: "agent" }, error: null });
    renderAt("/dashboard/reports");
    await waitFor(() => expect(screen.getByText("PAGE /dashboard")).toBeInTheDocument());
    expect(screen.queryByText("REPORTS")).toBeNull();
    expect(screen.getByTestId("flag").textContent).toBe("notadmin");
  });

  it("user with no user_roles row (maybeSingle -> null) is treated as agent, no crash", async () => {
    authState.session = makeSession("agent@example.com");
    authState.roleResult = Promise.resolve({ data: null, error: null });
    renderAt("/dashboard/cases");
    await waitFor(() => expect(screen.getByText("PAGE /dashboard/cases")).toBeInTheDocument());
  });

  it("role query error falls back to agent", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    authState.session = makeSession("agent@example.com");
    authState.roleResult = Promise.resolve({ data: null, error: new Error("boom") });
    renderAt("/dashboard/reports");
    await waitFor(() => expect(screen.getByText("PAGE /dashboard")).toBeInTheDocument());
  });

  it("admin by user_roles can open reports", async () => {
    authState.session = makeSession("boss@example.com");
    authState.roleResult = Promise.resolve({ data: { role: "admin" }, error: null });
    renderAt("/dashboard/reports");
    await waitFor(() => expect(screen.getByText("REPORTS")).toBeInTheDocument());
  });

  it("admin comes only from user_roles (the old email shortcut is gone)", async () => {
    authState.session = makeSession("Admin@SuperAchiever.com");
    authState.roleResult = Promise.resolve({ data: null, error: null });
    renderAt("/dashboard/reports");
    await waitFor(() => expect(screen.getByTestId("where")).toBeInTheDocument()); // redirected away
    expect(screen.queryByText("REPORTS")).toBeNull();
  });

  it("does not redirect while role is still loading (no flash), then admits admin", async () => {
    authState.session = makeSession("boss@example.com");
    let resolveRole!: (v: any) => void;
    authState.roleResult = new Promise((r) => (resolveRole = r));
    renderAt("/dashboard/reports");
    // give session + deferred role fetch time to start
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(screen.queryByTestId("where")).toBeNull(); // not redirected anywhere
    expect(screen.queryByText("REPORTS")).toBeNull();
    expect(screen.getByTestId("flag").textContent).toBe("loading");
    await act(async () => { resolveRole({ data: { role: "admin" }, error: null }); });
    await waitFor(() => expect(screen.getByText("REPORTS")).toBeInTheDocument());
  });

  it("token refresh for same user does not re-enter loading", async () => {
    authState.session = makeSession("agent@example.com");
    authState.roleResult = Promise.resolve({ data: { role: "agent" }, error: null });
    renderAt("/dashboard/cases");
    await waitFor(() => expect(screen.getByText("PAGE /dashboard/cases")).toBeInTheDocument());
    const calls = mockSupabase.from.mock.calls.length;
    act(() => authState.listeners.forEach((l) => l("TOKEN_REFRESHED", makeSession("agent@example.com"))));
    expect(screen.getByText("PAGE /dashboard/cases")).toBeInTheDocument();
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    expect(mockSupabase.from.mock.calls.length).toBe(calls);
  });

  it("SIGNED_OUT event sends user back to /auth", async () => {
    authState.session = makeSession("agent@example.com");
    authState.roleResult = Promise.resolve({ data: { role: "agent" }, error: null });
    renderAt("/dashboard/cases");
    await waitFor(() => expect(screen.getByText("PAGE /dashboard/cases")).toBeInTheDocument());
    act(() => authState.listeners.forEach((l) => l("SIGNED_OUT", null)));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toMatch(/^\/auth\|/));
  });
});
