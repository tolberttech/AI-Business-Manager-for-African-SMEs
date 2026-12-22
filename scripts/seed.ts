/**
 * Development only: creates a sign-in and a clearly labelled demo workspace.
 *   SEED_PASSWORD=... npm run db:seed
 */
import "dotenv/config";
import { auth } from "../src/server/auth";
import { systemDb } from "../src/server/db";
import { createDemoWorkspace } from "../src/server/services/demo";

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("The seed is for development only.");
  const email = process.env.SEED_EMAIL ?? "demo@example.com", password = process.env.SEED_PASSWORD;
  if (!password || password.length < 10) throw new Error("Set SEED_PASSWORD to at least 10 characters.");
  let user = await systemDb.user.findUnique({ where: { email } });
  if (!user) {
    await auth.api.signUpEmail({ body: { name: "Demo Owner", email, password } });
    user = await systemDb.user.update({ where: { email }, data: { emailVerified: true } });
  }
  console.log(`Ready. Sign in as ${email} and open /b/${await createDemoWorkspace(user)}`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => systemDb.$disconnect());
