import "server-only";
import path from "node:path";
import PDFDocument from "pdfkit";
import { fmtDate, money, qty, titleCase } from "@/lib/format";
import type { Ctx } from "../context";
import { log } from "../log";
import { readFileObject } from "../storage";
import type { getInvoice } from "./sales";

type Doc = PDFKit.PDFDocument;
type FullInvoice = Awaited<ReturnType<typeof getInvoice>>;
const REG = path.join(process.cwd(), "assets/fonts/Inter_400Regular.ttf");
const BOLD = path.join(process.cwd(), "assets/fonts/Inter_700Bold.ttf");
const INK = "#14211c", MUTED = "#5c6b64", LINE = "#d9e0dc", BRAND = "#0b6e4f";
const L = 48, R = 547, W = R - L, BOTTOM = 780;

async function render(draw: (d: Doc) => void): Promise<Buffer> {
  const d = new PDFDocument({ size: "A4", margin: L, font: REG, bufferPages: true });
  const chunks: Buffer[] = [];
  d.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<void>((res, rej) => d.on("end", res).on("error", rej));
  d.registerFont("r", REG).registerFont("b", BOLD).font("r").fontSize(9.5).fillColor(INK);
  draw(d);
  const { count } = d.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    d.switchToPage(i);
    d.page.margins.bottom = 0;
    d.font("r").fontSize(8).fillColor(MUTED).text(`Page ${i + 1} of ${count}`, L, 806, { width: W, align: "right", lineBreak: false });
  }
  d.end();
  await done;
  return Buffer.concat(chunks);
}

async function logo(ctx: Ctx) {
  if (!ctx.business.logoFileId) return null;
  try { return (await readFileObject(ctx, ctx.business.logoFileId)).body; } catch (e) { log("warn", "logo unavailable", { error: String(e) }); return null; }
}

function letterhead(d: Doc, ctx: Ctx, img: Buffer | null) {
  let y = 48;
  if (img) try { d.image(img, L, y, { fit: [120, 48] }); y += 56; } catch { /* unreadable image: continue without it */ }
  d.font("b").fontSize(15).fillColor(INK).text(ctx.business.name, L, y, { width: 270 });
  d.font("r").fontSize(9).fillColor(MUTED);
  for (const s of [ctx.business.address, ctx.business.phone, ctx.business.email, ctx.business.taxId && `Tax ID: ${ctx.business.taxId}`]) if (s) d.text(s, L, d.y + 1, { width: 270 });
  return d.y;
}

export interface Col { label: string; width: number; right?: boolean }
/** Table with a repeated header and safe page breaks. */
function table(d: Doc, y: number, cols: Col[], rows: { cells: string[]; bold?: boolean }[]) {
  const total = cols.reduce((a, c) => a + c.width, 0);
  const ws = cols.map((c) => (c.width / total) * W);
  const row = (cells: string[], bold: boolean, color: string, size = 9) => {
    d.font(bold ? "b" : "r").fontSize(size).fillColor(color);
    const h = Math.max(...cells.map((c, i) => d.heightOfString(c || " ", { width: ws[i]! - 10 }))) + 10;
    if (y + h > BOTTOM) { d.addPage(); y = 48; header(); d.font(bold ? "b" : "r").fontSize(size).fillColor(color); }
    let x = L;
    cells.forEach((c, i) => { d.text(c, x + 5, y + 5, { width: ws[i]! - 10, align: cols[i]!.right ? "right" : "left" }); x += ws[i]!; });
    y += h;
    d.moveTo(L, y).lineTo(R, y).lineWidth(0.5).strokeColor(LINE).stroke();
  };
  const header = () => row(cols.map((c) => c.label), true, MUTED, 8);
  header();
  for (const r of rows) row(r.cells, !!r.bold, INK);
  return y;
}

