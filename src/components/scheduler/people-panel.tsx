"use client";

// People: everyone with an account, their team, their role and their
// powers. Columns line up row to row. Roles:
//   Admin   everything, including email, security, Google Calendar, logs.
//   Lead    everything except those core settings; can't change admins.
//   Member  books, and edits bookings they made or are on. Admins can
//           hand a member extra powers one at a time.
//   Guest   looks only (calendar, gear, pulse). Google sign-ups start here.

import { useEffect, useRef, useState } from "react";
import { Download, KeyRound, Loader2, Mail, ShieldCheck, Trash2, Upload, UserPlus } from "lucide-react";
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
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { teamColor } from "@/lib/colors";
import { StickerPfp } from "./sticker";
import { api } from "./api";
import type { Role, SessionUser, TeamDTO, UserDTO } from "@/types";

interface PeoplePanelProps {
  self: SessionUser;
  refreshKey: number;
  onChanged: () => void;
  /** Search "Open": scroll to and highlight this person. */
  focus?: { id: string; nonce: number } | null;
}

const ROLE_LABEL: Record<Role, string> = { ADMIN: "Admin", LEAD: "Lead", MEMBER: "Member", GUEST: "Guest" };
const GRID = "grid grid-cols-[minmax(0,1fr)_132px_112px_112px_36px] items-center gap-3";

