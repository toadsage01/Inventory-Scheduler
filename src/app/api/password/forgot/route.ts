import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { createAccountToken, publicBaseUrl } from "@/lib/reset-tokens";
import { sendAccountLinkEmail } from "@/lib/notify";
import { logActivity } from "@/lib/activity";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAME_ANSWER = { ok: true, message: "If that email has an account, a reset link is on its way. Check your inbox (and spam)." };

/**
 * "Forgot password": always answers the same way, so it can't be used to
 * find out who has an account. Rate-limited per IP and per address.
 */
export async function POST(request: Request) {
  const byIp = rateLimit(`forgot:${clientIp(request)}`, 5, 15 * 60_000);
  if (!byIp.ok) return NextResponse.json({ error: "Too many requests. Try again in a few minutes." }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { email?: string } | null;
  const email = body?.email?.toString().trim().toLowerCase() ?? "";
  if (!EMAIL_RE.test(email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  const byEmail = rateLimit(`forgot-email:${email}`, 3, 60 * 60_000);
  if (!byEmail.ok) return NextResponse.json(SAME_ANSWER);

  const user = await db.user.findUnique({ where: { email }, select: { id: true, email: true, name: true } });
  if (user) {
    const token = await createAccountToken(user.id, 1);
    const link = `${await publicBaseUrl(request)}/reset?token=${token}`;
    const sent = await sendAccountLinkEmail("RESET", user, link);
    await logActivity({ id: user.id, name: user.name }, "user.reset_request", "user", user.id, `${user.name} asked for a password reset link${sent.ok ? "" : " (email failed)"}`);
  }
  return NextResponse.json(SAME_ANSWER);
}
