import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireBooker } from "@/lib/guard";
import { logActivity } from "@/lib/activity";
import { pushInApp } from "@/lib/notify";

const CONDITIONS = ["GOOD", "NEEDS_CHECK", "DAMAGED", "IN_REPAIR", "MISSING"] as const;
const LABEL: Record<(typeof CONDITIONS)[number], string> = {
  GOOD: "good",
  NEEDS_CHECK: "needs a check",
  DAMAGED: "damaged",
  IN_REPAIR: "in repair",
  MISSING: "missing",
};

/**
 * Anyone signed in can report a piece of gear's condition (the person
 * returning it knows best). Damaged or missing gear pings leads and admins.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, denied } = await requireBooker();
  if (denied) return denied;
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { condition?: string; note?: string } | null;
  const condition = body?.condition as (typeof CONDITIONS)[number];
  if (!CONDITIONS.includes(condition)) {
    return NextResponse.json({ error: "Pick one of: good, needs check, damaged, in repair, missing." }, { status: 400 });
  }
  const note = body?.note?.toString().trim().slice(0, 300) || null;
  const before = await db.asset.findFirst({ where: { id, deletedAt: null } });
  if (!before) return NextResponse.json({ error: "Gear not found." }, { status: 404 });
  const actor = session!.user.name ?? "Someone";
  const asset = await db.asset.update({
    where: { id },
    data: { condition, conditionNote: note, conditionAt: new Date(), conditionBy: actor },
  });
  await logActivity(
    session!.user,
    "asset.condition",
    "asset",
    id,
    `${actor} marked ${asset.name} as ${LABEL[condition]}${note ? `: ${note}` : ""}`,
    { from: before.condition, to: condition, note },
  );
  if (condition === "DAMAGED" || condition === "MISSING" || condition === "NEEDS_CHECK") {
    const managers = await db.user.findMany({ where: { role: { in: ["ADMIN", "LEAD"] }, id: { not: session!.user.id } }, select: { id: true } });
    await pushInApp(managers.map((m) => m.id), "CONDITION", `${asset.name} marked ${LABEL[condition]}`, `${actor}${note ? `: ${note}` : ""}`);
  }
  return NextResponse.json(asset);
}
