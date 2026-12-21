import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { audit, requirePermission, type Ctx } from "./context";
import { isProd } from "./env";
import { AppError, notFound } from "./errors";

const LOCAL = path.join(process.cwd(), ".storage");
export const MAX_UPLOAD = 5 * 1024 * 1024;
let s3: S3Client | undefined;

function client() {
  if (!process.env.S3_BUCKET) {
    if (isProd && process.env.ALLOW_LOCAL_STORAGE !== "true") throw new AppError("File storage is not configured on this server.", 503);
    return null;
  }
  return (s3 ??= new S3Client({
    region: process.env.S3_REGION || "auto",
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: !!process.env.S3_ENDPOINT,
    credentials: process.env.S3_ACCESS_KEY_ID ? { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY! } : undefined,
  }));
}

/** Identifies a file by its contents. The browser-supplied type and extension are never trusted. */
export function sniffType(b: Buffer): { mime: string; ext: string } | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  return null;
}

/** Stores a private file; it is only ever served through /b/[slug]/files/[id]. */
export async function saveUpload(ctx: Ctx, file: File, allow: "image" | "any" = "any") {
  if (file.size > MAX_UPLOAD) throw new AppError("Files must be smaller than 5 MB.");
  const buf = Buffer.from(await file.arrayBuffer());
  const type = sniffType(buf);
  if (!type || (allow === "image" && !type.mime.startsWith("image/"))) {
    throw new AppError(allow === "image" ? "Please upload a PNG or JPEG image." : "Please upload a PNG, JPEG or PDF file.");
  }
  const key = `${ctx.businessId}/${randomUUID()}.${type.ext}`;
  const c = client();
  if (c) await c.send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key, Body: buf, ContentType: type.mime }));
  else {
    await mkdir(path.join(LOCAL, ctx.businessId), { recursive: true });
    await writeFile(path.join(LOCAL, key), buf);
  }
  const name = file.name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 120) || `file.${type.ext}`;
  const row = await ctx.db.fileObject.create({ data: { businessId: ctx.businessId, key, name, mimeType: type.mime, size: buf.length, uploadedById: ctx.userId! } });
  await audit(ctx, "file.upload", "FileObject", row.id, { name, size: buf.length });
  return row;
}

export async function readFileObject(ctx: Ctx, id: string) {
  const row = await ctx.db.fileObject.findUnique({ where: { id } });
  if (!row) throw notFound("File");
  // Everyone in the workspace may see the logo; other files are financial receipts.
  if (row.id !== ctx.business.logoFileId) requirePermission(ctx, "finance.view");
  const c = client();
  const body = c
    ? Buffer.from(await (await c.send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: row.key }))).Body!.transformToByteArray())
    : await readFile(path.join(LOCAL, row.key));
  return { row, body };
}
