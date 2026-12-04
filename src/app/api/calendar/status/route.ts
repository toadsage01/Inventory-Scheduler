import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/guard";
import { googleCalendarEnabled, scopeAllowsCalendar } from "@/lib/google";

/** Whether Google Calendar mirroring is available for the current person. */
export async function GET() {
  const { session, denied } = await requireSession();
  if (denied) return denied;

  const enabled = googleCalendarEnabled();
  if (!enabled) {
    return NextResponse.json({ enabled: false, connected: false, mirrored: 0 });
  }

  const [user, mirrored] = await Promise.all([
    db.user.findUnique({
      where: { id: session!.user.id },
      select: { googleAccessToken: true, googleRefreshToken: true, googleScope: true },
    }),
    db.calendarLink.count({ where: { userId: session!.user.id } }),
  ]);

  const linked = Boolean(user?.googleRefreshToken || user?.googleAccessToken);
  const permitted = scopeAllowsCalendar(user?.googleScope);
  return NextResponse.json({
    enabled: true,
    // Signed in with Google AND granted the calendar permission.
    connected: linked && permitted,
    // Signed in with Google earlier, but without the calendar permission
    // (older accounts): one more "Continue with Google" fixes it.
    needsReconnect: linked && !permitted,
    mirrored,
  });
}
