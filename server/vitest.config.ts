import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      // No test may reach Workers AI or any other remote service.
      remoteBindings: false,
      miniflare: {
        bindings: { SESSION_SECRET: "test-secret-test-secret-test-secret-1234", DEV_AUTH: "1", CLAUDE_BRIDGE_URL: "", ANTHROPIC_API_KEY: "" },
      },
    }),
  ],
  test: { include: ["test/**/*.test.ts"], testTimeout: 15_000 },
});
