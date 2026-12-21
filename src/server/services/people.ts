import "server-only";
import { z } from "zod";
import { addMonths, monthEnd, monthStart } from "@/lib/dates";
import { D, sum } from "@/lib/money";
import { fmtMonth } from "@/lib/format";
import { can } from "@/lib/permissions";
import { zDate, zEmail, zId, zMoney0, zMonth, zPhone, zText } from "@/lib/validation";
import { audit, lockRow, requireFeature, requirePermission, type Ctx } from "../context";
import { AppError, notFound } from "../errors";
import { categoryByName, postTransaction } from "./finance";

export const EmployeeInput = z.object({
  name: zText(120), jobTitle: zText(120).optional(), email: zEmail.optional(), phone: zPhone.optional(), department: zText(80).optional(),
  startDate: zDate, salary: zMoney0.default(0).describe("Monthly salary in the business currency"), responsibilities: zText(1000).optional(), userId: zId.optional(),
});
export const EmployeeUpdate = EmployeeInput.extend({ id: zId });

async function employeeData(ctx: Ctx, { department, userId, ...i }: z.infer<typeof EmployeeInput>) {
  if (userId && !(await ctx.db.membership.findFirst({ where: { userId } }))) throw notFound("Team member");
  const dep = department
    ? await ctx.db.department.upsert({ where: { businessId_name: { businessId: ctx.businessId, name: department } }, create: { businessId: ctx.businessId, name: department }, update: {} })
    : null;
  return { name: i.name, startDate: i.startDate, salary: i.salary, jobTitle: i.jobTitle ?? null, email: i.email ?? null, phone: i.phone ?? null, responsibilities: i.responsibilities ?? null, departmentId: dep?.id ?? null, userId: userId ?? null };
}
export async function createEmployee(ctx: Ctx, input: z.infer<typeof EmployeeInput>) {
  requirePermission(ctx, "hr.manage");
  requireFeature(ctx, "hr");
  const e = await ctx.db.employee.create({ data: { ...(await employeeData(ctx, input)), businessId: ctx.businessId } });
  await audit(ctx, "employee.create", "Employee", e.id, { name: e.name });
  return e;
}
export async function updateEmployee(ctx: Ctx, { id, ...input }: z.infer<typeof EmployeeUpdate>) {
  requirePermission(ctx, "hr.manage");
  requireFeature(ctx, "hr");
  const before = await ctx.db.employee.findUnique({ where: { id } });
  if (!before) throw notFound("Employee");
  const e = await ctx.db.employee.update({ where: { id }, data: await employeeData(ctx, input) });
  await audit(ctx, "employee.update", "Employee", id, { name: e.name, ...(before.salary.eq(e.salary) ? {} : { salaryChanged: true }) });
  return e;
}
export async function setEmployeeActive(ctx: Ctx, id: string, active: boolean) {
  requirePermission(ctx, "hr.manage");
  const r = await ctx.db.employee.updateMany({ where: { id }, data: { active } });
  if (!r.count) throw notFound("Employee");
  await audit(ctx, active ? "employee.reactivate" : "employee.deactivate", "Employee", id);
}

/** Salary is stripped for anyone who doesn't handle payroll. */
export async function listEmployees(ctx: Ctx, includeInactive = false) {
  requirePermission(ctx, "hr.view");
  const rows = await ctx.db.employee.findMany({ where: includeInactive ? {} : { active: true }, include: { department: { select: { name: true } } }, orderBy: { name: "asc" } });
  return rows.map((r) => ({ ...r, salary: can(ctx.role, "payroll.manage") ? r.salary : null }));
}

export const AttendanceInput = z.object({ date: zDate, entries: z.array(z.object({ employeeId: zId, status: z.enum(["PRESENT", "LATE", "ABSENT", "ON_LEAVE"]) })).min(1).max(500) });
export async function markAttendance(ctx: Ctx, input: z.infer<typeof AttendanceInput>) {
  requirePermission(ctx, "hr.manage");
  requireFeature(ctx, "hr");
  if (input.date > ctx.today) throw new AppError("Attendance cannot be recorded for a future date.");
  const ids = input.entries.map((e) => e.employeeId);
  if ((await ctx.db.employee.count({ where: { id: { in: ids } } })) !== new Set(ids).size) throw notFound("Employee");
  for (const e of input.entries) {
    await ctx.db.attendance.upsert({
      where: { businessId_employeeId_date: { businessId: ctx.businessId, employeeId: e.employeeId, date: input.date } },
      create: { businessId: ctx.businessId, employeeId: e.employeeId, date: input.date, status: e.status }, update: { status: e.status },
    });
  }
  await audit(ctx, "attendance.mark", "Attendance", null, { date: input.date.toISOString().slice(0, 10), count: ids.length });
}

