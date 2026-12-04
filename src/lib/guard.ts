import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import type { Session } from "next-auth";
import { db } from "@/lib/db";
import { authOptions } from "@/lib/auth";

export type PermissionFlag = "canManageAssets" | "canManageBookings" | "canManagePeople" | "canManageSettings";

interface Guarded {
  session: Session | null;
  denied: NextResponse | null;
}

/**
 * Sessions are backed by a fresh database read, so a role or permission
 * an admin revokes takes effect on the very next request — not after
 * the token expires.
 */
export async function requireSession(): Promise<Guarded> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return { session: null, denied: NextResponse.json({ error: "Sign in required." }, { status: 401 }) };
  }
  const user = await db.user.findUnique({ where: { id: session.user.id }, select: { id: true } });
  if (!user) {
    return { session: null, denied: NextResponse.json({ error: "Sign in required." }, { status: 401 }) };
  }
  return { session, denied: null };
}

/** Booking and reporting: everyone signed in except guests (who can only look). */
export async function requireBooker(): Promise<Guarded> {
  const guarded = await requireSession();
  if (guarded.denied) return guarded;
  if (guarded.session!.user.role === "GUEST") {
    return {
      session: null,
      denied: NextResponse.json({ error: "Guests can view the calendar but can't book. Ask an admin to make you a member." }, { status: 403 }),
    };
  }
  return guarded;
}

export async function requireAdmin(): Promise<Guarded> {
  const guarded = await requireSession();
  if (guarded.denied) return guarded;
  if (guarded.session!.user.role !== "ADMIN") {
    return { session: null, denied: NextResponse.json({ error: "Admin access required." }, { status: 403 }) };
  }
  return guarded;
}

/**
 * Who can do what:
 *   ADMIN  everything, including core settings (email account, security,
 *          Google Calendar, activity log).
 *   LEAD   everything an admin does except core settings, and never on an
 *          admin's account.
 *   MEMBER books, and edits bookings they made or are on; any extra power
 *          an admin hands out with the per-person flags.
 *   GUEST  looks only: calendar, gear and pulse. No booking, no powers.
 */
export function hasPower(
  user: { role?: string | null } & Partial<Record<PermissionFlag, boolean | null | undefined>>,
  flag: PermissionFlag,
): boolean {
  if (user.role === "ADMIN" || user.role === "LEAD") return true;
  if (user.role === "GUEST") return false;
  return Boolean(user[flag]);
}

export function isLeadOrAdmin(user: { role?: string | null }): boolean {
  return user.role === "ADMIN" || user.role === "LEAD";
}

/** Bookings: owner, anyone on the crew, or someone with booking power. */
export function canEditBooking(
  user: { id?: string; role?: string | null; canManageBookings?: boolean | null },
  booking: { ownerId: string; participantIds: string[] },
): boolean {
  if (!user.id || user.role === "GUEST") return false;
  if (hasPower(user, "canManageBookings")) return true;
  return booking.ownerId === user.id || booking.participantIds.includes(user.id);
}

export async function requirePermission(flag: PermissionFlag): Promise<Guarded> {
  const guarded = await requireSession();
  if (guarded.denied) return guarded;
  if (!hasPower(guarded.session!.user, flag)) {
    return {
      session: null,
      denied: NextResponse.json({ error: "You don't have permission for that. Ask an admin." }, { status: 403 }),
    };
  }
  return guarded;
}

export async function requireLeadOrAdmin(): Promise<Guarded> {
  const guarded = await requireSession();
  if (guarded.denied) return guarded;
  if (!isLeadOrAdmin(guarded.session!.user)) {
    return { session: null, denied: NextResponse.json({ error: "Leads and admins only." }, { status: 403 }) };
  }
  return guarded;
}
