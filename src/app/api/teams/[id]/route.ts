import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/guard";
import { logActivity } from "@/lib/activity";
import { GROUP_TEAMS } from "@/lib/teams";

/** Guest and IT are built-in teams: sign-ups land in Guest, the people running the app in IT. */
function isGroupTeam(name: string | null | undefined): boolean {
  return (GROUP_TEAMS as readonly string[]).includes(name ?? "");
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, denied } = await requirePermission("canManagePeople");
  if (denied) return denied;
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const name = body?.name?.toString().trim();
  if (!name) {
    return NextResponse.json({ error: "Team name is required." }, { status: 400 });
  }
  const clash = await db.team.findFirst({ where: { name, id: { not: id } } });
  if (clash) {
    return NextResponse.json({ error: "A team with that name already exists." }, { status: 409 });
  }
  if (isGroupTeam(name)) {
    return NextResponse.json({ error: `${name} is a built-in group name.` }, { status: 409 });
  }
  try {
    const before = await db.team.findUnique({ where: { id }, select: { name: true } });
    if (isGroupTeam(before?.name)) {
      return NextResponse.json({ error: `${before?.name} is a built-in group and keeps its name.` }, { status: 409 });
    }
    const team = await db.team.update({ where: { id }, data: { name } });
    await logActivity(session!.user, "team.update", "team", id, `${session!.user.name ?? "Someone"} renamed the team ${before?.name ?? ""} to ${team.name}`);
    return NextResponse.json({ id: team.id, name: team.name });
  } catch {
    return NextResponse.json({ error: "Team not found." }, { status: 404 });
  }
}

/** Retire a team: soft delete, restorable from Trash. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, denied } = await requirePermission("canManagePeople");
  if (denied) return denied;
  const { id } = await params;
  const current = await db.team.findUnique({ where: { id }, select: { name: true } });
  if (isGroupTeam(current?.name)) {
    return NextResponse.json({ error: `${current?.name} is a built-in group and can't be removed.` }, { status: 409 });
  }
  try {
    const gone = await db.team.update({
      where: { id },
      data: { deletedAt: new Date(), deletedByName: session!.user.name ?? "someone" },
    });
    await logActivity(session!.user, "team.delete", "team", id, `${session!.user.name ?? "Someone"} moved the team ${gone.name} to the trash`);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Team not found." }, { status: 404 });
  }
}