export function PeoplePanel({ self, refreshKey, onChanged, focus }: PeoplePanelProps) {
  const selfId = self.id ?? "";
  const actorIsAdmin = self.role === "ADMIN";
  const [people, setPeople] = useState<UserDTO[] | null>(null);
  const [teams, setTeams] = useState<TeamDTO[]>([]);
  const [inviting, setInviting] = useState(false);
  const [permissionsFor, setPermissionsFor] = useState<UserDTO | null>(null);
  const [removing, setRemoving] = useState<UserDTO | null>(null);
  const [resetting, setResetting] = useState<UserDTO | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [highlight, setHighlight] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api<UserDTO[]>("/api/users"), api<TeamDTO[]>("/api/teams")])
      .then(([peopleData, teamsData]) => {
        if (cancelled) return;
        setPeople(peopleData);
        setTeams(teamsData);
      })
      .catch(() => {
        if (!cancelled) setPeople([]);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const focusNonce = focus?.nonce ?? 0;
  useEffect(() => {
    if (!focus || focusNonce === 0 || !people) return;
    const el = document.getElementById(`person-${focus.id}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    const t1 = setTimeout(() => setHighlight(focus.id), 0);
    const t2 = setTimeout(() => setHighlight(null), 2400);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusNonce, people]);

  async function patchUser(id: string, body: Record<string, unknown>, message: string) {
    try {
      await api(`/api/users/${id}`, { method: "PATCH", body: JSON.stringify(body) });
      toast.success(message);
      onChanged();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save that.");
      return false;
    }
  }

  async function remove(user: UserDTO) {
    try {
      await api(`/api/users/${user.id}`, { method: "DELETE" });
      toast.success(`${user.name} removed.`);
      setRemoving(null);
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove that account.");
    }
  }

  async function onImportFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const result = await api<{ created: number; updated: number; errors: string[]; issuedPasswords: Array<{ email: string; password: string }> }>("/api/import", {
        method: "POST",
        body: JSON.stringify({ area: "people", format: "csv", payload: text }),
      });
      toast.success(`Imported ${result.created} new, updated ${result.updated}.`);
      if (result.issuedPasswords.length > 0) {
        toast.info(`${result.issuedPasswords.length} new password${result.issuedPasswords.length === 1 ? "" : "s"} to hand out`, {
          description: result.issuedPasswords.map((p) => `${p.email}: ${p.password}`).join("\n"),
          duration: 30000,
        });
      }
      if (result.errors.length > 0) toast.warning(`${result.errors.length} rows need attention`, { description: result.errors.slice(0, 3).join(" · ") });
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Import failed.");
    }
  }

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div>
          <h1 className="font-display text-[26px] font-bold tracking-tight">People</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">{people ? `${people.length} accounts` : "Loading"}</p>
        </div>
        <div className="flex-1" />
        <Button variant="outline" size="sm" asChild>
          <a href="/api/export?area=people&format=csv" download>
            <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Export
          </a>
        </Button>
        <Button variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
          <Upload className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Import CSV
        </Button>
        <Button size="sm" onClick={() => setInviting(true)}>
          <UserPlus className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Add person
        </Button>
      </div>
      <input ref={fileInput} type="file" accept=".csv,text/csv" className="hidden" onChange={onImportFile} aria-label="Import people CSV" />

      <div className="overflow-hidden rounded-2xl border bg-card card-shadow">
        <div className={`${GRID} border-b bg-secondary/50 px-4 py-2.5 text-[12px] font-semibold text-muted-foreground`}>
          <span>Name</span>
          <span>Team</span>
          <span>Role</span>
          <span>Powers</span>
          <span className="sr-only">More</span>
        </div>
        {people === null ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden />
          </div>
        ) : (
          people.map((person) => {
            const locked = !actorIsAdmin && person.role === "ADMIN"; // leads can't touch admins
            const isSelf = person.id === selfId;
            return (
              <div
                key={person.id}
                id={`person-${person.id}`}
                className={`${GRID} border-b px-4 py-3 transition-colors last:border-b-0 ${highlight === person.id ? "bg-[var(--red-tint)]" : "hover:bg-secondary/40"}`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <StickerPfp pfp={person.pfp} name={person.name} size={34} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[14px] font-semibold">{person.name}</span>
                      {isSelf ? <span className="text-[11px] text-muted-foreground">(you)</span> : null}
                    </div>
                    <div className="flex items-center gap-1 truncate text-[12px] text-muted-foreground">
                      {person.email}
                      <KeyRound className="h-3 w-3 shrink-0" aria-label="Email can't be changed" />
                    </div>
                  </div>
                </div>

                <Select
                  value={person.teamId ?? undefined}
                  onValueChange={(value) => void patchUser(person.id, { teamId: value }, `${person.name} moved to ${teams.find((t) => t.id === value)?.name ?? "a new team"}.`)}
                  disabled={locked}
                >
                  <SelectTrigger className="h-9 w-full text-[13px]" aria-label={`Team for ${person.name}`}>
                    <SelectValue placeholder="Pick a team" />
                  </SelectTrigger>
                  <SelectContent>
                    {teams.map((team) => (
                      <SelectItem key={team.id} value={team.id}>
                        <span className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: teamColor(team.name) }} />
                        {team.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value={person.role}
                  onValueChange={(value) => void patchUser(person.id, { role: value }, `${person.name} is now ${ROLE_LABEL[value as Role].toLowerCase()}.`)}
                  disabled={isSelf || locked}
                >
                  <SelectTrigger className="h-9 w-full text-[13px]" aria-label={`Role for ${person.name}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MEMBER">Member</SelectItem>
                    <SelectItem value="LEAD">Lead</SelectItem>
                    {actorIsAdmin ? <SelectItem value="ADMIN">Admin</SelectItem> : null}
                    <SelectItem value="GUEST">Guest</SelectItem>
                  </SelectContent>
                </Select>

                <Button variant="outline" size="sm" className="h-9 w-full" onClick={() => setPermissionsFor(person)} disabled={locked}>
                  <ShieldCheck className="mr-1 h-3.5 w-3.5" aria-hidden />
                  Powers
                </Button>

                {!isSelf && !locked ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" className="h-9 w-9 px-0 text-muted-foreground" aria-label={`More for ${person.name}`}>
                        •••
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onSelect={() =>
                          void api(`/api/users/${person.id}`, { method: "PATCH", body: JSON.stringify({ sendReset: true }) })
                            .then(() => toast.success(`Reset link emailed to ${person.email}.`))
                            .catch((err) => toast.error(err instanceof Error ? err.message : "Could not send the email."))
                        }
                      >
                        <Mail className="h-4 w-4" aria-hidden /> Email a reset link
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => {
                          setResetting(person);
                          setNewPassword("");
                        }}
                      >
                        <KeyRound className="h-4 w-4" aria-hidden /> Set a temporary password
                      </DropdownMenuItem>
                      <DropdownMenuItem className="text-destructive" onSelect={() => setRemoving(person)}>
                        <Trash2 className="h-4 w-4" aria-hidden /> Remove account
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <span />
                )}
              </div>
            );
          })
        )}
      </div>

      {inviting ? (
        <InviteDialog
          teams={teams}
          actorIsAdmin={actorIsAdmin}
          onOpenChange={(open) => (open ? null : setInviting(false))}
          onSaved={() => {
            setInviting(false);
            onChanged();
          }}
        />
      ) : null}

      {permissionsFor ? (
        <PermissionsDialog
          person={permissionsFor}
          selfId={selfId}
          actorIsAdmin={actorIsAdmin}
          onOpenChange={(open) => (open ? null : setPermissionsFor(null))}
          onToggle={(flag, value) => {
            void patchUser(permissionsFor.id, { [flag]: value }, `${permissionsFor.name}'s powers updated.`);
            setPermissionsFor({ ...permissionsFor, [flag]: value });
          }}
        />
      ) : null}

      <Dialog open={Boolean(removing)} onOpenChange={(open) => (open ? null : setRemoving(null))}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Remove {removing?.name}?</DialogTitle>
            <DialogDescription>Their sign-in stops working straight away. People who hold bookings can&apos;t be removed until those are cancelled.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)}>
              Keep
            </Button>
            <Button variant="destructive" onClick={() => removing && void remove(removing)}>
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(resetting)} onOpenChange={(open) => (open ? null : setResetting(null))}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Temporary Password for {resetting?.name}</DialogTitle>
            <DialogDescription>Type a temporary password and share it with them privately. They can change it from their profile. Their other sessions end.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="reset-password">Temporary password</Label>
            <Input id="reset-password" type="text" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={8} maxLength={256} placeholder="At least 8 characters" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetting(null)}>
              Cancel
            </Button>
            <Button
              disabled={newPassword.length < 8}
              onClick={() => resetting && void patchUser(resetting.id, { password: newPassword }, "Password reset.").then((ok) => ok && setResetting(null))}
            >
              Set password
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const PERMISSIONS: Array<{ flag: "canManageAssets" | "canManageBookings" | "canManagePeople" | "canManageSettings"; title: string; description: string; adminOnly?: boolean }> = [
  { flag: "canManageBookings", title: "Manage all bookings", description: "Edit or cancel any booking, not only ones they're on." },
  { flag: "canManageAssets", title: "Manage gear and rooms", description: "Add, edit and remove gear, import a gear sheet." },
  { flag: "canManagePeople", title: "Manage people", description: "Add accounts, set teams and roles. Never admins." },
  { flag: "canManageSettings", title: "Change general settings", description: "Teams, booking rules, Trash and Export/Import.", adminOnly: true },
];

