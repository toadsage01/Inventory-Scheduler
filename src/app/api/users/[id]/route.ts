import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { hashPassword, passwordProblem } from "@/lib/password";
import { requirePermission } from "@/lib/guard";
import { diff, logActivity } from "@/lib/activity";
import { createAccountToken, publicBaseUrl } from "@/lib/reset-tokens";
import { sendAccountLinkEmail } from "@/lib/notify";

const ROLES = ["ADMIN", "LEAD", "MEMBER", "GUEST"] as const;

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, denied } = await requirePermission("canManagePeople");
  if (denied) return denied;
  const { id } = await params;
  const body = await request.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
  }

  // The email is permanent — refuse before anything else so even people
  // with people-management powers get the explicit reason.
  if (body.email !== undefined) {
    return NextResponse.json(
      { error: "Email is permanent and cannot be changed." },
      { status: 400 },
    );
  }

  const nextRole = ROLES.includes(body.role) ? (body.role as (typeof ROLES)[number]) : undefined;

  // People managers who aren't admins can't touch admins or mint new ones.
  if (session!.user.role !== "ADMIN") {
    const target = await db.user.findUnique({ where: { id }, select: { role: true } });
    if (target?.role === "ADMIN") {
      return NextResponse.json({ error: "Only an admin can change an admin's account." }, { status: 403 });
    }
    if (nextRole === "ADMIN" || body.canManageSettings === true) {
      return NextResponse.json({ error: "Only an admin can grant admin or settings access." }, { status: 403 });
    }
  }
  if (session!.user.id === id && nextRole && nextRole !== "ADMIN") {
    return NextResponse.json({ error: "You cannot remove your own admin role." }, { status: 400 });
  }
  if (session!.user.id === id && body.canManagePeople === false) {
    return NextResponse.json({ error: "You cannot take away your own permissions." }, { status: 400 });
  }

  const before = await db.user.findUnique({ where: { id }, include: { team: true } });
  if (!before) return NextResponse.json({ error: "Person not found." }, { status: 404 });

  // "Email them a reset link" instead of typing a password for them.
  if (body.sendReset === true) {
    const token = await createAccountToken(id, 72);
    const link = `${await publicBaseUrl(request)}/reset?token=${token}`;
    const sent = await sendAccountLinkEmail("RESET", before, link, session!.user.name ?? undefined);
    if (!sent.ok) return NextResponse.json({ error: sent.error ?? "Could not send the email." }, { status: 400 });
    await logActivity(session!.user, "user.reset_link", "user", id, `${session!.user.name ?? "Someone"} emailed ${before.name} a password reset link`);
    return NextResponse.json({ ok: true, sent: true });
  }

  let passwordHash: string | undefined;
  if (body.password) {
    const password = body.password.toString();
    const pwProblem = passwordProblem(password);
    if (pwProblem) return NextResponse.json({ error: pwProblem }, { status: 400 });
    passwordHash = hashPassword(password);
  }

  let teamId: string | null | undefined;
  if (body.teamId !== undefined) {
    teamId = body.teamId?.toString() || null;
    if (teamId) {
      const team = await db.team.findUnique({ where: { id: teamId } });
      if (!team) return NextResponse.json({ error: "Team not found." }, { status: 404 });
    }
  }

  try {
    const user = await db.user.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name?.toString().trim() || undefined } : {}),
        ...(nextRole ? { role: nextRole } : {}),
        ...(teamId !== undefined ? { teamId } : {}),
        ...(passwordHash ? { passwordHash } : {}),
        ...(body.canManageAssets !== undefined ? { canManageAssets: Boolean(body.canManageAssets) } : {}),
        ...(body.canManageBookings !== undefined ? { canManageBookings: Boolean(body.canManageBookings) } : {}),
        ...(body.canManagePeople !== undefined ? { canManagePeople: Boolean(body.canManagePeople) } : {}),
        ...(body.canManageSettings !== undefined ? { canManageSettings: Boolean(body.canManageSettings) } : {}),
        ...(body.notifyOnAdded !== undefined ? { notifyOnAdded: Boolean(body.notifyOnAdded) } : {}),
        ...(body.notifyReminder !== undefined ? { notifyReminder: Boolean(body.notifyReminder) } : {}),
        ...(body.pfp !== undefined
          ? {
              pfp: body.pfp === null
                ? null
                : typeof body.pfp === "string" && body.pfp.length <= 400_000
                  ? body.pfp
                  : undefined,
            }
          : {}),
      },
    });
    const changed = diff(
      { name: before.name, role: before.role, teamId: before.teamId, canManageAssets: before.canManageAssets, canManageBookings: before.canManageBookings, canManagePeople: before.canManagePeople, canManageSettings: before.canManageSettings },
      { name: user.name, role: user.role, teamId: user.teamId, canManageAssets: user.canManageAssets, canManageBookings: user.canManageBookings, canManagePeople: user.canManagePeople, canManageSettings: user.canManageSettings },
    );
    const words = Object.keys(changed);
    if (passwordHash) words.push("password reset");
    if (body.pfp !== undefined) words.push("picture");
    if (words.length) {
      await logActivity(session!.user, "user.update", "user", id, `${session!.user.name ?? "Someone"} updated ${user.name}: ${words.join(", ")}`, changed);
    }
    return NextResponse.json({ id: user.id, name: user.name, role: user.role, teamId: user.teamId });
  } catch {
    return NextResponse.json({ error: "Person not found." }, { status: 404 });
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, denied } = await requirePermission("canManagePeople");
  if (denied) return denied;
  const { id } = await params;
  if (session!.user.id === id) {
    return NextResponse.json({ error: "You cannot remove your own account." }, { status: 400 });
  }
  if (session!.user.role !== "ADMIN") {
    const target = await db.user.findUnique({ where: { id }, select: { role: true } });
    if (target?.role === "ADMIN") {
      return NextResponse.json({ error: "Only an admin can remove an admin." }, { status: 403 });
    }
  }
  const owned = await db.booking.count({ where: { ownerId: id } });
  if (owned > 0) {
    return NextResponse.json(
      { error: "This person holds bookings. Cancel those first or hand them over." },
      { status: 409 },
    );
  }
  try {
    const gone = await db.user.delete({ where: { id } });
    await logActivity(session!.user, "user.delete", "user", id, `${session!.user.name ?? "Someone"} removed ${gone.name} (${gone.email})`);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Person not found." }, { status: 404 });
  }
}
