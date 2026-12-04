import { NextResponse } from "next/server";
import { requireBooker } from "@/lib/guard";
import { sendNudge } from "@/lib/notify";
import { logActivity } from "@/lib/activity";

/** Ask the holder of a live booking to get a piece of gear back for the next booking. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, denied } = await requireBooker();
  if (denied) return denied;
  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as { assetId?: unknown; nextBookingId?: unknown };
  if (typeof body.assetId !== "string" || typeof body.nextBookingId !== "string") {
    return NextResponse.json({ error: "Say which gear and which booking needs it." }, { status: 400 });
  }
  const result = await sendNudge({
    holderBookingId: id,
    assetId: body.assetId,
    nextBookingId: body.nextBookingId,
    actorId: session!.user.id,
    actorName: session!.user.name ?? "Someone",
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  void logActivity(session!.user, "booking.nudge", "booking", id, `${session!.user.name ?? "Someone"} nudged ${result.holderName} about ${result.gear}`);
  return NextResponse.json({ emailed: result.emailed });
}