export async function invoicePdf(ctx: Ctx, inv: FullInvoice) {
  const img = await logo(ctx);
  const title = inv.type === "QUOTATION" ? "QUOTATION" : inv.type === "SALE" ? "SALES RECEIPT" : "INVOICE";
  const m = (n: { toString(): string }) => money(n, inv.currency);
  return render((d) => {
    const left = letterhead(d, ctx, img);
    d.font("b").fontSize(20).fillColor(BRAND).text(title, 300, 48, { width: R - 300, align: "right" });
    d.font("r").fontSize(9.5).fillColor(INK);
    const meta: [string, string][] = [["Number", inv.number], ["Date", fmtDate(inv.issueDate)], ...(inv.dueDate ? [[inv.type === "QUOTATION" ? "Valid until" : "Due", fmtDate(inv.dueDate)] as [string, string]] : [])];
    let my = 78;
    for (const [k, v] of meta) { d.fillColor(MUTED).text(k, 330, my, { width: 100, align: "right" }); d.fillColor(INK).text(v, 435, my, { width: R - 435, align: "right" }); my += 15; }
    let y = Math.max(left, my) + 20;
    if (inv.status === "VOID" || inv.status === "DRAFT") { d.font("b").fontSize(12).fillColor("#b3261e").text(inv.status, L, y); y += 22; }
    d.font("b").fontSize(8).fillColor(MUTED).text(inv.type === "QUOTATION" ? "PREPARED FOR" : "BILL TO", L, y);
    d.font("b").fontSize(11).fillColor(INK).text(inv.customer?.name ?? "Walk-in customer", L, d.y + 3);
    d.font("r").fontSize(9).fillColor(MUTED);
    for (const s of [inv.customer?.address, inv.customer?.phone, inv.customer?.email]) if (s) d.text(s, L, d.y + 1);
    y = table(d, d.y + 16, [{ label: "Item", width: 48 }, { label: "Qty", width: 12, right: true }, { label: "Price", width: 20, right: true }, { label: "Amount", width: 20, right: true }], inv.items.map((i) => ({ cells: [i.description, qty(i.quantity), m(i.unitPrice), m(i.lineTotal)] })));
    const totals: [string, string, boolean?][] = [["Subtotal", m(inv.subtotal)]];
    if (!inv.discount.isZero()) totals.push(["Discount", `-${m(inv.discount)}`]);
    if (!inv.taxRate.isZero()) totals.push([`${ctx.business.taxName} (${inv.taxRate.toString()}%)`, m(inv.taxAmount)]);
    totals.push(["Total", m(inv.total), true]);
    if (inv.type !== "QUOTATION") totals.push(["Paid", m(inv.amountPaid)], ["Balance due", m(inv.total.minus(inv.amountPaid)), true]);
    if (y + totals.length * 18 + 10 > BOTTOM) { d.addPage(); y = 48; }
    y += 10;
    for (const [k, v, b] of totals) { d.font(b ? "b" : "r").fontSize(b ? 11 : 9.5).fillColor(b ? INK : MUTED).text(k, 290, y, { width: 110, align: "right" }); d.fillColor(INK).text(v, 405, y, { width: R - 410, align: "right" }); y += 18; }
    if (inv.payments.length) {
      if (y + 60 > BOTTOM) { d.addPage(); y = 48; }
      d.font("b").fontSize(10).fillColor(INK).text("Payments received", L, y + 14);
      y = table(d, d.y + 6, [{ label: "Receipt", width: 20 }, { label: "Date", width: 20 }, { label: "Method", width: 35 }, { label: "Amount", width: 25, right: true }], inv.payments.map((p) => ({ cells: [p.receiptNumber, fmtDate(p.date), titleCase(p.method) + (p.reference ? ` (${p.reference})` : ""), m(p.amount)] })));
    }
    const notes = inv.notes ?? ctx.business.invoiceNotes;
    if (notes) {
      d.font("r").fontSize(9);
      if (y + 40 + d.heightOfString(notes, { width: W }) > BOTTOM) { d.addPage(); y = 48; }
      d.font("b").fillColor(MUTED).text("Notes", L, y + 20); d.font("r").fillColor(INK).text(notes, L, d.y + 3, { width: W });
    }
  });
}

