import { afterEach, describe, expect, it, vi } from "vitest";

import { demoConflict } from "@/lib/demo/flag";

const demoIn = async (nodeEnv: string, flag: string) => {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", nodeEnv);
  vi.stubEnv("NEXT_PUBLIC_DEMO", flag);
  return (await import("@/lib/demo/flag")).DEMO;
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("the demo switch", () => {
  it("is on only in a development build with the flag set to 1", async () => {
    expect(await demoIn("development", "1")).toBe(true);
    expect(await demoIn("development", "0")).toBe(false);
    expect(await demoIn("development", "")).toBe(false);
    expect(await demoIn("production", "1")).toBe(false);
    expect(await demoIn("test", "1")).toBe(false);
  });

  it("refuses to run beside a real database, naming the settings and never their values", () => {
    expect(demoConflict({})).toBeNull();
    expect(demoConflict({ NEXT_PUBLIC_SUPABASE_URL: "" })).toBeNull();
    const conflict = demoConflict({ NEXT_PUBLIC_SUPABASE_URL: "https://real-project.example", SUPABASE_SERVICE_ROLE_KEY: "a-secret-value" });
    expect(conflict).toContain("NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY are set");
    expect(conflict).not.toContain("a-secret-value");
    expect(conflict).not.toContain("real-project");
  });
});

describe("keys for outside services", () => {
  const read = async (nodeEnv: string, flag: string) => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", nodeEnv);
    vi.stubEnv("NEXT_PUBLIC_DEMO", flag);
    for (const name of ["GEMINI_API_KEY", "ANTHROPIC_API_KEY", "ELEVENLABS_API_KEY", "VAPID_PRIVATE_KEY"]) vi.stubEnv(name, "set-for-the-whole-computer");
    return import("@/lib/env");
  };

  it("are not read in the demo, even when the computer has them set", async () => {
    const { optionalEnv, requireEnv } = await read("development", "1");
    for (const name of ["GEMINI_API_KEY", "ANTHROPIC_API_KEY", "ELEVENLABS_API_KEY", "VAPID_PRIVATE_KEY"]) {
      expect(optionalEnv(name)).toBeUndefined();
      expect(() => requireEnv(name)).toThrow("Missing environment variable");
    }
  });

  it("make the AI features say so instead of calling out", async () => {
    await read("development", "1");
    const calledOut = vi.spyOn(globalThis, "fetch");
    const { callJson } = await import("@/lib/ai/gemini");
    const { z } = await import("zod");
    await expect(callJson(z.object({}), "system", "user")).rejects.toThrow("needs an AI key, and the demo uses none");
    expect(calledOut).not.toHaveBeenCalled();
    calledOut.mockRestore();
  }, 30_000);

  it("are read as usual outside the demo", async () => {
    const { optionalEnv } = await read("production", "1");
    expect(optionalEnv("GEMINI_API_KEY")).toBe("set-for-the-whole-computer");
  });
});

describe("signing in, with the demo off", () => {
  it("still sends a visitor with no session to the login page", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_DEMO", "1");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.invalid");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "not-a-key");
    vi.resetModules();
    const { NextRequest } = await import("next/server");
    const { updateSession } = await import("@/lib/db/middleware");
    const go = async (path: string) => (await updateSession(new NextRequest(`http://localhost:3100${path}`))).headers.get("location");
    expect(await go("/today")).toBe("http://localhost:3100/login?next=%2Ftoday");
    expect(await go("/api/export")).toContain("/login");
    expect(await go("/login")).toBeNull();
    expect(await go("/api/cron/tick")).toBeNull();
  }, 30_000);

  it("lets the cron routes in only with their secret", async () => {
    const { GET } = await import("@/app/api/cron/minute/route");
    vi.stubEnv("CRON_SECRET", "the-secret");
    const call = (authorization?: string) => GET(new Request("http://localhost:3100/api/cron/minute", { headers: authorization ? { authorization } : {} }));
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    expect((await call("Bearer ")).status).toBe(500);
  }, 30_000);
});
