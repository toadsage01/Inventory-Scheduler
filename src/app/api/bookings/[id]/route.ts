import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { canEditBooking, requireBooker } from "@/lib/guard";
import { logActivity } from "@/lib/activity";
import { getSettings } from "@/lib/settings";
import { nowStampInZone } from "@/lib/time";
import {
  checkAssetsExist,
  checkRefsExist,
  findAssetClashes,
  parseBookingInput,
  shapeBooking,
  type AssetClash,
} from "@/lib/booking-core";
import { sendAddedNotifications, sendCancelledNotifications, sendChangedNotifications } from "@/lib/notify";
import { mailTime, mailDate, mailWhen } from "@/lib/mail";
import { pushBookingToGoogle } from "@/lib/gcal-sync";

/** Edit a booking — its holder, or someone with booking-management power. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, denied } = await requireBooker();
  if (denied) return denied;
  const { id } = await params;
  const existing = await db.booking.findUnique({
    where: { id },
    include: {
      participants: { select: { userId: true } },
      owner: { include: { team: true } },
      type: true,
      assets: { include: { asset: true } },
    },
  });
  if (!existing) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  if (existing.deletedAt) {
    return NextResponse.json({ error: "This booking was already cancelled. A lead or admin can restore it from Trash." }, { status: 409 });
  }

  if (!canEditBooking(session!.user, { ownerId: existing.ownerId, participantIds: existing.participants.map((p) => p.userId) })) {
    return NextResponse.json(
      { error: "Only people on this booking, leads and admins can edit it." },
      { status: 403 },
    );
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Nothing to update." }, { status: 400 });

  const settings = await getSettings();
  const parsed = parseBookingInput(
    {
      title: body.title ?? existing.title,
      typeId: body.typeId !== undefined ? body.typeId : existing.typeId,
      start: body.start ?? existing.start,
      end: body.end ?? existing.end,
      notes: body.notes !== undefined ? body.notes : existing.notes,
      assetIds: body.assetIds ?? existing.assets.map((ba) => ba.assetId),
      participantIds: body.participantIds ?? existing.participants.map((bp) => bp.userId),
    },
    settings,
    nowStampInZone(settings.timezone),
  );
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const input = parsed.input;

  const previousParticipantIds = existing.participants.map((bp) => bp.userId);

  const outcome = await db.$transaction(async (tx) => {
    const refsError = await checkRefsExist(tx, input.participantIds, input.typeId);
    if (refsError) return { updated: false as const, error: refsError, clashes: undefined as AssetClash[] | undefined };

    const assets = await checkAssetsExist(tx, input.assetIds);
    if ("error" in assets) return { updated: false as const, error: assets.error, clashes: undefined as AssetClash[] | undefined };

    const clashes = await findAssetClashes(tx, input.assetIds, input.start, input.end, id);
    if (clashes.length > 0) return { updated: false as const, error: "", clashes };

    const updated = await tx.booking.update({
      where: { id },
      data: {
        title: input.title,
        typeId: input.typeId,
        start: input.start,
        end: input.end,
        notes: input.notes,
        color: input.color,
        assets: { deleteMany: {}, create: input.assetIds.map((assetId) => ({ assetId })) },
        participants: { deleteMany: {}, create: input.participantIds.map((userId) => ({ userId })) },
      },
      include: {
        type: true,
        owner: { include: { team: true } },
        assets: { include: { asset: true } },
        participants: { include: { user: { include: { team: true } } } },
      },
    });
    return { updated: true as const, booking: updated };
  });

  if (!outcome.updated) {
    if (outcome.clashes && outcome.clashes.length > 0) {
      const c = outcome.clashes[0];
      return NextResponse.json(
        {
          error: `"${c.assetName}" is already booked by ${c.userName}${c.teamName ? ` (${c.teamName})` : ""} for ${c.title}.`,
          conflict: {
            assetName: c.assetName,
            userName: c.userName,
            teamName: c.teamName,
            title: c.title,
            start: c.start,
            end: c.end,
          },
        },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: outcome.error }, { status: 400 });
  }

  const shaped = shapeBooking(outcome.booking);
  const actorName = session!.user.name ?? "A teammate";
  const newlyAdded = input.participantIds.filter((pid) => !previousParticipantIds.includes(pid) && pid !== existing.ownerId);
  if (newlyAdded.length > 0) {
    void sendAddedNotifications(shaped, actorName, newlyAdded, session!.user.id);
  }

  // What changed, in plain words, for the email and the activity log.
  const changes: string[] = [];
  if (existing.title !== shaped.title) changes.push(`renamed from "${existing.title}"`);
  if (existing.start !== shaped.start || existing.end !== shaped.end) {
    const same = existing.start.slice(0, 10) === shaped.start.slice(0, 10);
    const was = same
      ? `${mailTime(existing.start.slice(11, 16))} to ${mailTime(existing.end.slice(11, 16))}`
      : `${mailDate(existing.start.slice(0, 10))}, ${mailTime(existing.start.slice(11, 16))}`;
    changes.push(`time moved (was ${was})`);
  }
  const oldAssetIds = existing.assets.map((a) => a.assetId);
  const addedGear = shaped.assets.filter((a) => !oldAssetIds.includes(a.id)).map((a) => a.name);
  const removedGear = existing.assets.filter((a) => !input.assetIds.includes(a.assetId)).map((a) => a.asset.name);
  if (addedGear.length) changes.push(`gear added: ${addedGear.join(", ")}`);
  if (removedGear.length) changes.push(`gear removed: ${removedGear.join(", ")}`);
  if ((existing.notes ?? "") !== (shaped.notes ?? "")) changes.push("notes updated");
  const droppedIds = previousParticipantIds.filter((pid) => !input.participantIds.includes(pid));
  if (droppedIds.length) changes.push(`${droppedIds.length} ${droppedIds.length === 1 ? "person" : "people"} taken off`);
  // newly added people get the "added" email instead of "changed"
  void sendChangedNotifications(shaped, session!.user.id, actorName, changes, newlyAdded);
  if (changes.length || newlyAdded.length) {
    void logActivity(
      session!.user,
      "booking.update",
      "booking",
      id,
      `${actorName} edited "${shaped.title}": ${[...changes, ...(newlyAdded.length ? [`${newlyAdded.length} added`] : [])].join("; ")}`,
      { before: { title: existing.title, start: existing.start, end: existing.end, assets: oldAssetIds, people: previousParticipantIds }, after: { title: shaped.title, start: shaped.start, end: shaped.end, assets: input.assetIds, people: input.participantIds } },
    );
  }
  // People who were dropped from the crew lose their calendar mirror;
  // everyone still in gets the updated event.
  const dropped = previousParticipantIds.filter((pid) => !input.participantIds.includes(pid) && pid !== existing.ownerId);
  if (dropped.length > 0) {
    pushBookingToGoogle(id, "delete", dropped);
  }
  pushBookingToGoogle(id, "upsert");
  return NextResponse.json(shaped);
}

/** Cancel a booking — its holder, or someone with booking-management power. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, denied } = await requireBooker();
  if (denied) return denied;
  const { id } = await params;
  const booking = await db.booking.findUnique({
    where: { id },
    include: {
      type: true,
      owner: { include: { team: true } },
      assets: { include: { asset: true } },
      participants: { include: { user: { include: { team: true } } } },
    },
  });
  if (!booking) {
    return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  }
  if (booking.deletedAt) return NextResponse.json({ ok: true });
  if (!canEditBooking(session!.user, { ownerId: booking.ownerId, participantIds: booking.participants.map((p) => p.userId) })) {
    return NextResponse.json({ error: "Only people on this booking, leads and admins can cancel it." }, { status: 403 });
  }

  const shaped = shapeBooking(booking);
  // Soft delete: the booking vanishes from every calendar and list, but
  // stays in the Trash so the undo ribbon (or an admin) can restore it.
  await db.booking.update({
    where: { id },
    data: { deletedAt: new Date(), deletedByName: session!.user.name ?? "someone" },
  });
  void sendCancelledNotifications(shaped, session!.user.id);
  void logActivity(session!.user, "booking.cancel", "booking", id, `${session!.user.name ?? "Someone"} cancelled "${shaped.title}" (${mailWhen(shaped.start, shaped.end)})`);
  // Everyone's mirror of this booking goes away with it.
  pushBookingToGoogle(id, "delete");
  return NextResponse.json({ ok: true });
}
