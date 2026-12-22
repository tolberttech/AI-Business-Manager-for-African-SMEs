import { execSync } from "node:child_process";
import { Client } from "pg";
/** Playwright starts the servers first, so the database is created here only if it is missing. */
export default async function setup() {
  const url = new URL(process.env.E2E_DATABASE_URL!), name = url.pathname.slice(1);
  if (!/e2e/.test(name)) throw new Error("E2E_DATABASE_URL must point to a database with e2e in its name.");
  const admin = new URL(url); admin.pathname = "/postgres";
  const c = new Client({ connectionString: admin.href });
  await c.connect();
  if (!(await c.query("SELECT 1 FROM pg_database WHERE datname = $1", [name])).rowCount) await c.query(`CREATE DATABASE "${name}"`);
  await c.end();
  execSync("npx prisma migrate deploy", { env: { ...process.env, DATABASE_URL: url.href, DIRECT_URL: url.href }, stdio: "pipe" });
}
