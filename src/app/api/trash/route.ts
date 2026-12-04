import { NextResponse } from "next/server";
import { mailWhen } from "@/lib/mail";
import { db } from "@/lib/db";
import { hasPower, isLeadOrAdmin, requireSession } from "@/lib/guard";
import { logActivity } from "@/lib/activity";
import { findAssetClashes } from "@/lib/booking-core";
import { pushBookingToGoogle } from "@/lib/gcal-sync";

/**
 * The Trash. Every delete in the app is a soft delete (deletedAt stamp),
 * so deletions are reversible:
 *   GET  — admin: list everything soft-deleted, newest first.
 *   POST — restore (undo) or purge (delete forever). Admins can do both
 *          for anything; the original deleter can restore their own kind.
 */

const TRASH_KINDS = ["booking", "asset", "type", "team"] as const;
type TrashKind = (typeof TRASH_KINDS)[number];

function isTrashKind(value: string): value is TrashKind {
  return (TRASH_KINDS as readonly string[]).includes(value);
}

/** Which power restores which kind; admins pass every check. */
function mayRestore(kind: TrashKind, user: { role?: string | null } & Record<string, unknown>, ownerId?: string, userId?: string): boolean {
  const u = user as Parameters<typeof hasPower>[0];
  if (kind === "booking") return hasPower(u, "canManageBookings") || (ownerId !== undefined && ownerId === userId);
  if (kind === "asset") return hasPower(u, "canManageAssets");
  if (kind === "type") return hasPower(u, "canManageSettings");
  if (kind === "team") return hasPower(u, "canManagePeople");
  return false;
}

export async function GET() {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  if (!isLeadOrAdmin(session!.user)) {
    return NextResponse.json({ error: "Leads and admins only." }, { status: 403 });
  }

  const [bookings, assets, types, teams] = await Promise.all([
    db.booking.findMany({
      where: { deletedAt: { not: null } },
      orderBy: { deletedAt: "desc" },
      take: 100,
      include: {
        type: true,
        owner: { include: { team: true } },
        assets: { include: { asset: true } },
        participants: { include: { user: true } },
      },
    }),
    db.asset.findMany({ where: { deletedAt: { not: null } }, orderBy: { deletedAt: "desc" }, take: 200 }),
    db.bookingType.findMany({ where: { deletedAt: { not: null } }, orderBy: { deletedAt: "desc" }, take: 100 }),
    db.team.findMany({ where: { deletedAt: { not: null } }, orderBy: { deletedAt: "desc" }, take: 100, include: { users: { select: { id: true } } } }),
  ]);

  const items = [
    ...bookings.map((b) => ({
      kind: "booking" as const,
      id: b.id,
      label: b.title,
      detail: `${mailWhen(b.start, b.end)} · booked by ${b.owner.name}`,
      deletedAt: b.deletedAt,
      deletedByName: b.deletedByName,
    })),
    ...assets.map((a) => ({
      kind: "asset" as const,
      id: a.id,
      label: a.name,
      detail: a.category,
      deletedAt: a.deletedAt,
      deletedByName: a.deletedByName,
    })),
    ...types.map((t) => ({
      kind: "type" as const,
      id: t.id,
      label: t.name,
      detail: t.color,
      deletedAt: t.deletedAt,
      deletedByName: t.deletedByName,
    })),
    ...teams.map((t) => ({
      kind: "team" as const,
      id: t.id,
      label: t.name,
      detail: `${t.users.length} member${t.users.length === 1 ? "" : "s"}`,
      deletedAt: t.deletedAt,
      deletedByName: t.deletedByName,
    })),
  ].sort((a, b) => String(b.deletedAt ?? "").localeCompare(String(a.deletedAt ?? "")));

  return NextResponse.json(items);
}

