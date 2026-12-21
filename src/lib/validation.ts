import { z } from "zod";
import { CURRENCIES } from "./countries";
import { parseDate } from "./dates";

const twoDp = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-4;
export const zMoney = z.coerce.number().min(0.01, "Enter an amount greater than zero").max(1e12).refine(twoDp, "Use at most 2 decimal places");
export const zMoney0 = z.coerce.number().min(0, "This cannot be negative").max(1e12).refine(twoDp, "Use at most 2 decimal places");
export const zQty = z.coerce.number().min(0.001, "Enter a quantity greater than zero").max(1e9);
export const zPercent = z.coerce.number().min(0).max(100);
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD").refine((s) => {
  const d = parseDate(s);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}, "This is not a valid date").transform(parseDate);
export const zMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use the format YYYY-MM").transform((s) => parseDate(`${s}-01`));
export const zCurrency = z.string().toUpperCase().refine((c) => CURRENCIES.includes(c), "Unknown currency");
export const zId = z.string().min(1).max(64);
export const zText = (max = 200) => z.string().trim().min(1, "This is required").max(max);
export const zEmail = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address"));
export const zPhone = z.string().trim().regex(/^[+\d][\d\s()-]{5,24}$/, "Enter a valid phone number");
/** Checkbox: "on"/"true" from forms, or a boolean. */
export const zBool = z.union([z.boolean(), z.string().transform((s) => s === "on" || s === "true")]);
