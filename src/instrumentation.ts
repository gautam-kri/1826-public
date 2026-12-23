import { DEMO } from "@/lib/demo/flag";

/** Runs once as the server starts: the demo's days are laid out before the first page asks for them. */
export async function register() {
  if (process.env.NODE_ENV === "development" && DEMO && process.env.NEXT_RUNTIME === "nodejs") {
    const started = performance.now();
    const { demoDatabase } = await import("@/lib/demo/database");
    await demoDatabase();
    console.log(` ✓ Demo ready: a made-up plan in an in-memory database (${((performance.now() - started) / 1000).toFixed(1)}s)`);
  }
}
