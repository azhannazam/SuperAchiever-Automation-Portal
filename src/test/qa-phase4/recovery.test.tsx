import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const auth = { user: null as null | { id: string }, isLoading: false, updatePassword: vi.fn() };
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) } },
}));

import ResetPassword from "@/pages/ResetPassword";
import { captureRecoveryFromUrl, clearRecovery, isRecovery } from "@/lib/recovery";

const renderPage = () => render(<MemoryRouter><ResetPassword /></MemoryRouter>);

describe("password recovery", () => {
  beforeEach(() => {
    clearRecovery();
    window.history.replaceState(null, "", "/reset-password");
  });

  it("remembers a reset link from the URL hash", () => {
    window.history.replaceState(null, "", "/reset-password#access_token=x&type=recovery");
    captureRecoveryFromUrl();
    expect(isRecovery()).toBe(true);
  });

  it("ignores other links", () => {
    window.history.replaceState(null, "", "/reset-password#access_token=x&type=signup");
    captureRecoveryFromUrl();
    expect(isRecovery()).toBe(false);
  });

  it("ignores a hand-typed recovery hash without a token", () => {
    window.history.replaceState(null, "", "/reset-password#type=recovery");
    captureRecoveryFromUrl();
    expect(isRecovery()).toBe(false);
  });

  it("shows the form after a reset link", () => {
    window.history.replaceState(null, "", "/reset-password#access_token=x&type=recovery");
    captureRecoveryFromUrl();
    auth.user = { id: "u1" };
    renderPage();
    expect(screen.getByLabelText("New password")).toBeInTheDocument();
  });

  it("does not let an ordinary signed-in session change the password", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    auth.user = { id: "u1" };
    renderPage();
    expect(screen.queryByLabelText("New password")).toBeNull();
    vi.advanceTimersByTime(3500);
    await waitFor(() => expect(screen.getByText(/invalid or has expired/)).toBeInTheDocument());
    vi.useRealTimers();
  });
});
