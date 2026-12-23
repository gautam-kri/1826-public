import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // A key set for the whole computer must never be used by a test.
    env: { GEMINI_API_KEY: "", ANTHROPIC_API_KEY: "", ELEVENLABS_API_KEY: "", VAPID_PRIVATE_KEY: "" },
  },
  resolve: {
    alias: {
      // It only guards against importing server code in the browser.
      "server-only": path.resolve(process.cwd(), "node_modules/server-only/empty.js"),
      "@": path.resolve(process.cwd(), "src"),
    },
  },
});
