import path from "node:path";
import { defineConfig } from "vitest/config";

const url = process.env.TEST_DATABASE_URL || "postgresql://abm:abm@localhost:5432/abm_test";
export default defineConfig({
  resolve: { alias: { "@": path.resolve("src"), "server-only": path.resolve("tests/empty.ts") } },
  test: {
    include: ["tests/**/*.test.ts"], globalSetup: "tests/global-setup.ts", testTimeout: 30_000, hookTimeout: 60_000, maxWorkers: 4,
    env: {
      DATABASE_URL: url, DATABASE_POOL_MAX: "5", APP_URL: "http://localhost:3000", BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret",
      PAYSTACK_SECRET_KEY: "sk_test_paystack", FLUTTERWAVE_SECRET_KEY: "flw_test", FLUTTERWAVE_WEBHOOK_HASH: "flw_hash", STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test",
    },
  },
});
