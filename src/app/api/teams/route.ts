import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePermission, requireSession } from "@/lib/guard";
import { logActivity } from "@/lib/activity";
import { teamOrder } from "@/lib/teams";

export async function GET() {
  const { denied } = await requireSession();
  if (denied) return denied;
  const teams = await db.team.findMany({
    where: { deletedAt: null },
    orderBy: { name: "asc" },
    include: { _count: { select: { users: true } } },
  });
  teams.sort((a, b) => teamOrder(a.name) - teamOrder(b.name) || a.name.localeCompare(b.name));
  return NextResponse.json(
    teams.map((team) => ({
      id: team.id,
      name: team.name,
      memberCount: team._count.users,
    })),
  );
}

export async function POST(request: Request) {
  const { session, denied } = await requirePermission("canManagePeople");
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  const name = body?.name?.toString().trim();
  if (!name) {
    return NextResponse.json({ error: "Team name is required." }, { status: 400 });
  }
  const existing = await db.team.findFirst({ where: { name, deletedAt: null } });
  if (existing) {
    return NextResponse.json({ error: "A team with that name already exists." }, { status: 409 });
  }
  // a team of that name in the trash comes back instead of clashing
  const trashed = await db.team.findFirst({ where: { name, deletedAt: { not: null } } });
  const team = trashed
    ? await db.team.update({ where: { id: trashed.id }, data: { deletedAt: null, deletedByName: null } })
    : await db.team.create({ data: { name: name.slice(0, 60) } });
  await logActivity(session!.user, "team.create", "team", team.id, `${session!.user.name ?? "Someone"} added the team ${team.name}`);
  return NextResponse.json({ id: team.id, name: team.name }, { status: 201 });
}
