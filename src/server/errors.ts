/** An error whose message is safe and useful to show to the user. */
export class AppError extends Error {
  constructor(message: string, public status = 400, public code: "invalid" | "forbidden" | "not_found" | "plan_limit" | "rate_limit" | "conflict" = "invalid") {
    super(message);
    this.name = "AppError";
  }
}
export const forbidden = (m = "You don't have permission to do this.") => new AppError(m, 403, "forbidden");
export const notFound = (what: string) => new AppError(`${what} was not found.`, 404, "not_found");
