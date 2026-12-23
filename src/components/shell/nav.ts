import { BarChart3, Boxes, CheckSquare, FileText, Home, Landmark, Receipt, Settings, Sparkles, Truck, Users, UsersRound, type LucideIcon } from "lucide-react";
import { can, type Permission, type RoleName } from "@/lib/permissions";

export interface NavItem { path: string; label: string; icon: LucideIcon; permission?: Permission }
export const NAV: NavItem[] = [
  { path: "", label: "Dashboard", icon: Home },
  { path: "assistant", label: "Assistant", icon: Sparkles, permission: "ai.use" },
  { path: "sales", label: "Sales", icon: Receipt, permission: "sales.view" },
  { path: "money", label: "Money", icon: Landmark, permission: "finance.view" },
  { path: "inventory", label: "Inventory", icon: Boxes, permission: "inventory.view" },
  { path: "customers", label: "Customers", icon: Users, permission: "contacts.view" },
  { path: "suppliers", label: "Suppliers", icon: Truck, permission: "contacts.view" },
  { path: "team", label: "Employees", icon: UsersRound, permission: "hr.view" },
  { path: "tasks", label: "Tasks", icon: CheckSquare, permission: "tasks.view" },
  { path: "reports", label: "Reports", icon: BarChart3, permission: "finance.view" },
  { path: "documents", label: "Documents", icon: FileText, permission: "documents.manage" },
  { path: "settings", label: "Settings", icon: Settings, permission: "members.manage" },
];
export const navFor = (role: RoleName) => NAV.filter((n) => !n.permission || can(role, n.permission));
