import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const { auth, link, toast } = vi.hoisted(() => ({
  auth: {
    user: null, isLoading: false,
    signIn: vi.fn(), requestPasswordReset: vi.fn(),
    signUp: vi.fn(async () => ({ error: null })),
  },
  link: { checkAgentSignup: vi.fn(), adminLinkAgent: vi.fn(), adminUnlinkAgent: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/lib/accountLink", () => link);
vi.mock("sonner", () => ({ toast }));

import Auth from "@/pages/Auth";
import { AgentLinkCard } from "@/components/admin/AgentLinkCard";

beforeEach(() => vi.clearAllMocks());

describe("sign-up with a code that doesn't match the email", () => {
  const fill = () => {
    fireEvent.change(screen.getByLabelText("Full Name"), { target: { value: "Test Agent" } });
    fireEvent.change(screen.getByLabelText("Agent Code"), { target: { value: "AG001" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "test@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Secret#123" } });
    fireEvent.change(screen.getByLabelText("Confirm Password"), { target: { value: "Secret#123" } });
  };
  const submit = () => fireEvent.click(screen.getByRole("button", { name: /create account/i }));

  const openSignup = () => {
    render(<MemoryRouter><Auth /></MemoryRouter>);
    fireEvent.mouseDown(screen.getByRole("tab", { name: /sign up/i }), { button: 0 });
  };

  it("warns first, then creates an unlinked account on the second press", async () => {
    link.checkAgentSignup.mockResolvedValue("mismatch");
    openSignup();
    fill();
    submit();
    expect(await screen.findByText(/don't match our master listing/i)).toBeInTheDocument();
    expect(auth.signUp).not.toHaveBeenCalled();

    submit();
    await waitFor(() => expect(auth.signUp).toHaveBeenCalledTimes(1));
    expect(toast.success.mock.calls[0][0]).toMatch(/ask your admin/i);
  });

  it("asks again after the agent code is edited", async () => {
    link.checkAgentSignup.mockResolvedValue("mismatch");
    openSignup();
    fill();
    submit();
    await screen.findByText(/don't match our master listing/i);
    fireEvent.change(screen.getByLabelText("Agent Code"), { target: { value: "AG002" } });
    submit();
    await waitFor(() => expect(link.checkAgentSignup).toHaveBeenCalledTimes(2));
    expect(auth.signUp).not.toHaveBeenCalled();
  });
});

describe("admin linking an agent that is already linked", () => {
  const run = async (confirmed: boolean) => {
    link.adminLinkAgent
      .mockResolvedValueOnce({ ok: false, alreadyLinked: true, message: "already linked" })
      .mockResolvedValueOnce({ ok: true, agentCode: "AG001", fullName: "Test Agent" });
    vi.spyOn(window, "confirm").mockReturnValue(confirmed);
    render(<AgentLinkCard />);
    fireEvent.change(screen.getByLabelText("Agent code"), { target: { value: "ag001" } });
    fireEvent.change(screen.getByLabelText("Login email"), { target: { value: "new@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /^link/i }));
  };

  it("moves it with force after the admin confirms", async () => {
    await run(true);
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(link.adminLinkAgent).toHaveBeenLastCalledWith("ag001", "new@example.com", true);
  });

  it("leaves it alone when the admin cancels", async () => {
    await run(false);
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(link.adminLinkAgent).toHaveBeenCalledTimes(1);
    expect(toast.error.mock.calls[0][0]).toMatch(/not changed/i);
  });
});
