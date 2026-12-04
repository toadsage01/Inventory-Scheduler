"use client";

// PULSE — the studio dashboard, straight from the approved concept: the
// greeting with its serif italic aside, the four stat tiles, the
// on-set-now hero with its live progress bar, the next-up countdown,
// gear returning today, crew on set, and the week's load as little
// bars. Every number is computed from the real bookings API — nothing
// here is decorative filler.

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Loader2, Zap } from "lucide-react";
import type { BookingDTO, SessionUser } from "@/types";
import {
  addDays,
  nowStampInZone,
  prettyTime,
  stampToMinutes,
  todayInZone,
  weekdayIndex,
  weekdayShort,
} from "@/lib/time";
import { bookingColor } from "@/lib/colors";
import { api } from "./api";
import { StickerPfp } from "./sticker";

interface PulseProps {
  user: SessionUser;
  timezone: string;
  timeFormat: "12h" | "24h";
  refreshKey: number;
  onOpenEvent: (booking: BookingDTO) => void;
  onNewBooking: () => void;
}

export function Pulse({ user, timezone, timeFormat, refreshKey, onOpenEvent, onNewBooking }: PulseProps) {
  const [bookings, setBookings] = useState<BookingDTO[] | null>(null);

  const today = todayInZone(timezone);
  const weekEnd = `${addDays(today, 7)}T00:00`;

  useEffect(() => {
    let cancelled = false;
    api<BookingDTO[]>(`/api/bookings?from=${today}T00:00&to=${weekEnd}`)
      .then((data) => {
        if (!cancelled) setBookings(data);
      })
      .catch(() => {
        if (!cancelled) setBookings([]);
      });
    return () => {
      cancelled = true;
    };
  }, [today, weekEnd, refreshKey]);

  const now = nowStampInZone(timezone);

  const dayBookings = useMemo(
    () => (bookings ?? []).filter((b) => b.start < `${addDays(today, 1)}T00:00` && b.end > `${today}T00:00`),
    [bookings, today],
  );
  const live = useMemo(
    () => dayBookings.filter((b) => b.start <= now && b.end > now).sort((a, b) => a.start.localeCompare(b.start)),
    [dayBookings, now],
  );
  const next = useMemo(
    () => dayBookings.find((b) => b.start > now) ?? null,
    [dayBookings, now],
  );
  const returning = useMemo(
    () => dayBookings.filter((b) => b.end > now && b.end < `${addDays(today, 1)}T00:00`).sort((a, b) => a.end.localeCompare(b.end)),
    [dayBookings, now, today],
  );
  const gearOut = useMemo(() => {
    const ids = new Set<string>();
    for (const b of dayBookings) for (const a of b.assets) ids.add(`${a.id}:${a.name}`);
    return ids.size;
  }, [dayBookings]);

  const crewOnSet = useMemo(() => {
    const seen = new Map<string, { name: string; pfp: string | null; live: boolean; label: string }>();
    for (const b of dayBookings) {
      const isLive = b.start <= now && b.end > now;
      for (const p of b.participants) {
        const existing = seen.get(p.id);
        if (existing) {
          existing.live = existing.live || isLive;
          continue;
        }
        seen.set(p.id, {
          name: p.name,
          pfp: p.pfp,
          live: isLive,
          label: isLive ? `on set · until ${b.end.slice(11, 16)}` : `later · ${b.start.slice(11, 16)}`,
        });
      }
    }
    return [...seen.values()].sort((a, b) => (a.live === b.live ? 0 : a.live ? -1 : 1)).slice(0, 5);
  }, [dayBookings, now]);

  const weekLoad = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
    const counts = days.map((day) => (bookings ?? []).filter((b) => b.start < `${addDays(day, 1)}T00:00` && b.end > `${day}T00:00`).length);
    const max = Math.max(1, ...counts);
    return days.map((day, i) => ({ day, count: counts[i], ratio: counts[i] / max }));
  }, [bookings, today]);

  const hero = live[0] ?? null;
  const heroProgress = (() => {
    if (!hero) return 0;
    const startMin = stampToMinutes(hero.start);
    const endMin = Math.max(stampToMinutes(hero.end), startMin + 1);
    const nowMin = stampToMinutes(now);
    return Math.min(100, Math.max(0, ((nowMin - startMin) / (endMin - startMin)) * 100));
  })();

  const countdown = (() => {
    if (!next) return null;
    const diff = stampToMinutes(next.start) - stampToMinutes(now);
    const h = Math.floor(diff / 60);
    const m = diff % 60;
    if (h <= 0 && m <= 0) return null;
    return h > 0 ? { big: String(h), unit: "h", rest: `${m}m` } : { big: String(m), unit: "m", rest: "" };
  })();

  const firstName = (user.name ?? "").split(/\s+/)[0] || "there";
  const hour = Number(now.slice(11, 13));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const dateLine = `${weekdayShort(today)} · ${today.slice(8, 10)} ${monthShort(today)} · ${today.slice(0, 4)}`;

  if (bookings === null) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 pb-2">
      {/* greeting */}
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2 px-1">
        <div className="min-w-0">
          <div className="label-mono text-muted-foreground">{dateLine}</div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3.5">
            <span className="font-display text-[26px] font-bold leading-none tracking-tight sm:text-[30px]">
              {greeting}, {firstName}
            </span>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2.5">
          <button
            type="button"
            onClick={onNewBooking}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-[13px] font-bold text-primary-foreground transition-transform hover:scale-[1.02]"
            style={{ boxShadow: "0 10px 26px -8px rgba(231, 59, 69, 0.6)" }}
          >
            <Zap className="h-3.5 w-3.5" aria-hidden />
            New booking
          </button>
        </div>
      </div>

      {/* stats */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile
          label="On set right now"
          big={String(live.length)}
          accent={live.length > 0}
          footer={
            live.length > 0 ? (
              <span className="flex items-center gap-2">
                <span className="live-chip"><span className="live-dot" />Live</span>
                <span className="label-mono truncate text-[11px] text-muted-foreground">{live[0].assets[0]?.name ?? live[0].title}</span>
              </span>
            ) : (
              <span className="label-mono text-[11px] text-muted-foreground">Nothing running</span>
            )
          }
        />
        <StatTile
          label="Bookings today"
          big={String(dayBookings.length)}
          footer={<span className="label-mono text-[11px] text-muted-foreground">{next ? `Next at ${prettyTime(next.start.slice(11, 16), timeFormat)}` : "Nothing else today"}</span>}
        />
        <StatTile
          label="Gear out"
          big={String(gearOut)}
          footer={<span className="label-mono text-[11px] text-muted-foreground">{gearOut > 0 ? "In bookings today" : "None booked today"}</span>}
        />
        <StatTile
          label="Returning today"
          big={String(returning.length)}
          footer={<span className="label-mono text-[11px] text-muted-foreground">{returning[0] ? `First at ${prettyTime(returning[0].end.slice(11, 16), timeFormat)}` : "No returns due"}</span>}
        />
      </div>

      {/* middle row: on set now + next up */}
      <div className="grid gap-3 xl:grid-cols-[1.9fr_1fr]">
        {hero ? (
          <section className="card-hover flex flex-col justify-between gap-3 rounded-2xl border p-4" style={{ background: `linear-gradient(135deg, ${bookingColor(hero)}14, transparent 60%)` }} aria-label="On set now">
            <div className="flex items-center gap-2.5">
              <span className="live-chip" style={{ background: "#e5484d" }}><span className="live-dot" />On set now</span>
              {hero.teamName ? (
                <span className="tile-chip" style={{ color: "var(--foreground)" }}>
                  <span className="h-[7px] w-[7px] rounded-full" style={{ background: bookingColor(hero) }} />
                  {hero.teamName}
                </span>
              ) : null}
            </div>
            <button type="button" onClick={() => onOpenEvent(hero)} className="block text-left" title="Open this booking">
              <span className="block font-display text-[22px] font-bold leading-[1.1] tracking-tight sm:text-[26px]">{hero.title}</span>
              <span className="label-mono mt-2 block text-[10px] text-muted-foreground">
                {prettyTime(hero.start.slice(11, 16), timeFormat)} - {prettyTime(hero.end.slice(11, 16), timeFormat)} · Booked by {hero.ownerName}
              </span>
            </button>
            <div>
              <div className="relative h-2 overflow-visible rounded-full border bg-secondary" style={{ borderColor: "var(--border)" }}>
                <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${heroProgress}%`, background: "linear-gradient(90deg, var(--primary), var(--bright))", boxShadow: "0 0 14px rgba(231,59,69,.45)" }} />
              </div>
              <div className="label-mono mt-1.5 flex justify-between text-[11px] text-muted-foreground">
                <span>{hero.start.slice(11, 16)}</span>
                <span style={{ color: "var(--primary)" }}>now {now.slice(11, 16)} · {Math.round(heroProgress)}%</span>
                <span>{hero.end.slice(11, 16)}</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="flex items-center">
                {hero.participants.slice(0, 4).map((p, i) => (
                  <span key={p.id} className="ml-[-7px] first:ml-0" style={{ zIndex: 4 - i }}>
                    <StickerPfp pfp={p.pfp} name={p.name} size={26} />
                  </span>
                ))}
                {hero.participants.length > 4 ? <span className="label-mono ml-1.5 text-[11px] text-muted-foreground">+{hero.participants.length - 4}</span> : null}
              </span>
              {hero.assets.slice(0, 3).map((a) => (
                <span key={a.id} className="rounded-[7px] border px-2 py-1 text-[9.5px] font-semibold text-muted-foreground" style={{ borderColor: "var(--border)", background: "var(--panel)" }}>
                  {a.name}
                </span>
              ))}
              <button
                type="button"
                onClick={() => onOpenEvent(hero)}
                className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-[12px] font-bold text-primary-foreground"
                style={{ boxShadow: "0 12px 30px -8px rgba(231, 59, 69, 0.7)" }}
              >
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                Open live view
              </button>
            </div>
          </section>
        ) : (
          <section className="flex flex-col justify-center gap-2 rounded-2xl border p-4" style={{ background: "var(--panel)" }} aria-label="Nothing on set">
            <span className="label-mono text-muted-foreground">On set right now</span>
            <span className="font-display text-[22px] font-bold tracking-tight sm:text-[24px]">Nothing on set</span>
            <span className="text-[12.5px] leading-relaxed text-muted-foreground">
              Nothing is running at this minute. {next ? `${next.title} picks up at ${prettyTime(next.start.slice(11, 16), timeFormat)}.` : "The rest of today is open."}
            </span>
          </section>
        )}

        <section className="flex flex-col rounded-2xl border p-4" aria-label="Next up">
          <span className="label-mono text-muted-foreground">Next up</span>
          {next ? (
            <>
              <button type="button" onClick={() => onOpenEvent(next)} className="mt-2 block text-left" title="Open this booking">
                <span className="block font-display text-[17px] font-bold leading-[1.2] tracking-tight">{next.title}</span>
                <span className="label-mono mt-1.5 block text-[11px] text-muted-foreground">
                  {next.start.slice(11, 16)} - {next.end.slice(11, 16)} · {next.ownerName}
                </span>
              </button>
              <div className="mt-auto pt-3">
                {countdown ? (
                  <div className="font-display text-[34px] font-bold leading-none tracking-tight">
                    {countdown.big}
                    <span className="text-[19px] text-muted-foreground">{countdown.unit}</span>
                    {countdown.rest ? <span className="text-[19px] text-muted-foreground"> {countdown.rest}</span> : null}
                  </div>
                ) : null}
                <div className="label-mono mt-1.5 text-[11px] text-muted-foreground">until doors</div>
              </div>
            </>
          ) : (
            <div className="mt-auto pb-1 pt-3">
              <div className="font-display text-[20px] font-bold leading-tight tracking-tight">Nothing next</div>
              <p className="mt-1 text-[12px] text-muted-foreground">Nothing else is booked today.</p>
            </div>
          )}
        </section>
      </div>

      {/* bottom row */}
      <div className="grid gap-3 md:grid-cols-3">
        {/* gear returning today */}
        <section className="rounded-2xl border p-4" aria-label="Gear returning today">
          <div className="flex items-center justify-between">
            <span className="label-mono text-muted-foreground">Returning today</span>
            <span className="label-mono text-[11px]" style={{ color: "var(--primary)" }}>{returning.length} due</span>
          </div>
          <div className="mt-2">
            {returning.length === 0 ? (
              <p className="py-3 text-[12px] text-muted-foreground">No gear comes back today.</p>
            ) : (
              returning.slice(0, 3).map((b) => (
                <button key={b.id} type="button" onClick={() => onOpenEvent(b)} className="flex w-full items-center gap-2.5 border-b py-2 text-left last:border-b-0" style={{ borderColor: "var(--border)" }}>
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: bookingColor(b) }} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-bold">{b.assets[0]?.name ?? b.title}</span>
                    <span className="label-mono block truncate text-[11px] text-muted-foreground">
                      {b.assets.length > 1 ? `+${b.assets.length - 1} more · ` : ""}{b.ownerName}
                    </span>
                  </span>
                  <span className="label-mono shrink-0 text-[11px] text-muted-foreground">{b.end.slice(11, 16)}</span>
                </button>
              ))
            )}
          </div>
        </section>

        {/* crew on set */}
        <section className="rounded-2xl border p-4" aria-label="Crew on set today">
          <span className="label-mono text-muted-foreground">Crew today</span>
          <div className="mt-2.5 flex flex-col gap-2.5">
            {crewOnSet.length === 0 ? (
              <p className="py-3 text-[12px] text-muted-foreground">No crews booked today.</p>
            ) : (
              crewOnSet.map((c) => (
                <div key={c.name} className={`flex items-center gap-2.5 ${c.live ? "" : "opacity-65"}`}>
                  <StickerPfp pfp={c.pfp} name={c.name} size={26} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-bold">{c.name}</div>
                    <div className="label-mono truncate text-[11px] text-muted-foreground">{c.label}</div>
                  </div>
                  {c.live ? (
                    <span className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ background: "#4caf6d", boxShadow: "0 0 6px rgba(76,175,109,.8)" }} aria-label="On set now" />
                  ) : (
                    <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-muted-foreground/30" aria-hidden />
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        {/* this week's load */}
        <section className="flex flex-col rounded-2xl border p-4" aria-label="This week's load">
          <div className="flex items-center justify-between">
            <span className="label-mono text-muted-foreground">This week&apos;s load</span>
            <span className="label-mono text-[11px] text-muted-foreground">{(bookings ?? []).length} bookings</span>
          </div>
          <div className="mt-3 flex h-[86px] items-end gap-2">
            {weekLoad.map(({ day, count, ratio }) => {
              const isToday = day === today;
              const fill = isToday
                ? "linear-gradient(180deg, var(--bright), var(--deep))"
                : WEEK_BAR_FILLS[weekdayIndex(day)];
              return (
                <div key={day} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                  <div
                    className="relative w-full flex-1 overflow-hidden rounded-lg border"
                    style={{
                      background: "var(--panel)",
                      borderColor: isToday ? "var(--primary)" : "var(--border)",
                      boxShadow: isToday ? "0 0 0 1.5px var(--red-tint)" : undefined,
                    }}
                    title={`${weekdayShort(day)}: ${count} booking${count === 1 ? "" : "s"}`}
                  >
                    <span
                      className="absolute inset-x-0 bottom-0 rounded-md"
                      style={{
                        height: `${Math.max(count > 0 ? 14 : 0, ratio * 100)}%`,
                        background: fill,
                      }}
                    />
                  </div>
                  <span className={`label-mono text-[10.5px] ${isToday ? "font-bold" : ""}`} style={{ color: isToday ? "var(--primary)" : "var(--muted-foreground)" }}>
                    {weekdayShort(day).slice(0, 1)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* today's timeline strip */}
      {dayBookings.length > 0 ? (
        <section className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border px-4 py-3" aria-label="Today's timeline">
          <span className="label-mono shrink-0 text-muted-foreground">Today&apos;s<br />timeline</span>
          {dayBookings.slice(0, 3).map((b) => {
            const isLive = b.start <= now && b.end > now;
            const isPast = b.end <= now;
            return (
              <div key={b.id} className="flex min-w-0 flex-1 items-center gap-2" style={{ minWidth: "200px" }}>
                <span className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ background: isLive ? "#e5484d" : isPast ? "var(--ink-faint)" : "#4caf6d" }} aria-hidden />
                <span className="label-mono shrink-0 text-[11px] text-muted-foreground">{b.start.slice(11, 16)}</span>
                <button type="button" onClick={() => onOpenEvent(b)} className="min-w-0 flex-1 truncate text-left text-[11.5px] font-semibold text-muted-foreground transition-colors hover:text-foreground" title={b.title}>
                  {b.title}
                </button>
              </div>
            );
          })}
        </section>
      ) : null}
    </div>
  );
}

/** One stat tile: the micro label, the big Space Grotesk number, the footer. */
function StatTile({ label, big, footer, accent = false }: { label: string; big: string; footer: React.ReactNode; accent?: boolean }) {
  return (
    <div className="card-hover relative overflow-hidden rounded-2xl border p-4" style={{ background: accent ? `var(--red-tint)` : "var(--card)" }}>
      <div className="label-mono text-muted-foreground">{label}</div>
      <div
        className="mt-2 font-display text-[34px] font-bold leading-none tracking-tight"
        style={accent ? { color: "var(--primary)", textShadow: "0 0 24px rgba(255, 93, 102, 0.35)" } : undefined}
      >
        {big}
      </div>
      <div className="mt-2.5">{footer}</div>
    </div>
  );
}

/** The concept's per-weekday bar colours (index = weekday, Sun-first). */
const WEEK_BAR_FILLS = [
  "linear-gradient(180deg, #f2a9b2, #a53a48)", // Sun — rose
  "linear-gradient(180deg, var(--bright), var(--deep))", // Mon — red
  "linear-gradient(180deg, #a3c8ec, #3d6aa3)", // Tue — sky
  "linear-gradient(180deg, #eccb96, #a06f22)", // Wed — amber
  "linear-gradient(180deg, #c0b2f2, #5d48a8)", // Thu — violet
  "linear-gradient(180deg, var(--bright), var(--deep))", // Fri — red
  "linear-gradient(180deg, #f2a9b2, #a53a48)", // Sat — rose
];

function monthShort(day: string): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return months[Number(day.slice(5, 7)) - 1];
}
