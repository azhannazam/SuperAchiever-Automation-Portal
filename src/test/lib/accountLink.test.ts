import { describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import {
  adminLinkAgent, checkAgentSignup, isMissingFunction, linkErrorMessage, linkMyAgentProfile, normalizeAgentCode,
} from "@/lib/accountLink";

describe("accountLink", () => {
  it("normalises codes like the importer", () => {
    expect(normalizeAgentCode(" ab 12c ")).toBe("AB12C");
  });

  it("maps database errors to plain messages", () => {
    expect(linkErrorMessage({ message: "email_mismatch" })).toMatch(/doesn't match/);
    expect(linkErrorMessage({ message: "ERROR: agent_code_not_found" })).toMatch(/isn't in the master listing/);
    expect(linkErrorMessage({ code: "PGRST202", message: "Could not find the function" })).toMatch(/isn't set up/);
    expect(isMissingFunction({ code: "PGRST202" })).toBe(true);
    expect(linkErrorMessage({ message: "something odd" })).toBe("something odd");
  });

  it("links and returns the profile", async () => {
    rpc.mockResolvedValueOnce({ data: [{ agent_code: "A1", full_name: "Test Person" }], error: null });
    await expect(linkMyAgentProfile(" a1 ")).resolves.toEqual({ ok: true, agentCode: "A1", fullName: "Test Person" });
    expect(rpc).toHaveBeenLastCalledWith("link_my_agent_profile", { p_agent_code: "A1" });
  });

  it("reports link failures without claiming success", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "profile_already_linked" } });
    const r = await linkMyAgentProfile("A1");
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/already linked/);
    rpc.mockResolvedValueOnce({ data: [], error: null });
    expect((await adminLinkAgent("A1", "x@y.z")).ok).toBe(false);
  });

  it("sign-up pre-check: mismatch blocks, unavailable lets sign-up continue", async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null });
    await expect(checkAgentSignup("a1", " X@Y.Z ")).resolves.toBe("ok");
    expect(rpc).toHaveBeenLastCalledWith("check_agent_signup", { p_agent_code: "A1", p_email: "X@Y.Z" });
    rpc.mockResolvedValueOnce({ data: false, error: null });
    await expect(checkAgentSignup("a1", "x@y.z")).resolves.toBe("mismatch");
    rpc.mockResolvedValueOnce({ data: null, error: { message: "network" } });
    await expect(checkAgentSignup("a1", "x@y.z")).resolves.toBe("unavailable");
  });
});
