import { db } from "@/lib/db";
import { getSettings, resolveSmtp, type AppSettings } from "@/lib/settings";
import { mailEnabled, renderEmail, dailyBackupEmail, sendMail, inWords, mailDate, mailTime, type MailKind } from "@/lib/mail";
import { buildBackupPayload } from "@/lib/backup";
import { shapeBooking, bookingMailInfo } from "@/lib/booking-core";
import { nowStampInZone } from "@/lib/time";
import type { ShapedBooking } from "@/lib/booking-core";

// Every booking event reaches people two ways:
//   1. the bell (in-app), always, kept for 3 days unless they clear it;
//   2. email, if the studio has email set up AND the person kept that
//      kind of email switched on in their own Email preferences.

async function logNotification(params: {
  kind: string;
  bookingId?: string | null;
  userId?: string | null;
  toEmail: string;
  subject: string;
  ok: boolean;
  error?: string | null;
  dedupeKey?: string | null;
}) {
  try {
    await db.notificationLog.create({
      data: {
        kind: params.kind,
        bookingId: params.bookingId ?? null,
        userId: params.userId ?? null,
        toEmail: params.toEmail,
        subject: params.subject.slice(0, 300),
        ok: params.ok,
        error: params.error ?? null,
        dedupeKey: params.dedupeKey ?? null,
      },
    });
  } catch {
    // A lost log row must never break a booking request.
  }
}

/** Bell notifications for several people at once. Never throws. */
export async function pushInApp(userIds: string[], kind: string, title: string, body: string, bookingId?: string | null) {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (ids.length === 0) return;
  try {
    await db.notification.createMany({
      data: ids.map((userId) => ({ userId, kind, title: title.slice(0, 200), body: body.slice(0, 500), bookingId: bookingId ?? null })),
    });
  } catch {
    // best effort
  }
}

type Prefs = {
  id: string;
  email: string;
  name: string;
  notifyOnAdded: boolean;
  notifyOnChanged: boolean;
  notifyOnCancelled: boolean;
  notifyReminder: boolean;
  reminderOffsets: string;
  notifyDigest: boolean;
};
const prefsSelect = {
  id: true,
  email: true,
  name: true,
  notifyOnAdded: true,
  notifyOnChanged: true,
  notifyOnCancelled: true,
  notifyReminder: true,
  reminderOffsets: true,
  notifyDigest: true,
} as const;

async function emailEach(
  settings: AppSettings,
  targets: Prefs[],
  kind: MailKind,
  build: (target: Prefs) => { subject: string; html: string },
  bookingId: string | null,
  dedupe?: (target: Prefs) => string,
) {
  const smtp = resolveSmtp(settings);
  if (!mailEnabled(settings, smtp)) return 0;
  let sent = 0;
  for (const target of targets) {
    const key = dedupe ? dedupe(target) : null;
    if (key) {
      const already = await db.notificationLog.findUnique({ where: { dedupeKey: key } }).catch(() => null);
      if (already) continue;
    }
    const mail = build(target);
    const result = await sendMail(smtp, target.email, mail.subject, mail.html);
    await logNotification({
      kind,
      bookingId,
      userId: target.id,
      toEmail: target.email,
      subject: mail.subject,
      ok: result.ok,
      error: result.error ?? null,
      dedupeKey: result.ok ? key : null, // failed sends retry on the next scan
    });
    if (result.ok) sent += 1;
  }
  return sent;
}

/** People newly put on a booking. */
export async function sendAddedNotifications(booking: ShapedBooking, actorName: string, newlyAddedIds: string[], actorId?: string) {
  try {
    const ids = newlyAddedIds.filter((id) => id !== booking.ownerId && id !== actorId);
    if (ids.length === 0) return;
    await pushInApp(ids, "ADDED", `${actorName} added you to ${booking.title}`, whenShort(booking), booking.id);
    const settings = await getSettings();
    if (!settings.notifyOnAdded) return;
    const targets = await db.user.findMany({ where: { id: { in: ids }, notifyOnAdded: true }, select: prefsSelect });
    const info = bookingMailInfo(booking);
    await emailEach(settings, targets, "ADDED", (t) => renderEmail(settings, { kind: "ADDED", personName: t.name, actorName, booking: info }), booking.id);
  } catch {
    // best effort: the booking itself already succeeded
  }
}

