import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/guard";

const KEEP_MS = 3 * 86400_000;

/** The bell: this person's notifications from the last 3 days. */
export async function GET() {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  const uid = session!.user.id;
  const since = new Date(Date.now() - KEEP_MS);
  const [items, me] = await Promise.all([
    db.notification.findMany({
      where: { userId: uid, clearedAt: null, createdAt: { gte: since } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    db.user.findUnique({ where: { id: uid }, select: { notificationsSeenAt: true } }),
  ]);
  const seenAt = me?.notificationsSeenAt?.getTime() ?? 0;
  return NextResponse.json({
    items: items.map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, bookingId: n.bookingId, createdAt: n.createdAt, unread: n.createdAt.getTime() > seenAt })),
    unread: items.filter((n) => n.createdAt.getTime() > seenAt).length,
  });
}

/** { action: "seen" } after opening the bell; { action: "clear", id? } to dismiss. */
export async function POST(request: Request) {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  const uid = session!.user.id;
  const body = (await request.json().catch(() => null)) as { action?: string; id?: string } | null;
  if (body?.action === "seen") {
    await db.user.update({ where: { id: uid }, data: { notificationsSeenAt: new Date() } });
    return NextResponse.json({ ok: true });
  }
  if (body?.action === "clear") {
    await db.notification.updateMany({
      where: { userId: uid, clearedAt: null, ...(body.id ? { id: body.id } : {}) },
      data: { clearedAt: new Date() },
    });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
