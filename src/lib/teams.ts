import { db } from "@/lib/db";

/** The studio's teams, in the order every list shows them. */
export const STUDIO_TEAMS = ["Praper", "Pave", "Pratham", "Guest", "IT"] as const;
/** The three crews that get their own tab above the calendar. */
export const CREW_TEAMS = ["Praper", "Pave", "Pratham"] as const;
/** Built-in teams: Guest is where self sign-ups land, IT holds the people who run the app. */
export const GROUP_TEAMS = ["Guest", "IT"] as const;

/** Make sure a built-in team exists (restoring it if it was soft-deleted). */
export async function ensureGroupTeam(name: (typeof GROUP_TEAMS)[number]) {
  try {
    const existing = await db.team.findUnique({ where: { name } });
    if (existing) {
      if (existing.deletedAt) return db.team.update({ where: { id: existing.id }, data: { deletedAt: null, deletedByName: null } });
      return existing;
    }
    return await db.team.create({ data: { name } });
  } catch {
    return db.team.findUnique({ where: { name } }).catch(() => null);
  }
}

/** Sort teams: Praper, Pave, Pratham, Guest, IT, then anything else A-Z. */
export function teamOrder(name: string): number {
  const i = (STUDIO_TEAMS as readonly string[]).indexOf(name);
  return i === -1 ? 100 : i;
}
