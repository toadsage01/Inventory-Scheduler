import { NextResponse } from "next/server";
import { ensureGroupTeam } from "@/lib/teams";
import { randomBytes } from "crypto";
import { logActivity } from "@/lib/activity";
import { createAccountToken, publicBaseUrl } from "@/lib/reset-tokens";
import { sendAccountLinkEmail } from "@/lib/notify";
import { db } from "@/lib/db";
import { hashPassword, passwordProblem } from "@/lib/password";
import { requirePermission } from "@/lib/guard";
import { emailAllowedByDomain, getSettings, resolveSmtp } from "@/lib/settings";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES = ["ADMIN", "LEAD", "MEMBER", "GUEST"] as const;

export async function GET() {
  const { denied } = await requirePermission("canManagePeople");
  if (denied) return denied;
  const users = await db.user.findMany({
    orderBy: { name: "asc" },
    include: { team: true },
  });
  return NextResponse.json(
    users.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      teamId: user.teamId,
      teamName: user.team?.name ?? null,
      pfp: user.pfp ?? null,
      canManageAssets: user.canManageAssets,
      canManageBookings: user.canManageBookings,
      canManagePeople: user.canManagePeople,
      canManageSettings: user.canManageSettings,
      notifyOnAdded: user.notifyOnAdded,
      notifyReminder: user.notifyReminder,
      createdAt: user.createdAt,
    })),
  );
}

export async function POST(request: Request) {
  const { session, denied } = await requirePermission("canManagePeople");
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  const name = body?.name?.toString().trim();
  const email = body?.email?.toString().trim().toLowerCase();
  const sendInvite = body?.sendInvite === true;
  const password = sendInvite && !body?.password ? randomBytes(24).toString("base64url") : body?.password?.toString();
  const role = ROLES.includes(body?.role) ? (body.role as (typeof ROLES)[number]) : "MEMBER";
  let teamId: string | null = body?.teamId?.toString() || null;

  if (!name || !email || !EMAIL_RE.test(email) || !password || password.length < 8) {
    return NextResponse.json(
      { error: "Name, a valid email, and a password of at least 8 characters are required." },
      { status: 400 },
    );
  }
  const pwProblem = passwordProblem(password);
  if (pwProblem) return NextResponse.json({ error: pwProblem }, { status: 400 });
  const actorIsAdmin = session!.user.role === "ADMIN";
  if (!actorIsAdmin && (role === "ADMIN" || body?.canManageSettings)) {
    return NextResponse.json({ error: "Only an admin can create admins or hand out settings access." }, { status: 403 });
  }
  const settings = await getSettings();
  if (!emailAllowedByDomain(email, settings)) {
    return NextResponse.json(
      { error: `Only addresses on ${settings.allowedEmailDomains.join(", ")} can be used here.` },
      { status: 400 },
    );
  }
  const emailTaken = await db.user.findUnique({ where: { email } });
  if (emailTaken) {
    return NextResponse.json({ error: "That email already has an account." }, { status: 409 });
  }
  if (teamId) {
    const team = await db.team.findUnique({ where: { id: teamId } });
    if (!team) return NextResponse.json({ error: "Team not found." }, { status: 404 });
  }
  if (sendInvite) {
    const smtp = resolveSmtp(settings);
    if (!smtp || !smtp.host) {
      return NextResponse.json({ error: "Email isn't set up yet, so an invite can't be sent. Set a starting password instead." }, { status: 400 });
    }
  }
  // Nobody is left without a team: admins go to IT, everyone else to Guest.
  if (!teamId) teamId = (await ensureGroupTeam(role === "ADMIN" ? "IT" : "Guest"))?.id ?? null;
  const user = await db.user.create({
    data: {
      name,
      email,
      passwordHash: hashPassword(password),
      role,
      teamId,
      canManageAssets: Boolean(body?.canManageAssets),
      canManageBookings: Boolean(body?.canManageBookings),
      canManagePeople: role === "ADMIN" ? true : Boolean(body?.canManagePeople),
      canManageSettings: Boolean(body?.canManageSettings),
    },
  });
  await logActivity(session!.user, "user.create", "user", user.id, `${session!.user.name ?? "Someone"} added ${name} (${email}) as ${role.toLowerCase()}`);
  let inviteSent = false;
  if (sendInvite) {
    const token = await createAccountToken(user.id, 72);
    const link = `${await publicBaseUrl(request)}/reset?token=${token}&invite=1`;
    inviteSent = (await sendAccountLinkEmail("INVITE", user, link, session!.user.name ?? undefined)).ok;
  }
  return NextResponse.json({ id: user.id, inviteSent }, { status: 201 });
}
