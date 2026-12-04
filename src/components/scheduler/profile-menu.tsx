"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, Camera, CalendarCheck2, KeyRound, Loader2, LogOut, Lock, Pencil, RefreshCw, Smile } from "lucide-react";
import { signIn, signOut } from "next-auth/react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { CalendarViewKind, SessionUser } from "@/types";
import { StickerPfp } from "./sticker";
import { PhotoCropDialog } from "./photo-crop-dialog";
import { api } from "./api";

interface ProfileMenuProps {
  user: SessionUser;
  onUpdated: () => void;
  /** "header" = name pill (top right); "rail" = face only, at the foot of the left rail. */
  variant?: "header" | "rail";
  /** Open the profile dialog straight on a section. */
  openSection?: { section: "email"; nonce: number } | null;
}

type MePrefs = {
  notifyOnAdded: boolean;
  notifyOnChanged: boolean;
  notifyOnCancelled: boolean;
  notifyReminder: boolean;
  notifyDigest: boolean;
  reminderOffsets: number[];
  googleConnected: boolean;
};

const REMINDER_CHOICES = [
  { hours: 72, label: "3 days before" },
  { hours: 24, label: "1 day before" },
  { hours: 3, label: "3 hours before" },
  { hours: 1, label: "1 hour before" },
];

