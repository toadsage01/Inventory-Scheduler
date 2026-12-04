import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireLeadOrAdmin } from "@/lib/guard";

/** The outbox: every email the app tried to send, newest first. Leads and admins. */
export async function GET() {
  const { denied } = await requireLeadOrAdmin();
  if (denied) return denied;
  const rows = await db.notificationLog.findMany({
    where: { kind: { not: "INAPP" } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return NextResponse.json(rows);
}