function PermissionsDialog({
  person,
  selfId,
  actorIsAdmin,
  onOpenChange,
  onToggle,
}: {
  person: UserDTO;
  selfId: string;
  actorIsAdmin: boolean;
  onOpenChange: (open: boolean) => void;
  onToggle: (flag: (typeof PERMISSIONS)[number]["flag"], value: boolean) => void;
}) {
  const byRole = person.role === "ADMIN" || person.role === "LEAD";
  const guest = person.role === "GUEST";
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Powers for {person.name}</DialogTitle>
          <DialogDescription>
            {person.role === "ADMIN"
              ? "Admins can do everything, including email, security, Google Calendar and the logs."
              : person.role === "LEAD"
                ? "Leads can do everything an admin does except email, security, Google Calendar and the logs, and they can't change admins."
                : guest
                  ? "Guests can look at the calendar, gear and pulse, but can't book. Make them a member to let them book."
                  : "Members can book and edit bookings they made or are on. Give extra powers one at a time; each applies straight away."}
          </DialogDescription>
        </DialogHeader>
        <div className="divide-y rounded-xl border">
          {PERMISSIONS.map((permission) => (
            <label key={permission.flag} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3.5 py-3">
              <span>
                <span className="block text-[14px] font-medium">{permission.title}</span>
                <span className="block text-[12px] text-muted-foreground">{permission.description}</span>
              </span>
              <Switch
                checked={byRole ? true : guest ? false : Boolean(person[permission.flag])}
                disabled={byRole || guest || person.id === selfId || (permission.adminOnly && !actorIsAdmin)}
                onCheckedChange={(checked) => onToggle(permission.flag, checked)}
                aria-label={permission.title}
              />
            </label>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function InviteDialog({
  teams,
  actorIsAdmin,
  onOpenChange,
  onSaved,
}: {
  teams: TeamDTO[];
  actorIsAdmin: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [sendInvite, setSendInvite] = useState(true);
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("MEMBER");
  const [teamId, setTeamId] = useState<string | undefined>(teams.find((t) => t.name === "Guest")?.id);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await api<{ id: string; inviteSent?: boolean }>("/api/users", {
        method: "POST",
        body: JSON.stringify({ name, email, role, teamId: teamId ?? null, sendInvite, ...(sendInvite ? {} : { password }) }),
      });
      toast.success(
        sendInvite
          ? result.inviteSent
            ? `${name} is added. An invite to set their password is on its way to ${email}.`
            : `${name} is added, but the invite email didn't go out. Check the Outbox.`
          : `${name} is added. Share their password privately.`,
      );
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add that person.");
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add a Person</DialogTitle>
          <DialogDescription>Their email becomes their permanent sign-in. They can also sign in with Google using the same address.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="invite-name">Name</Label>
            <Input id="invite-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="invite-email">Email</Label>
            <Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="name@prapermedia.in" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Team</Label>
              <Select value={teamId} onValueChange={setTeamId}>
                <SelectTrigger>
                  <SelectValue placeholder="Pick a team" />
                </SelectTrigger>
                <SelectContent>
                  {teams.map((team) => (
                    <SelectItem key={team.id} value={team.id}>
                      {team.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select value={role} onValueChange={(value) => setRole(value as Role)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MEMBER">Member</SelectItem>
                  <SelectItem value="LEAD">Lead</SelectItem>
                  {actorIsAdmin ? <SelectItem value="ADMIN">Admin</SelectItem> : null}
                  <SelectItem value="GUEST">Guest</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <label className="flex items-center justify-between gap-3 rounded-xl border p-3 text-[13.5px]">
            <span>
              <span className="block font-medium">Email them an invite</span>
              <span className="block text-[12px] text-muted-foreground">They get a link to set their own password (valid 3 days).</span>
            </span>
            <Switch checked={sendInvite} onCheckedChange={setSendInvite} aria-label="Email them an invite" />
          </label>
          {!sendInvite ? (
            <div className="space-y-1.5">
              <Label htmlFor="invite-password">Starting password</Label>
              <Input id="invite-password" type="text" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} maxLength={256} placeholder="8+ characters" />
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              Add person
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
