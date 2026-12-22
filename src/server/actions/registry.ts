import "server-only";
import { z } from "zod";
import { fmtMonth } from "@/lib/format";
import { zId } from "@/lib/validation";
import type { Ctx } from "../context";
import * as crm from "../services/crm";
import * as fin from "../services/finance";
import * as inv from "../services/inventory";
import { sendInvoiceEmail } from "../services/jobs";
import * as people from "../services/people";
import * as sales from "../services/sales";
import * as ws from "../services/workspace";

/** `go` is a path inside the workspace; `copy` is a link to offer for copying. */
export interface Outcome { message: string; go?: string; copy?: string }
interface Entry { schema: z.ZodType; run(ctx: Ctx, input: never): Promise<Outcome> }
type Made = string | Outcome;

/** Defines a mutation. `done` turns the service's return value into a message. */
function on<S extends z.ZodType, R>(schema: S, run: (ctx: Ctx, input: z.output<S>) => Promise<R>, done: Made | ((r: R, input: z.output<S>) => Made)) {
  return {
    schema,
    async run(ctx: Ctx, input: z.output<S>) {
      const r = await run(ctx, input);
      const o = typeof done === "function" ? done(r, input) : done;
      return typeof o === "string" ? { message: o } : o;
    },
  } as unknown as Entry;
}
const byId = <R>(run: (ctx: Ctx, id: string) => Promise<R>, done: Made | ((r: R) => Made)) => on(z.object({ id: zId }), (c, i) => run(c, i.id), done);

/**
 * Every change the web app can make. Input is validated here; permissions, plan
 * features and tenant scope are enforced inside each service.
 */