export async function POST(request: Request) {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as { kind?: string; id?: string; action?: string } | null;
  const kind = body?.kind ?? "";
  const id = body?.id ?? "";
  const action = body?.action ?? "";
  if (!isTrashKind(kind) || !id || (action !== "restore" && action !== "purge")) {
    return NextResponse.json({ error: "Expected kind, id and action (restore or purge)." }, { status: 400 });
  }

  const role = session!.user.role;
  const label =
    kind === "booking"
      ? (await db.booking.findUnique({ where: { id }, select: { title: true } }))?.title
      : kind === "asset"
        ? (await db.asset.findUnique({ where: { id }, select: { name: true } }))?.name
        : kind === "team"
          ? (await db.team.findUnique({ where: { id }, select: { name: true } }))?.name
          : (await db.bookingType.findUnique({ where: { id }, select: { name: true } }))?.name;
  const done = async () => {
    await logActivity(
      session!.user,
      `${kind}.${action}`,
      kind === "type" ? "bookingType" : kind,
      id,
      `${session!.user.name ?? "Someone"} ${action === "restore" ? "restored" : "permanently deleted"} ${kind} "${label ?? id}"`,
    );
    return done();
  };

  if (action === "purge") {
    if (role !== "ADMIN") {
      return NextResponse.json({ error: "Only an admin can delete something forever." }, { status: 403 });
    }
  } else {
    // Restore: load the row so owner-scoped rules can be applied.
    let ownerId: string | undefined;
    if (kind === "booking") {
      const booking = await db.booking.findUnique({ where: { id }, select: { ownerId: true, deletedAt: true } });
      if (!booking) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
      ownerId = booking.ownerId;
    }
    if (!mayRestore(kind, session!.user as never, ownerId, session!.user.id)) {
      return NextResponse.json({ error: "You don't have permission to restore that. Ask an admin." }, { status: 403 });
    }
  }

  if (kind === "booking") {
    if (action === "restore") {
      // Restoring is a re-booking: it must pass the same hard lock, or a
      // cancelled booking could be brought back on top of a newer one.
      const outcome = await db.$transaction(async (tx) => {
        const row = await tx.booking.findUnique({ where: { id }, include: { assets: true } });
        if (!row) return { ok: false as const, status: 404, error: "Booking not found." };
        const clashes = await findAssetClashes(tx, row.assets.map((a) => a.assetId), row.start, row.end, id);
        if (clashes.length > 0) {
          const c = clashes[0];
          return {
            ok: false as const,
            status: 409,
            error: `Can't restore: "${c.assetName}" is now booked by ${c.userName}${c.teamName ? ` (${c.teamName})` : ""} for ${c.title}.`,
          };
        }
        await tx.booking.update({ where: { id }, data: { deletedAt: null, deletedByName: null } });
        return { ok: true as const };
      });
      if (!outcome.ok) return NextResponse.json({ error: outcome.error }, { status: outcome.status });
      // Back onto everyone's Google mirror too, best-effort.
      pushBookingToGoogle(id, "upsert");
      return done();
    }
    await db.booking.delete({ where: { id } }); // gear + participant joins cascade
    return done();
  }

  if (kind === "asset") {
    if (action === "restore") {
      await db.asset.update({ where: { id }, data: { deletedAt: null, deletedByName: null, active: true } });
      return done();
    }
    const refs = await db.bookingAsset.count({ where: { assetId: id } });
    if (refs > 0) {
      return NextResponse.json(
        { error: `This gear is referenced by ${refs} booking${refs === 1 ? "" : "s"} on record. Keep it in Trash instead.` },
        { status: 409 },
      );
    }
    await db.asset.delete({ where: { id } });
    return done();
  }

  if (kind === "type") {
    if (action === "restore") {
      await db.bookingType.update({ where: { id }, data: { deletedAt: null, deletedByName: null } });
      return done();
    }
    const refs = await db.booking.count({ where: { typeId: id } });
    if (refs > 0) {
      return NextResponse.json(
        { error: `${refs} booking${refs === 1 ? "" : "s"} still use this type. Keep it in Trash instead.` },
        { status: 409 },
      );
    }
    await db.bookingType.delete({ where: { id } });
    return done();
  }

  if (kind === "team") {
    if (action === "restore") {
      await db.team.update({ where: { id }, data: { deletedAt: null, deletedByName: null } });
      return done();
    }
    const members = await db.user.count({ where: { teamId: id } });
    if (members > 0) {
      return NextResponse.json({ error: `${members} member${members === 1 ? " is" : "s are"} still in this team. Move them first.` }, { status: 409 });
    }
    await db.team.delete({ where: { id } });
    return done();
  }

  return NextResponse.json({ error: "Unknown kind." }, { status: 400 });
}
