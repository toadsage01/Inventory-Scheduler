"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Lock, CalendarPlus, Search, Users } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  AssetDTO,
  BookingDTO,
  CheckResult,
  ConflictInfo,
  PublicSettings,
  UserDTO,
} from "@/types";
import { addDays, prettyDuration, prettyStampRange, todayDatePart } from "@/lib/time";
import { BOOKING_COLORS } from "@/lib/colors";
import { StickerPfp } from "./sticker";
import { api, ApiError } from "./api";

interface BookingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  assets: AssetDTO[];
  people: UserDTO[];
  settings: PublicSettings;
  booking?: BookingDTO | null; // present → edit mode
  defaultStart: string;
  defaultEnd: string;
  /** Bookings in the visible calendar range — powers the taken-colour dots. */
  rangeBookings: BookingDTO[];
  onSaved: () => void;
}

export function BookingDialog(props: BookingDialogProps) {
  // Keep the form mounted through the close animation (260ms > the 200ms
  // exit) so the dialog never flashes as an empty white box.
  const [holdForm, setHoldForm] = useState(props.open);
  // Render-time adjustment (the React-recommended derive-on-prop-change
  // pattern): opening holds the form immediately, with no cascading effect.
  const [prevOpen, setPrevOpen] = useState(props.open);
  if (props.open !== prevOpen) {
    setPrevOpen(props.open);
    if (props.open) setHoldForm(true);
  }
  useEffect(() => {
    if (props.open) return;
    const timer = setTimeout(() => setHoldForm(false), 260);
    return () => clearTimeout(timer);
  }, [props.open]);

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[92vh] gap-3 overflow-y-auto scrollbar-thin sm:max-w-xl">
        {holdForm ? (
          <BookingForm {...props} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Every quarter hour of the day, plus any exact times in use (like "now"). */
function timeOptions(extra: string[]): string[] {
  const out = new Set<string>();
  for (let minute = 0; minute <= 23 * 60 + 45; minute += 15) {
    out.add(`${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`);
  }
  for (const t of extra) if (/^\d{2}:\d{2}$/.test(t)) out.add(t);
  return [...out].sort();
}

// Mounted fresh every time the dialog opens, so state always starts from
// the caller's defaults — no reset effects needed.
function BookingForm({
  assets,
  people,
  settings,
  booking,
  defaultStart,
  defaultEnd,
  rangeBookings,
  onOpenChange,
  onSaved,
}: BookingDialogProps) {
  const editing = Boolean(booking);
  // the defaults (often "now" and half an hour later) are always in the list
  const times = useMemo(
    () => timeOptions([booking?.start.slice(11, 16) ?? defaultStart.slice(11, 16), booking?.end.slice(11, 16) ?? defaultEnd.slice(11, 16)]),
    [booking, defaultStart, defaultEnd],
  );
  const activeAssets = assets.filter((asset) => asset.active);

  const [title, setTitle] = useState(booking?.title ?? "");
  const [startDate, setStartDate] = useState(booking?.start.slice(0, 10) ?? defaultStart.slice(0, 10));
  const [startTime, setStartTime] = useState(booking?.start.slice(11, 16) ?? defaultStart.slice(11, 16));
  const [endDate, setEndDate] = useState(booking?.end.slice(0, 10) ?? defaultEnd.slice(0, 10));
  const [endTime, setEndTime] = useState(booking?.end.slice(11, 16) ?? defaultEnd.slice(11, 16));
  const [assetIds, setAssetIds] = useState<Set<string>>(new Set(booking?.assets.map((a) => a.id) ?? []));
  const [participantIds, setParticipantIds] = useState<Set<string>>(new Set(booking?.participants.map((p) => p.id) ?? []));
  const [notes, setNotes] = useState(booking?.notes ?? "");
  // "" = Auto: the booking wears its team's colour. Otherwise a #rrggbb
  // swatch from the palette below.
  const [color, setColor] = useState<string>(booking?.color ?? "");
  const [assetSearch, setAssetSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<ConflictInfo | null>(null);
  const [pendingCheck, setPendingCheck] = useState<CheckResult | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const startStamp = `${startDate}T${startTime}`;
  const endStamp = `${endDate}T${endTime}`;
  const duration = startStamp < endStamp ? prettyDuration(startStamp, endStamp) : null;
  const multiDay = startDate !== endDate;

  // Colours already worn by overlapping bookings — shown as taken so two
  // neighbours never share a hue. Only explicit colours count; Auto books
  // keep following their type colour.
  const takenColors = useMemo(() => {
    const taken = new Map<string, string>();
    for (const other of rangeBookings) {
      if (!other.color || other.id === booking?.id) continue;
      if (other.start < endStamp && other.end > startStamp) {
        taken.set(other.color.toLowerCase(), other.title);
      }
    }
    return taken;
  }, [rangeBookings, booking?.id, startStamp, endStamp]);

  // Gear already booked by someone else for the chosen time. Starts from
  // what the calendar has loaded and refreshes from the server whenever
  // the time changes, so items outside the visible range are caught too.
  const [windowBookings, setWindowBookings] = useState<BookingDTO[]>(rangeBookings);
  useEffect(() => {
    if (startStamp >= endStamp) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api<BookingDTO[]>(`/api/bookings?from=${encodeURIComponent(startStamp)}&to=${encodeURIComponent(endStamp)}`)
        .then((list) => {
          if (!cancelled) setWindowBookings(list);
        })
        .catch(() => undefined);
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [startStamp, endStamp]);
  const takenGear = useMemo(() => {
    const taken = new Map<string, { title: string; ownerName: string }>();
    for (const other of windowBookings) {
      if (other.id === booking?.id || other.start >= endStamp || other.end <= startStamp) continue;
      for (const a of other.assets) taken.set(a.id, { title: other.title, ownerName: other.ownerName });
    }
    return taken;
  }, [windowBookings, booking?.id, startStamp, endStamp]);

  function toggleAsset(id: string) {
    setConflict(null);
    setAssetIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleParticipant(id: string) {
    setParticipantIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setErrorText(null);
    setConflict(null);
    if (!title.trim()) {
      setErrorText("Give the booking a title first.");
      return;
    }
    if (startStamp >= endStamp) {
      setErrorText("The end must be after the start.");
      return;
    }
    setBusy(true);
    try {
      const check = await api<CheckResult>("/api/bookings/check", {
        method: "POST",
        body: JSON.stringify({
          start: startStamp,
          end: endStamp,
          assetIds: [...assetIds],
          participantIds: [...participantIds],
          excludeId: booking?.id,
        }),
      });
      if (check.assetConflicts.length > 0) {
        // The server will hard-block anyway; surface it now in one step.
        const c = check.assetConflicts[0];
        setConflict({
          assetName: c.assetName,
          userName: c.userName,
          teamName: c.teamName,
          title: c.title,
          start: c.start,
          end: c.end,
        });
        setBusy(false);
        return;
      }
      if (check.participantConflicts.length > 0) {
        setPendingCheck(check);
        setBusy(false);
        return;
      }
      await save();
    } catch (err) {
      handleError(err);
      setBusy(false);
    }
  }

  async function save() {
    setPendingCheck(null);
    setBusy(true);
    try {
      const payload = {
        title: title.trim(),
        // booking types are retired from the UI; an edit keeps whatever was there
        typeId: booking?.typeId ?? null,
        start: startStamp,
        end: endStamp,
        notes: notes.trim() || null,
        color: color || null,
        assetIds: [...assetIds],
        participantIds: [...participantIds],
      };
      if (editing && booking) {
        await api(`/api/bookings/${booking.id}`, { method: "PATCH", body: JSON.stringify(payload) });
        toast.success("Booking updated.");
      } else {
        await api("/api/bookings", { method: "POST", body: JSON.stringify(payload) });
        toast.success(`Booked: ${title.trim()}, ${prettyStampRange(startStamp, endStamp)}`);
      }
      onOpenChange(false);
      onSaved();
    } catch (err) {
      handleError(err);
      setBusy(false);
    }
  }

  function handleError(err: unknown) {
    if (err instanceof ApiError && err.data.conflict) {
      setConflict(err.data.conflict as ConflictInfo);
    } else {
      setErrorText(err instanceof Error ? err.message : "Could not save the booking.");
    }
  }

  const groupedAssets = useMemo(() => {
    const needle = assetSearch.trim().toLowerCase();
    const filtered = activeAssets.filter(
      (asset) =>
        !needle ||
        asset.name.toLowerCase().includes(needle) ||
        asset.category.toLowerCase().includes(needle) ||
        (asset.tag ?? "").toLowerCase().includes(needle),
    );
    const groups = new Map<string, AssetDTO[]>();
    for (const asset of filtered) {
      const list = groups.get(asset.category) ?? [];
      list.push(asset);
      groups.set(asset.category, list);
    }
    return [...groups.entries()];
  }, [activeAssets, assetSearch]);

  const invitedPeople = people.filter((p) => participantIds.has(p.id));

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2.5 font-display text-[19px] font-bold tracking-tight">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] text-white"
            style={{ background: "var(--primary)", boxShadow: "0 12px 26px -8px rgba(231, 59, 69, 0.6)" }}
            aria-hidden
          >
            <CalendarPlus className="h-4.5 w-4.5" />
          </span>
          {editing ? "Edit Booking" : "New Booking"}
        </DialogTitle>
        <DialogDescription className="pl-[50px] text-[12.5px]">
          {editing ? "Change anything. Gear is checked again when you save." : "Gear and room clashes are checked when you save."}
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="min-w-0 space-y-3">
        <div className="space-y-2">
          <Label htmlFor="booking-title" className="label-mono flex-wrap gap-x-0 text-[11.5px] text-muted-foreground">Title</Label>
          <Input
            id="booking-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Brand shoot, studio day 1"
            maxLength={120}
            required
          />
        </div>

        <div className="space-y-2">
          <Label className="label-mono flex-wrap gap-x-0 text-[11.5px] text-muted-foreground">
            Colour
            <span className="ml-1.5 font-normal">Faded colours are already used by bookings at the same time</span>
          </Label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setColor("")}
              title="Auto: use the team's colour"
              aria-label="Auto colour"
              aria-pressed={color === ""}
              className={`flex h-7 w-7 items-center justify-center rounded-full brand-gradient text-[10px] font-bold text-white transition-transform ${
                color === "" ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : "opacity-70 hover:opacity-100"
              }`}
            >
              A
            </button>
            {BOOKING_COLORS.map((swatch) => {
              const takenBy = takenColors.get(swatch);
              const isTaken = Boolean(takenBy) && color !== swatch;
              return (
                <button
                  key={swatch}
                  type="button"
                  disabled={isTaken}
                  onClick={() => setColor(swatch)}
                  title={takenBy ? `Used by "${takenBy}"` : swatch}
                  aria-label={isTaken ? `Colour ${swatch} taken` : `Colour ${swatch}`}
                  aria-pressed={color === swatch}
                  className={`h-7 w-7 rounded-full transition-transform ${
                    isTaken ? "cursor-not-allowed opacity-25" : "hover:scale-110"
                  } ${color === swatch ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""}`}
                  style={{ background: swatch }}
                />
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <Label htmlFor="booking-start-date" className="label-mono flex-wrap gap-x-0 text-[11.5px] text-muted-foreground">From</Label>
            <div className="flex gap-2">
              <Input
                id="booking-start-date"
                type="date"
                value={startDate}
                min={addDays(todayDatePart(), -370)}
                max={addDays(todayDatePart(), settings.maxAdvanceDays)}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  if (endDate < e.target.value) setEndDate(e.target.value);
                }}
                className="w-full min-w-0"
                required
              />
              <Select value={startTime} onValueChange={setStartTime}>
                <SelectTrigger className="w-[108px] shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">{times.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="booking-end-date" className="label-mono flex-wrap gap-x-0 text-[11.5px] text-muted-foreground">
              Until
              <span className="ml-1.5 font-normal">{duration ? (multiDay ? `${duration}, over several days` : duration) : "Ends before it starts"}</span>
            </Label>
            <div className="flex gap-2">
              <Input
                id="booking-end-date"
                type="date"
                value={endDate}
                min={startDate}
                max={addDays(startDate, settings.maxBookingDays - 1)}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full min-w-0"
                required
              />
              <Select value={endTime} onValueChange={setEndTime}>
                <SelectTrigger className="w-[108px] shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">{times.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <Label className="label-mono flex-wrap gap-x-0 text-[11.5px] text-muted-foreground">
            Gear and rooms
            {assetIds.size > 0 ? <span className="ml-1.5 font-normal">{assetIds.size} selected</span> : null}
          </Label>
          <div className="rounded-md border">
            <div className="flex items-center gap-2 border-b px-3 py-2">
              <Search className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
              <input
                value={assetSearch}
                onChange={(e) => setAssetSearch(e.target.value)}
                placeholder="Search gear, rooms, tags"
                className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                aria-label="Search gear"
              />
            </div>
            {/* relative: Radix checkboxes render a hidden absolutely positioned
                input; without a positioned scroller those inputs stretched the
                whole dialog by thousands of pixels (the "endless blank space") */}
            <div className="relative max-h-52 overflow-y-auto scrollbar-thin p-1">
              {groupedAssets.length === 0 ? (
                <p className="px-2 py-4 text-center text-sm text-muted-foreground">Nothing matches that search.</p>
              ) : (
                groupedAssets.map(([category, list]) => (
                  <div key={category}>
                    <div className="px-2 pb-1 pt-2 text-[11.5px] font-bold text-muted-foreground">{category}</div>
                    {list.map((asset) => {
                      const held = takenGear.get(asset.id);
                      // already booked for this time: can't be picked (but can be unticked)
                      const locked = Boolean(held) && !assetIds.has(asset.id);
                      return (
                        <label
                          key={asset.id}
                          className={`flex items-center gap-2 rounded px-2 py-1.5 text-sm ${locked ? "cursor-not-allowed" : "cursor-pointer hover:bg-accent"}`}
                          title={held ? `Booked by ${held.ownerName} for "${held.title}"` : undefined}
                        >
                          <Checkbox checked={assetIds.has(asset.id)} disabled={locked} onCheckedChange={() => toggleAsset(asset.id)} />
                          <span className={`min-w-0 flex-1 truncate ${locked ? "text-muted-foreground line-through decoration-muted-foreground/50" : ""}`}>{asset.name}</span>
                          {held ? (
                            <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10.5px] font-semibold text-primary">Booked</span>
                          ) : asset.tag ? (
                            <span className="text-[10px] text-muted-foreground">{asset.tag}</span>
                          ) : null}
                        </label>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <Label className="label-mono flex-wrap gap-x-0 text-[11.5px] text-muted-foreground">
            <Users className="mr-1 inline h-3 w-3" aria-hidden />
            Crew
            <span className="ml-1.5 font-normal">They&apos;re notified when added</span>
          </Label>
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="outline" className="h-auto w-full flex-wrap justify-start gap-1 py-1.5 text-left font-normal">
                {invitedPeople.length === 0 ? (
                  <span className="text-muted-foreground">Add teammates</span>
                ) : (
                  invitedPeople.map((person) => (
                    <span key={person.id} className="flex items-center gap-1 rounded-full border bg-secondary/60 py-0.5 pl-0.5 pr-2 text-xs">
                      <StickerPfp pfp={person.pfp} name={person.name} size={18} />
                      {person.name}
                    </span>
                  ))
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-72 p-1">
              <div className="relative max-h-64 overflow-y-auto scrollbar-thin">
                {people.map((person) => (
                  <label key={person.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-accent">
                    <Checkbox checked={participantIds.has(person.id)} onCheckedChange={() => toggleParticipant(person.id)} />
                    <StickerPfp pfp={person.pfp} name={person.name} size={22} />
                    <span className="min-w-0 flex-1 truncate">{person.name}</span>
                    {person.teamName ? <span className="text-[10px] text-muted-foreground">{person.teamName}</span> : null}
                  </label>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        </div>

        <div className="space-y-2">
          <Label htmlFor="booking-notes" className="label-mono flex-wrap gap-x-0 text-[11.5px] text-muted-foreground">
            Notes <span className="font-normal">(optional, drag the corner to make it bigger)</span>
          </Label>
          <textarea
            id="booking-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Client, call sheet, anything the crew needs"
            maxLength={500}
            rows={3}
            className="min-h-[76px] max-h-[360px] w-full resize-y rounded-md border bg-transparent px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
        </div>

        {conflict ? (
          <Alert variant="destructive">
            <Lock className="h-4 w-4" aria-hidden />
            <AlertTitle>That window is taken</AlertTitle>
            <AlertDescription>
              &quot;{conflict.assetName}&quot; is booked by {conflict.userName}
              {conflict.teamName ? ` (${conflict.teamName})` : ""} for &quot;{conflict.title}&quot;, {prettyStampRange(conflict.start, conflict.end)}. Pick another time or other gear, or talk to them.
            </AlertDescription>
          </Alert>
        ) : null}
        {pendingCheck ? (
          <Alert>
            <AlertTitle>Some people are already booked then</AlertTitle>
            <AlertDescription className="space-y-1">
              {pendingCheck.participantConflicts.map((p) => (
                <div key={p.userId}>
                  <strong>{p.name}</strong>: {p.bookings.map((b) => `"${b.title}" ${prettyStampRange(b.start, b.end)}`).join(", ")}
                </div>
              ))}
              <p className="pt-1">Overlap for people is allowed (they can float between setups). Add them anyway?</p>
            </AlertDescription>
            <div className="mt-3 flex gap-2">
              <Button type="button" size="sm" onClick={() => void save()} disabled={busy}>
                Add anyway
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setPendingCheck(null)}>
                Go back
              </Button>
            </div>
          </Alert>
        ) : null}
        {errorText ? (
          <Alert variant="destructive">
            <AlertDescription>{errorText}</AlertDescription>
          </Alert>
        ) : null}

        <DialogFooter className="items-center sm:justify-between">
          <span className="label-mono order-last text-[11px] text-muted-foreground sm:order-first">Booked gear is locked for everyone else</span>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy} style={{ boxShadow: "0 10px 26px -8px rgba(231, 59, 69, 0.6)" }}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              {editing ? "Save changes" : "Book it"}
            </Button>
          </div>
        </DialogFooter>
      </form>
    </>
  );
}