export const LeaveInput = z.object({ employeeId: zId, type: z.enum(["Annual", "Sick", "Maternity", "Paternity", "Unpaid", "Other"]), startDate: zDate, endDate: zDate, reason: zText(500).optional() });
export async function requestLeave(ctx: Ctx, input: z.infer<typeof LeaveInput>) {
  requirePermission(ctx, "hr.manage");
  requireFeature(ctx, "hr");
  if (input.endDate < input.startDate) throw new AppError("The end date cannot be before the start date.");
  if (!(await ctx.db.employee.findUnique({ where: { id: input.employeeId } }))) throw notFound("Employee");
  const l = await ctx.db.leaveRequest.create({ data: { ...input, businessId: ctx.businessId } });
  await audit(ctx, "leave.request", "LeaveRequest", l.id, { type: input.type });
  return l;
}
export async function decideLeave(ctx: Ctx, id: string, status: "APPROVED" | "REJECTED") {
  requirePermission(ctx, "hr.manage");
  const r = await ctx.db.leaveRequest.updateMany({ where: { id, status: "PENDING" }, data: { status } });
  if (!r.count) throw notFound("Leave request");
  await audit(ctx, `leave.${status.toLowerCase()}`, "LeaveRequest", id);
}

// ── Payroll ─────────────────────────────────────────────────────────────────

export const PayrollInput = z.object({ month: zMonth });
export async function createPayroll(ctx: Ctx, { month }: z.infer<typeof PayrollInput>) {
  requirePermission(ctx, "payroll.manage");
  requireFeature(ctx, "hr");
  if (await ctx.db.payrollRun.findFirst({ where: { month } })) throw new AppError(`Payroll for ${fmtMonth(month)} already exists.`);
  const staff = await ctx.db.employee.findMany({ where: { active: true, salary: { gt: 0 }, startDate: { lte: monthEnd(month) } } });
  if (!staff.length) throw new AppError("Add at least one active employee with a salary first.");
  const run = await ctx.db.payrollRun.create({ data: { businessId: ctx.businessId, month, totalNet: sum(staff.map((s) => s.salary)) } });
  await ctx.db.payslip.createMany({ data: staff.map((s) => ({ businessId: ctx.businessId, payrollRunId: run.id, employeeId: s.id, gross: s.salary, net: s.salary })) });
  await audit(ctx, "payroll.create", "PayrollRun", run.id, { month: month.toISOString().slice(0, 7), employees: staff.length });
  return run;
}

export const PayslipInput = z.object({ id: zId, allowances: zMoney0.default(0), deductions: zMoney0.default(0) });
export async function updatePayslip(ctx: Ctx, input: z.infer<typeof PayslipInput>) {
  requirePermission(ctx, "payroll.manage");
  const found = await ctx.db.payslip.findUnique({ where: { id: input.id } });
  if (!found) throw notFound("Payslip");
  await lockRow(ctx, "PayrollRun", found.payrollRunId);
  const run = await ctx.db.payrollRun.findUniqueOrThrow({ where: { id: found.payrollRunId } });
  if (run.paidAt) throw new AppError("This payroll has already been paid.");
  const net = found.gross.plus(input.allowances).minus(input.deductions);
  if (net.isNegative()) throw new AppError("Deductions are larger than the pay.");
  await ctx.db.payslip.update({ where: { id: input.id }, data: { allowances: input.allowances, deductions: input.deductions, net } });
  const total = await ctx.db.payslip.aggregate({ where: { payrollRunId: run.id }, _sum: { net: true } });
  await ctx.db.payrollRun.update({ where: { id: run.id }, data: { totalNet: D(total._sum.net) } });
  await audit(ctx, "payslip.update", "Payslip", input.id, { allowances: input.allowances, deductions: input.deductions });
}

export const PayPayrollInput = z.object({ id: zId, accountId: zId, date: zDate });
export async function payPayroll(ctx: Ctx, input: z.infer<typeof PayPayrollInput>) {
  requirePermission(ctx, "payroll.manage", "finance.manage");
  await lockRow(ctx, "PayrollRun", input.id);
  const run = await ctx.db.payrollRun.findUnique({ where: { id: input.id } });
  if (!run) throw notFound("Payroll");
  if (run.paidAt) throw new AppError("This payroll has already been paid.");
  const acc = await ctx.db.financialAccount.findUnique({ where: { id: input.accountId } });
  if (!acc) throw notFound("Account");
  if (acc.currency !== ctx.business.currency) throw new AppError(`Pay salaries from a ${ctx.business.currency} account.`);
  const cat = await categoryByName(ctx, "EXPENSE", "Salaries and wages");
  await postTransaction(ctx, { accountId: acc.id, kind: "PAYROLL", amount: run.totalNet.neg(), date: input.date, description: `Salaries for ${fmtMonth(run.month)}`, categoryId: cat.id, payrollRunId: run.id });
  await ctx.db.payrollRun.update({ where: { id: run.id }, data: { paidAt: new Date() } });
  await audit(ctx, "payroll.pay", "PayrollRun", run.id, { total: run.totalNet.toString(), account: acc.name });
}

