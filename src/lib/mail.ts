import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import type { AppSettings, SmtpConfig } from "@/lib/settings";

export interface MailBookingInfo {
  title: string;
  typeName: string | null;
  typeColor: string | null;
  start: string;
  end: string;
  notes: string | null;
  ownerName: string;
  assetNames: string[];
  participantNames: string[];
}

let cached: { key: string; transporter: Transporter } | null = null;

function transportFor(smtp: SmtpConfig): Transporter {
  const key = `${smtp.host}:${smtp.port}:${smtp.secure}:${smtp.user}:${smtp.pass.length}`;
  if (cached && cached.key === key) return cached.transporter;
  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
  });
  cached = { key, transporter };
  return transporter;
}

export interface SendResult {
  ok: boolean;
  error?: string;
}

export interface MailAttachment {
  filename: string;
  content: string; // utf-8 text
}

export async function sendMail(
  smtp: SmtpConfig | null,
  to: string,
  subject: string,
  html: string,
  attachments: MailAttachment[] = [],
): Promise<SendResult> {
  if (!smtp) return { ok: false, error: "Email is not configured yet." };
  try {
    const transporter = transportFor(smtp);
    await transporter.sendMail({
      from: smtp.from || smtp.user || "scheduler@localhost",
      to,
      subject,
      html,
      text: htmlToText(html),
      attachments: attachments.length ? attachments : undefined,
    });
    return { ok: true };
  } catch (err) {
    cached = null;
    return { ok: false, error: err instanceof Error ? err.message : "Mail delivery failed." };
  }
}

export function mailEnabled(settings: AppSettings, smtp: SmtpConfig | null): boolean {
  return settings.notificationsEnabled && smtp !== null && Boolean(smtp.host);
}

// ---------- templates ----------
//
// Every email uses one light layout in the studio's red. Wording is
// editable per kind by admins (Settings > Email), with placeholders:
//   {name} recipient's first name   {actor} who did it   {title} booking
//   {when} date and time            {date} date only     {in} "in 1 hour"
//   {org}  studio name              {changes} what changed (CHANGED only)

export const MAIL_KINDS = ["ADDED", "CHANGED", "CANCELLED", "REMINDER", "DIGEST", "NUDGE", "INVITE", "RESET", "TEST"] as const;
export type MailKind = (typeof MAIL_KINDS)[number];

export interface MailTemplate {
  subject: string;
  heading: string;
  intro: string;
}

export const DEFAULT_TEMPLATES: Record<MailKind, MailTemplate> = {
  ADDED: {
    subject: "{actor} added you to {title}, {date}",
    heading: "You're on a booking",
    intro: "Hi {name}, {actor} added you to this booking.",
  },
  CHANGED: {
    subject: "Changed: {title}, {date}",
    heading: "A booking you're on changed",
    intro: "Hi {name}, {actor} changed this booking. {changes}",
  },
  CANCELLED: {
    subject: "Cancelled: {title}, {date}",
    heading: "A booking was cancelled",
    intro: "Hi {name}, {actor} cancelled this booking. The gear is free again.",
  },
  REMINDER: {
    subject: "Starts {in}: {title}",
    heading: "Starting {in}",
    intro: "Hi {name}, this booking starts {in}.",
  },
  DIGEST: {
    subject: "Your day, {date}",
    heading: "Your bookings today",
    intro: "Hi {name}, here is what's on for you today.",
  },
  NUDGE: {
    subject: "{gear} is needed at {needed}",
    heading: "Gear needed next",
    intro: "Hi {name}, {actor} is asking about the {gear} on your booking. The next booking needs it at {needed}, so please get it back to the studio in time.",
  },
  INVITE: {
    subject: "You're invited to {org}",
    heading: "Welcome to {org}",
    intro: "Hi {name}, {actor} added you to {org}. Set a password to sign in, or sign in with your company Google account. This link works once and expires in 3 days.",
  },
  RESET: {
    subject: "Reset your {org} password",
    heading: "Reset your password",
    intro: "Hi {name}, we got a request to reset your password. This link works once and expires in 1 hour. If you didn't ask for this, you can ignore this email.",
  },
  TEST: {
    subject: "Test email from {org}",
    heading: "Email is working",
    intro: "Hi {name}, if you can read this, emails from {org} are set up correctly.",
  },
};

export const MAIL_KIND_LABELS: Record<MailKind, string> = {
  ADDED: "Added to a booking",
  CHANGED: "Booking changed",
  CANCELLED: "Booking cancelled",
  REMINDER: "Reminder",
  DIGEST: "Morning agenda",
  NUDGE: "Gear needed next (nudge)",
  INVITE: "Invite (new account)",
  RESET: "Password reset",
  TEST: "Test email",
};