/** Something about a booking changed (time, gear, title, people, notes). */
export async function sendChangedNotifications(booking: ShapedBooking, actorId: string, actorName: string, changes: string[], skipIds: string[] = []) {
  try {
    if (changes.length === 0) return;
    const ids = [...new Set([booking.ownerId, ...booking.participants.map((p) => p.id)])].filter((id) => id !== actorId && !skipIds.includes(id));
    if (ids.length === 0) return;
    await pushInApp(ids, "CHANGED", `${actorName} changed ${booking.title}`, changes.join("; "), booking.id);
    const settings = await getSettings();
    const targets = await db.user.findMany({ where: { id: { in: ids }, notifyOnChanged: true }, select: prefsSelect });
    const info = bookingMailInfo(booking);
    await emailEach(settings, targets, "CHANGED", (t) => renderEmail(settings, { kind: "CHANGED", personName: t.name, actorName, booking: info, changes }), booking.id);
  } catch {
    // best effort
  }
}

export async function sendCancelledNotifications(booking: ShapedBooking, actorId: string) {
  try {
    const ids = [...new Set([booking.ownerId, ...booking.participants.map((p) => p.id)])].filter((id) => id !== actorId);
    if (ids.length === 0) return;
    const actor = await db.user.findUnique({ where: { id: actorId }, select: { name: true } });
    const actorName = actor?.name ?? "Someone";
    await pushInApp(ids, "CANCELLED", `${actorName} cancelled ${booking.title}`, whenShort(booking), booking.id);
    const settings = await getSettings();
    const targets = await db.user.findMany({ where: { id: { in: ids }, notifyOnCancelled: true }, select: prefsSelect });
    const info = bookingMailInfo(booking);
    await emailEach(settings, targets, "CANCELLED", (t) => renderEmail(settings, { kind: "CANCELLED", personName: t.name, actorName, booking: info }), booking.id);
  } catch {
    // best effort
  }
}

