import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/guard";
import { teamOrder } from "@/lib/teams";

/**
 * The light roster: everyone's name, team and picture, for any signed-in
 * person. It powers the crew picker, the sidebar crew list and search for
 * people who can't manage accounts (no emails, roles or powers here).
 */
export async function GET() {
  const { denied } = await requireSession();
  if (denied) return denied;
  const users = await db.user.findMany({ orderBy: { name: "asc" }, include: { team: true } });
  return NextResponse.json(
    users
      .map((user) => ({
        id: user.id,
        name: user.name,
        email: "",
        role: user.role,
        pfp: user.pfp ?? null,
        teamId: user.teamId,
        teamName: user.team && !user.team.deletedAt ? user.team.name : null,
        canManageAssets: false,
        canManageBookings: false,
        canManagePeople: false,
        canManageSettings: false,
        notifyOnAdded: true,
        notifyReminder: true,
      }))
      .sort((a, b) => teamOrder(a.teamName ?? "") - teamOrder(b.teamName ?? "") || a.name.localeCompare(b.name)),
  );
}
