import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { hasPower, requirePermission, requireSession } from "@/lib/guard";
import { CORE_SETTING_KEYS, getSettings, publicSettings, resolveSmtp, updateSettings, type SettingsPatch } from "@/lib/settings";
import { logActivity } from "@/lib/activity";
import { DEFAULT_TEMPLATES, MAIL_KIND_LABELS } from "@/lib/mail";

type SessionUser = Parameters<typeof hasPower>[0] & { role?: string | null };

/** What each person may see: admins everything, leads the general settings. */
function settingsFor(user: SessionUser, settings: Awaited<ReturnType<typeof getSettings>>) {
  if (user.role === "ADMIN") {
    const smtp = resolveSmtp(settings);
    return {
      ...publicSettings(settings),
      managedBy: "full" as const,
      notifications: {
        enabled: settings.notificationsEnabled,
        notifyOnAdded: settings.notifyOnAdded,
        reminderHours: settings.reminderHours,
        digestHour: settings.digestHour,
        smtpConfigured: smtp !== null,
        smtpFromEnv: Boolean(process.env.SMTP_HOST),
        smtpHost: smtp?.host ?? "",
        smtpPort: smtp?.port ?? 465,
        smtpUser: smtp?.user ?? "",
        smtpFrom: smtp?.from ?? "",
        smtpSecure: smtp?.secure ?? true,
      },
      email: {
        templates: settings.emailTemplates,
        defaults: DEFAULT_TEMPLATES,
        labels: MAIL_KIND_LABELS,
      },
    };
  }
  if (hasPower(user, "canManageSettings")) {
    return { ...publicSettings(settings), managedBy: "general" as const };
  }
  return { ...publicSettings(settings), managedBy: "public" as const };
}

export async function GET() {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  const settings = await getSettings();
  return NextResponse.json(settingsFor(session!.user as SessionUser, settings));
}

export async function PUT(request: Request) {
  const { session, denied } = await requirePermission("canManageSettings");
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as SettingsPatch | null;
  if (!body) return NextResponse.json({ error: "Nothing to save." }, { status: 400 });

  const coreKeys = CORE_SETTING_KEYS.filter((key) => (body as Record<string, unknown>)[key] !== undefined);
  if (coreKeys.length > 0 && session!.user.role !== "ADMIN") {
    return NextResponse.json({ error: "Only an admin can change email, security and core settings." }, { status: 403 });
  }

  if (typeof body.defaultTypeId === "string" && body.defaultTypeId) {
    const type = await db.bookingType.findUnique({ where: { id: body.defaultTypeId } });
    if (!type) {
      return NextResponse.json({ error: "That default booking type does not exist." }, { status: 400 });
    }
  }

  const settings = await updateSettings(body);
  const touched = Object.keys(body).map((k) => (k === "smtp" ? "email account" : k));
  await logActivity(session!.user, "settings.update", "settings", null, `${session!.user.name ?? "Someone"} changed settings: ${touched.join(", ")}`);
  // same shape as GET so the screen keeps its admin/lead view after saving
  return NextResponse.json(settingsFor(session!.user as SessionUser, settings));
}
