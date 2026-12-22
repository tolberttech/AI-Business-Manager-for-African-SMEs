import { Tabs } from "./bits";
const make = (section: string, items: [string, string][]) => function SectionTabs({ slug, active }: { slug: string; active: string }) {
  return <Tabs active={active} items={items.map(([key, label]) => ({ key, label, href: `/b/${slug}/${section}${key ? `/${key}` : ""}` }))} />;
};
export const MoneyTabs = make("money", [["", "Accounts"], ["transactions", "Transactions"], ["bills", "Bills"], ["budgets", "Budgets"], ["loans", "Loans"]]);
export const StockTabs = make("inventory", [["", "Products"], ["analysis", "Fast and slow"], ["orders", "Purchase orders"]]);
export const TeamTabs = make("team", [["", "Employees"], ["attendance", "Attendance"], ["leave", "Leave"], ["payroll", "Payroll"]]);
export const SettingsTabs = make("settings", [["", "Business"], ["team", "Team access"], ["billing", "Plan and billing"], ["activity", "Activity log"]]);
