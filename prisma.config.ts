import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // DIRECT_URL lets migrations bypass a transaction pooler (Neon, Supabase, PgBouncer).
  // No env() helper here: `prisma generate` must work at build time without a database.
  datasource: { url: process.env.DIRECT_URL || process.env.DATABASE_URL || "" },
});
