/** Role and plan rules. Client-safe: contains no secrets, and the server re-checks everything. */
export type RoleName = "OWNER" | "MANAGER" | "ACCOUNTANT" | "STAFF";
export type PlanName = "FREE" | "STARTER" | "PROFESSIONAL" | "BUSINESS";

export type Permission =
  | "finance.view" | "finance.manage"
  | "sales.view" | "sales.manage"
  | "inventory.view" | "inventory.manage"
  | "contacts.view" | "contacts.manage"
  | "hr.view" | "hr.manage" | "payroll.manage"
  | "tasks.view" | "tasks.manage"
  | "documents.manage" | "ai.use"
  | "records.delete" | "members.manage" | "settings.manage" | "billing.manage" | "audit.view";

const STAFF: Permission[] = ["sales.view", "sales.manage", "inventory.view", "contacts.view", "contacts.manage", "tasks.view", "documents.manage", "ai.use"];
const ACCOUNTANT: Permission[] = [
  "finance.view", "finance.manage", "sales.view", "sales.manage", "inventory.view", "contacts.view", "contacts.manage",
  "hr.view", "payroll.manage", "tasks.view", "documents.manage", "ai.use", "records.delete",
];
const MANAGER: Permission[] = [
  "finance.view", "finance.manage", "sales.view", "sales.manage", "inventory.view", "inventory.manage", "contacts.view", "contacts.manage",
  "hr.view", "hr.manage", "payroll.manage", "tasks.view", "tasks.manage", "documents.manage", "ai.use", "records.delete", "members.manage", "audit.view",
];
const OWNER: Permission[] = [...MANAGER, "settings.manage", "billing.manage"];

export const ROLE_PERMISSIONS: Record<RoleName, ReadonlySet<Permission>> = {
  OWNER: new Set(OWNER), MANAGER: new Set(MANAGER), ACCOUNTANT: new Set(ACCOUNTANT), STAFF: new Set(STAFF),
};
export const can = (role: RoleName, p: Permission) => ROLE_PERMISSIONS[role].has(p);

export type Feature = "inventory" | "export" | "purchasing" | "finance_full" | "hr" | "insights" | "advanced_reports" | "automation";
export const FEATURE_LABEL: Record<Feature, string> = {
  inventory: "Inventory management", export: "PDF and Excel report exports", purchasing: "Purchase orders",
  finance_full: "Budgets, bills, loans and multi-currency", hr: "Employee management", insights: "AI insights",
  advanced_reports: "Advanced reports", automation: "Automation",
};

export interface PlanDef {
  name: string;
  tagline: string;
  usd: number;
  features: Feature[];
  /** null = unlimited */
  limits: { salesDocs: number | null; aiMessages: number; members: number; products: number | null };
  bullets: string[];
}

export const PLANS: Record<PlanName, PlanDef> = {
  FREE: {
    name: "Free", tagline: "Start tracking your money", usd: 0, features: [],
    limits: { salesDocs: 15, aiMessages: 15, members: 1, products: 0 },
    bullets: ["Income and expense tracking", "15 sales documents a month", "Basic dashboard", "15 AI messages a month"],
  },
  STARTER: {
    name: "Starter", tagline: "For growing shops and traders", usd: 10, features: ["inventory", "export"],
    limits: { salesDocs: null, aiMessages: 200, members: 2, products: 100 },
    bullets: ["Unlimited sales, invoices and quotations", "Basic reports with PDF and Excel export", "Inventory for up to 100 products", "200 AI messages a month", "2 team members"],
  },
  PROFESSIONAL: {
    name: "Professional", tagline: "Run the whole business", usd: 25, features: ["inventory", "export", "purchasing", "finance_full", "hr", "insights"],
    limits: { salesDocs: null, aiMessages: 1000, members: 10, products: null },
    bullets: ["Budgets, bills, loans, multi-currency", "Unlimited products and purchase orders", "Employees, attendance and payroll", "AI insights and 1,000 AI messages a month", "10 team members"],
  },
  BUSINESS: {
    name: "Business", tagline: "For teams that need more", usd: 50,
    features: ["inventory", "export", "purchasing", "finance_full", "hr", "insights", "advanced_reports", "automation"],
    limits: { salesDocs: null, aiMessages: 5000, members: 50, products: null },
    bullets: ["Advanced profitability reports", "Automatic payment reminders and weekly summaries", "5,000 AI messages a month", "50 team members", "Priority support"],
  },
};
export const PLAN_ORDER: PlanName[] = ["FREE", "STARTER", "PROFESSIONAL", "BUSINESS"];
export const hasFeature = (plan: PlanName, f: Feature) => PLANS[plan].features.includes(f);
export const TRIAL_DAYS = 14;
export const TRIAL_PLAN: PlanName = "PROFESSIONAL";
