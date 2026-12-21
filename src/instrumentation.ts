import type { Instrumentation } from "next";

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportError } = await import("./server/log");
  await reportError(err, { path: request.path.split("?")[0], method: request.method, route: context.routePath });
};
