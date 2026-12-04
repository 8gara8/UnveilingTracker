import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    environment: "node",
    // Several tests read millions of characters or build the whole fixture world; on a busy CI runner 5 s (vitest's default) was not enough for four of them.
    testTimeout: 30_000,
    // No test touches the network (SPEC §8.1): fetch reaches only localhost, git only file://.
    setupFiles: ["tests/setup/offline.ts"],
  },
});
