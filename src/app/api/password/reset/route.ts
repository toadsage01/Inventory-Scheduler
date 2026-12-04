import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { hashPassword, passwordProblem } from "@/lib/password";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { consumeAccountToken, peekAccountToken } from "@/lib/reset-tokens";
import { logActivity } from "@/lib/activity";

/** Check a link before showing the form: who is it for, is it still good? */
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const row = await peekAccountToken(token);
  if (!row) return NextResponse.json({ valid: false });
  return NextResponse.json({ valid: true, name: row.user.name, email: row.user.email });
}

/** Set a new password with a one-time link. Ends every existing session. */
export async function POST(request: Request) {
  const limiter = rateLimit(`reset:${clientIp(request)}`, 10, 15 * 60_000);
  if (!limiter.ok) return NextResponse.json({ error: "Too many tries. Wait a few minutes." }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { token?: string; password?: string } | null;
  const password = body?.password?.toString() ?? "";
  const problem = passwordProblem(password);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  const userId = await consumeAccountToken(body?.token?.toString() ?? "");
  if (!userId) {
    return NextResponse.json({ error: "This link has expired or was already used. Ask for a new one." }, { status: 400 });
  }
  const user = await db.user.update({ where: { id: userId }, data: { passwordHash: hashPassword(password) } });
  await logActivity({ id: user.id, name: user.name }, "user.password_reset", "user", user.id, `${user.name} set a new password with an emailed link`);
  return NextResponse.json({ ok: true, email: user.email });
}
