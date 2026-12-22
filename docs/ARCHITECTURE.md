# Architecture

## Overview

One Next.js application serves the website, the workspace, the platform admin area and the API.

```
Browser
  │  pages (server-rendered) · one server action for changes · a stream for the assistant
Next.js
  ├─ src/app                routes
  ├─ src/components         interface
  ├─ src/server/session     who is signed in, and which business they may open
  ├─ src/server/actions     the list of allowed changes, each with a validation schema
  ├─ src/server/services    business rules: finance, sales, inventory, crm, people, reports, exports
  ├─ src/server/ai          assistant, tools, provider adapters
  └─ src/server/billing     plans, payment providers, webhooks
PostgreSQL (row-level security) · S3-compatible storage · SMTP · AI provider · payment providers
```

Pages, exports, the assistant and tests all call the same services, so a rule exists in one place.

## Keeping businesses apart

A request passes four checks:

1. **Membership.** `authenticate` looks up the signed-in person's membership of the business in the address. No membership, no access.
2. **Role and plan.** Every service calls `requirePermission`, and `requireFeature` where a plan applies. Hiding a button is only a convenience.
3. **Row-level security.** The work runs in a transaction that switches to the `abm_tenant` database role and sets the business ID. PostgreSQL then hides every other business's rows, even if a query forgets to filter.
4. **Composite foreign keys.** Links between records include the business ID, so a record can't point into another business.

`systemDb` bypasses row-level security. Only sign-in, membership lookup, billing, scheduled jobs and platform admin use it.

## Data model

| Area | Tables |
|---|---|
| People and access | user, session, account, verification, Membership, Invitation |
| Business | Business, NumberSequence, FileObject, Document, Notification, AuditLog |
| Money | FinancialAccount, Category, Transaction, Transfer, ExchangeRate, Budget, Loan, Bill, BillPayment |
| Sales | Customer, FollowUp, Invoice (also quotations and direct sales), InvoiceItem, Payment |
| Stock | Product, StockMovement, Supplier, PurchaseOrder, PurchaseOrderItem |
| Team | Department, Employee, Attendance, LeaveRequest, PayrollRun, Payslip, Task, PerformanceReview |
| Assistant | AiConversation, AiMessage, PendingAction, AiInsight, UsageCounter |
| Subscriptions | Subscription, BillingPayment, PlanPrice, WebhookEvent |
| Operations | RateLimit, AuthRateLimit, ErrorEvent |

Money is stored as exact decimals and never handled as floating point. Database constraints stop negative stock, overpaid invoices and similar mistakes.

## How figures are calculated

- **Revenue** counts when an invoice or sale is issued, without tax. Tax is reported separately.
- **Buying stock is not an expense.** Its cost counts when it is sold, at the weighted average cost.
- **Net profit** = revenue − cost of goods sold − expenses (including payroll and loan interest) ± exchange differences.
- Loan principal, transfers and opening balances change cash, not profit.
- Other currencies are converted at the rate saved for the date, and each record keeps the rate it used.
- Cash and mobile money accounts can't go below zero.
- Payroll records salaries, allowances and deductions. It does not work out income tax or social security.

## Assistant

The model never touches the database. It asks for tools, and the server checks each request against the person's role and plan.

| Kind | Examples | What happens |
|---|---|---|
| Read | profit and loss, customer debts, stock report | Runs at once |
| Write | add a customer, create a task, save a draft | Runs and is logged as done with the assistant |
| Confirm | record a payment, issue or void an invoice, change stock, send an email | Tried in a transaction that is rolled back, then shown to the person. It runs only when they press Confirm |

- The confirmation text is built from database records, not from the model's words.
- An amount in an answer that doesn't appear in the tool results is flagged under the answer.
- Text inside records is treated as data. Even if it misleads the model, the checks above still apply.
- `src/server/ai/providers` has one adapter each for Anthropic, OpenAI and Gemini behind one interface.

## API

| Route | Purpose |
|---|---|
| Server action `mutate(slug, name, input)` | All workspace changes. `name` must be in `src/server/actions/registry.ts` |
| Server action `adminAction(name, input)` | Platform admin changes |
| `POST /b/[slug]/ai/chat` | Assistant, streamed as one JSON object per line |
| `GET /b/[slug]/export/[kind]?format=pdf\|xlsx` | Reports |
| `GET /b/[slug]/pdf/[kind]/[id]` | Invoice, receipt or document |
| `GET /b/[slug]/files/[id]` | Private uploads |
| `/api/auth/*` | Better Auth |
| `POST /api/webhooks/[provider]` | Payment events |
| `GET /api/billing/return` | Return from a payment page. Checks the payment with the provider |
| `GET /api/cron/daily` | Reminders, notifications, renewals, clean-up |
| `GET /api/health` | For uptime monitoring |

## Navigation

- **Public**: home with prices, sign in, sign up, password reset, invitation
- **Workspace** (`/b/[slug]`): Dashboard, Assistant, Sales, Money, Inventory, Customers, Suppliers, Employees, Tasks, Reports, Documents, Settings
- **Everywhere in a workspace**: business switcher, search (Ctrl K), Ask AI, notifications, account
- **Platform admin** (`/admin`): Overview, Businesses, Prices, Health

## Subscriptions

Plans and limits are in `src/lib/permissions.ts`. Prices can be set by country and currency in `/admin/pricing`.

- Paystack and Flutterwave payments buy one month at a time, because mobile money can't be charged automatically. Stripe renews by itself.
- A payment counts only after the server has asked the provider and matched the amount and currency. Webhooks are verified, processed once and retried on failure.
- Card details never reach this application.
- Upgrades turn unused time into extra days. Downgrades wait for the end of the period. Records above a lower plan's limits are kept.

## Security

| Risk | Protection |
|---|---|
| Account theft | Hashed passwords, confirmed emails, rate limits, sessions ended on password reset |
| Seeing another business | The four checks above, tested in the service layer and over HTTP |
| SQL injection | Prisma parameters only |
| XSS | React escaping, no raw HTML, Content Security Policy |
| Cross-site requests | SameSite cookies and origin checks |
| Harmful uploads | Type judged from the content, size limit, private storage |
| Disputes | Append-only activity log |
| Outages | Error log at `/admin/health`, optional alerts, encrypted backups |

Platform admins see a business's plan and payments, not its books.

## Roadmap

| Phase | Scope | State |
|---|---|---|
| 1. Foundation | Schema, isolation, sign-in, roles, audit | Built |
| 2. Core records | Money, sales, stock, contacts, team | Built |
| 3. Insight | Dashboard, reports, exports, assistant | Built |
| 4. Revenue | Plans, payment providers, admin | Built. Needs testing with real provider accounts |
| 5. Launch | Live keys, terms and privacy pages, pilot businesses, independent security review | To do |
| 6. Next | Two-factor sign-in, offline sales entry, French and Portuguese, payroll tax by country, bank and mobile money statement import, WhatsApp Business sending | Planned |
