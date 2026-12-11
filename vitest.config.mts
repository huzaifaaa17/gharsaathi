import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["./vitest.setup.ts"],
    restoreMocks: true,
    // "Cannot read properties of undefined (reading 'config')" means two copies
    // of the runner were loaded. On Windows that happens when the working
    // directory's drive letter is lower case (e.g. "e:\gharsathi" from VS Code);
    // scripts/vitest.mjs starts Vitest from the upper-case path. The on-disk
    // module cache is also off; the suite runs in seconds.
    fsModuleCache: false,
  },
});
