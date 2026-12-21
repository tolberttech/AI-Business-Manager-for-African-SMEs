import "server-only";

const e = process.env;
export const isProd = e.NODE_ENV === "production";
export const APP_URL = (e.APP_URL || (e.VERCEL_PROJECT_PRODUCTION_URL ? `https://${e.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000")).replace(/\/$/, "");
export const emailConfigured = () => !!e.SMTP_URL;
export const googleConfigured = () => !!(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET);