export async function receiptPdf(ctx: Ctx, inv: FullInvoice, paymentId: string) {
  const p = inv.payments.find((x) => x.id === paymentId)!;
  const img = await logo(ctx);
  const m = (n: { toString(): string }) => money(n, inv.currency);
  // Balance as it stood right after this payment, so reprints never change.
  const upTo = inv.payments.filter((x) => x.date < p.date || (x.date.getTime() === p.date.getTime() && x.createdAt <= p.createdAt)).reduce((a, x) => a.plus(x.amount), inv.total.minus(inv.total));
  return render((d) => {
    const left = letterhead(d, ctx, img);
    d.font("b").fontSize(20).fillColor(BRAND).text("RECEIPT", 300, 48, { width: R - 300, align: "right" });
    d.font("r").fontSize(9.5).fillColor(MUTED).text(p.receiptNumber, 300, 78, { width: R - 300, align: "right" });
    d.font("b").fontSize(26).fillColor(INK).text(m(p.amount), L, Math.max(left, 95) + 30);
    table(d, d.y + 14, [{ label: "Details", width: 40 }, { label: "", width: 60 }], [["Received from", inv.customer?.name ?? "Walk-in customer"], ["Date", fmtDate(p.date)], ["Method", titleCase(p.method)], ["Reference", p.reference ?? "—"], ["For", `${inv.number} (total ${m(inv.total)})`], ["Balance remaining", m(inv.total.minus(upTo))]].map((cells) => ({ cells })));
  });
}

export async function reportPdf(ctx: Ctx, title: string, subtitle: string, sections: { heading: string; note?: string; cols: Col[]; rows: { cells: string[]; bold?: boolean }[] }[]) {
  const img = await logo(ctx);
  return render((d) => {
    let y = letterhead(d, ctx, img) + 18;
    d.font("b").fontSize(16).fillColor(BRAND).text(title, L, y);
    d.font("r").fontSize(9.5).fillColor(MUTED).text(subtitle, L, d.y + 2);
    if (ctx.business.isDemo) d.fillColor("#b3261e").text("Demo workspace: sample data", L, d.y + 2);
    y = d.y + 16;
    for (const s of sections) {
      if (y + 70 > BOTTOM) { d.addPage(); y = 48; }
      d.font("b").fontSize(11).fillColor(INK).text(s.heading, L, y);
      if (s.note) d.font("r").fontSize(8.5).fillColor(MUTED).text(s.note, L, d.y + 3, { width: W });
      y = table(d, d.y + 6, s.cols, s.rows.length ? s.rows : [{ cells: s.cols.map((_, i) => (i ? "" : "Nothing in this period")) }]) + 20;
    }
  });
}

/** Letters and other saved documents. Markdown headings and bold markers are simplified. */
export async function documentPdf(ctx: Ctx, doc: { title: string; content: string; type: string }) {
  const img = await logo(ctx);
  return render((d) => {
    const y = letterhead(d, ctx, img) + 26;
    d.font("r").fontSize(9.5).fillColor(MUTED).text(fmtDate(ctx.today), L, y);
    d.font("b").fontSize(14).fillColor(INK).text(doc.title, L, d.y + 14, { width: W });
    d.moveDown(0.8);
    for (const line of doc.content.split("\n")) {
      const h = /^#{1,6}\s+(.*)/.exec(line);
      const t = (h ? h[1]! : line).replace(/\*\*(.+?)\*\*/g, "$1").replace(/^\s*[-*]\s+/, "•  ");
      if (!t.trim()) d.moveDown(0.5);
      else d.font(h ? "b" : "r").fontSize(h ? 12 : 10.5).fillColor(INK).text(t, L, d.y, { width: W, lineGap: 3 });
    }
  });
}
