import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { systemDb } from "./db";
import { sendEmail } from "./email";
import { APP_URL, emailConfigured, googleConfigured, isProd } from "./env";

export const auth = betterAuth({
  appName: "AI Business Manager Africa",
  baseURL: APP_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  database: prismaAdapter(systemDb, { provider: "postgresql" }),
  user: {
    additionalFields: { isPlatformAdmin: { type: "boolean", input: false, defaultValue: false } },
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    maxPasswordLength: 128,
    // Verification is mandatory in production. Local development without SMTP skips it.
    requireEmailVerification: isProd ? process.env.ALLOW_UNVERIFIED_EMAIL !== "true" : emailConfigured(),
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendEmail({ to: user.email, subject: "Reset your password", text: `Hello ${user.name},\nUse the button below to choose a new password. The link expires in one hour. If you didn't ask for this, ignore this email.`, action: { label: "Reset password", url } });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendEmail({ to: user.email, subject: "Confirm your email address", text: `Welcome ${user.name},\nPlease confirm your email address to start using AI Business Manager Africa.`, action: { label: "Confirm email", url } });
    },
  },
  socialProviders: googleConfigured()
    ? { google: { clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET! } }
    : {},
  account: { encryptOAuthTokens: true },
  session: { expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 24 },
  rateLimit: {
    enabled: isProd && process.env.DISABLE_AUTH_RATE_LIMIT !== "true",
    storage: "database",
    modelName: "authRateLimit",
    window: 60,
    max: 60,
    customRules: { "/sign-in/email": { window: 60, max: 8 }, "/sign-up/email": { window: 3600, max: 10 }, "/request-password-reset": { window: 3600, max: 5 } },
  },
  trustedOrigins: [APP_URL],
});