export function ProfileMenu({ user, onUpdated, variant = "header", openSection }: ProfileMenuProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cropSource, setCropSource] = useState<string | null>(null);
  const [name, setName] = useState(user.name ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const [prefs, setPrefs] = useState<MePrefs | null>(null);
  const [cal, setCal] = useState<{ enabled: boolean; connected: boolean; needsReconnect?: boolean; mirrored: number } | null>(null);
  const [syncing, setSyncing] = useState(false);

  const rail = variant === "rail";
  const roleLabel = user.role === "ADMIN" ? "Admin" : user.role === "LEAD" ? "Lead" : user.role === "GUEST" ? "Guest" : "Member";

  // Load the person's email choices and calendar status when the dialog opens.
  useEffect(() => {
    if (!open) return;
    api<MePrefs>("/api/me").then(setPrefs).catch(() => undefined);
    api<{ enabled: boolean; connected: boolean; needsReconnect?: boolean; mirrored: number }>("/api/calendar/status").then(setCal).catch(() => setCal(null));
  }, [open]);

  // Opened from elsewhere (the settings cog): a new nonce opens the dialog.
  const sectionNonce = openSection?.nonce ?? 0;
  const [seenNonce, setSeenNonce] = useState(sectionNonce);
  if (sectionNonce !== seenNonce) {
    setSeenNonce(sectionNonce);
    if (sectionNonce > 0) setOpen(true);
  }

  async function savePref(body: Partial<MePrefs>, message: string) {
    setPrefs((prev) => (prev ? { ...prev, ...body } : prev));
    try {
      await api("/api/me", { method: "PATCH", body: JSON.stringify(body) });
      toast.success(message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save that.");
      api<MePrefs>("/api/me").then(setPrefs).catch(() => undefined);
    }
  }

  async function syncNow() {
    setSyncing(true);
    try {
      const r = await api<{ synced: number; failed: number }>("/api/calendar/sync", { method: "POST" });
      toast.success(r.failed ? `Synced ${r.synced}; ${r.failed} didn't go through. Try again shortly.` : `Synced ${r.synced} upcoming booking${r.synced === 1 ? "" : "s"} to Google Calendar.`);
      api<{ enabled: boolean; connected: boolean; mirrored: number }>("/api/calendar/status").then(setCal).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sync failed.");
    } finally {
      setSyncing(false);
    }
  }

  async function patch(body: Record<string, unknown>, successMessage: string) {
    setBusy(true);
    try {
      await api("/api/me", { method: "PATCH", body: JSON.stringify(body) });
      toast.success(successMessage);
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save that.");
    } finally {
      setBusy(false);
    }
  }

  async function changePassword() {
    setBusy(true);
    try {
      await api("/api/me", { method: "PATCH", body: JSON.stringify({ currentPassword, newPassword }) });
      // Every older session (this one included) ends with the change; sign
      // this device straight back in with the new password.
      await signIn("credentials", { email: user.email ?? "", password: newPassword, redirect: false });
      toast.success("Password changed. Other devices have been signed out.");
      setCurrentPassword("");
      setNewPassword("");
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not change the password.");
    } finally {
      setBusy(false);
    }
  }

  async function onFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Pick an image file.");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast.error("That picture is over 15 MB. Try a smaller one.");
      return;
    }
    // open the crop dialog; it saves a small square once they're happy
    setCropSource(URL.createObjectURL(file));
  }

  function closeCrop() {
    if (cropSource) URL.revokeObjectURL(cropSource);
    setCropSource(null);
  }

  async function saveCrop(dataUrl: string) {
    await patch({ pfp: dataUrl }, "Photo updated.");
    closeCrop();
  }

  async function switchToEmoji() {
    await patch({ pfp: null }, "Back to your emoji.");
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {rail ? (
            <button
              type="button"
              className="flex h-11 w-11 items-center justify-center rounded-xl transition-transform hover:scale-105"
              aria-label="Open your profile menu"
              title="Your profile"
            >
              <StickerPfp pfp={user.pfp} name={user.name} size={30} />
            </button>
          ) : (
            <button
              type="button"
              className="flex items-center gap-2 rounded-full border bg-card py-1 pl-1 pr-2.5 card-shadow transition-colors hover:bg-accent"
              aria-label="Open profile menu"
            >
              <StickerPfp pfp={user.pfp} name={user.name} size={28} />
              <span className="hidden min-w-0 text-left sm:block">
                <span className="block max-w-32 truncate text-[12.5px] font-semibold leading-tight">{user.name}</span>
                <span className="block text-[10px] leading-tight text-muted-foreground">{roleLabel}</span>
              </span>
            </button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent side={rail ? "right" : "bottom"} align={rail ? "end" : "end"} className="w-60">
          <DropdownMenuLabel className="flex items-center gap-2">
            <StickerPfp pfp={user.pfp} name={user.name} size={30} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{user.name}</span>
              <span className="block truncate text-xs font-normal text-muted-foreground">{user.email}</span>
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setOpen(true)}>
            <Pencil className="h-4 w-4" aria-hidden /> Edit profile
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setOpen(true)}>
            <Bell className="h-4 w-4" aria-hidden /> Email preferences
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => fileInput.current?.click()}>
            <Camera className="h-4 w-4" aria-hidden /> Change picture
          </DropdownMenuItem>
          {user.pfp ? (
            <DropdownMenuItem onSelect={() => void switchToEmoji()}>
              <Smile className="h-4 w-4" aria-hidden /> Use an emoji instead
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => signOut({ callbackUrl: window.location.origin })}>
            <LogOut className="h-4 w-4" aria-hidden /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={onFile} aria-label="Upload portrait" />
      <PhotoCropDialog source={cropSource} busy={busy} onCancel={closeCrop} onSave={(dataUrl) => void saveCrop(dataUrl)} />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto scrollbar-thin sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Your Profile</DialogTitle>
            <DialogDescription>Your email can&apos;t be changed. It&apos;s how people find and add you.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <StickerPfp pfp={user.pfp} name={user.name} size={56} />
              <div className="space-y-1">
                <Button type="button" size="sm" variant="outline" onClick={() => fileInput.current?.click()} disabled={busy}>
                  <Camera className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Upload photo
                </Button>
                {user.pfp ? (
                  <Button type="button" size="sm" variant="ghost" onClick={() => void switchToEmoji()} disabled={busy}>
                    <Smile className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Use an emoji instead
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="profile-name">Name</Label>
              <Input id="profile-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="profile-email">Email</Label>
              <div className="flex items-center gap-2">
                <Input id="profile-email" value={user.email ?? ""} disabled />
                <span className="flex items-center gap-1 whitespace-nowrap text-xs text-muted-foreground">
                  <Lock className="h-3 w-3" aria-hidden /> Locked
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="profile-default-view">Open the calendar in</Label>
              <Select
                value={user.defaultView === "year" ? "week" : user.defaultView ?? "week"}
                onValueChange={(next) => void patch({ defaultView: next }, `The calendar now opens in ${next} view.`)}
              >
                <SelectTrigger id="profile-default-view">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["week", "day", "month"] as CalendarViewKind[]).map((kind) => (
                    <SelectItem key={kind} value={kind} className="capitalize">
                      {kind} view
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Only for you, not the whole studio.</p>
            </div>

            <div className="rounded-lg border p-3" id="email-preferences">
              <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold">
                <Bell className="h-4 w-4 text-primary" aria-hidden /> Email Preferences
              </div>
              <p className="mb-3 text-xs text-muted-foreground">Choose which emails you get. The bell in the app always shows everything.</p>
              {prefs ? (
                <div className="space-y-2.5">
                  {(
                    [
                      ["notifyOnAdded", "Someone adds me to a booking"],
                      ["notifyOnChanged", "A booking I'm on changes (time, gear, people)"],
                      ["notifyOnCancelled", "A booking I'm on is cancelled"],
                      ["notifyReminder", "Reminders before my bookings"],
                      ["notifyDigest", "Morning email with my day's bookings"],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center justify-between gap-3 text-sm">
                      <span>{label}</span>
                      <Switch
                        checked={prefs[key]}
                        onCheckedChange={(checked) => void savePref({ [key]: checked }, checked ? "Turned on." : "Turned off.")}
                        aria-label={label}
                      />
                    </label>
                  ))}
                  {prefs.notifyReminder ? (
                    <div className="pt-1">
                      <p className="mb-1.5 text-xs font-medium text-muted-foreground">Remind me</p>
                      <div className="flex flex-wrap gap-1.5">
                        {REMINDER_CHOICES.map((choice) => {
                          const on = prefs.reminderOffsets.includes(choice.hours);
                          return (
                            <button
                              key={choice.hours}
                              type="button"
                              aria-pressed={on}
                              onClick={() => {
                                const next = on ? prefs.reminderOffsets.filter((h) => h !== choice.hours) : [...prefs.reminderOffsets, choice.hours];
                                if (next.length === 0) {
                                  toast.message("Keep at least one reminder, or switch reminders off above.");
                                  return;
                                }
                                void savePref({ reminderOffsets: next.sort((x, y) => y - x) }, "Reminder times saved.");
                              }}
                              className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                                on ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:bg-secondary"
                              }`}
                            >
                              {choice.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden />
              )}
            </div>

            {cal?.enabled ? (
              <div className="rounded-lg border p-3">
                <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold">
                  <CalendarCheck2 className="h-4 w-4 text-primary" aria-hidden /> Google Calendar
                </div>
                {cal.connected ? (
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm text-muted-foreground">
                      <span className="mr-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 text-[10px] text-white" aria-hidden>
                        ✓
                      </span>
                      Synced to your &quot;Praper Studio&quot; calendar. {cal.mirrored} booking{cal.mirrored === 1 ? "" : "s"} mirrored.
                    </p>
                    <Button type="button" size="sm" variant="outline" onClick={() => void syncNow()} disabled={syncing}>
                      {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden />}
                      <span className="ml-1">Sync now</span>
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm text-muted-foreground">
                      {cal.needsReconnect ? "Google needs your permission again to keep your calendar in sync." : "Sign in with Google once to sync your bookings to Google Calendar."}
                    </p>
                    <Button type="button" size="sm" onClick={() => void signIn("google", { callbackUrl: "/" })}>
                      {cal.needsReconnect ? "Reconnect" : "Connect"}
                    </Button>
                  </div>
                )}
              </div>
            ) : null}

            <details className="rounded-lg border p-3">
              <summary className="cursor-pointer text-sm font-medium">
                <KeyRound className="mr-1 inline h-3.5 w-3.5" aria-hidden /> Change password
              </summary>
              <div className="mt-3 space-y-2">
                <Input
                  type="password"
                  placeholder="Current password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
                <Input
                  type="password"
                  placeholder="New password (8+ characters)"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || !currentPassword || newPassword.length < 8}
                  onClick={() => void changePassword()}
                >
                  {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                  Update password
                </Button>
              </div>
            </details>
          </div>
          <DialogFooter>
            <Button
              onClick={() =>
                void patch({ name }, "Profile saved.").then(() => setOpen(false))
              }
              disabled={busy || !name.trim() || name === user.name}
            >
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              Save profile
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