const RED = "#e73b45";

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) =>
    ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : ch === ">" ? "&gt;" : ch === '"' ? "&quot;" : "&#39;",
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Thu, 3 Dec 2026" from "2026-12-03". */
export function mailDate(datePart: string): string {
  const [y, m, d] = datePart.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAYS[wd]}, ${d} ${MONTHS[m - 1]} ${y}`;
}

/** "10:00 am" from "10:00" (always 12-hour in emails). */
export function mailTime(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m ?? 0).padStart(2, "0")} ${suffix}`;
}

/** Date and time range said once: "Thu, 3 Dec 2026, 10:00 am to 12:00 pm". */
export function mailWhen(start: string, end: string): string {
  const sd = start.slice(0, 10);
  const ed = end.slice(0, 10);
  if (sd === ed) return `${mailDate(sd)}, ${mailTime(start.slice(11, 16))} to ${mailTime(end.slice(11, 16))}`;
  return `${mailDate(sd)}, ${mailTime(start.slice(11, 16))} to ${mailDate(ed)}, ${mailTime(end.slice(11, 16))}`;
}

export function inWords(hours: number): string {
  if (hours >= 24 && hours % 24 === 0) {
    const days = hours / 24;
    return days === 1 ? "tomorrow" : `in ${days} days`;
  }
  return `in ${hours} hour${hours === 1 ? "" : "s"}`;
}

/** Fill {placeholders}; unknown ones are left out. */
function fill(text: string, vars: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (_m, key: string) => vars[key] ?? "").replace(/\s{2,}/g, " ").trim();
}

export function templateFor(settings: AppSettings, kind: MailKind): MailTemplate {
  const custom = settings.emailTemplates?.[kind] ?? {};
  const base = DEFAULT_TEMPLATES[kind];
  return {
    subject: custom.subject || base.subject,
    heading: custom.heading || base.heading,
    intro: custom.intro || base.intro,
  };
}

