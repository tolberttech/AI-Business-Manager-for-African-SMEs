"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";

const Err = ({ children }: { children: string | null }) => children ? <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-destructive">{children}</p> : null;
const OFFLINE = "We couldn't reach the server. Check your connection and try again.";
const say = (e: { code?: string; message?: string; status?: number }) =>
  e.status === 429 ? "Too many attempts. Wait a minute and try again."
    : e.code === "INVALID_EMAIL_OR_PASSWORD" ? "The email or password is wrong."
    : e.code?.startsWith("USER_ALREADY_EXISTS") ? "There is already an account with this email. Sign in instead."
    : e.code === "PASSWORD_TOO_SHORT" ? "Use at least 10 characters for your password."
    : e.code === "INVALID_TOKEN" ? "This link has expired or was already used. Ask for a new one."
    : e.code === "INVALID_PASSWORD" ? "Your current password is wrong."
    : e.message || "Something went wrong. Please try again.";

function useSubmit() {
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  return { busy, error, setError, submit: (fn: (d: Record<string, string>) => Promise<{ code?: string; message?: string; status?: number } | null | undefined>) => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true); setError(null);
    const d = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    try { const err = await fn(d); if (err) setError(say(err)); } catch { setError(OFFLINE); } finally { setBusy(false); }
  } };
}
const Row = ({ label, hint, ...p }: React.ComponentProps<"input"> & { label: string; hint?: string }) => <div className="space-y-1.5"><Label htmlFor={p.name}>{label}</Label><Input id={p.name} required aria-describedby={hint ? `${p.name}-h` : undefined} {...p} />{hint && <p id={`${p.name}-h`} className="text-xs text-muted-foreground">{hint}</p>}</div>;
const Go = ({ busy, children }: { busy: boolean; children: React.ReactNode }) => <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{children}</Button>;
const Sent = ({ children }: { children: React.ReactNode }) => <div role="status" className="flex gap-3 rounded-lg bg-success-soft p-4 text-sm text-accent-foreground"><MailCheck className="mt-0.5 size-5 shrink-0" /><div>{children}</div></div>;

function Google({ next }: { next: string }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={async () => { setBusy(true); setError(null); try { const r = await authClient.signIn.social({ provider: "google", callbackURL: next, errorCallbackURL: "/login" }); if (r.error) { setError(say(r.error)); setBusy(false); } } catch { setError(OFFLINE); setBusy(false); } }}>
        <svg viewBox="0 0 24 24" aria-hidden><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.5 5.5 0 0 1-2.4 3.6v3H20c2.3-2.1 3.5-5.2 3.5-8.8z" /><path fill="#34A853" d="M12 24c3.200 0 6-1.100 8-2.900l-3.900-3c-1.100.7-2.500 1.200-4.100 1.200-3.100 0-5.800-2.100-6.700-5H1.300v3.100A12 12 0 0 0 12 24z" /><path fill="#FBBC05" d="M5.300 14.300a7.200 7.200 0 0 1 0-4.600V6.600h-4a12 12 0 0 0 0 10.800z" /><path fill="#EA4335" d="M12 4.800c1.800 0 3.300.6 4.600 1.800L20 3.200A12 12 0 0 0 1.300 6.600l4 3.100C6.200 6.900 8.900 4.800 12 4.800z" /></svg>
        Continue with Google</Button>
      <Err>{error}</Err>
      <div className="flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" />or with email<span className="h-px flex-1 bg-border" /></div>
    </>
  );
}

export function LoginForm({ next, google, email }: { next: string; google: boolean; email?: string }) {
  const router = useRouter(), { busy, error, submit } = useSubmit();
  const [verify, setVerify] = useState<string | null>(null);
  if (verify) return <Sent>Your email address isn&apos;t confirmed yet. We sent a new link to <strong className="break-all">{verify}</strong>. Open it to finish signing in.</Sent>;
  return (
    <div className="space-y-4">{google && <Google next={next} />}
      <form className="space-y-4" onSubmit={submit(async (d) => {
        const r = await authClient.signIn.email({ email: d.email!, password: d.password! });
        if (r.error?.code === "EMAIL_NOT_VERIFIED") { await authClient.sendVerificationEmail({ email: d.email!, callbackURL: next }); setVerify(d.email!); return null; }
        if (r.error) return r.error;
        router.replace(next); router.refresh();
      })}>
        <Row label="Email" name="email" type="email" autoComplete="email" defaultValue={email} /><Row label="Password" name="password" type="password" autoComplete="current-password" />
        <Err>{error}</Err><Go busy={busy}>Sign in</Go>
      </form></div>
  );
}

