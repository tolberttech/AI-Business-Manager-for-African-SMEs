/** Only same-site paths are allowed after sign-in, so a link can't send people elsewhere. */
export function safePath(p: string | string[] | undefined, fallback = "/businesses") {
  if (typeof p !== "string" || !/^\/(?![/\\])/.test(p) || /[\u0000-\u001f\\]/.test(p)) return fallback;
  return p;
}
