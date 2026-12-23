"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { zId } from "@/lib/validation";
import { AppError } from "../errors";
import { reportError } from "../log";
import * as admin from "../services/admin";
import { requireAdmin } from "../session";

type Admin = { id: string; name: string };
const on = <S extends z.ZodType>(schema: S, run: (a: Admin, i: z.output<S>) => Promise<unknown>, done: string) => ({ schema, run: run as (a: Admin, i: never) => Promise<unknown>, done });
const ACTIONS = {
  grant: on(admin.GrantInput, admin.grantPlan, "Plan granted"),
  trial: on(admin.TrialInput, admin.extendTrial, "Trial extended"),
  end: on(admin.EndInput, admin.endPlan, "Moved to the Free plan"),
  payment: on(admin.ManualInput, admin.recordManualPayment, "Payment recorded and plan updated"),
  price: on(admin.PriceInput, (_, i) => admin.savePrice(i), "Price saved"),
  "price.delete": on(z.object({ id: zId }), (_, i) => admin.deletePrice(i.id), "Price removed"),
};
export type AdminAction = keyof typeof ACTIONS;

export async function adminAction(name: AdminAction, input: unknown): Promise<{ ok: boolean; message: string }> {
  const user = await requireAdmin();
  try {
    if (!Object.hasOwn(ACTIONS, name)) throw new AppError("Unknown action.");
    const a = ACTIONS[name];
    await a.run({ id: user.id, name: user.name }, a.schema.parse(input) as never);
    revalidatePath("/admin", "layout");
    return { ok: true, message: a.done };
  } catch (e) {
    if (e instanceof AppError) return { ok: false, message: e.message };
    if (e instanceof z.ZodError) return { ok: false, message: `${e.issues[0]!.path.join(".")}: ${e.issues[0]!.message}` };
    await reportError(e, { source: "admin" });
    return { ok: false, message: "Something went wrong. Nothing was saved." };
  }
}
