import "server-only";
import { notFound } from "next/navigation";
import { AppError } from "./errors";

/** Shows the 404 page for records that don't exist or that this person may not see. */
export async function orNotFound<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) { if (e instanceof AppError && (e.status === 404 || e.status === 403)) notFound(); throw e; }
}
