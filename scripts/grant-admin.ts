/** Gives (or with --revoke, removes) platform admin rights:  npm run admin:grant -- person@example.com */
import "dotenv/config";
import { systemDb } from "../src/server/db";
async function main() {
  const revoke = process.argv.includes("--revoke"), email = process.argv.slice(2).find((a) => a.includes("@"))?.toLowerCase();
  if (!email) throw new Error("Usage: npm run admin:grant -- person@example.com [--revoke]");
  const r = await systemDb.user.updateMany({ where: { email }, data: { isPlatformAdmin: !revoke } });
  if (!r.count) throw new Error(`No account uses ${email}. Sign up first.`);
  console.log(`${email} ${revoke ? "is no longer" : "is now"} a platform admin.`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => systemDb.$disconnect());