export function SignupForm({ next, google, email }: { next: string; google: boolean; email?: string }) {
  const router = useRouter(), { busy, error, submit } = useSubmit();
  const [sent, setSent] = useState<string | null>(null);
  if (sent) return <Sent>We sent a confirmation link to <strong className="break-all">{sent}</strong>. Open it to start. If it doesn&apos;t arrive, check your spam folder.</Sent>;
  return (
    <div className="space-y-4">{google && <Google next={next} />}
      <form className="space-y-4" onSubmit={submit(async (d) => {
        const r = await authClient.signUp.email({ name: d.name!.trim(), email: d.email!, password: d.password!, callbackURL: next });
        if (r.error) return r.error;
        if (!r.data?.token) { setSent(d.email!); return null; }
        router.replace(next); router.refresh();
      })}>
        <Row label="Your name" name="name" autoComplete="name" maxLength={100} /><Row label="Email" name="email" type="email" autoComplete="email" defaultValue={email} /><Row label="Password" name="password" type="password" autoComplete="new-password" minLength={10} maxLength={128} hint="At least 10 characters" />
        <Err>{error}</Err><Go busy={busy}>Create account</Go>
      </form></div>
  );
}

export function ForgotForm() {
  const { busy, error, submit } = useSubmit();
  const [sent, setSent] = useState(false);
  if (sent) return <Sent>If that address has an account, a reset link is on its way. It works for one hour.</Sent>;
  return <form className="space-y-4" onSubmit={submit(async (d) => { const r = await authClient.requestPasswordReset({ email: d.email!, redirectTo: "/reset-password" }); if (r.error) return r.error; setSent(true); })}><Row label="Email" name="email" type="email" autoComplete="email" /><Err>{error}</Err><Go busy={busy}>Send reset link</Go></form>;
}

export function ResetForm({ token }: { token: string }) {
  const router = useRouter(), { busy, error, submit } = useSubmit();
  return <form className="space-y-4" onSubmit={submit(async (d) => { const r = await authClient.resetPassword({ newPassword: d.password!, token }); if (r.error) return r.error; router.replace("/login?reset=1"); })}><Row label="New password" name="password" type="password" autoComplete="new-password" minLength={10} maxLength={128} hint="At least 10 characters" /><Err>{error}</Err><Go busy={busy}>Save new password</Go></form>;
}

export function PasswordForm() {
  const { busy, error, submit } = useSubmit();
  const [done, setDone] = useState(false);
  return <form className="space-y-4" onSubmit={(e) => { const f = e.currentTarget; setDone(false); void submit(async (d) => { const r = await authClient.changePassword({ currentPassword: d.current!, newPassword: d.password!, revokeOtherSessions: true }); if (r.error) return r.error; f.reset(); setDone(true); })(e); }}><Row label="Current password" name="current" type="password" autoComplete="current-password" /><Row label="New password" name="password" type="password" autoComplete="new-password" minLength={10} maxLength={128} hint="At least 10 characters. Your other devices will be signed out." /><Err>{error}</Err>{done && <p role="status" className="text-sm text-accent-foreground">Password changed.</p>}<Go busy={busy}>Change password</Go></form>;
}
export function NameForm({ name }: { name: string }) {
  const router = useRouter(), { busy, error, submit } = useSubmit();
  const [done, setDone] = useState(false);
  return <form className="space-y-4" onSubmit={submit(async (d) => { setDone(false); const r = await authClient.updateUser({ name: d.name!.trim() }); if (r.error) return r.error; setDone(true); router.refresh(); })}><Row label="Your name" name="name" autoComplete="name" defaultValue={name} maxLength={100} /><Err>{error}</Err>{done && <p role="status" className="text-sm text-accent-foreground">Name saved.</p>}<Go busy={busy}>Save name</Go></form>;
}
