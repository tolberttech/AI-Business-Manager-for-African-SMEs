import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { emailConfigured, isProd } from "./env";
import { log } from "./log";

let transport: Transporter | undefined;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface Mail {
  to: string;
  subject: string;
  text: string;
  action?: { label: string; url: string };
  replyTo?: string;
  attachments?: { filename: string; content: Buffer }[];
}

/** Returns true only if the mail server accepted the message. */
export async function sendEmail(m: Mail): Promise<boolean> {
  if (!emailConfigured()) {
    if (!isProd) log("info", "email (SMTP_URL not set, printed instead of sent)", { to: m.to, subject: m.subject, text: m.text, url: m.action?.url });
    else log("warn", "email not sent: SMTP_URL is not configured", { subject: m.subject });
    return false;
  }
  transport ??= nodemailer.createTransport(process.env.SMTP_URL!);
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#14211c;line-height:1.6">
${m.text.split("\n").map((l) => `<p style="margin:0 0 12px">${esc(l)}</p>`).join("")}
${m.action ? `<p><a href="${esc(m.action.url)}" style="background:#0b6e4f;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">${esc(m.action.label)}</a></p>` : ""}</div>`;
  try {
    await transport.sendMail({
      from: process.env.EMAIL_FROM,
      to: m.to,
      replyTo: m.replyTo,
      subject: m.subject.replace(/[\r\n]+/g, " "),
      text: m.action ? `${m.text}\n\n${m.action.label}: ${m.action.url}` : m.text,
      html,
      attachments: m.attachments,
    });
    return true;
  } catch (err) {
    log("error", "email failed", { error: String(err), subject: m.subject });
    return false;
  }
}
