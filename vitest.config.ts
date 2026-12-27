import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    env: { NODE_ENV: "test" },
    globalSetup: ["./tests/global-setup.ts"],
    // Integration tests share one PostgreSQL database: run test files one after the other.
    fileParallelism: false,
  },
});