function shell(settings: AppSettings, heading: string, inner: string, preheader: string): string {
  const appUrl = settings.appUrl;
  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#f6f3f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1d1d1f;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3f0;padding:32px 16px;">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
    <tr><td style="padding:0 4px 18px;">
      <span style="font-size:20px;font-weight:800;color:${RED};letter-spacing:-0.02em;">praper</span>
      <span style="font-size:15px;font-weight:600;color:#1d1d1f;padding-left:4px;">Studio</span>
    </td></tr>
    <tr><td style="background:#ffffff;border:1px solid #ece6e1;border-radius:16px;padding:28px;border-top:4px solid ${RED};">
      <h1 style="margin:0 0 14px;font-size:20px;line-height:1.35;color:#1d1d1f;">${escapeHtml(heading)}</h1>
      ${inner}
      ${appUrl ? `<p style="margin:24px 0 0;"><a href="${escapeHtml(appUrl)}" style="display:inline-block;background:${RED};color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 20px;border-radius:10px;">Open ${escapeHtml(settings.orgName)}</a></p>` : ""}
    </td></tr>
    <tr><td style="padding:16px 4px 0;font-size:12px;line-height:1.6;color:#8a8580;">
      Sent by ${escapeHtml(settings.orgName)}. Replies to this email aren't read.<br>
      You can choose which emails you get in your profile, under Email preferences.
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

function para(text: string): string {
  return `<p style="margin:0 0 18px;font-size:14.5px;line-height:1.6;color:#3a3a3c;">${escapeHtml(text)}</p>`;
}

function row(label: string, value: string): string {
  return `<tr>
    <td style="padding:7px 16px 7px 0;font-size:12.5px;color:#8a8580;vertical-align:top;white-space:nowrap;">${escapeHtml(label)}</td>
    <td style="padding:7px 0;font-size:14px;color:#1d1d1f;line-height:1.5;">${value}</td>
  </tr>`;
}

/** The booking's details. The date appears here once, with the times. */
export function bookingCard(booking: MailBookingInfo): string {
  return [
    `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:#fbf9f7;border:1px solid #efe9e4;border-radius:12px;padding:6px 16px;">`,
    row("Booking", `<strong>${escapeHtml(booking.title)}</strong>`),
    row("When", escapeHtml(mailWhen(booking.start, booking.end))),
    row("Booked by", escapeHtml(booking.ownerName)),
    booking.assetNames.length ? row("Gear", escapeHtml(booking.assetNames.join(", "))) : "",
    booking.participantNames.length ? row("With", escapeHtml(booking.participantNames.join(", "))) : "",
    booking.notes ? row("Notes", escapeHtml(booking.notes)) : "",
    `</table>`,
  ].join("");
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

interface RenderInput {
  kind: MailKind;
  personName: string;
  actorName?: string;
  booking?: MailBookingInfo;
  hoursAhead?: number;
  changes?: string[];
  link?: string;
  linkLabel?: string;
  /** DIGEST: the day's bookings. */
  agenda?: MailBookingInfo[];
  day?: string;
  /** NUDGE: the gear and when the next booking needs it ("10:00 tomorrow"). */
  gear?: string;
  needed?: string;
}

/** One function renders every email, so previews match real sends exactly. */
export function renderEmail(settings: AppSettings, input: RenderInput): { subject: string; html: string } {
  const t = templateFor(settings, input.kind);
  const b = input.booking;
  const vars: Record<string, string> = {
    name: firstName(input.personName),
    actor: input.actorName ?? "Someone",
    title: b?.title ?? "",
    when: b ? mailWhen(b.start, b.end) : "",
    date: b ? mailDate(b.start.slice(0, 10)) : input.day ? mailDate(input.day) : "",
    in: input.hoursAhead !== undefined ? inWords(input.hoursAhead) : "",
    org: settings.orgName,
    changes: input.changes && input.changes.length ? `What changed: ${input.changes.join("; ")}.` : "",
    gear: input.gear ?? "",
    needed: input.needed ?? "",
  };
  const subject = fill(t.subject, vars).replace(/,\s*$/, "");
  const heading = fill(t.heading, vars);
  let inner = para(fill(t.intro, vars));
  if (b) inner += bookingCard(b);
  if (input.agenda) {
    inner += input.agenda.length
      ? input.agenda.map((a) => bookingCard(a)).join(`<div style="height:10px"></div>`)
      : para("Nothing booked for you today.");
  }
  if (input.link) {
    inner += `<p style="margin:22px 0 6px;"><a href="${escapeHtml(input.link)}" style="display:inline-block;background:${RED};color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 20px;border-radius:10px;">${escapeHtml(input.linkLabel ?? "Continue")}</a></p>`;
    inner += `<p style="margin:10px 0 0;font-size:12px;color:#8a8580;word-break:break-all;">Or paste this link into your browser: ${escapeHtml(input.link)}</p>`;
  }
  // The heading carries no date and the preheader repeats the intro, so
  // the date shows once in the body (in the When row).
  const html = shell({ ...settings, appUrl: input.link ? "" : settings.appUrl }, heading, inner, fill(t.intro, vars));
  return { subject, html };
}

/** Sample data for the template editor's live preview. */
export function sampleEmail(settings: AppSettings, kind: MailKind, personName: string): { subject: string; html: string } {
  const sample: MailBookingInfo = {
    title: "Brand Film, Day 2",
    typeName: null,
    typeColor: null,
    start: "2026-12-10T10:00",
    end: "2026-12-10T14:30",
    notes: "Bring the spare batteries.",
    ownerName: "Asha Verma",
    assetNames: ["Sony FX3", "Aputure 300d"],
    participantNames: ["Bilal Khan", "Chitra Rao"],
  };
  const base = { personName, actorName: "Asha Verma" };
  switch (kind) {
    case "REMINDER":
      return renderEmail(settings, { ...base, kind, booking: sample, hoursAhead: 1 });
    case "CHANGED":
      return renderEmail(settings, { ...base, kind, booking: sample, changes: ["time moved from 9:00 am to 10:00 am", "added Aputure 300d"] });
    case "DIGEST":
      return renderEmail(settings, { ...base, kind, agenda: [sample], day: "2026-12-10" });
    case "INVITE":
      return renderEmail(settings, { ...base, kind, link: `${settings.appUrl || "https://assets.prapermedia.in"}/reset?token=sample`, linkLabel: "Set your password" });
    case "RESET":
      return renderEmail(settings, { ...base, kind, link: `${settings.appUrl || "https://assets.prapermedia.in"}/reset?token=sample`, linkLabel: "Choose a new password" });
    case "TEST":
      return renderEmail(settings, { ...base, kind });
    case "NUDGE":
      return renderEmail(settings, { ...base, kind, booking: sample, gear: "Sigma 24-70mm", needed: "10:00 am tomorrow" });
    default:
      return renderEmail(settings, { ...base, kind, booking: sample });
  }
}

export function dailyBackupEmail(settings: AppSettings, day: string, filename: string): { subject: string; html: string } {
  const inner =
    para(`The attached ${filename} is a full copy of ${settings.orgName} taken today: accounts, bookings, gear and settings. Keep the latest one somewhere safe.`) +
    para("It contains password hashes, so treat it like a key: don't forward it or leave it in a shared folder.");
  return { subject: `Daily backup, ${settings.orgName}, ${day}`, html: shell(settings, "Daily backup attached", inner, "Daily backup attached") };
}

function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
