import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/guard";
import { getSettings, resolveSmtp } from "@/lib/settings";
import { MAIL_KINDS, sampleEmail, sendMail, type MailKind } from "@/lib/mail";

/**
 * Sends a sample email to the admin pressing the button. With a kind and
 * unsaved wording, it sends exactly what the editor's preview shows.
 */
export async function POST(request: Request) {
  const { session, denied } = await requireAdmin();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { kind?: string; template?: { subject?: string; heading?: string; intro?: string } };
  const kind = (MAIL_KINDS as readonly string[]).includes(body.kind ?? "") ? (body.kind as MailKind) : "TEST";
  const settings = await getSettings();
  const smtp = resolveSmtp(settings);
  if (!smtp || !smtp.host) {
    return NextResponse.json(
      { ok: false, error: "No email account set up yet. Fill in the Gmail details and save first." },
      { status: 400 },
    );
  }
  const to = session!.user.email!;
  const preview = body.template ? { ...settings, emailTemplates: { ...settings.emailTemplates, [kind]: body.template } } : settings;
  const mail = sampleEmail(preview, kind, session!.user.name ?? "there");
  const result = await sendMail(smtp, to, `[Test] ${mail.subject}`, mail.html);
  await db.notificationLog.create({
    data: { kind: "TEST", userId: session!.user.id, toEmail: to, subject: `[Test] ${mail.subject}`, ok: result.ok, error: result.error ?? null },
  });
  return NextResponse.json({ ok: result.ok, error: result.error ?? null, to });
}
