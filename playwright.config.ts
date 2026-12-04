import { defineConfig } from "@playwright/test";
import { config } from "dotenv";
config({ path: ".env", quiet: true });
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://localhost:3000",
    trace: "retain-on-failure",
  },
  reporter: "list",
});
