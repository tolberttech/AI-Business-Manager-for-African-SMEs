# AI Business Manager Africa

Business management for African small and medium businesses: money, sales, stock, customers, staff and reports, with an AI assistant that answers from the business's own records. Multi-tenant, with subscriptions.

Built with Next.js, TypeScript, Tailwind CSS, PostgreSQL, Prisma and Better Auth. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it works, the API and the roadmap.

## Run it on your computer

You need Node.js 22 or newer and **PostgreSQL 16 or newer**. The database user must be able to create roles, because each business is separated by PostgreSQL row-level security.

```sql
CREATE ROLE abm LOGIN CREATEROLE CREATEDB PASSWORD 'choose-one';
CREATE DATABASE abm OWNER abm;
```

```bash
npm install
cp .env.example .env          # set DATABASE_URL and BETTER_AUTH_SECRET (openssl rand -base64 32)
npm run db:deploy             # create the tables
npm run db:generate
npm run dev                   # http://localhost:3000
```

Create an account, then add a business or open a demo workspace. Without `SMTP_URL`, emails are printed in the terminal.

Optional: `SEED_PASSWORD=... npm run db:seed` creates `demo@example.com` with a demo workspace. Demo workspaces are labelled on every page.

To make yourself a platform admin (plans, prices, health at `/admin`), sign up first, then:

```bash
npm run admin:grant -- you@example.com
```

## Settings

Every setting is explained in [.env.example](.env.example). All of them stay on the server.

| Setting | Needed for |
|---|---|
| `DATABASE_URL`, `BETTER_AUTH_SECRET`, `APP_URL` | Always |
| `DIRECT_URL` | Migrations, when `DATABASE_URL` goes through a connection pooler |
| `SMTP_URL`, `EMAIL_FROM` | Confirming accounts, password resets, invitations, reminders. **Required in production**: sign-up is blocked without it |
| `S3_*` | Logos and receipt photos in production (S3, Cloudflare R2, MinIO and others) |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `GEMINI_API_KEY` | The assistant. `AI_PROVIDER` chooses one if you set several |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in |
| `PAYSTACK_*`, `FLUTTERWAVE_*`, `STRIPE_*` | Taking subscription payments, mobile money included through Paystack and Flutterwave |
| `CRON_SECRET` | Daily jobs |
| `ERROR_WEBHOOK_URL` | Sending server errors to Slack or a monitoring service |

The default Anthropic model, `claude-opus-5-6`, needs 30-day data retention on your Anthropic account. If you have zero data retention, set `ANTHROPIC_MODEL=claude-opus-5-5`. Requests the model's safety system declines are retried on a fallback model that Anthropic picks.

## Put it online

**Vercel**

1. Create a PostgreSQL 16+ database (Neon, Supabase and others). Use its pooled address for `DATABASE_URL`, in transaction mode, and its direct address for `DIRECT_URL`. Set `DATABASE_POOL_MAX=3`.
2. Import this repository and add the settings above.
3. Deploy. Production builds create and update the tables themselves (`vercel-build` in `package.json`). Preview builds never change the database, but they do use it if you give them its address, so set `DATABASE_URL` for Production only.
4. `vercel.json` already runs the daily job at 05:00 UTC.

**Any container host**: use the `Dockerfile`, run `npx prisma migrate deploy` for each release, and call the daily job from a scheduler:

```bash
curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://YOUR-SITE/api/cron/daily
```

The app reads the visitor's address from `X-Forwarded-For` for rate limiting, so run it behind a proxy that sets this header itself.

**Payment webhooks.** Add these addresses with each provider you use:

| Provider | Address | Events |
|---|---|---|
| Paystack | `/api/webhooks/paystack` | All |
| Flutterwave | `/api/webhooks/flutterwave` | All. Set the same secret hash as `FLUTTERWAVE_WEBHOOK_HASH` |
| Stripe | `/api/webhooks/stripe` | `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.deleted` |

Google's redirect address is `/api/auth/callback/google`.

Before launch, buy each plan once with every provider's test keys, then set local prices at `/admin/pricing`.

## Backups

Turn on your database host's daily backups and point-in-time recovery. For a second, encrypted copy, run this from a scheduler:

```bash
DATABASE_URL=... BACKUP_PASSPHRASE=... npm run db:backup        # keeps 30 days in ./backups
```

It checks that each file can be decrypted and read before keeping it. Set `BACKUP_S3_URI` to upload it too. Keep the passphrase somewhere other than the server: without it, the backup can't be opened. The `pg_dump` version must match the server's or be newer.

To restore into an empty database on a server that already has the `abm_tenant` role (on a new server, first run `CREATE ROLE abm_tenant NOLOGIN; GRANT abm_tenant TO your_user WITH SET TRUE;`):

```bash
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -in FILE | pg_restore --no-owner -d "$NEW_DATABASE_URL"
```

Uploaded files live in the storage bucket. Turn on versioning there.

## Tests

```bash
npm test                 # calculations, isolation, permissions, billing, AI tools. Uses the abm_test database
npm run typecheck && npm run lint
npm run build && npm run test:e2e   # full workflows in a browser. Uses the abm_e2e database
```

Create the two databases first and run `DATABASE_URL=... npm run db:deploy` on `abm_e2e`. The browser tests use a scripted stand-in for the AI provider, so they need no keys. `.github/workflows/ci.yml` runs everything on pull requests.
