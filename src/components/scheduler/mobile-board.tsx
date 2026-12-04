"use client";

// The phone's booking board ("praper · on the go"): the week strip, the big
// day header, tinted booking cards, the red now-rule and the gear handoff
// banner. Phones only: laptops keep the time grids in calendar-view.tsx.
//
// Times are naive studio-wall stamps ("2026-12-04T13:42"); they are only
// ever sliced for display, never fed through the browser's clock.

import { useMemo, useRef, useState, type ReactNode } from "react";
import { Clock, X } from "lucide-react";
import { toast } from "sonner";
import type { BookingDTO } from "@/types";
import { addDays, prettyDate, prettyTime, weekdayIndex, weekdayShort } from "@/lib/time";
import { bookingColor } from "@/lib/colors";
import { StickerPfp } from "./sticker";
import { api } from "./api";

type TimeFormat = "12h" | "24h";

// ---------- small pure helpers ----------

/** Minutes between two wall stamps (same clock, so plain UTC parsing is safe for a difference). */
function minutesBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}:00Z`) - Date.parse(`${a}:00Z`)) / 60000);
}

function durationWords(min: number): string {
  if (min < 60) return `${Math.max(1, min)}m`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** Rooms are gear in a "room" category; show the part before " · " ("Studio Room 1 · Praper" → "Studio Room 1"). */
export function isRoom(asset: { category: string }): boolean {
  return /room/i.test(asset.category);
}
export function roomShortName(name: string): string {
  return name.split("·")[0].trim();
}

/** Gear chips read better in sentence case and short: "RODE WIRELESS GO2" → "Rode Wireless". */
export function gearShortName(name: string): string {
  const words = name.replace(/\(.*?\)/g, "").replace(/\s+/g, " ").trim().split(" ").slice(0, 2);
  return words
    .map((w) => (w === w.toUpperCase() && /[A-Z]{2,}/.test(w) && !/\d/.test(w) ? w[0] + w.slice(1).toLowerCase() : w))
    .join(" ");
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

/** The days of the calendar week holding `day`. */
export function calendarWeek(day: string, weekStartsOn: 0 | 1): string[] {
  const back = (weekdayIndex(day) - weekStartsOn + 7) % 7;
  const start = addDays(day, -back);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Which day of a multi-day booking this is, or null for a one-day booking. */
function spanInfo(b: BookingDTO, day: string): { index: number; total: number } | null {
  const first = b.start.slice(0, 10);
  // a booking ending at midnight doesn't touch the next day
  const last = b.end.slice(11, 16) === "00:00" ? addDays(b.end.slice(0, 10), -1) : b.end.slice(0, 10);
  if (first === last) return null;
  const total = minutesBetween(`${first}T00:00`, `${last}T00:00`) / 1440 + 1;
  const index = minutesBetween(`${first}T00:00`, `${day}T00:00`) / 1440 + 1;
  return { index, total };
}

// ---------- week strip ----------

export function WeekStrip({
  days,
  selected,
  today,
  compact,
  onPick,
  onShiftWeek,
}: {
  days: string[];
  selected: string;
  today: string;
  compact: boolean;
  onPick: (day: string) => void;
  onShiftWeek: (direction: 1 | -1) => void;
}) {
  // swipe left/right on the strip to change week
  const touch = useRef<{ x: number; y: number } | null>(null);
  return (
    <div
      className="grid shrink-0 grid-cols-7 gap-1.5"
      onTouchStart={(e) => {
        const t = e.touches[0];
        touch.current = { x: t.clientX, y: t.clientY };
      }}
      onTouchEnd={(e) => {
        const from = touch.current;
        touch.current = null;
        if (!from) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - from.x;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(t.clientY - from.y) * 1.5) onShiftWeek(dx < 0 ? 1 : -1);
      }}
    >
      {days.map((day) => {
        const active = day === selected;
        const isToday = day === today;
        return (
          <button
            key={day}
            type="button"
            onClick={() => onPick(day)}
            aria-label={`${prettyDate(day)}${isToday ? ", today" : ""}`}
            aria-pressed={active}
            aria-current={isToday ? "date" : undefined}
            className={`week-pill flex flex-col items-center justify-center rounded-[12px] border transition-[background-color,border-color,color,height,box-shadow] duration-200 motion-reduce:transition-none ${
              compact ? "h-11" : "h-16"
            } ${
              active
                ? "border-primary bg-primary text-primary-foreground shadow-[0_8px_18px_-8px_rgba(231,59,69,0.75)]"
                : "border-[var(--border)] bg-card text-foreground active:bg-secondary"
            }`}
          >
            <span
              className={`label-mono overflow-hidden text-[9px] font-semibold uppercase leading-none tracking-[0.14em] transition-[max-height,opacity,margin] duration-200 motion-reduce:transition-none ${
                compact ? "max-h-0 opacity-0" : "mb-1.5 max-h-3 opacity-100"
              } ${active ? "text-primary-foreground/85" : isToday ? "text-primary" : "text-muted-foreground"}`}
            >
              {weekdayShort(day)}
            </span>
            <span className={`font-display text-[16px] font-bold leading-none tabular-nums ${!active && isToday ? "text-primary" : ""}`}>
              {Number(day.slice(8, 10))}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ---------- day header ----------

export function DayHeader({ day, count, compact, extra }: { day: string; count: number; compact: boolean; extra?: ReactNode }) {
  return (
    <div className="flex items-baseline gap-2.5">
      <h2
        className={`font-display font-bold leading-none tracking-tight text-foreground transition-[font-size] duration-200 motion-reduce:transition-none ${
          compact ? "text-[18px]" : "text-[25px]"
        }`}
      >
        {prettyDate(day)}
      </h2>
      <span className="label-mono text-[10.5px] font-semibold uppercase tracking-[0.16em] text-primary">
        {count} {count === 1 ? "booking" : "bookings"}
      </span>
      {extra}
    </div>
  );
}

// ---------- the now-rule ----------

export function NowRule({ now, timeFormat }: { now: string; timeFormat: TimeFormat }) {
  return (
    <div className="relative z-0 -my-0.5 flex items-center" data-now-line aria-label={`Now, ${prettyTime(now.slice(11, 16), timeFormat)}`} role="separator">
      <span className="label-mono rounded-full bg-primary px-2.5 py-[5px] text-[10.5px] font-bold leading-none tabular-nums text-primary-foreground shadow-[0_6px_14px_-5px_rgba(231,59,69,0.8)]">
        {prettyTime(now.slice(11, 16), timeFormat)}
      </span>
      <span className="h-[1.5px] flex-1 rounded-full bg-primary" />
    </div>
  );
}

// ---------- booking card ----------

export function BoardCard({
  booking: b,
  day,
  now,
  timeFormat,
  onOpen,
  leftChip,
}: {
  booking: BookingDTO;
  day: string;
  now: string;
  timeFormat: TimeFormat;
  onOpen: (booking: BookingDTO) => void;
  /** Reserved for a future label chip (Studio / Delivery / Shoot). */
  leftChip?: ReactNode;
}) {
  const color = bookingColor(b);
  const span = spanInfo(b, day);
  // LIVE is for a booking happening now on the clock; a multi-day job just says which day it's on
  const live = !span && b.start <= now && now < b.end;
  const startsHere = b.start.slice(0, 10) === day;
  const endsHere = !span || span.index === span.total;
  const s = prettyTime(b.start.slice(11, 16), timeFormat);
  const e = prettyTime(b.end.slice(11, 16), timeFormat);
  const time = !span ? `${s} → ${e}` : startsHere ? `${s} →` : endsHere ? `→ ${e}` : "All day";

  const room = b.assets.find(isRoom);
  const gear = b.assets.filter((a) => !isRoom(a));
  const crew = b.participants;

  const meta: string[] = [firstName(b.ownerName)];
  if (room) meta.push(roomShortName(room.name));
  if (live) meta.push(`ends in ${durationWords(minutesBetween(now, b.end))}`);
  if (span) meta.push(endsHere ? `day ${span.index} of ${span.total}` : `day ${span.index} of ${span.total} ↳ continues`);

  const shownCrew = crew.slice(0, 3);
  const shownGear = gear.slice(0, 2);
  const label = `${b.title}, ${time}${live ? ", happening now" : ""}`;

  return (
    <button
      type="button"
      onClick={() => onOpen(b)}
      aria-label={label}
      className="tone board-card relative z-[1] flex w-full flex-col rounded-[16px] border px-4 py-3.5 text-left"
      style={{ ["--c" as string]: color }}
    >
      <span className="flex min-h-[22px] items-center gap-1.5">
        {leftChip}
        {live ? (
          <span className="live-chip label-mono tracking-[0.12em]">
            <span className="live-dot" aria-hidden />
            LIVE
          </span>
        ) : null}
        <span className="label-mono ml-auto text-[11px] font-medium tabular-nums" style={{ color: "var(--tone-meta)" }}>
          {time}
        </span>
      </span>
      <span className="mt-1.5 line-clamp-2 font-display text-[16.5px] font-bold leading-snug tracking-tight" style={{ color: "var(--tone-ink)" }}>
        {b.title}
      </span>
      <span className="label-mono mt-1 truncate text-[11px]" style={{ color: "var(--tone-meta)" }}>
        {meta.join(" · ")}
      </span>
      {shownCrew.length > 0 || gear.length > 0 ? (
        <span className="mt-3 flex items-center gap-2">
          <span className="flex items-center">
            {shownCrew.map((p, i) => (
              <span key={p.id} className="rounded-full ring-2" style={{ marginLeft: i ? -7 : 0, ["--tw-ring-color" as string]: "var(--tone-surface)" }}>
                <StickerPfp pfp={p.pfp} name={p.name} size={26} />
              </span>
            ))}
            {crew.length > 3 ? (
              <span className="label-mono ml-1.5 text-[10.5px] font-semibold" style={{ color: "var(--tone-meta)" }}>
                +{crew.length - 3}
              </span>
            ) : null}
          </span>
          {gear.length > 0 ? (
            <span className="ml-auto flex min-w-0 items-center gap-1">
              <span className="tone-chip label-mono min-w-0 truncate rounded-full px-2.5 py-[5px] text-[10.5px] font-semibold">
                {shownGear.map((a) => gearShortName(a.name)).join(" · ")}
              </span>
              {gear.length > 2 ? (
                <span className="tone-chip label-mono shrink-0 rounded-full px-2 py-[5px] text-[10.5px] font-semibold">+{gear.length - 2}</span>
              ) : null}
            </span>
          ) : null}
        </span>
      ) : null}
    </button>
  );
}

export function BoardSkeleton() {
  return (
    <div className="flex flex-col gap-2.5" aria-hidden>
      {[0, 1, 2].map((i) => (
        <div key={i} className="board-skeleton h-[112px] rounded-[16px] border" style={{ animationDelay: `${i * 120}ms` }} />
      ))}
    </div>
  );
}

export function EmptyDay() {
  return (
    <div className="flex flex-col items-center gap-1 rounded-[16px] border border-dashed border-[var(--border)] px-6 py-10 text-center">
      <span className="font-display text-[17px] font-bold tracking-tight text-foreground">A clear board.</span>
      <span className="label-mono text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">Nothing booked this day</span>
    </div>
  );
}

// ---------- gear handoff banner ----------

export interface Handoff {
  key: string;
  assetId: string;
  assetName: string;
  holder: BookingDTO;
  next: BookingDTO;
}

/**
 * Gear in a booking that's on right now and also needed by another booking
 * starting within the next 24 hours. The app doesn't record returns, so this
 * is a heads-up to bring it back in time, built only from real bookings.
 */
export function findHandoffs(bookings: BookingDTO[], now: string): Handoff[] {
  const horizon = (() => {
    const d = new Date(Date.parse(`${now}:00Z`) + 24 * 3600 * 1000);
    return d.toISOString().slice(0, 16);
  })();
  const out: Handoff[] = [];
  for (const holder of bookings) {
    if (!(holder.start <= now && now < holder.end)) continue;
    for (const asset of holder.assets) {
      if (isRoom(asset)) continue;
      const nexts = bookings
        .filter((n) => n.id !== holder.id && n.start >= holder.end && n.start <= horizon && n.assets.some((a) => a.id === asset.id))
        .sort((a, z) => a.start.localeCompare(z.start));
      if (nexts.length === 0) continue;
      // two different holders for one piece of gear would be a guess: skip
      const holders = bookings.filter((h) => h.start <= now && now < h.end && h.assets.some((a) => a.id === asset.id));
      if (holders.length !== 1) continue;
      out.push({ key: `${holder.id}:${asset.id}`, assetId: asset.id, assetName: asset.name, holder, next: nexts[0] });
    }
  }
  return out.sort((a, z) => a.next.start.localeCompare(z.next.start));
}

const DISMISSED_KEY = "praper.handoff.dismissed";
function readDismissed(): string[] {
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}
function writeDismissed(keys: string[]) {
  try {
    window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(keys.slice(-50)));
  } catch {
    // storage can be unavailable (private mode): dismissing just lasts this visit
  }
}

export function HandoffBanner({
  handoffs,
  today,
  timeFormat,
  userId,
  canNudge,
}: {
  handoffs: Handoff[];
  today: string;
  timeFormat: TimeFormat;
  userId: string;
  canNudge: boolean;
}) {
  // bookings load in the browser, so this never renders on the server
  const [dismissed, setDismissed] = useState<string[]>(() => (typeof window === "undefined" ? [] : readDismissed()));
  const [busy, setBusy] = useState(false);
  const open = useMemo(() => handoffs.filter((h) => !dismissed.includes(h.key)), [handoffs, dismissed]);
  const h = open[0];
  if (!h) return null;

  const needed = prettyTime(h.next.start.slice(11, 16), timeFormat);
  const neededDay = h.next.start.slice(0, 10) === today ? "" : " tomorrow";
  const mine = h.holder.ownerId === userId;
  const holderName = firstName(h.holder.ownerName);

  function dismiss() {
    const next = [...dismissed, h.key];
    setDismissed(next);
    writeDismissed(next);
    toast("Hidden", {
      description: `${gearShortName(h.assetName)} heads-up`,
      action: {
        label: "Undo",
        onClick: () => {
          const back = next.filter((k) => k !== h.key);
          setDismissed(back);
          writeDismissed(back);
        },
      },
    });
  }

  async function nudge() {
    setBusy(true);
    try {
      const res = await api<{ emailed: boolean }>(`/api/bookings/${h.holder.id}/nudge`, {
        method: "POST",
        body: JSON.stringify({ assetId: h.assetId, nextBookingId: h.next.id }),
      });
      toast.success(`Nudged ${holderName}`, {
        description: res.emailed ? "They got an email and a bell notification." : "They'll see it in their bell. Email isn't set up.",
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't send the nudge.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative z-[1] flex min-h-[64px] items-center gap-3 rounded-[16px] border bg-card py-2.5 pl-3 pr-2 card-shadow" role="status">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-primary/12 text-primary" aria-hidden>
        <Clock className="h-[18px] w-[18px]" strokeWidth={2.2} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14.5px] font-bold leading-tight text-foreground">{gearShortName(h.assetName)}</span>
        <span className="label-mono mt-1 line-clamp-2 block text-[10.5px] leading-snug text-primary">
          needed {needed}
          {neededDay} · {mine ? "you have it" : `with ${holderName}`}
          {open.length > 1 ? ` · +${open.length - 1} more` : ""}
        </span>
      </span>
      {canNudge && !mine ? (
        <button
          type="button"
          onClick={() => void nudge()}
          disabled={busy}
          className="h-9 shrink-0 rounded-full bg-primary px-3.5 text-[13px] font-bold text-primary-foreground transition-transform active:scale-95 disabled:opacity-60 motion-reduce:transition-none"
        >
          Nudge
        </button>
      ) : null}
      <button
        type="button"
        onClick={dismiss}
        aria-label="Hide this heads-up"
        className="-ml-1 flex h-11 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
