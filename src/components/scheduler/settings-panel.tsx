"use client";

// Studio settings, split by who may touch them:
//   General         everyone with settings access (leads, admins)
//   Email           admins: the sending account, defaults and the wording
//   Security        admins: who may sign up and how
//   Google Calendar admins: the calendar connection and repair sync
//   Trash & Data    leads and admins: restore deleted things, export/import

import { useEffect, useMemo, useRef, useState } from "react";
import { signIn } from "next-auth/react";
import {
  CalendarCheck2,
  CheckCircle2,
  Database,
  Download,
  Eye,
  Loader2,
  Mail,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Upload,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { EmailTemplateDTO, PublicSettings, TeamDTO, TrashItemDTO } from "@/types";
import { api } from "./api";
import { offerUndo } from "./undo";

interface SettingsPanelProps {
  settings: PublicSettings;
  onSettingsChanged: (next: PublicSettings) => void;
  onChanged: () => void;
  role: string;
}

const TIMEZONES = [
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "UTC",
];

/** Built-in teams: sign-ups land in Guest, the people running the app in IT. */
const GROUP_TEAMS = ["Guest", "IT"];

const TEXTAREA =
  "w-full resize-y rounded-md border bg-transparent px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-60";

export function SettingsPanel({ settings, onSettingsChanged, onChanged, role }: SettingsPanelProps) {
  const admin = role === "ADMIN";
  const leadOrAdmin = admin || role === "LEAD";
  const canEdit = settings.managedBy === "full" || settings.managedBy === "general";
  return (
    <Tabs defaultValue="general" className="space-y-4">
      <TabsList className="flex h-auto flex-wrap">
        <TabsTrigger value="general"><SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" aria-hidden />General</TabsTrigger>
        {admin ? <TabsTrigger value="email"><Mail className="mr-1.5 h-3.5 w-3.5" aria-hidden />Email</TabsTrigger> : null}
        {admin ? <TabsTrigger value="security"><ShieldCheck className="mr-1.5 h-3.5 w-3.5" aria-hidden />Security</TabsTrigger> : null}
        {admin ? <TabsTrigger value="gcal"><CalendarCheck2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />Google Calendar</TabsTrigger> : null}
        {leadOrAdmin ? <TabsTrigger value="data"><Database className="mr-1.5 h-3.5 w-3.5" aria-hidden />Trash &amp; Data</TabsTrigger> : null}
      </TabsList>

      <TabsContent value="general" className="space-y-4">
        <StudioCard settings={settings} canEdit={canEdit} admin={admin} onSaved={onSettingsChanged} />
        <RulesCard settings={settings} canEdit={canEdit} onSaved={onSettingsChanged} />
        <TeamsCard canEdit={canEdit} onChanged={onChanged} />
      </TabsContent>
      {admin ? (
        <TabsContent value="email" className="space-y-4">
          <EmailDefaultsCard settings={settings} onSaved={onSettingsChanged} />
          <EmailTemplatesCard settings={settings} onSaved={onSettingsChanged} />
          <SmtpCard settings={settings} onSaved={onSettingsChanged} />
        </TabsContent>
      ) : null}
      {admin ? (
        <TabsContent value="security"><SecurityCard settings={settings} onSaved={onSettingsChanged} /></TabsContent>
      ) : null}
      {admin ? (
        <TabsContent value="gcal"><GoogleCalendarCard /></TabsContent>
      ) : null}
      {leadOrAdmin ? (
        <TabsContent value="data" className="space-y-4">
          <TrashCard onChanged={onChanged} />
          <ExportCard admin={admin} />
          <ImportCard onChanged={onChanged} />
        </TabsContent>
      ) : null}
    </Tabs>
  );
}

function SaveBar({ busy, onSave, dirty, label = "Save changes" }: { busy: boolean; onSave: () => void; dirty: boolean; label?: string }) {
  return (
    <div className="flex justify-end border-t pt-3">
      <Button onClick={onSave} disabled={busy || !dirty} className="brand-gradient font-semibold text-primary-foreground">
        {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
        {label}
      </Button>
    </div>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

function useSaver(onSaved: (next: PublicSettings) => void) {
  const [busy, setBusy] = useState(false);
  async function save(body: Record<string, unknown>, done: string): Promise<boolean> {
    setBusy(true);
    try {
      const next = await api<PublicSettings>("/api/settings", { method: "PUT", body: JSON.stringify(body) });
      onSaved(next);
      toast.success(done);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, save };
}

/* ------------------------------------------------------------------ */
/* General                                                             */
/* ------------------------------------------------------------------ */

function StudioCard({ settings, canEdit, admin, onSaved }: { settings: PublicSettings; canEdit: boolean; admin: boolean; onSaved: (next: PublicSettings) => void }) {
  const [orgName, setOrgName] = useState(settings.orgName);
  const [timezone, setTimezone] = useState(settings.timezone);
  const [weekStartsOn, setWeekStartsOn] = useState<"0" | "1">(String(settings.weekStartsOn) as "0" | "1");
  const [timeFormat, setTimeFormat] = useState(settings.timeFormat);
  const [appUrl, setAppUrl] = useState(settings.appUrl);
  const { busy, save } = useSaver(onSaved);

  const dirty =
    orgName !== settings.orgName ||
    timezone !== settings.timezone ||
    weekStartsOn !== String(settings.weekStartsOn) ||
    timeFormat !== settings.timeFormat ||
    appUrl !== settings.appUrl;

  function submit() {
    // Time zone and the app address are core settings: only admins send them.
    const body: Record<string, unknown> = { orgName, weekStartsOn: Number(weekStartsOn), timeFormat };
    if (admin) Object.assign(body, { timezone, appUrl });
    void save(body, "Studio settings saved.");
  }

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-base">Studio and Time</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="set-org">Studio name</Label>
            <Input id="set-org" value={orgName} onChange={(e) => setOrgName(e.target.value)} disabled={!canEdit} maxLength={80} />
            <Hint>Shown in emails and on shared links.</Hint>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="set-tz">Time zone</Label>
            <Select value={timezone} onValueChange={setTimezone} disabled={!canEdit || !admin}>
              <SelectTrigger id="set-tz"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[...new Set([timezone, ...TIMEZONES])].map((tz) => (
                  <SelectItem key={tz} value={tz}>{tz}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Hint>{admin ? "Every booking time is read in this zone." : "Only an admin can change the time zone."}</Hint>
          </div>
          <div className="space-y-1.5">
            <Label>Week starts on</Label>
            <Select value={weekStartsOn} onValueChange={(v) => setWeekStartsOn(v as "0" | "1")} disabled={!canEdit}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="1">Monday</SelectItem>
                <SelectItem value="0">Sunday</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Clock format</Label>
            <Select value={timeFormat} onValueChange={(v) => setTimeFormat(v as "12h" | "24h")} disabled={!canEdit}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="12h">12 hour (2:30 pm)</SelectItem>
                <SelectItem value="24h">24 hour (14:30)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {admin ? (
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="set-url">App address (used in email links)</Label>
              <Input id="set-url" value={appUrl} onChange={(e) => setAppUrl(e.target.value)} disabled={!canEdit} placeholder="https://assets.prapermedia.in" />
              <Hint>Emails link back here, so use the address people open in the browser.</Hint>
            </div>
          ) : null}
        </div>
        {canEdit ? <SaveBar busy={busy} dirty={dirty} onSave={submit} /> : <Hint>Only leads and admins can change these.</Hint>}
      </CardContent>
    </Card>
  );
}

function RulesCard({ settings, canEdit, onSaved }: { settings: PublicSettings; canEdit: boolean; onSaved: (next: PublicSettings) => void }) {
  const [maxBookingDays, setMaxBookingDays] = useState(String(settings.maxBookingDays));
  const [maxAdvanceDays, setMaxAdvanceDays] = useState(String(settings.maxAdvanceDays));
  const { busy, save } = useSaver(onSaved);
  const dirty = maxBookingDays !== String(settings.maxBookingDays) || maxAdvanceDays !== String(settings.maxAdvanceDays);

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-base">Booking Rules</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="set-span">Longest booking (days)</Label>
            <Input id="set-span" type="number" min={1} max={3650} value={maxBookingDays} onChange={(e) => setMaxBookingDays(e.target.value)} disabled={!canEdit} />
            <Hint>A week long shoot needs at least 7.</Hint>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="set-advance">How far ahead people can book (days)</Label>
            <Input id="set-advance" type="number" min={1} max={3650} value={maxAdvanceDays} onChange={(e) => setMaxAdvanceDays(e.target.value)} disabled={!canEdit} />
          </div>
        </div>
        <p className="rounded-lg border bg-secondary/40 p-3 text-xs leading-relaxed text-muted-foreground">
          Gear and rooms are <strong className="text-foreground">locked</strong> once booked: a clashing booking is refused and shows who holds the item.
          People can be on two bookings at once; they just get a heads-up.
        </p>
        {canEdit ? (
          <SaveBar
            busy={busy}
            dirty={dirty}
            onSave={() => void save({ maxBookingDays: Number(maxBookingDays), maxAdvanceDays: Number(maxAdvanceDays) }, "Booking rules saved.")}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}

function TeamsCard({ canEdit, onChanged }: { canEdit: boolean; onChanged: () => void }) {
  const [teams, setTeams] = useState<TeamDTO[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<TeamDTO[]>("/api/teams").then(setTeams).catch(() => setTeams([]));
  }, [onChanged]);

  async function add() {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await api("/api/teams", { method: "POST", body: JSON.stringify({ name: name.trim() }) });
      setTeams(await api<TeamDTO[]>("/api/teams"));
      setName("");
      onChanged();
      toast.success("Team added.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add the team.");
    } finally {
      setBusy(false);
    }
  }

  async function rename(team: TeamDTO, next: string) {
    if (!next.trim() || next.trim() === team.name) return;
    try {
      await api(`/api/teams/${team.id}`, { method: "PATCH", body: JSON.stringify({ name: next.trim() }) });
      setTeams((prev) => (prev ?? []).map((t) => (t.id === team.id ? { ...t, name: next.trim() } : t)));
      onChanged();
      toast.success("Team renamed.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not rename.");
    }
  }

  async function remove(team: TeamDTO) {
    try {
      await api(`/api/teams/${team.id}`, { method: "DELETE" });
      offerUndo("team", team.id, `Team "${team.name}" moved to Trash.`, onChanged);
      setTeams((prev) => (prev ?? []).filter((t) => t.id !== team.id));
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove the team.");
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Teams</CardTitle>
        <Hint>Renaming a team keeps everyone&apos;s bookings. Guest and IT are built in: new Google sign-ups start in Guest.</Hint>
      </CardHeader>
      <CardContent className="space-y-2">
        {teams === null ? <p className="py-4 text-center text-sm text-muted-foreground">Loading</p> : null}
        {(teams ?? []).map((team) => {
          const builtIn = GROUP_TEAMS.includes(team.name);
          return (
            <div key={team.id} className="flex items-center gap-2 rounded-lg border p-2.5">
              <Input
                defaultValue={team.name}
                className="h-8 w-48"
                maxLength={60}
                disabled={!canEdit || builtIn}
                onBlur={(e) => void rename(team, e.target.value)}
                aria-label={`Name of ${team.name}`}
              />
              <span className="text-xs text-muted-foreground">{team.memberCount} {team.memberCount === 1 ? "person" : "people"}</span>
              {builtIn ? <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">Built-in</span> : null}
              {canEdit && !builtIn ? (
                <Button variant="ghost" size="icon" className="ml-auto h-7 w-7 text-destructive" aria-label={`Remove ${team.name}`} onClick={() => void remove(team)}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </Button>
              ) : null}
            </div>
          );
        })}
        {canEdit ? (
          <div className="flex items-center gap-2 rounded-lg border border-dashed p-2.5">
            <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 w-48" placeholder="New team name" maxLength={60} />
            <Button size="sm" variant="outline" onClick={() => void add()} disabled={busy || !name.trim()}>
              {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden /> : <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />}
              Add team
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Email (admins)                                                      */
/* ------------------------------------------------------------------ */

const REMINDER_CHOICES = [72, 24, 3, 1];

function hourLabel(h: number): string {
  if (h === 0) return "12 am";
  if (h === 12) return "12 pm";
  return h < 12 ? `${h} am` : `${h - 12} pm`;
}

function EmailDefaultsCard({ settings, onSaved }: { settings: PublicSettings; onSaved: (next: PublicSettings) => void }) {
  const n = settings.notifications;
  const [enabled, setEnabled] = useState(n?.enabled ?? true);
  const [notifyOnAdded, setNotifyOnAdded] = useState(n?.notifyOnAdded ?? true);
  const [hours, setHours] = useState<number[]>(n?.reminderHours ?? [24, 1]);
  const [digestHour, setDigestHour] = useState(String(n?.digestHour ?? 8));
  const { busy, save } = useSaver(onSaved);

  const sorted = [...hours].sort((a, b) => b - a);
  const dirty =
    enabled !== (n?.enabled ?? true) ||
    notifyOnAdded !== (n?.notifyOnAdded ?? true) ||
    sorted.join(",") !== [...(n?.reminderHours ?? [24, 1])].sort((a, b) => b - a).join(",") ||
    digestHour !== String(n?.digestHour ?? 8);

  function toggleHour(h: number) {
    setHours((prev) => (prev.includes(h) ? prev.filter((x) => x !== h) : [...prev, h]));
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Studio Email Defaults</CardTitle>
        <Hint>Everyone can still tune their own emails from their profile. These are the starting point and the master switch.</Hint>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
          <span>
            <span className="block font-medium">Send emails</span>
            <span className="block text-xs text-muted-foreground">Turn this off to pause every email the app sends.</span>
          </span>
          <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Send emails" />
        </label>
        <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
          <span>
            <span className="block font-medium">Email people when they are added to a booking</span>
            <span className="block text-xs text-muted-foreground">Changed and cancelled bookings are emailed too, unless a person turns them off.</span>
          </span>
          <Switch checked={notifyOnAdded} onCheckedChange={setNotifyOnAdded} aria-label="Added emails" />
        </label>
        <div className="space-y-1.5">
          <Label>Default reminders</Label>
          <div className="flex flex-wrap gap-1.5">
            {REMINDER_CHOICES.map((h) => {
              const on = hours.includes(h);
              return (
                <button
                  key={h}
                  type="button"
                  onClick={() => toggleHour(h)}
                  aria-pressed={on}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-secondary"}`}
                >
                  {h >= 24 ? `${h / 24} day${h === 24 ? "" : "s"} before` : `${h} hour${h === 1 ? "" : "s"} before`}
                </button>
              );
            })}
          </div>
          <Hint>Used for anyone who hasn&apos;t picked their own. Nobody gets the same reminder twice.</Hint>
        </div>
        <div className="space-y-1.5">
          <Label>Morning agenda time</Label>
          <Select value={digestHour} onValueChange={setDigestHour}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Array.from({ length: 24 }, (_, h) => (
                <SelectItem key={h} value={String(h)}>{hourLabel(h)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Hint>People who turn on the daily agenda get their day&apos;s bookings at this hour ({settings.timezone}).</Hint>
        </div>
        <SaveBar
          busy={busy}
          dirty={dirty}
          onSave={() => void save({ notificationsEnabled: enabled, notifyOnAdded, reminderHours: sorted, digestHour: Number(digestHour) }, "Email defaults saved.")}
        />
      </CardContent>
    </Card>
  );
}

const TEMPLATE_KINDS = ["ADDED", "CHANGED", "CANCELLED", "REMINDER", "DIGEST", "INVITE", "RESET", "TEST"] as const;
const PLACEHOLDERS: Array<[string, string]> = [
  ["{name}", "the person receiving it"],
  ["{actor}", "who made the change"],
  ["{title}", "booking title"],
  ["{date}", "booking date"],
  ["{when}", "date and time"],
  ["{in}", "time until it starts"],
  ["{changes}", "what changed"],
  ["{org}", "studio name"],
];

function sameTemplate(a: EmailTemplateDTO | undefined, b: EmailTemplateDTO | undefined): boolean {
  return (a?.subject ?? "") === (b?.subject ?? "") && (a?.heading ?? "") === (b?.heading ?? "") && (a?.intro ?? "") === (b?.intro ?? "");
}

function EmailTemplatesCard({ settings, onSaved }: { settings: PublicSettings; onSaved: (next: PublicSettings) => void }) {
  const saved = useMemo(() => settings.email?.templates ?? {}, [settings.email?.templates]);
  const defaults = settings.email?.defaults ?? {};
  const labels = settings.email?.labels ?? {};
  const [kind, setKind] = useState<(typeof TEMPLATE_KINDS)[number]>("ADDED");
  const [drafts, setDrafts] = useState<Record<string, EmailTemplateDTO>>(saved);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const { busy, save } = useSaver(onSaved);

  // fresh wording from the server (after a save) replaces the drafts
  const [savedSeen, setSavedSeen] = useState(saved);
  if (saved !== savedSeen) {
    setSavedSeen(saved);
    setDrafts(saved);
  }

  const base = defaults[kind] ?? {};
  const draft = drafts[kind] ?? {};
  // what the email will actually say: the custom text, else the default
  const effective: EmailTemplateDTO = {
    subject: draft.subject || base.subject || "",
    heading: draft.heading || base.heading || "",
    intro: draft.intro || base.intro || "",
  };
  const dirty = TEMPLATE_KINDS.some((k) => !sameTemplate(drafts[k], saved[k]));
  const customised = Boolean(draft.subject || draft.heading || draft.intro);

  // live preview, debounced so typing stays smooth
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api<{ subject: string; html: string }>("/api/settings/email-preview", { method: "POST", body: JSON.stringify({ kind, template: effective }) })
        .then((p) => {
          if (!cancelled) setPreview(p);
        })
        .catch(() => undefined);
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, effective.subject, effective.heading, effective.intro]);

  function setField(field: keyof EmailTemplateDTO, value: string) {
    setDrafts((prev) => ({ ...prev, [kind]: { ...(prev[kind] ?? {}), [field]: value } }));
  }

  function resetKind() {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[kind];
      return next;
    });
  }

  async function sendTest() {
    setTesting(true);
    try {
      const result = await api<{ ok: boolean; error: string | null; to: string }>("/api/settings/test-email", {
        method: "POST",
        body: JSON.stringify({ kind, template: effective }),
      });
      if (result.ok) toast.success(`Sample sent to ${result.to}.`);
      else toast.error(result.error ?? "The test email failed.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The test email failed.");
    } finally {
      setTesting(false);
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Email Wording</CardTitle>
        <Hint>Edit what each email says. Leave a field empty to use the default. The preview uses sample booking details.</Hint>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Email</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as (typeof TEMPLATE_KINDS)[number])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TEMPLATE_KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {labels[k] ?? k}
                      {drafts[k] && (drafts[k].subject || drafts[k].heading || drafts[k].intro) ? " (edited)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tpl-subject">Subject line</Label>
              <Input id="tpl-subject" value={draft.subject ?? ""} onChange={(e) => setField("subject", e.target.value)} placeholder={base.subject} maxLength={200} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tpl-heading">Heading</Label>
              <Input id="tpl-heading" value={draft.heading ?? ""} onChange={(e) => setField("heading", e.target.value)} placeholder={base.heading} maxLength={200} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tpl-intro">Message</Label>
              <textarea
                id="tpl-intro"
                value={draft.intro ?? ""}
                onChange={(e) => setField("intro", e.target.value)}
                placeholder={base.intro}
                maxLength={1500}
                rows={4}
                className={`${TEXTAREA} min-h-[96px] max-h-[320px]`}
              />
            </div>
            <div className="rounded-lg border bg-secondary/40 p-2.5">
              <div className="mb-1.5 text-xs font-semibold text-muted-foreground">Words that fill themselves in</div>
              <div className="flex flex-wrap gap-1.5">
                {PLACEHOLDERS.map(([token, meaning]) => (
                  <span key={token} title={meaning} className="rounded border bg-background px-1.5 py-0.5 font-mono text-[11px]">
                    {token}
                  </span>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-muted-foreground">Hover a word to see what it becomes. The booking details box is always added below the message.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={resetKind} disabled={!customised}>
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Use default
              </Button>
              <Button variant="outline" size="sm" onClick={() => void sendTest()} disabled={testing}>
                {testing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden /> : <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden />}
                Send me this sample
              </Button>
            </div>
          </div>
          <div className="flex min-h-[420px] flex-col overflow-hidden rounded-lg border">
            <div className="flex items-center gap-2 border-b bg-secondary/40 px-3 py-2 text-xs">
              <Eye className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate"><span className="text-muted-foreground">Subject: </span><span className="font-medium">{preview?.subject ?? "Loading"}</span></span>
            </div>
            {preview ? (
              <iframe title="Email preview" srcDoc={preview.html} sandbox="" className="h-full min-h-[380px] w-full flex-1 bg-white" />
            ) : (
              <div className="flex flex-1 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>
            )}
          </div>
        </div>
        <SaveBar
          busy={busy}
          dirty={dirty}
          label="Save wording"
          onSave={() => {
            const clean: Record<string, EmailTemplateDTO> = {};
            for (const k of TEMPLATE_KINDS) {
              const d = drafts[k];
              if (d && (d.subject || d.heading || d.intro)) clean[k] = { subject: d.subject ?? "", heading: d.heading ?? "", intro: d.intro ?? "" };
            }
            void save({ emailTemplates: clean }, "Email wording saved.");
          }}
        />
      </CardContent>
    </Card>
  );
}

function SmtpCard({ settings, onSaved }: { settings: PublicSettings; onSaved: (next: PublicSettings) => void }) {
  const n = settings.notifications;
  const fromEnv = n?.smtpFromEnv ?? false;
  const [smtpHost, setSmtpHost] = useState(n?.smtpHost ?? "");
  const [smtpPort, setSmtpPort] = useState(String(n?.smtpPort ?? 465));
  const [smtpUser, setSmtpUser] = useState(n?.smtpUser ?? "");
  const [smtpPass, setSmtpPass] = useState("");
  const [smtpFrom, setSmtpFrom] = useState(n?.smtpFrom ?? "");
  const [smtpSecure, setSmtpSecure] = useState(n?.smtpSecure ?? true);
  const [testing, setTesting] = useState(false);
  const { busy, save } = useSaver(onSaved);

  const dirty =
    !fromEnv &&
    (smtpHost !== (n?.smtpHost ?? "") ||
      smtpPort !== String(n?.smtpPort ?? 465) ||
      smtpUser !== (n?.smtpUser ?? "") ||
      smtpFrom !== (n?.smtpFrom ?? "") ||
      smtpSecure !== (n?.smtpSecure ?? true) ||
      smtpPass.length > 0);

  async function submit() {
    const ok = await save(
      {
        smtp: {
          host: smtpHost.trim(),
          port: Number(smtpPort) || 465,
          secure: smtpSecure,
          user: smtpUser.trim(),
          pass: smtpPass, // empty keeps the stored password
          from: smtpFrom.trim() || smtpUser.trim(),
        },
      },
      "Email account saved.",
    );
    if (ok) setSmtpPass("");
  }

  async function test() {
    setTesting(true);
    try {
      const result = await api<{ ok: boolean; error: string | null; to: string }>("/api/settings/test-email", { method: "POST" });
      if (result.ok) toast.success(`Test email sent to ${result.to}. Check the inbox.`);
      else toast.error(result.error ?? "The test email failed.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The test email failed.");
    } finally {
      setTesting(false);
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Sending Account</CardTitle>
        <Hint>
          Gmail needs a 16 character app password (Google Account, Security, 2-Step Verification, App passwords).
          {fromEnv ? " The server supplies this account, so these fields are read only." : ""}
        </Hint>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="smtp-host">SMTP host</Label>
            <Input id="smtp-host" value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} disabled={fromEnv} placeholder="smtp.gmail.com" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="smtp-port">Port</Label>
            <Input id="smtp-port" type="number" value={smtpPort} onChange={(e) => setSmtpPort(e.target.value)} disabled={fromEnv} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="smtp-user">Gmail address</Label>
            <Input id="smtp-user" type="email" value={smtpUser} onChange={(e) => setSmtpUser(e.target.value)} disabled={fromEnv} placeholder="studio@prapermedia.in" autoComplete="off" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="smtp-pass">App password</Label>
            <Input
              id="smtp-pass"
              type="password"
              value={smtpPass}
              onChange={(e) => setSmtpPass(e.target.value)}
              disabled={fromEnv}
              placeholder={n?.smtpConfigured && !fromEnv ? "Saved. Leave empty to keep it" : "xxxx xxxx xxxx xxxx"}
              autoComplete="new-password"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="smtp-from">Sender name and address</Label>
            <Input id="smtp-from" value={smtpFrom} onChange={(e) => setSmtpFrom(e.target.value)} disabled={fromEnv} placeholder={`Praper Studio <${smtpUser || "studio@prapermedia.in"}>`} />
          </div>
          <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
            <span>
              <span className="block font-medium">Secure connection (SSL)</span>
              <span className="block text-xs text-muted-foreground">On for port 465, off for 587.</span>
            </span>
            <Switch checked={smtpSecure} onCheckedChange={setSmtpSecure} disabled={fromEnv} aria-label="Secure connection" />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <Hint>The password is kept in the app database, never in code.</Hint>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => void test()} disabled={testing}>
              {testing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden />}
              Send test email
            </Button>
            {!fromEnv ? (
              <Button onClick={() => void submit()} disabled={busy || !dirty} className="brand-gradient font-semibold text-primary-foreground">
                {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
                Save account
              </Button>
            ) : null}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Security (admins)                                                   */
/* ------------------------------------------------------------------ */

function SecurityCard({ settings, onSaved }: { settings: PublicSettings; onSaved: (next: PublicSettings) => void }) {
  const [domains, setDomains] = useState(settings.allowedEmailDomains.join(", "));
  const [googleSignup, setGoogleSignup] = useState(settings.googleSignup !== false);
  const { busy, save } = useSaver(onSaved);
  const dirty = domains !== settings.allowedEmailDomains.join(", ") || googleSignup !== (settings.googleSignup !== false);
  const list = domains.split(",").map((d) => d.trim().toLowerCase().replace(/^@/, "")).filter(Boolean);

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-base">Sign In and Sign Up</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="set-domains">Company email domains</Label>
          <Input id="set-domains" value={domains} onChange={(e) => setDomains(e.target.value)} placeholder="prapermedia.in" />
          <Hint>Only addresses on these domains can get an account. Leave empty to allow any address (invites only).</Hint>
        </div>
        <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
          <span>
            <span className="block font-medium">Let colleagues sign up with Google</span>
            <span className="block text-xs text-muted-foreground">
              {list.length > 0
                ? `Anyone with a Google account on ${list.map((d) => `@${d}`).join(", ")} can create their own account. They start as a Guest (view only) in the Guest team, with Google Calendar sync on. Make them a member under People.`
                : "Add a company domain above first. Without one, only invited people can sign in."}
            </span>
          </span>
          <Switch checked={googleSignup} onCheckedChange={setGoogleSignup} aria-label="Google sign up" />
        </label>
        <div className="rounded-lg border bg-secondary/40 p-3 text-xs leading-relaxed text-muted-foreground">
          <ul className="list-disc space-y-1 pl-4">
            <li>Invited people get an email link to set their own password. Links work once and expire after 72 hours.</li>
            <li>Forgot password links are emailed and expire after 1 hour.</li>
            <li>Passwords are hashed; sign-in attempts are rate limited.</li>
            <li>Role changes apply on the person&apos;s next click, no sign out needed.</li>
          </ul>
        </div>
        <SaveBar busy={busy} dirty={dirty} onSave={() => void save({ allowedEmailDomains: list, googleSignup }, "Sign in settings saved.")} />
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Google Calendar (admins)                                            */
/* ------------------------------------------------------------------ */

type GoogleStatus = {
  enabled: boolean;
  connected: boolean;
  needsReconnect?: boolean;
  mirrored: number;
};

function GoogleCalendarCard() {
  const [status, setStatus] = useState<GoogleStatus | null>(null);
  const [syncing, setSyncing] = useState(false);

  function load() {
    api<GoogleStatus>("/api/calendar/status")
      .then(setStatus)
      .catch(() => setStatus({ enabled: false, connected: false, mirrored: 0 }));
  }
  useEffect(load, []);

  async function syncNow() {
    setSyncing(true);
    try {
      const result = await api<{ synced: number; failed: number; removed: number }>("/api/calendar/sync", { method: "POST" });
      if (result.failed > 0) {
        toast.warning(`${result.synced} booking${result.synced === 1 ? "" : "s"} synced, ${result.failed} failed. Try again in a minute.`);
      } else {
        toast.success(`Google Calendar is up to date. ${result.synced} upcoming booking${result.synced === 1 ? "" : "s"} synced.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not sync right now.");
    } finally {
      setSyncing(false);
      load();
    }
  }

  if (status === null) {
    return (
      <Card>
        <CardContent className="flex h-24 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></CardContent>
      </Card>
    );
  }

  if (!status.enabled) {
    return (
      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">Google Calendar</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>Google sign-in is not set up on this server yet, so calendar sync is off.</p>
          <p>
            Add <code className="rounded bg-secondary px-1.5 py-0.5 text-[12px] text-foreground">GOOGLE_CLIENT_ID</code> and{" "}
            <code className="rounded bg-secondary px-1.5 py-0.5 text-[12px] text-foreground">GOOGLE_CLIENT_SECRET</code> to the server settings and restart.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">Your Google Calendar</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start gap-2 text-sm">
            {status.connected ? (
              <>
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                <span>Connected. {status.mirrored} booking{status.mirrored === 1 ? "" : "s"} in your Praper Studio calendar.</span>
              </>
            ) : status.needsReconnect ? (
              <>
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />
                <span>Google needs your permission once more before it can add bookings to your calendar.</span>
              </>
            ) : (
              <>
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <span>Not connected. Connect with your company Google account to turn syncing on.</span>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {status.connected ? (
              <Button onClick={() => void syncNow()} disabled={syncing} className="font-semibold">
                {syncing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
                Sync my upcoming bookings
              </Button>
            ) : (
              <Button onClick={() => void signIn("google", { callbackUrl: window.location.href })} className="font-semibold">
                {status.needsReconnect ? "Reconnect Google Calendar" : "Connect Google Calendar"}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">How Sync Works</CardTitle></CardHeader>
        <CardContent>
          <ul className="list-disc space-y-1.5 pl-4 text-sm text-muted-foreground">
            <li>Each person gets a separate <span className="font-medium text-foreground">Praper Studio</span> calendar in Google, so their main calendar is never touched.</li>
            <li>Anyone who signs in or signs up with Google is synced automatically.</li>
            <li>Create, edit or cancel a booking here and the Google event follows within seconds.</li>
            <li>Events carry the title, time, gear and notes.</li>
            <li>To hide it, untick Praper Studio in Google Calendar&apos;s list of calendars.</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Trash & Data (leads, admins)                                        */
/* ------------------------------------------------------------------ */

function TrashCard({ onChanged }: { onChanged: () => void }) {
  const [items, setItems] = useState<TrashItemDTO[] | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<TrashItemDTO[]>("/api/trash")
      .then((data) => {
        if (!cancelled) setItems(data);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [onChanged]);

  async function act(item: TrashItemDTO, action: "restore" | "purge") {
    const key = `${item.kind}:${item.id}`;
    setBusyKey(key);
    try {
      await api("/api/trash", { method: "POST", body: JSON.stringify({ kind: item.kind, id: item.id, action }) });
      toast.success(action === "restore" ? `Restored "${item.label}".` : `"${item.label}" deleted for good.`);
      setItems((prev) => (prev ?? []).filter((i) => !(i.kind === item.kind && i.id === item.id)));
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't work.");
    } finally {
      setBusyKey(null);
    }
  }

  const kindLabel: Record<TrashItemDTO["kind"], string> = { booking: "Booking", asset: "Gear", type: "Type", team: "Team" };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Trash</CardTitle>
        <Hint>Deleted bookings, gear and teams wait here. Restore them, or delete them for good.</Hint>
      </CardHeader>
      <CardContent className="space-y-2">
        {items === null ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Loading</p>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
            <Undo2 className="h-7 w-7" aria-hidden />
            <p>Trash is empty.</p>
          </div>
        ) : (
          <div className="max-h-[420px] space-y-2 overflow-y-auto scrollbar-thin pr-1">
            {items.map((item) => {
              const key = `${item.kind}:${item.id}`;
              return (
                <div key={key} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border p-2.5">
                  <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground">{kindLabel[item.kind]}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{item.label}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {[item.detail, item.deletedByName ? `deleted by ${item.deletedByName}` : null, item.deletedAt ? new Date(item.deletedAt).toLocaleString() : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <Button variant="outline" size="sm" disabled={busyKey === key} onClick={() => void act(item, "restore")}>
                      <Undo2 className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Restore
                    </Button>
                    <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={busyKey === key} onClick={() => void act(item, "purge")}>
                      Delete for good
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ExportCard({ admin }: { admin: boolean }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Export</CardTitle>
        <Hint>CSV opens in any spreadsheet.{admin ? " The full backup is a JSON copy of everything." : ""}</Hint>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        <Button variant="outline" asChild>
          <a href="/api/export?area=bookings&format=csv" download><Download className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Bookings CSV</a>
        </Button>
        <Button variant="outline" asChild>
          <a href="/api/export?area=assets&format=csv" download><Download className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Gear CSV</a>
        </Button>
        <Button variant="outline" asChild>
          <a href="/api/export?area=people&format=csv" download><Download className="mr-1.5 h-3.5 w-3.5" aria-hidden /> People CSV</a>
        </Button>
        {admin ? (
          <Button asChild>
            <a href="/api/export?area=all&format=json" download><Download className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Full backup (JSON)</a>
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ImportCard({ onChanged }: { onChanged: () => void }) {
  const [area, setArea] = useState("bookings");
  const [payload, setPayload] = useState("");
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  async function importText() {
    setBusy(true);
    try {
      const result = await api<{ created: number; updated: number; errors: string[]; issuedPasswords?: Array<{ email: string; password: string }> }>("/api/import", {
        method: "POST",
        body: JSON.stringify({ area, format: "auto", payload }),
      });
      toast.success(`Imported ${result.created} new, updated ${result.updated}.`);
      if (result.issuedPasswords && result.issuedPasswords.length > 0) {
        toast.info("New passwords to hand out", { description: result.issuedPasswords.map((p) => `${p.email}: ${p.password}`).join("\n"), duration: 30000 });
      }
      if (result.errors.length > 0) toast.warning(`${result.errors.length} rows need attention`, { description: result.errors.slice(0, 3).join(" · ") });
      setPayload("");
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  async function onFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setPayload(await file.text());
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Import</CardTitle>
        <Hint>Paste CSV (a Google Sheet download works as is) or JSON. Bookings match gear and people by name; people match by email.</Hint>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={area} onValueChange={setArea}>
            <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="bookings">Bookings</SelectItem>
              <SelectItem value="assets">Gear and rooms</SelectItem>
              <SelectItem value="people">People</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={() => fileInput.current?.click()}>
            <Upload className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Choose file
          </Button>
          <input ref={fileInput} type="file" accept=".csv,.json,text/csv,application/json" className="hidden" onChange={onFile} aria-label="Choose import file" />
        </div>
        <textarea
          value={payload}
          onChange={(e) => setPayload(e.target.value)}
          className={`${TEXTAREA} min-h-40 bg-secondary/30 font-mono text-xs`}
          placeholder={"title,start,end,owner,assets,participants\nBrand shoot,2026-12-09T10:00,2026-12-09T14:00,manas@prapermedia.in,Sony A7 IV body,ravi@prapermedia.in"}
        />
        <div className="flex justify-end">
          <Button onClick={() => void importText()} disabled={busy || !payload.trim()} className="brand-gradient font-semibold text-primary-foreground">
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
            Import
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
