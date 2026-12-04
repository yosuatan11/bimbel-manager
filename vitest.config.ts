import { defineConfig } from "vitest/config";
import { config } from "dotenv";
config({ path: ".env", quiet: true });
if (process.env.TEST_DATABASE_URL)
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 20000,
  },
  resolve: {
    alias: {
      "@bimbel/db": new URL("./packages/db/src/index.ts", import.meta.url)
        .pathname,
      "@bimbel/domain": new URL(
        "./packages/domain/src/index.ts",
        import.meta.url,
      ).pathname,
    },
  },
});
