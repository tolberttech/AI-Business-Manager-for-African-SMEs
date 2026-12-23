import type { Field } from "./form-dialog";
interface V { name?: string; jobTitle?: string | null; department?: string | null; email?: string | null; phone?: string | null; startDate?: string; salary?: string | null; responsibilities?: string | null; userId?: string | null }
export const employeeFields = (currency: string, today: string, logins: { value: string; label: string }[], v: V = {}): Field[] => [
  { name: "name", label: "Full name", required: true, defaultValue: v.name }, { name: "jobTitle", label: "Job title", half: true, defaultValue: v.jobTitle }, { name: "department", label: "Department", half: true, defaultValue: v.department },
  { name: "phone", label: "Phone", type: "tel", half: true, defaultValue: v.phone }, { name: "email", label: "Email", type: "email", half: true, defaultValue: v.email },
  { name: "startDate", label: "Start date", type: "date", required: true, half: true, defaultValue: v.startDate ?? today }, { name: "salary", label: `Monthly salary (${currency})`, type: "money", half: true, defaultValue: v.salary },
  { name: "responsibilities", label: "Responsibilities", type: "textarea", defaultValue: v.responsibilities }, { name: "userId", label: "Their login", type: "select", options: logins, defaultValue: v.userId, hint: "Links a team member so they see their own tasks." },
];
