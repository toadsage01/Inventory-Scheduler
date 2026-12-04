import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/guard";

/**
 * A tiny "has anything changed?" stamp the app polls every few seconds,
 * so every open screen updates without a page refresh. Any change in the
 * studio writes an activity row; a new bell notification counts too.
 */
export async function GET() {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  const [last, note, count] = await Promise.all([
    db.activityLog.findFirst({ orderBy: { at: "desc" }, select: { id: true, at: true } }),
    db.notification.findFirst({ where: { userId: session!.user.id }, orderBy: { createdAt: "desc" }, select: { id: true } }),
    db.activityLog.count(),
  ]);
  return NextResponse.json(
    { v: `${last?.id ?? "-"}:${count}`, n: note?.id ?? "-" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
