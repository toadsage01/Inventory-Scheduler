import { NextResponse } from "next/server";
import { ensureGroupTeam } from "@/lib/teams";
import { db } from "@/lib/db";
import { hashPassword, passwordProblem } from "@/lib/password";
import { emailAllowedByDomain, getSettings } from "@/lib/settings";
import { clientIp, rateLimit } from "@/lib/ratelimit";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function GET() {
  // The setup screen is about the first ADMIN, not the first user: the boot
  // seed creates crew members before anyone signs in, so counting all users
  // here would hide the screen on a fresh install.
  const admins = await db.user.count({ where: { role: "ADMIN" } });
  // The sign-in screen tells newcomers whether they can sign up with Google.
  const settings = await getSettings();
  const signupDomains = settings.googleSignup ? settings.allowedEmailDomains : [];
  return NextResponse.json({ needsInit: admins === 0, signupDomains });
}

export async function POST(request: Request) {
  const limiter = rateLimit(`bootstrap:${clientIp(request)}`, 10, 10 * 60_000);
  if (!limiter.ok) {
    return NextResponse.json(
      { error: `Too many attempts. Try again in ${Math.ceil(limiter.retryAfterSec / 60)} minutes.` },
      { status: 429 },
    );
  }
  const admins = await db.user.count({ where: { role: "ADMIN" } });
  if (admins > 0) {
    return NextResponse.json(
      { error: "Setup is already finished. Ask an admin for an account." },
      { status: 403 },
    );
  }
  const body = await request.json().catch(() => null);
  const name = body?.name?.toString().trim();
  const email = body?.email?.toString().trim().toLowerCase();
  const password = body?.password?.toString();
  if (!name || !email || !EMAIL_RE.test(email) || !password || password.length < 8) {
    return NextResponse.json(
      { error: "Name, a valid email, and a password of at least 8 characters are required." },
      { status: 400 },
    );
  }
  const settings = await getSettings();
  if (!emailAllowedByDomain(email, settings)) {
    return NextResponse.json(
      { error: `Only addresses on ${settings.allowedEmailDomains.join(", ")} can be used here.` },
      { status: 400 },
    );
  }
  const pwProblem = passwordProblem(password);
  if (pwProblem) return NextResponse.json({ error: pwProblem }, { status: 400 });
  const passwordHash = hashPassword(password);
  // Count + create in one serializable transaction: when several first-run
  // requests race, exactly one becomes the admin and the rest get 403.
  try {
    const admin = await db.$transaction(
      async (tx) => {
        if ((await tx.user.count({ where: { role: "ADMIN" } })) > 0) return null;
        return tx.user.create({ data: { name, email, passwordHash, role: "ADMIN" } });
      },
      { isolationLevel: "Serializable" },
    );
    if (admin) {
      // the first admin runs the app: IT team
      const group = await ensureGroupTeam("IT");
      if (group) await db.user.update({ where: { id: admin.id }, data: { teamId: group.id } }).catch(() => undefined);
      return NextResponse.json({ id: admin.id }, { status: 201 });
    }
  } catch {
    // serialization failure = someone else won the race
  }
  return NextResponse.json({ error: "Setup is already finished. Ask an admin for an account." }, { status: 403 });
}