// ── Tasks, reviews, performance ─────────────────────────────────────────────

export const TaskInput = z.object({ title: zText(200), description: zText(2000).optional(), employeeId: zId.optional(), dueDate: zDate.optional() });
export async function createTask(ctx: Ctx, input: z.infer<typeof TaskInput>) {
  requirePermission(ctx, "tasks.manage");
  if (input.employeeId && !(await ctx.db.employee.findUnique({ where: { id: input.employeeId } }))) throw notFound("Employee");
  const t = await ctx.db.task.create({ data: { ...input, businessId: ctx.businessId, createdById: ctx.userId } });
  await audit(ctx, "task.create", "Task", t.id, { title: t.title });
  return t;
}
/** Staff see and update only the tasks assigned to them. */
const visibleTasks = (ctx: Ctx) => (can(ctx.role, "tasks.manage") ? {} : { employee: { userId: ctx.userId ?? "" } });
export async function setTaskStatus(ctx: Ctx, id: string, status: "TODO" | "IN_PROGRESS" | "DONE") {
  requirePermission(ctx, "tasks.view");
  const r = await ctx.db.task.updateMany({ where: { id, ...visibleTasks(ctx) }, data: { status, completedAt: status === "DONE" ? new Date() : null } });
  if (!r.count) throw notFound("Task");
  await audit(ctx, "task.status", "Task", id, { status });
}
export async function deleteTask(ctx: Ctx, id: string) {
  requirePermission(ctx, "tasks.manage");
  const r = await ctx.db.task.deleteMany({ where: { id } });
  if (!r.count) throw notFound("Task");
  await audit(ctx, "task.delete", "Task", id);
}
export async function listTasks(ctx: Ctx, f: { status?: "TODO" | "IN_PROGRESS" | "DONE"; employeeId?: string } = {}) {
  requirePermission(ctx, "tasks.view");
  return ctx.db.task.findMany({ where: { ...f, ...visibleTasks(ctx) }, include: { employee: { select: { name: true } } }, orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }], take: 300 });
}

export const ReviewInput = z.object({ employeeId: zId, date: zDate, rating: z.coerce.number().int().min(1).max(5), summary: zText(2000) });
export async function createReview(ctx: Ctx, input: z.infer<typeof ReviewInput>) {
  requirePermission(ctx, "hr.manage");
  requireFeature(ctx, "hr");
  if (!(await ctx.db.employee.findUnique({ where: { id: input.employeeId } }))) throw notFound("Employee");
  const r = await ctx.db.performanceReview.create({ data: { ...input, businessId: ctx.businessId } });
  await audit(ctx, "review.create", "PerformanceReview", r.id, { rating: input.rating });
  return r;
}

/** Last three months, computed from attendance, tasks and reviews. */
export async function performanceSummary(ctx: Ctx, employeeId?: string) {
  requirePermission(ctx, "hr.view");
  const since = addMonths(monthStart(ctx.today), -2);
  const staff = await ctx.db.employee.findMany({
    where: { active: true, ...(employeeId ? { id: employeeId } : {}) },
    include: { attendance: { where: { date: { gte: since } } }, tasks: { where: { createdAt: { gte: since } } }, reviews: { orderBy: { date: "desc" }, take: 3 } }, orderBy: { name: "asc" },
  });
  return staff.map((e) => {
    const worked = e.attendance.filter((a) => a.status !== "ON_LEAVE");
    const present = worked.filter((a) => a.status !== "ABSENT").length;
    const done = e.tasks.filter((t) => t.status === "DONE");
    const dated = done.filter((t) => t.dueDate);
    const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
    return {
      id: e.id, name: e.name, jobTitle: e.jobTitle, since, attendancePct: pct(present, worked.length), late: worked.filter((a) => a.status === "LATE").length, absent: worked.length - present,
      tasksDone: done.length, tasksTotal: e.tasks.length, onTimePct: pct(dated.filter((t) => t.completedAt!.toISOString().slice(0, 10) <= t.dueDate!.toISOString().slice(0, 10)).length, dated.length),
      averageRating: e.reviews.length ? Math.round((e.reviews.reduce((a, r) => a + r.rating, 0) / e.reviews.length) * 10) / 10 : null,
    };
  });
}