function whenShort(booking: { start: string; end: string }): string {
  const d = booking.start.slice(0, 10);
  const [, m, day] = d.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${day} ${months[m - 1]}, ${mailTime(booking.start.slice(11, 16))} to ${mailTime(booking.end.slice(11, 16))}`;
}

/** A person's reminder offsets in hours, largest first. */
export function offsetsFor(user: { reminderOffsets: string }, settings: AppSettings): number[] {
  const own = user.reminderOffsets
    .split(",")
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isFinite(n) && n > 0 && n <= 24 * 14);
  const list = own.length ? own : settings.reminderHours;
  return [...new Set(list)].sort((a, b) => b - a).slice(0, 5);
}

/**
 * Reminders. Each person's offsets (their own, or the studio default)
 * split the time ahead into windows: with [24, 1] the 24-hour reminder
 * covers bookings 1 to 24 hours away and the 1-hour reminder covers the
 * last hour. A booking made 50 minutes ahead gets only the 1-hour one.
 * The dedupe key includes the start time, so a moved booking is
 * reminded again for its new time. Cancelled bookings are skipped.
 */
export async function runReminderScan(): Promise<{ sent: number; skipped: number }> {
  const settings = await getSettings();
  const nowLocal = nowStampInZone(settings.timezone);
  const people = await db.user.findMany({ select: prefsSelect });
  const maxOffset = Math.max(1, ...people.map((p) => offsetsFor(p, settings)[0] ?? 0));
  const horizon = epochToStamp(Date.now() + maxOffset * 3600_000, settings.timezone);

  const bookings = await db.booking.findMany({
    where: { deletedAt: null, start: { gt: nowLocal, lte: horizon } },
    include: bookingInclude,
  });
  const byId = new Map(people.map((p) => [p.id, p]));
  let sent = 0;
  let skipped = 0;

  for (const row of bookings) {
    const booking = shapeBooking(row);
    const info = bookingMailInfo(booking);
    const recipientIds = [...new Set([booking.ownerId, ...booking.participants.map((p) => p.id)])];
    for (const uid of recipientIds) {
      const person = byId.get(uid);
      if (!person) continue;
      const offsets = [...offsetsFor(person, settings)].sort((a, b) => a - b);
      // smallest offset whose window holds this booking
      let window: number | null = null;
      for (let i = 0; i < offsets.length; i++) {
        const lo = i === 0 ? nowLocal : epochToStamp(Date.now() + offsets[i - 1] * 3600_000, settings.timezone);
        const hi = epochToStamp(Date.now() + offsets[i] * 3600_000, settings.timezone);
        if (booking.start > lo && booking.start <= hi) {
          window = offsets[i];
          break;
        }
      }
      if (window === null) continue;
      const key = `REMINDER:${window}h:${booking.id}:${booking.start}:${uid}`;
      const seen = await db.notificationLog.findUnique({ where: { dedupeKey: key } }).catch(() => null);
      if (seen) {
        skipped += 1;
        continue;
      }
      // bell entry once per window, even when email is off
      const inAppKey = `INAPP:${key}`;
      const inAppSeen = await db.notificationLog.findUnique({ where: { dedupeKey: inAppKey } }).catch(() => null);
      if (!inAppSeen) {
        await pushInApp([uid], "REMINDER", `${booking.title} starts ${inWords(window)}`, whenShort(booking), booking.id);
        await logNotification({ kind: "INAPP", bookingId: booking.id, userId: uid, toEmail: "", subject: "reminder", ok: true, dedupeKey: inAppKey });
      }
      if (!person.notifyReminder) continue;
      sent += await emailEach(
        settings,
        [person],
        "REMINDER",
        (t) => renderEmail(settings, { kind: "REMINDER", personName: t.name, booking: info, hoursAhead: window! }),
        booking.id,
        () => key,
      );
    }
  }
  return { sent, skipped };
}

/** Optional morning agenda, at the studio's digest hour, for those who asked. */
export async function runDigest(): Promise<number> {
  const settings = await getSettings();
  const now = nowStampInZone(settings.timezone);
  if (Number(now.slice(11, 13)) !== settings.digestHour) return 0;
  const day = now.slice(0, 10);
  const people = await db.user.findMany({ where: { notifyDigest: true }, select: prefsSelect });
  let sent = 0;
  for (const person of people) {
    const rows = await db.booking.findMany({
      where: {
        deletedAt: null,
        start: { lt: `${day}T23:59` },
        end: { gt: `${day}T00:00` },
        OR: [{ ownerId: person.id }, { participants: { some: { userId: person.id } } }],
      },
      include: bookingInclude,
      orderBy: { start: "asc" },
    });
    if (rows.length === 0) continue;
    const agenda = rows.map((r) => bookingMailInfo(shapeBooking(r)));
    sent += await emailEach(
      settings,
      [person],
      "DIGEST",
      (t) => renderEmail(settings, { kind: "DIGEST", personName: t.name, agenda, day }),
      null,
      () => `DIGEST:${day}:${person.id}`,
    );
  }
  return sent;
}

/** Invite or password-reset email with a one-time link. */
export async function sendAccountLinkEmail(
  kind: "INVITE" | "RESET",
  user: { id: string; email: string; name: string },
  link: string,
  actorName?: string,
): Promise<{ ok: boolean; error?: string }> {
  const settings = await getSettings();
  const smtp = resolveSmtp(settings);
  if (!smtp || !smtp.host) return { ok: false, error: "Email is not set up yet." };
  const mail = renderEmail(settings, {
    kind,
    personName: user.name,
    actorName,
    link,
    linkLabel: kind === "INVITE" ? "Set your password" : "Choose a new password",
  });
  // Account emails go out even when booking notifications are switched off.
  const result = await sendMail(smtp, user.email, mail.subject, mail.html);
  await logNotification({ kind, userId: user.id, toEmail: user.email, subject: mail.subject, ok: result.ok, error: result.error ?? null });
  return result;
}

const bookingInclude = {
  type: true,
  owner: { include: { team: true } },
  assets: { include: { asset: true } },
  participants: { include: { user: { include: { team: true } } } },
} as const;

/**
 * One complete JSON backup per day, attached to a mail to every admin.
 * Runs when /api/notifications/run is called (cron or an admin). The
 * dedupe key keeps it to one email per day; a failed send is retried.
 */
export async function emailDailyBackup(): Promise<{ emailed: number; skipped?: string; error?: string }> {
  try {
    const settings = await getSettings();
    const smtp = resolveSmtp(settings);
    if (!smtp || !smtp.host) return { emailed: 0, skipped: "email is not configured" };
    const admins = await db.user.findMany({ where: { role: "ADMIN" }, select: { email: true } });
    if (admins.length === 0) return { emailed: 0, skipped: "no admins" };

    const day = new Date().toISOString().slice(0, 10);
    const dedupeKey = `BACKUP:${day}`;
    const already = await db.notificationLog.findUnique({ where: { dedupeKey } }).catch(() => null);
    if (already) return { emailed: 0, skipped: "already sent today" };

    const filename = `scheduler-backup-${day}.json`;
    const payload = await buildBackupPayload();
    const mail = dailyBackupEmail(settings, day, filename);
    const recipients = admins.map((a) => a.email).join(",");
    const result = await sendMail(smtp, recipients, mail.subject, mail.html, [
      { filename, content: JSON.stringify(payload) },
    ]);
    await logNotification({
      kind: "BACKUP",
      toEmail: recipients,
      subject: mail.subject,
      ok: result.ok,
      error: result.error ?? null,
      dedupeKey: result.ok ? dedupeKey : null,
    });
    return result.ok ? { emailed: admins.length } : { emailed: 0, error: result.error };
  } catch (err) {
    return { emailed: 0, error: err instanceof Error ? err.message : "backup failed" };
  }
}

function epochToStamp(epochMs: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(epochMs));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}

// ---------- background worker ----------

let workerStarted = false;

/**
 * On long-running hosts (Docker, a VPS) this loop sends reminders, the
 * morning agenda and the admins' daily backup, and tidies the bell. On serverless hosts,
 * call /api/notifications/run from a cron instead. REMINDER_WORKER=off
 * disables it.
 */
export function startReminderWorker() {
  if (workerStarted) return;
  if (process.env.REMINDER_WORKER === "off") return;
  workerStarted = true;
  const tick = async () => {
    try {
      await runReminderScan();
      await runDigest();
      // the admins' daily backup email (once a day; it skips itself when
      // email isn't set up or today's copy already went). BACKUP_EMAIL=off stops it.
      if (process.env.BACKUP_EMAIL !== "off") await emailDailyBackup();
      // bell entries older than 30 days are gone for good (the bell shows 3)
      await db.notification.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 30 * 86400_000) } } });
      await db.passwordResetToken.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 86400_000) } } });
    } catch {
      // never let the loop die
    }
  };
  setTimeout(() => {
    void tick();
  }, 15_000);
  const interval = setInterval(() => {
    void tick();
  }, 60_000);
  if (typeof interval.unref === "function") interval.unref();
}

/**
 * "Gear needed next": someone asks the holder of a live booking to get a
 * piece of gear back for the next booking. Always a bell notification;
 * an email too when email is set up. One per booking and gear an hour.
 */
export async function sendNudge(params: {
  holderBookingId: string;
  assetId: string;
  nextBookingId: string;
  actorId: string;
  actorName: string;
}): Promise<{ ok: true; emailed: boolean; gear: string; holderName: string } | { ok: false; status: number; error: string }> {
  const settings = await getSettings();
  const now = nowStampInZone(settings.timezone);
  const holder = await db.booking.findFirst({
    where: { id: params.holderBookingId, deletedAt: null },
    include: bookingInclude,
  });
  const link = holder?.assets.find((a) => a.assetId === params.assetId);
  if (!holder || !link) return { ok: false, status: 404, error: "That booking doesn't have this gear any more." };
  if (holder.ownerId === params.actorId) return { ok: false, status: 400, error: "That's your own booking." };
  const next = await db.booking.findFirst({
    where: { id: params.nextBookingId, deletedAt: null, assets: { some: { assetId: params.assetId } } },
  });
  if (!next || next.start < holder.end || next.start <= now) {
    return { ok: false, status: 409, error: "No later booking needs this gear now." };
  }
  const gear = link.asset.name;
  const recent = await db.notification.findFirst({
    where: {
      userId: holder.ownerId,
      kind: "NUDGE",
      bookingId: holder.id,
      title: { contains: gear },
      createdAt: { gt: new Date(Date.now() - 60 * 60 * 1000) },
    },
  });
  if (recent) return { ok: false, status: 429, error: "Already nudged about this in the last hour." };

  const today = now.slice(0, 10);
  const neededTime = mailTime(next.start.slice(11, 16));
  const nextDay = next.start.slice(0, 10);
  const needed = nextDay === today ? neededTime : nextDay === addDaysStamp(today, 1) ? `${neededTime} tomorrow` : `${neededTime} on ${mailDate(nextDay)}`;
  await pushInApp([holder.ownerId], "NUDGE", `${gear} is needed at ${needed}`, `${params.actorName} asked you to get it back for "${next.title}".`, holder.id);

  const smtp = resolveSmtp(settings);
  if (!mailEnabled(settings, smtp)) return { ok: true, emailed: false, gear, holderName: holder.owner.name };
  const mail = renderEmail(settings, {
    kind: "NUDGE",
    personName: holder.owner.name,
    actorName: params.actorName,
    booking: bookingMailInfo(shapeBooking(holder)),
    gear,
    needed,
  });
  const result = await sendMail(smtp, holder.owner.email, mail.subject, mail.html);
  await logNotification({
    kind: "NUDGE",
    bookingId: holder.id,
    userId: holder.ownerId,
    toEmail: holder.owner.email,
    subject: mail.subject,
    ok: result.ok,
    error: result.error ?? null,
  });
  return { ok: true, emailed: result.ok, gear, holderName: holder.owner.name };
}

function addDaysStamp(datePart: string, days: number): string {
  const d = new Date(`${datePart}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
