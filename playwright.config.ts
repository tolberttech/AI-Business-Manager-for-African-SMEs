import { defineConfig, devices } from "@playwright/test";

/** Runs against a production build (`npm run build` first), with its own database and a scripted AI provider. */
const DB = process.env.E2E_DATABASE_URL || "postgresql://abm:abm@localhost:5432/abm_e2e";
process.env.E2E_DATABASE_URL = DB;
export default defineConfig({
  testDir: "e2e", fullyParallel: true, workers: process.env.CI ? 2 : 3, retries: 0, timeout: 90_000, reporter: "list",
  globalSetup: "./e2e/global-setup.ts",
  use: { baseURL: "http://localhost:3100", trace: "retain-on-failure", ...devices["Desktop Chrome"] },
  webServer: [
    { command: "node e2e/fake-ai.mjs", url: "http://localhost:3199/health", reuseExistingServer: false },
    {
      command: "npx next start -p 3100", url: "http://localhost:3100/login", reuseExistingServer: false, timeout: 60_000,
      env: {
        DATABASE_URL: DB, DIRECT_URL: DB, APP_URL: "http://localhost:3100", BETTER_AUTH_SECRET: "e2e-only-secret-e2e-only-secret-e2e", CRON_SECRET: "e2e-cron",
        ALLOW_UNVERIFIED_EMAIL: "true", ALLOW_LOCAL_STORAGE: "true", DISABLE_AUTH_RATE_LIMIT: "true", SMTP_URL: "", S3_BUCKET: "", GOOGLE_CLIENT_ID: "", OPENAI_API_KEY: "", GEMINI_API_KEY: "",
        AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "e2e", ANTHROPIC_BASE_URL: "http://localhost:3199", PAYSTACK_SECRET_KEY: "sk_test_e2e", STRIPE_SECRET_KEY: "", FLUTTERWAVE_SECRET_KEY: "",
      },
    },
  ],
});
