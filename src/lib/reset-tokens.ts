import { createHash, randomBytes } from "crypto";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";

const sha = (raw: string) => createHash("sha256").update(raw).digest("hex");

/** A single-use link token. Only its hash is stored; older open links for the person stop working. */
export async function createAccountToken(userId: string, hours: number): Promise<string> {
  const raw = randomBytes(32).toString("base64url");
  await db.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
  await db.passwordResetToken.create({
    data: { userId, tokenHash: sha(raw), expiresAt: new Date(Date.now() + hours * 3600_000) },
  });
  return raw;
}

/** Look a token up without using it (for the reset page to greet by name). */
export async function peekAccountToken(raw: string) {
  if (!raw || raw.length > 200) return null;
  const row = await db.passwordResetToken.findUnique({
    where: { tokenHash: sha(raw) },
    include: { user: { select: { id: true, name: true, email: true } } },
  });
  if (!row || row.usedAt || row.expiresAt.getTime() < Date.now()) return null;
  return row;
}

/** Use a token once. Returns the user id, or null if invalid/expired/used. */
export async function consumeAccountToken(raw: string): Promise<string | null> {
  const row = await peekAccountToken(raw);
  if (!row) return null;
  // conditional update: a link raced twice only works once
  const used = await db.passwordResetToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
  return used.count === 1 ? row.userId : null;
}

/** The public address links should point at. */
export async function publicBaseUrl(request?: Request): Promise<string> {
  const fromEnv = process.env.NEXTAUTH_URL?.replace(/\/$/, "");
  if (fromEnv) return fromEnv;
  const settings = await getSettings();
  if (settings.appUrl) return settings.appUrl.replace(/\/$/, "");
  return request ? new URL(request.url).origin : "";
}