export const MUTATIONS = {
  "transaction.create": on(fin.TransactionInput, fin.recordTransaction, (_, i) => (i.kind === "INCOME" ? "Income recorded" : "Expense recorded")),
  "transaction.delete": byId(fin.deleteTransaction, "Transaction deleted"),
  "account.create": on(fin.AccountInput, fin.createAccount, "Account added"),
  "account.archive": byId(fin.archiveAccount, "Account closed"),
  "transfer.create": on(fin.TransferInput, fin.createTransfer, "Transfer recorded"),
  "rate.set": on(fin.RateInput, fin.setRate, "Exchange rate saved"),
  "category.create": on(fin.CategoryInput, fin.createCategory, "Category added"),
  "budget.set": on(fin.BudgetInput, fin.setBudget, "Budget saved"),
  "loan.create": on(fin.LoanInput, fin.createLoan, "Loan added"),
  "loan.pay": on(fin.LoanPaymentInput, fin.recordLoanPayment, "Repayment recorded"),
  "bill.create": on(fin.BillInput, fin.createBill, (b) => `Bill ${b.number} added`),
  "bill.pay": on(fin.BillPaymentInput, fin.payBill, "Payment recorded"),
  "bill.void": byId(fin.voidBill, "Bill voided"),

  "invoice.create": on(sales.InvoiceInput, (c, i) => sales.createInvoice(c, i), (x) => ({ message: `${x.number} ${x.status === "DRAFT" ? "saved as draft" : "created"}`, go: `sales/${x.id}` })),
  "invoice.update": on(sales.InvoiceInput.extend({ id: zId }), (c, { id, ...i }) => sales.updateDraft(c, id, i), (x) => ({ message: "Changes saved", go: `sales/${x.id}` })),
  "invoice.issue": byId(sales.issue, (x) => `${x.number} issued`),
  "invoice.void": byId(sales.voidInvoice, "Document voided"),
  "invoice.convert": byId(sales.convertQuotation, (x) => ({ message: `Draft invoice ${x.number} created`, go: `sales/${x.id}` })),
  "invoice.email": byId((c, id) => sendInvoiceEmail(c, id, "document"), "Email sent"),
  "invoice.remind": byId((c, id) => sendInvoiceEmail(c, id, "reminder"), "Reminder sent"),
  "payment.record": on(sales.PaymentInput, sales.recordPayment, (p) => `Payment recorded. Receipt ${p.receiptNumber}`),
  "payment.reverse": byId(sales.reversePayment, "Payment reversed"),

  "customer.create": on(crm.CustomerInput, crm.createCustomer, "Customer added"),
  "customer.update": on(crm.CustomerUpdate, crm.updateCustomer, "Customer saved"),
  "customer.archive": byId(crm.archiveCustomer, { message: "Customer removed", go: "customers" }),
  "supplier.create": on(crm.SupplierInput, crm.createSupplier, "Supplier added"),
  "supplier.update": on(crm.SupplierUpdate, crm.updateSupplier, "Supplier saved"),
  "supplier.archive": byId(crm.archiveSupplier, { message: "Supplier removed", go: "suppliers" }),
  "followUp.create": on(crm.FollowUpInput, crm.createFollowUp, "Follow-up scheduled"),
  "followUp.complete": byId(crm.completeFollowUp, "Marked as done"),

  "product.create": on(inv.ProductInput, inv.createProduct, "Product added"),
  "product.update": on(inv.ProductUpdate, inv.updateProduct, "Product saved"),
  "product.archive": byId(inv.archiveProduct, { message: "Product removed", go: "inventory" }),
  "stock.adjust": on(inv.AdjustInput, inv.adjustStock, "Stock updated"),
  "stock.receive": on(inv.ReceiveInput, inv.receiveStock, "Stock received"),
  "po.create": on(inv.PurchaseOrderInput, inv.createPurchaseOrder, (p) => ({ message: `${p.number} created`, go: `inventory/orders/${p.id}` })),
  "po.receive": on(inv.ReceivePOInput, inv.receivePurchaseOrder, (b) => `Stock received. Bill ${b.number} created`),
  "po.cancel": byId(inv.cancelPurchaseOrder, "Order cancelled"),

  "employee.create": on(people.EmployeeInput, people.createEmployee, "Employee added"),
  "employee.update": on(people.EmployeeUpdate, people.updateEmployee, "Employee saved"),
  "employee.deactivate": byId((c, id) => people.setEmployeeActive(c, id, false), "Employee deactivated"),
  "employee.reactivate": byId((c, id) => people.setEmployeeActive(c, id, true), "Employee reactivated"),
  "attendance.mark": on(people.AttendanceInput, people.markAttendance, "Attendance saved"),
  "leave.request": on(people.LeaveInput, people.requestLeave, "Leave request added"),
  "leave.approve": byId((c, id) => people.decideLeave(c, id, "APPROVED"), "Leave approved"),
  "leave.reject": byId((c, id) => people.decideLeave(c, id, "REJECTED"), "Leave rejected"),
  "payroll.create": on(people.PayrollInput, people.createPayroll, (r) => ({ message: `Payroll for ${fmtMonth(r.month)} prepared`, go: `team/payroll/${r.id}` })),
  "payslip.update": on(people.PayslipInput, people.updatePayslip, "Payslip saved"),
  "payroll.pay": on(people.PayPayrollInput, people.payPayroll, "Payroll recorded as paid"),
  "task.create": on(people.TaskInput, people.createTask, "Task added"),
  "task.status": on(z.object({ id: zId, status: z.enum(["TODO", "IN_PROGRESS", "DONE"]) }), (c, i) => people.setTaskStatus(c, i.id, i.status), "Task updated"),
  "task.delete": byId(people.deleteTask, "Task deleted"),
  "review.create": on(people.ReviewInput, people.createReview, "Review saved"),

  "settings.update": on(ws.SettingsInput, ws.updateSettings, "Settings saved"),
  "automation.update": on(ws.AutomationInput, ws.updateAutomation, "Automation saved"),
  "member.invite": on(ws.InviteInput, ws.inviteMember, (r) => ({ message: r.sent ? "Invitation sent" : "Invitation created. Copy the link and share it with them.", copy: r.url })),
  "member.role": on(z.object({ id: zId, role: z.enum(["OWNER", "MANAGER", "ACCOUNTANT", "STAFF"]) }), (c, i) => ws.changeRole(c, i.id, i.role), "Role changed"),
  "member.remove": byId(ws.removeMember, "Team member removed"),
  "invitation.revoke": byId(ws.revokeInvitation, "Invitation cancelled"),
  "document.save": on(ws.DocumentInput.extend({ id: zId.optional() }), ws.saveDocument, (d, i) => (i.id ? "Document saved" : { message: "Document saved", go: `documents/${d.id}` })),
  "document.delete": byId(ws.deleteDocument, { message: "Document deleted", go: "documents" }),
  "notifications.read": on(z.object({}), ws.markNotificationsRead, ""),
};
export type MutationName = keyof typeof MUTATIONS;
