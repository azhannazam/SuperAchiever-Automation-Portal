import { describe, it, expect, vi, afterEach } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe("API_BASE_URL", () => {
  it("honours VITE_API_BASE_URL and strips trailing slashes", async () => {
    vi.stubEnv("VITE_API_BASE_URL", " https://api.example.com/// ");
    const { API_BASE_URL } = await import("@/lib/api");
    expect(API_BASE_URL).toBe("https://api.example.com");
  });
  it("falls back to local default when empty", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "   ");
    const { API_BASE_URL } = await import("@/lib/api");
    expect(API_BASE_URL).toBe("http://127.0.0.1:8000");
  });
});
