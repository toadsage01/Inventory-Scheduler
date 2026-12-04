import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/guard";
import { getSettings } from "@/lib/settings";
import { MAIL_KINDS, sampleEmail, type MailKind } from "@/lib/mail";

/** Live preview for the email editor: renders unsaved wording with sample data. */
export async function POST(request: Request) {
  const { session, denied } = await requireAdmin();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { kind?: string; template?: { subject?: string; heading?: string; intro?: string } };
  const kind = (MAIL_KINDS as readonly string[]).includes(body.kind ?? "") ? (body.kind as MailKind) : "ADDED";
  const settings = await getSettings();
  const preview = body.template ? { ...settings, emailTemplates: { ...settings.emailTemplates, [kind]: body.template } } : settings;
  return NextResponse.json(sampleEmail(preview, kind, session!.user.name ?? "there"));
}
