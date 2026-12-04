"use client";

// The sidebar cards:
//   SidebarMiniMonth — the month block with chevron buttons and the
//     picked day in the studio red, bookings as colour marks under their day.
//   MyBookingsCard — the person's own bookings for today, filling the
//     space down to the crew card.
//   CrewCard — everyone, today's bookings first: count + live marker.

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { BookingDTO, UserDTO } from "@/types";
import {
  addDays,
  monthLabel,
  nowStampInZone,
  prettyRange,
  shortDate,
  todayInZone,
  weekdayShort,
} from "@/lib/time";
import { bookingColor } from "@/lib/colors";
import { StickerPfp } from "./sticker";
import { api } from "./api";

// -------------------------------------------------------------- mini month

/**
 * The sidebar month: "‹ Month Year ›" with round chevron buttons,
 * red weekday initials, generous day numbers, today in the red circle,
 * and bookings as colour marks under their day.
 */
export function SidebarMiniMonth({
  onPick,
  focusDay,
  timezone,
}: {
  onPick: (day: string) => void;
  focusDay?: string | null;
  timezone: string;
}) {
  const today = todayInZone(timezone);
  // The month the card is looking at; starts on this month.
  const [cursor, setCursor] = useState(`${today.slice(0, 7)}-01`);
  const [monthBookings, setMonthBookings] = useState<BookingDTO[]>([]);

  const [y, m] = cursor.split("-").map(Number);
  const monthStart = `${cursor.slice(0, 7)}-01`;
  const nextMonthFirst = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01`;

  useEffect(() => {
    let cancelled = false;
    api<BookingDTO[]>(`/api/bookings?from=${monthStart}T00:00&to=${nextMonthFirst}T00:00`)
      .then((data) => {
        if (!cancelled) setMonthBookings(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [monthStart, nextMonthFirst]);

  function shiftMonth(direction: 1 | -1) {
    const probe = new Date(y, m - 1 + direction, 1);
    setCursor(`${probe.getFullYear()}-${String(probe.getMonth() + 1).padStart(2, "0")}-01`);
  }

  const cells = useMemo(() => {
    // Monday-first grid, six weeks, matching the calendar's default.
    const firstIdx = new Date(Number(monthStart.slice(0, 4)), Number(monthStart.slice(5, 7)) - 1, 1).getDay();
    const back = (firstIdx - 1 + 7) % 7;
    const gridStart = addDays(monthStart, -back);
    return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  }, [monthStart]);

  // Per-day colour marks: dot = single-day booking, thin line = multi-day.
  const marks = useMemo(() => {
    const map = new Map<string, Array<{ color: string; multi: boolean }>>();
    for (const b of monthBookings) {
      const color = bookingColor(b);
      const startDay = b.start.slice(0, 10);
      const rawEndDay = b.end.slice(0, 10);
      const endDay = b.end.slice(11, 16) === "00:00" ? addDays(rawEndDay, -1) : rawEndDay;
      const multi = endDay !== startDay;
      for (let day = startDay; day <= endDay; day = addDays(day, 1)) {
        const list = map.get(day) ?? [];
        if (list.length < 2) list.push({ color, multi });
        map.set(day, list);
      }
    }
    return map;
  }, [monthBookings]);

  return (
    <section aria-label="Month overview">
      <div className="flex items-center justify-between px-0.5 pb-2">
        <span className="text-[15.5px] font-extrabold tracking-tight">{monthLabel(y, m - 1)}</span>
        <span className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            className="flex h-7 w-7 items-center justify-center rounded-lg border bg-card text-primary shadow-sm transition-colors hover:bg-accent"
            aria-label="Previous month"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            className="flex h-7 w-7 items-center justify-center rounded-lg border bg-card text-primary shadow-sm transition-colors hover:bg-accent"
            aria-label="Next month"
          >
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        </span>
      </div>
      <div className="grid grid-cols-7 px-0.5 pb-1 text-center text-[10px] font-bold uppercase tracking-wide text-primary/85">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((day) => {
          const inMonth = day.slice(0, 7) === monthStart.slice(0, 7);
          const isToday = day === today;
          const isSelected = day === focusDay && !isToday;
          const dayMarks = isToday ? [] : marks.get(day) ?? [];
          return (
            <button
              key={day}
              type="button"
              onClick={() => onPick(day)}
              className={`mx-auto flex h-[30px] w-[27px] flex-col items-center justify-center rounded-lg transition-colors ${
                isToday
                  ? "bg-primary font-bold text-primary-foreground"
                  : isSelected
                    ? "bg-accent font-bold text-primary ring-1 ring-primary/40"
                    : inMonth
                      ? "text-foreground hover:bg-secondary"
                      : "text-muted-foreground/40 hover:bg-secondary/50"
              }`}
              aria-label={`Open ${day}`}
              aria-current={isToday ? "date" : undefined}
            >
              <span className="text-[12.5px] tabular-nums leading-none">{Number(day.slice(8, 10))}</span>
              <span className="mt-[3px] flex h-[4px] items-center gap-[2px]">
                {dayMarks.map((mark, i) => (
                  <span
                    key={i}
                    aria-hidden
                    className={mark.multi ? "h-[3px] w-[11px] rounded-full" : "h-[3px] w-[3px] rounded-full"}
                    style={{ background: mark.color }}
                  />
                ))}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

// --------------------------------------------------------------- crew today

/**
 * Everyone, with today's bookings first. Five rows show; the rest scroll.
 * People with bookings today get the count, and a round marker that turns
 * Praper red while one of their bookings is happening. People with none
 * get neither.
 */
export function CrewCard({ people, bookings, timezone }: { people: UserDTO[]; bookings: BookingDTO[]; timezone: string }) {
  const today = todayInZone(timezone);
  const dayStart = `${today}T00:00`;
  const dayEnd = `${addDays(today, 1)}T00:00`;
  // the live marker follows the clock, not just data refreshes
  const [now, setNow] = useState(() => nowStampInZone(timezone));
  useEffect(() => {
    const id = window.setInterval(() => setNow(nowStampInZone(timezone)), 30_000);
    return () => window.clearInterval(id);
  }, [timezone]);

  const rows = useMemo(() => {
    const todays = bookings.filter((b) => b.start < dayEnd && b.end > dayStart);
    return people
      .map((p) => {
        const involved = todays
          .filter((b) => b.ownerId === p.id || b.participants.some((x) => x.id === p.id))
          .sort((a, b) => a.start.localeCompare(b.start));
        const live = involved.find((b) => b.start <= now && b.end > now) ?? null;
        const next = involved.find((b) => b.start > now) ?? null;
        return { person: p, count: involved.length, live, next };
      })
      .sort((a, b) => Number(Boolean(b.live)) - Number(Boolean(a.live)) || b.count - a.count || a.person.name.localeCompare(b.person.name));
  }, [people, bookings, dayStart, dayEnd, now]);

  if (people.length === 0) return null;
  const busy = rows.filter((r) => r.count > 0).length;

  return (
    <section aria-label="Crew today" className="shrink-0 rounded-2xl border bg-card p-3.5 card-shadow">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-bold tracking-tight">Crew</span>
        <span className="text-[11px] font-semibold text-muted-foreground">{busy === 0 ? "Nobody booked today" : `${busy} booked today`}</span>
      </div>
      {/* five rows (40px each, 6px gaps) show; the rest scroll */}
      <div className="mt-2.5 flex max-h-[224px] flex-col gap-1.5 overflow-y-auto pr-0.5 scrollbar-thin">
        {rows.map(({ person, count, live, next }) => (
          <div key={person.id} className="flex h-10 shrink-0 items-center gap-2.5">
            <StickerPfp pfp={person.pfp} name={person.name} size={28} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12.5px] font-semibold leading-tight">{person.name}</div>
              <div className="truncate text-[11px] leading-snug text-muted-foreground">
                {live ? `On ${live.title}` : next ? `Next at ${next.start.slice(11, 16)}` : count > 0 ? "Done for today" : person.teamName ?? ""}
              </div>
            </div>
            {count > 0 ? (
              <span className="flex shrink-0 items-center gap-1.5">
                <span
                  className="flex h-5 min-w-5 items-center justify-center rounded-full bg-secondary px-1.5 text-[11px] font-bold tabular-nums text-foreground"
                  title={`${count} ${count === 1 ? "booking" : "bookings"} today`}
                >
                  {count}
                </span>
                <span
                  className={`h-2.5 w-2.5 rounded-full border-2 ${live ? "border-primary bg-primary" : "border-muted-foreground/35 bg-transparent"}`}
                  aria-label={live ? "In a booking now" : "Not in a booking right now"}
                />
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------- my bookings

/**
 * This person's own bookings for today. The card stretches to fill the
 * sidebar down to the crew card, and the list scrolls inside it. Each row
 * is the title and the time, like the calendar boards.
 */
export function MyBookingsCard({
  bookings,
  timezone,
  onOpenEvent,
  onNewBooking,
  canBook = true,
}: {
  bookings: BookingDTO[];
  timezone: string;
  onOpenEvent: (booking: BookingDTO) => void;
  onNewBooking: () => void;
  canBook?: boolean;
}) {
  const today = todayInZone(timezone);
  const dayStart = `${today}T00:00`;
  const dayEnd = `${addDays(today, 1)}T00:00`;
  const now = nowStampInZone(timezone);

  const list = bookings
    .filter((b) => b.start < dayEnd && b.end > dayStart)
    .sort((a, b) => a.start.localeCompare(b.start));

  return (
    <section aria-label="My bookings today" className="flex min-h-[132px] flex-1 flex-col rounded-2xl border bg-card p-3.5 card-shadow">
      <div className="flex shrink-0 items-start justify-between px-0.5 pb-1.5">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-muted-foreground">
            Today · {list.length} {list.length === 1 ? "booking" : "bookings"}
          </div>
          <div className="mt-0.5 text-[14px] font-bold tracking-tight">
            {weekdayShort(today)}, {shortDate(today)}
          </div>
        </div>
        {canBook ? (
          <button
            type="button"
            onClick={onNewBooking}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
            aria-label="New booking"
            title="New booking"
          >
            <Plus className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
      </div>
      {list.length === 0 ? (
        <p className="px-0.5 pb-1 pt-1 text-[12px] leading-relaxed text-muted-foreground">Nothing booked for you today.</p>
      ) : (
        <div className="-mx-1 min-h-0 flex-1 space-y-1 overflow-y-auto px-1 scrollbar-thin">
          {list.map((b) => {
            const color = bookingColor(b);
            const live = b.start <= now && b.end > now;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => onOpenEvent(b)}
                className="card-hover flex w-full items-center gap-2.5 rounded-lg border bg-card px-2 py-2 text-left"
                title={b.title}
              >
                <span className="h-[34px] w-[3.5px] shrink-0 rounded-full" style={{ background: color }} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold leading-tight text-foreground">{b.title}</span>
                  <span className={`mt-0.5 block text-[11px] font-semibold tabular-nums ${live ? "text-primary" : "text-muted-foreground"}`}>
                    {prettyRange(b.start, b.end)}
                    {live ? " · now" : ""}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
