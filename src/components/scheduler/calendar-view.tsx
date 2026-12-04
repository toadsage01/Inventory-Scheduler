"use client";

// The shared calendar: Day, Week and Month in a pill switcher. Bookings
// render as capsules in the month's style: title first, then the time as
// "08:00 - 10:00" at the bottom left with the crew's faces on the right.
// Bookings that overlap in one slot merge into one blob, each title in
// its own colour. On phones, Day and Week are lists of day cards and the
// Month is a compact dot calendar.

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Filter,
  Loader2,
  Plus,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Label } from "@/components/ui/label";
import type {
  AssetDTO,
  BookingDTO,
  CalendarViewKind,
  PublicSettings,
  SessionUser,
  TeamDTO,
} from "@/types";
import {
  DAY_END_MIN,
  DAY_START_MIN,
  addDays,
  minutesToStampTime,
  nowStampInZone,
  prettyDate,
  prettyStampRange,
  prettyTime,
  shortDate,
  stampFromEpochInZone,
  stampToMinutes,
  todayDatePart,
  todayInZone,
  weekdayIndex,
  weekdayShort,
} from "@/lib/time";
import { bookingColor } from "@/lib/colors";
import { BoardCard, BoardSkeleton, DayHeader, EmptyDay, HandoffBanner, NowRule, WeekStrip, calendarWeek, findHandoffs } from "./mobile-board";

/**
 * Type/team/person/gear filters plus the search focus. They live in the
 * app shell (the team tabs, the sidebar lists, the header search); the
 * calendar just consumes them.
 */
export interface CalendarFilters {
  hiddenTypes: Set<string>;
  hiddenTeams: Set<string>;
  /** Bookings involving these people (owner or participant) are hidden. */
  hiddenPeople: Set<string>;
  hiddenAssets: Set<string>;
  onlyMine: boolean;
  /** Search-jump: show only bookings of this person, or this piece of gear. */
  focus: { kind: "person" | "gear"; id: string; label: string } | null;
}

export const EMPTY_FILTERS: CalendarFilters = {
  hiddenTypes: new Set(),
  hiddenTeams: new Set(),
  hiddenPeople: new Set(),
  hiddenAssets: new Set(),
  onlyMine: false,
  focus: null,
};

interface CalendarViewProps {
  user: SessionUser;
  settings: PublicSettings;
  teams: TeamDTO[];
  assets: AssetDTO[];
  bookings: BookingDTO[];
  loading: boolean;
  focusDay?: { day: string; nonce: number } | null;
  /** Which calendar view is active — lifted up so the sidebar can react. */
  view: CalendarViewKind;
  onViewChange: (view: CalendarViewKind) => void;
  onRangeChange: (from: string, to: string) => void;
  onNewBooking: (prefill?: { start: string; end: string }) => void;
  /** Guests look only: no booking button. */
  canBook?: boolean;
  onOpenEvent: (booking: BookingDTO) => void;
  /** Booking-type / team / person / gear filters — owned by the app shell. */
  filters: CalendarFilters;
  /** Clear the search focus (the chip in the toolbar). */
  onClearFocus?: () => void;
  /** Header-search jump: move the cursor to this day, keep the view. */
  jumpDay?: { day: string; nonce: number } | null;
  /** Slot for the header search box (rendered left of Filter, right of Booking). */
  searchSlot?: React.ReactNode;
  /** Live filter updates from the toolbar's mobile popover. */
  onFiltersChange?: (next: CalendarFilters) => void;
}

/** The day view is a four-day window: yesterday through two days ahead. */
const DAY_WINDOW = 4;
/** The week view is a rolling seven-day window: yesterday plus six ahead. */
const WEEK_WINDOW = 7;

export function CalendarView(props: CalendarViewProps) {
  // The view kind lives in SchedulerApp so the sidebar can react; the
  // filters live in the app shell and this component just consumes them.
  const view = props.view;
  const setView = props.onViewChange;
  const [cursor, setCursor] = useState(todayDatePart());
  // A day picked by clicking a header — highlighted in the week window.
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const filters = props.filters ?? EMPTY_FILTERS;

  const range = useMemo(() => rangeFor(view, cursor, props.settings.weekStartsOn), [view, cursor, props.settings.weekStartsOn]);

  const { onRangeChange } = props;
  useEffect(() => {
    onRangeChange(range.from, range.to);
  }, [onRangeChange, range.from, range.to]);

  // Sidebar mini-month (or any external jump) focuses the day view here.
  // (adjusting state while rendering when a new request arrives)
  const focusNonce = props.focusDay?.nonce ?? 0;
  const [seenFocus, setSeenFocus] = useState(focusNonce);
  if (focusNonce !== seenFocus) {
    setSeenFocus(focusNonce);
    if (props.focusDay && focusNonce > 0) {
      setCursor(props.focusDay.day);
      setView("day");
    }
  }

  // Header-search jump: bring the day into view without forcing a view.
  const jumpNonce = props.jumpDay?.nonce ?? 0;
  const [seenJump, setSeenJump] = useState(jumpNonce);
  if (jumpNonce !== seenJump) {
    setSeenJump(jumpNonce);
    if (props.jumpDay && jumpNonce > 0) setCursor(props.jumpDay.day);
  }

  const visible = useMemo(() => {
    return props.bookings.filter((booking) => {
      if (filters.onlyMine && booking.ownerId !== props.user.id && !booking.participants.some((p) => p.id === props.user.id)) return false;
      if (filters.hiddenTeams.has(booking.teamName ?? "")) return false;
      if (booking.assets.some((a) => filters.hiddenAssets.has(a.id))) return false;
      if (filters.hiddenPeople.size > 0) {
        const involvesHidden =
          filters.hiddenPeople.has(booking.ownerId) || booking.participants.some((p) => filters.hiddenPeople.has(p.id));
        if (involvesHidden) return false;
      }
      if (filters.focus) {
        const focus = filters.focus;
        if (focus.kind === "person") {
          const inBooking = booking.ownerId === focus.id || booking.participants.some((p) => p.id === focus.id);
          if (!inBooking) return false;
        } else if (!booking.assets.some((a) => a.id === focus.id)) {
          return false;
        }
      }
      return true;
    });
  }, [props.bookings, props.user.id, filters]);

  const label = useMemo(() => rangeLabel(view, cursor), [view, cursor]);
  const subLabel = useMemo(() => {
    const [y] = cursor.split("-").map(Number);
    if (view === "week") return `Week ${isoWeek(cursor)} · ${y}`;
    if (view === "month") return `${y}`;
    // the title already carries the date; say the weekday and week here
    const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" }).format(new Date(`${cursor}T12:00:00Z`));
    return `${weekday} · Week ${isoWeek(cursor)}`;
  }, [view, cursor]);

  function shift(direction: 1 | -1) {
    setPickedDay(null);
    if (view === "day") setCursor(addDays(cursor, direction));
    else if (view === "week") setCursor(addDays(cursor, WEEK_WINDOW * direction));
    else {
      const [y, m] = cursor.split("-").map(Number);
      const probe = new Date(y, m - 1 + direction, 1);
      setCursor(`${probe.getFullYear()}-${String(probe.getMonth() + 1).padStart(2, "0")}-01`);
    }
  }

  const dayViewDays = useMemo(
    () => Array.from({ length: DAY_WINDOW }, (_, i) => addDays(cursor, i - 1)),
    [cursor],
  );

  // Rolling week: one previous day, the current day, then five ahead —
  // never a wall of past days.
  const weekViewDays = useMemo(
    () => Array.from({ length: WEEK_WINDOW }, (_, i) => addDays(cursor, i - 1)),
    [cursor],
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* the toolbar — date navigation, the pill switcher, then Booking
          LEFT of the search box, exactly as asked */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-2 px-1 pb-3 pt-0.5">
        <div className="flex min-w-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 rounded-lg text-muted-foreground hover:text-foreground"
            aria-label="Previous"
            onClick={() => shift(-1)}
          >
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 rounded-lg text-muted-foreground hover:text-foreground"
            aria-label="Next"
            onClick={() => shift(1)}
          >
            <ChevronRight className="h-5 w-5" aria-hidden />
          </Button>
          <span className={`ml-0.5 min-w-0 ${view !== "month" ? "hidden lg:block" : ""}`}>
            <span className="block truncate font-display text-[21px] font-bold leading-none tracking-tight sm:text-[25px] lg:text-[28px]">{label}</span>
            <span className="label-mono mt-1.5 block text-[10.5px] text-muted-foreground">
              {subLabel} · <span style={{ color: "var(--primary)" }}>{visible.length} booked</span>
            </span>
          </span>
          {props.loading ? <Loader2 className="ml-2 h-4 w-4 shrink-0 animate-spin text-muted-foreground" aria-hidden /> : null}
        </div>

        <div className="flex items-center gap-0.5 rounded-[12px] border bg-[var(--panel)] p-[3px] card-shadow" role="tablist" aria-label="Calendar view">
          {(["day", "week", "month"] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              role="tab"
              aria-selected={view === kind}
              onClick={() => {
                setPickedDay(null);
                setView(kind);
              }}
              className={`rounded-[9px] px-3.5 py-1.5 text-[12.5px] font-bold capitalize transition-all sm:px-4 ${
                view === kind
                  ? "bg-primary text-primary-foreground"
                  : "font-semibold text-muted-foreground hover:text-foreground"
              }`}
            >
              {kind}
            </button>
          ))}
        </div>

        <div className="flex-1" />

        {filters.focus ? (
          <button
            type="button"
            onClick={() => props.onClearFocus?.()}
            className="flex h-9 max-w-44 items-center gap-1 rounded-lg border border-primary/30 bg-accent px-3 text-[12.5px] font-semibold text-accent-foreground transition-colors hover:bg-accent/70"
            title="Clear the filter and show everything again"
            aria-label={`Filtered by ${filters.focus.label}. Clear`}
          >
            <span className="truncate">{filters.focus.label}</span>
            <X className="h-3 w-3" aria-hidden />
          </button>
        ) : null}

        {/* the booking button sits LEFT of the search bar, as asked */}
        {props.canBook === false ? null : (
        <Button
          size="sm"
          className="hidden h-10 rounded-lg bg-primary px-4 text-[13.5px] font-bold shadow-sm hover:bg-primary/90 lg:inline-flex"
          onClick={() => props.onNewBooking()}
        >
          <Plus className="mr-1 h-4 w-4" aria-hidden />
          Booking
        </Button>
        )}

        {props.searchSlot}

        <MobileFilterPopover teams={props.teams} assets={props.assets} filters={filters} onChange={props.onFiltersChange} />
      </div>

      {view === "month" ? (
        <>
          {/* Phones: a compact dot calendar; tapping a date opens that day */}
          <div className="lg:hidden">
            <MobileMonth
              cursor={cursor}
              bookings={visible}
              settings={props.settings}
              onDayClick={(day) => {
                setCursor(day);
                setView("day");
              }}
            />
          </div>
        <div className="hidden min-h-0 flex-1 flex-col lg:flex">
          <MonthGrid
            {...props}
            bookings={visible}
            cursor={cursor}
            filters={filters}
            onDayClick={(day) => {
              setCursor(day);
              setView("day");
            }}
          />
        </div>
        </>
      ) : null}
      {view === "week" ? (
        <>
          {/* Phones: the week as a list of day cards, like the day view */}
          <div className="min-h-0 flex-1 lg:hidden">
            <MobileWeekList
              days={weekViewDays}
              bookings={visible}
              loading={Boolean(props.loading)}
              timeFormat={props.settings.timeFormat}
              timezone={props.settings.timezone}
              onPickDay={(day) => {
                setCursor(day);
                setView("day");
              }}
              onOpenEvent={props.onOpenEvent}
            />
          </div>
          <div className="hidden min-h-0 flex-1 lg:flex lg:flex-col">
            <TimeGrid
              {...props}
              bookings={visible}
              days={weekViewDays}
              activeDay={pickedDay ?? undefined}
              onDayHeaderClick={(day) => {
                setCursor(day);
                setPickedDay(day);
              }}
              onSlotClick={props.onNewBooking}
            />
          </div>
        </>
      ) : null}
      {view === "day" ? (
        <>
          {/* Mobile: the agenda — week strip, then pastel boards in a list */}
          <div className="min-h-0 flex-1 lg:hidden">
            <MobileAgenda
              cursor={cursor}
              bookings={visible}
              loading={Boolean(props.loading)}
              userId={props.user.id ?? ""}
              canBook={props.canBook !== false}
              weekStartsOn={props.settings.weekStartsOn}
              timeFormat={props.settings.timeFormat}
              timezone={props.settings.timezone}
              onPickDay={(day) => {
                setCursor(day);
                setPickedDay(null);
              }}
              onShiftWeek={(direction) => setCursor(addDays(cursor, 7 * direction))}
              onOpenEvent={props.onOpenEvent}
            />
          </div>
          {/* Desktop: the four-day time grid */}
          <div className="hidden min-h-0 flex-1 lg:flex lg:flex-col">
            <TimeGrid
              {...props}
              bookings={visible}
              days={dayViewDays}
              activeDay={cursor}
              onDayHeaderClick={(day) => {
                setCursor(day);
                setPickedDay(null);
              }}
              onSlotClick={props.onNewBooking}
            />
          </div>
        </>
      ) : null}
    </div>
  );
}

// ---------- range helpers ----------

export function rangeFor(view: CalendarViewKind, cursor: string, weekStartsOn: 0 | 1): { from: string; to: string } {
  if (view === "day") {
    // Cover the whole four-day window (yesterday → two days ahead).
    return { from: `${addDays(cursor, -1)}T00:00`, to: `${addDays(cursor, DAY_WINDOW - 1)}T00:00` };
  }
  if (view === "week") {
    // Rolling week: yesterday through five days ahead.
    return { from: `${addDays(cursor, -1)}T00:00`, to: `${addDays(cursor, WEEK_WINDOW - 1)}T00:00` };
  }
  const monthStart = `${cursor.slice(0, 7)}-01`;
  const [y, m] = monthStart.split("-").map(Number);
  const gridStart = weekStarts(monthStart, weekStartsOn);
  const first = new Date(y, m - 1, 1);
  const last = new Date(y, m, 0);
  const weeks = Math.ceil((last.getDate() + first.getDay()) / 7) + 1;
  return { from: `${gridStart}T00:00`, to: `${addDays(gridStart, weeks * 7)}T00:00` };
}

function weekStarts(day: string, weekStartsOn: 0 | 1): string {
  const idx = weekdayIndex(day);
  const back = (idx - weekStartsOn + 7) % 7;
  return addDays(day, -back);
}

function weekDays(day: string, weekStartsOn: 0 | 1): string[] {
  const start = weekStarts(day, weekStartsOn);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

function rangeLabel(view: CalendarViewKind, cursor: string): string {
  const [y, m, d] = cursor.split("-").map(Number);
  const monthName = new Intl.DateTimeFormat("en-CA", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
  if (view === "month") return `${monthName} ${y}`;
  if (view === "day") {
    // Display format: "January, 16 2026"
    return `${monthName}, ${d} ${y}`;
  }
  const start = addDays(cursor, -1);
  const end = addDays(cursor, WEEK_WINDOW - 2);
  const [sy, sm] = start.split("-").map(Number);
  const [ey, em] = end.split("-").map(Number);
  const fmt = new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });
  const startLabel = fmt.format(new Date(Date.UTC(sy, sm - 1, Number(start.slice(8)))));
  const endLabel = fmt.format(new Date(Date.UTC(ey, em - 1, Number(end.slice(8)))));
  return `${startLabel} - ${endLabel}, ${ey}`;
}

/** "IST" for the studio clock; a readable fallback for any other zone. */
export function timezoneChip(tz: string): string {
  if (tz === "Asia/Kolkata" || tz === "Asia/Calcutta") return "IST";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date());
  return parts.find((p) => p.type === "timeZoneName")?.value ?? tz;
}

// ---------- month (the light, scannable overview) ----------

interface DayChip {
  booking: BookingDTO;
  /** The day THIS chip represents — one chip per covered day. */
  day: string;
  continuesLeft: boolean;
  continuesRight: boolean;
  startsHere: boolean;
}

function MonthGrid({
  bookings,
  cursor,
  settings,
  onDayClick,
  onOpenEvent,
}: CalendarViewProps & { bookings: BookingDTO[]; cursor: string; onDayClick: (day: string) => void }) {
  const today = todayInZone(settings.timezone);
  const weekStartsOn = settings.weekStartsOn;
  // Only the weeks this month touches (4 to 6), so every row is tall
  // enough and the whole month fits the screen without scrolling.
  const days = useMemo(() => {
    const monthStart = `${cursor.slice(0, 7)}-01`;
    const gridStart = weekStarts(monthStart, weekStartsOn);
    const [y, m] = monthStart.split("-").map(Number);
    const monthEnd = `${cursor.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
    const out: string[] = [];
    let day = gridStart;
    while (out.length < 42 && (out.length % 7 !== 0 || day <= monthEnd)) {
      out.push(day);
      day = addDays(day, 1);
    }
    return out;
  }, [cursor, weekStartsOn]);

  const weeks = useMemo(() => {
    const out: string[][] = [];
    for (let i = 0; i < days.length; i += 7) out.push(days.slice(i, i + 7));
    return out;
  }, [days]);

  const headerLabels = useMemo(() => {
    const sample = weekDays(today, weekStartsOn);
    return sample.map(weekdayShort);
  }, [today, weekStartsOn]);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border bg-card card-shadow">
      <div className="grid shrink-0 grid-cols-7 border-b text-center text-[12.5px] font-bold text-muted-foreground">
        {headerLabels.map((label) => (
          <div key={label} className="py-2.5">{label}</div>
        ))}
      </div>
      {weeks.map((week, weekIdx) => (
        <MonthWeek
          key={weekIdx}
          days={week}
          bookings={bookings}
          today={today}
          cursorMonth={cursor.slice(0, 7)}
          timeFormat={settings.timeFormat}
          onDayClick={onDayClick}
          onOpenEvent={onOpenEvent}
        />
      ))}
    </div>
  );
}

function MonthWeek({
  days,
  bookings,
  today,
  cursorMonth,
  timeFormat,
  onDayClick,
  onOpenEvent,
}: {
  days: string[];
  bookings: BookingDTO[];
  today: string;
  cursorMonth: string;
  timeFormat: "12h" | "24h";
  onDayClick: (day: string) => void;
  onOpenEvent: (booking: BookingDTO) => void;
}) {
  const weekStart = days[0];
  const weekEndExclusive = addDays(days[6], 1);

  // Every booking lands in EVERY day it covers, as its own flat chip —
  // one continuous-thread look is gone. Multi-day chips carry ‹ / ›
  // continuation marks so a span still reads across days.
  const chipsPerColumn = useMemo(() => {
    const columns: DayChip[][] = Array.from({ length: 7 }, () => []);
    for (const booking of bookings) {
      if (booking.start >= weekEndExclusive || booking.end <= `${weekStart}T00:00`) continue;
      const startDay = booking.start.slice(0, 10);
      const rawEndDay = booking.end.slice(0, 10);
      const endAtMidnight = booking.end.slice(11, 16) === "00:00";
      const lastDay = endAtMidnight && rawEndDay > startDay ? addDays(rawEndDay, -1) : rawEndDay;
      for (let idx = 0; idx < 7; idx++) {
        const day = days[idx];
        if (day < startDay || day > lastDay) continue;
        columns[idx].push({
          booking,
          day,
          continuesLeft: startDay < day,
          continuesRight: lastDay > day,
          startsHere: startDay === day,
        });
      }
    }
    for (const column of columns) column.sort((a, b) => a.booking.start.localeCompare(b.booking.start) || a.day.localeCompare(b.day));
    return columns;
  }, [bookings, weekStart, weekEndExclusive, days]);

  return (
    <div className="grid min-h-0 flex-1 grid-cols-7 border-b last:border-b-0">
      {days.map((day, idx) => {
        const inMonth = day.slice(0, 7) === cursorMonth;
        const isToday = day === today;
        const isWeekend = weekdayIndex(day) === 0 || weekdayIndex(day) === 6;
        const column = chipsPerColumn[idx];
        return (
          <MonthCell
            key={day}
            day={day}
            column={column}
            inMonth={inMonth}
            isToday={isToday}
            isWeekend={isWeekend}
            last={idx % 7 === 6}
            timeFormat={timeFormat}
            onDayClick={onDayClick}
            onOpenEvent={onOpenEvent}
          />
        );
      })}
    </div>
  );
}

/** One month day: its number, then as many capsules as fit, then "+N more". */
function MonthCell({
  day,
  column,
  inMonth,
  isToday,
  isWeekend,
  last,
  timeFormat,
  onDayClick,
  onOpenEvent,
}: {
  day: string;
  column: DayChip[];
  inMonth: boolean;
  isToday: boolean;
  isWeekend: boolean;
  last: boolean;
  timeFormat: "12h" | "24h";
  onDayClick: (day: string) => void;
  onOpenEvent: (booking: BookingDTO) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(3);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => setFits(Math.max(1, Math.floor((el.clientHeight - 2) / 26)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const shown = column.length > fits ? fits - 1 : column.length;
  const overflow = column.length - shown;
  return (
    <div
      onClick={() => onDayClick(day)}
      role="button"
      aria-label={`Open ${day}`}
      className={`day-cell group relative flex min-h-0 cursor-pointer flex-col gap-1 p-1.5 ${last ? "" : "border-r"} ${
        inMonth ? (isWeekend ? "bg-secondary/40" : "") : "bg-secondary/30"
      }`}
    >
      <div className="flex shrink-0 justify-end">
        <span
          className={`flex h-7 min-w-7 items-center justify-center px-1.5 font-display text-[15px] tabular-nums ${
            isToday ? "rounded-lg bg-primary font-bold text-primary-foreground" : inMonth ? "font-bold text-foreground" : "font-bold text-muted-foreground/50"
          }`}
        >
          {Number(day.slice(8, 10))}
        </span>
      </div>
      <div ref={ref} className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden">
        {column.slice(0, Math.max(0, shown)).map((chip) => (
          <MonthChip key={`${chip.booking.id}:${chip.day}`} chip={chip} timeFormat={timeFormat} onOpenEvent={onOpenEvent} />
        ))}
        {overflow > 0 ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onDayClick(day);
            }}
            className="px-1 text-left text-[12px] font-semibold text-muted-foreground hover:text-primary"
          >
            +{overflow} more
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** A flat per-day chip: light field, dot, time (or ‹ when it runs in), title, › when it runs on. */
function MonthChip({ chip, timeFormat, onOpenEvent }: { chip: DayChip; timeFormat: "12h" | "24h"; onOpenEvent: (b: BookingDTO) => void }) {
  const b = chip.booking;
  const color = bookingColor(b);
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onOpenEvent(b);
      }}
      className="chip-hover flex w-full items-center gap-1.5 overflow-hidden rounded-lg border px-1.5 py-[2.5px] text-left"
      style={{ background: `${color}26`, borderColor: `${color}55` }}
      title={`${b.title} · ${b.ownerName}`}
    >
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
      {chip.continuesLeft ? (
        <span className="shrink-0 text-[11px] font-bold leading-none text-foreground/55" aria-hidden>
          ‹
        </span>
      ) : (
        <span className="hidden shrink-0 text-[11.5px] font-semibold tabular-nums text-foreground/75 sm:inline">
          {prettyTime(b.start.slice(11, 16), timeFormat)}
        </span>
      )}
      <span className="truncate text-[12.5px] font-semibold text-foreground/90">{b.title}</span>
      {chip.continuesRight ? (
        <span className="ml-auto shrink-0 text-[11px] font-bold leading-none text-foreground/55" aria-hidden>
          ›
        </span>
      ) : null}
    </button>
  );
}

// ---------- week + the four-day window ----------

// Mobile (< lg) scrolls a fixed-height grid; desktop (lg+) stretches the
// same % positioned grid to fill the viewport, so the whole window and
// its day numbers are visible at once — no scrolling.
const MOBILE_HOUR_PX = 45;

function TimeGrid({
  bookings,
  days,
  activeDay,
  user,
  settings,
  onSlotClick,
  onOpenEvent,
  onDayHeaderClick,
}: Omit<CalendarViewProps, "teams" | "loading" | "onRangeChange" | "onNewBooking" | "filters" | "focusDay" | "jumpDay" | "onOpenEvent" | "searchSlot" | "onFiltersChange"> & {
  bookings: BookingDTO[];
  days: string[];
  /** The highlighted day inside the window. */
  activeDay?: string;
  onSlotClick: (prefill?: { start: string; end: string }) => void;
  onOpenEvent: (booking: BookingDTO) => void;
  /** Clicking a day header selects that day. */
  onDayHeaderClick?: (day: string) => void;
}) {
  const today = todayDatePart();
  const spanMin = DAY_END_MIN - DAY_START_MIN;
  const hours = Array.from({ length: (DAY_END_MIN - DAY_START_MIN) / 60 + 1 }, (_, i) => DAY_START_MIN + i * 60);
  const scrollRef = useRef<HTMLDivElement>(null);
  const spanKey = `${days[0]}..${days[days.length - 1]}:${bookings.length}`;
  // the red "now" line moves every half minute
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Wake the grid at a sensible hour: 8 AM, or the first booking if
  // earlier. Desktop has nothing to scroll, so this is a no-op there.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let firstStart = DAY_START_MIN;
    for (const b of bookings) {
      if (b.start.slice(0, 10) >= days[0] && b.start.slice(0, 10) <= days[days.length - 1]) {
        firstStart = Math.min(firstStart, stampToMinutes(b.start));
      }
    }
    const target = Math.max(0, Math.min(firstStart, 8 * 60) - DAY_START_MIN - 30);
    if (el.scrollHeight > el.clientHeight) {
      el.scrollTop = (target / 60) * MOBILE_HOUR_PX;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spanKey]);

  function clickSlot(event: React.MouseEvent<HTMLDivElement>, day: string) {
    if (event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    const minutes = DAY_START_MIN + ratio * spanMin;
    const snapped = Math.round(minutes / 30) * 30;
    const start = `${day}T${minutesToStampTime(snapped)}`;
    const end = `${day}T${minutesToStampTime(snapped + 60)}`;
    onSlotClick({ start, end });
  }

  // "Now" as the wall clock reads it in the studio's timezone (IST).
  const nowInfo = (() => {
    if (!days.includes(today)) return null;
    const stamp = stampFromEpochInZone(nowMs, settings.timezone);
    const minutes = stampToMinutes(stamp);
    if (minutes < DAY_START_MIN || minutes > DAY_END_MIN) return null;
    return {
      top: ((minutes - DAY_START_MIN) / spanMin) * 100,
      label: prettyTime(minutesToStampTime(minutes), settings.timeFormat),
    };
  })();

  const gridHeight = (spanMin / 60) * MOBILE_HOUR_PX;
  const allDay = useMemo(() => days.map((day) => daySlices(bookings, day).filter(isAllDaySlice)), [bookings, days]);
  const tzChip = timezoneChip(settings.timezone);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card card-shadow [--rail-w:56px] sm:[--rail-w:72px]">
      {/* day header — the concept's .dh cards: micro weekday, big grotesk number */}
      <div className="shrink-0 border-b px-2.5 pb-1.5 pt-2">
        <div className="flex">
          <div className="flex w-[var(--rail-w)] shrink-0 items-end justify-start pb-1 pl-0.5">
            <span className="label-mono text-[11px] text-muted-foreground">{tzChip}</span>
          </div>
          {days.map((day) => {
            const isToday = day === today;
            const isFocused = activeDay === day && !isToday;
            const isWeekend = weekdayIndex(day) === 0 || weekdayIndex(day) === 6;
            return (
              <div key={day} className="min-w-0 flex-1 px-[3px]">
                <button
                  type="button"
                  onClick={() => onDayHeaderClick?.(day)}
                  aria-label={`Select ${day}`}
                  aria-current={isToday ? "date" : undefined}
                  className={`w-full rounded-[12px] px-1 py-2 text-center transition-colors ${
                    isToday
                      ? "bg-[var(--red-tint)]"
                      : isFocused
                        ? "bg-secondary ring-1 ring-primary/35"
                        : isWeekend
                          ? "bg-secondary/50"
                          : "hover:bg-secondary"
                  }`}
                >
                  <span
                    className={`label-mono block text-[10.5px] leading-none ${isToday ? "" : "text-muted-foreground"}`}
                    style={isToday ? { color: "var(--primary)" } : undefined}
                  >
                    {isToday ? `${weekdayShort(day)} · today` : weekdayShort(day)}
                  </span>
                  <span
                    className={`mt-1.5 block font-display text-[18px] font-bold leading-none ${isToday ? "text-primary" : "text-foreground"}`}
                  >
                    {Number(day.slice(8, 10))}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
        {allDay.some((list) => list.length > 0) ? (
          <div className="mt-1.5 flex">
            <div className="flex w-[var(--rail-w)] shrink-0 items-center pl-0.5">
              <span className="text-[11px] font-semibold text-muted-foreground">All day</span>
            </div>
            {days.map((day, i) => (
              <div key={day} className="flex min-w-0 flex-1 flex-col gap-1 px-[3px]">
                {allDay[i].slice(0, 2).map((slice) => {
                  const color = bookingColor(slice.booking);
                  return (
                    <button
                      key={slice.booking.id}
                      type="button"
                      onClick={() => onOpenEvent(slice.booking)}
                      className="chip-hover flex min-w-0 items-center gap-1.5 rounded-md border px-1.5 py-[3px] text-left"
                      style={{ background: `${color}22`, borderColor: `${color}55` }}
                      title={`${slice.booking.title}, ${prettyStampRange(slice.booking.start, slice.booking.end)}`}
                    >
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
                      <span className="min-w-0 truncate text-[11.5px] font-bold">{slice.booking.title}</span>
                    </button>
                  );
                })}
                {allDay[i].length > 2 ? (
                  <button
                    type="button"
                    onClick={() => onDayHeaderClick?.(day)}
                    className="text-left text-[11px] font-semibold text-muted-foreground hover:text-foreground"
                  >
                    +{allDay[i].length - 2} more
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto scrollbar-thin lg:overflow-hidden">
        <div
          className="flex h-[var(--grid-h)] pt-1.5 lg:h-full"
          style={{ "--grid-h": `${gridHeight}px` } as React.CSSProperties}
        >
          {/* hour ruler — % positioned, so any grid height works */}
          <div className="relative w-[var(--rail-w)] shrink-0">
            {hours.slice(0, -1).map((minute) => (
              <span
                key={minute}
                className="absolute right-1.5 flex -translate-y-1/2 items-baseline whitespace-nowrap"
                style={{ top: `${((minute - DAY_START_MIN) / spanMin) * 100}%` }}
              >
                <span className="text-[12px] font-semibold tabular-nums text-muted-foreground">
                  {prettyTime(minutesToStampTime(minute), settings.timeFormat)}
                </span>
              </span>
            ))}
          </div>
          {/* columns */}
          <div className="relative flex flex-1">
            <div className="relative flex h-full flex-1">
              {/* horizontal hour lines */}
              {hours.slice(0, -1).map((minute) => (
                <div
                  key={minute}
                  className="pointer-events-none absolute left-0 right-0 border-t"
                  style={{ top: `${((minute - DAY_START_MIN) / spanMin) * 100}%`, borderColor: "var(--grid-line)" }}
                  aria-hidden
                />
              ))}
              {nowInfo !== null ? (
                <div
                  className="pointer-events-none absolute left-0 right-0"
                  style={{ top: `${nowInfo.top}%` }}
                  aria-hidden
                >
                  {/* the red current-time line — painted BEFORE the day
                      columns, so it runs BEHIND the booked boards */}
                  <span className="block h-[2px] w-full bg-[var(--teal-brand)]" />
                  <span className="absolute -top-[11px] left-1 flex items-center rounded-md bg-[var(--teal-brand)] px-2 py-[3.5px] text-[11px] font-bold leading-none text-primary-foreground shadow-md">
                    {nowInfo.label}
                  </span>
                </div>
              ) : null}
              {days.map((day) => (
                <DayColumn
                  key={day}
                  day={day}
                  bookings={bookings}
                  user={user}
                  timeFormat={settings.timeFormat}
                  onSlotClick={(event) => clickSlot(event, day)}
                  onOpenEvent={onOpenEvent}
                  isToday={day === today}
                  isFocused={activeDay === day && day !== today}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function DayColumn({
  day,
  bookings,
  user,
  timeFormat,
  onSlotClick,
  onOpenEvent,
  isToday,
  isFocused,
}: {
  day: string;
  bookings: BookingDTO[];
  user: SessionUser;
  timeFormat: "12h" | "24h";
  onSlotClick: (event: React.MouseEvent<HTMLDivElement>) => void;
  onOpenEvent: (booking: BookingDTO) => void;
  isToday: boolean;
  isFocused: boolean;
}) {
  const spanMin = DAY_END_MIN - DAY_START_MIN;
  const isWeekend = weekdayIndex(day) === 0 || weekdayIndex(day) === 6;

  // Every booking touching this day gets a board here, clamped to the
  // visible window. Days a multi-day booking holds from end to end are
  // shown once in the all-day row above the grid instead.
  const timed = useMemo(() => daySlices(bookings, day).filter((slice) => !isAllDaySlice(slice)), [bookings, day]);

  // Bookings that overlap in time inside this day are drawn as a stack.
  const clusters = useMemo(() => clusterSlices(timed), [timed]);

  return (
    <div
      onClick={onSlotClick}
      className={`day-col relative min-w-0 flex-1 cursor-copy border-r last:border-r-0 ${
        isToday ? "border-x" : isFocused ? "bg-secondary/45" : isWeekend ? "bg-secondary/25" : ""
      }`}
      style={
        isToday
          ? {
              height: "100%",
              background: "linear-gradient(180deg, rgba(231, 59, 69, 0.045), rgba(231, 59, 69, 0.09))",
              borderLeftColor: "rgba(231, 59, 69, 0.14)",
              borderRightColor: "rgba(231, 59, 69, 0.14)",
            }
          : { height: "100%" }
      }
      role="presentation"
    >
      {clusters.map((cluster) => {
        if (cluster.length === 1) {
          const only = cluster[0];
          const top = ((only.startMin - DAY_START_MIN) / spanMin) * 100;
          const height = ((only.endMin - only.startMin) / spanMin) * 100;
          return (
            <EventCapsule
              key={only.booking.id}
              entry={only}
              heightPct={height}
              style={{ top: `${top}%`, height: `${Math.max(height, 3.2)}%`, left: "3px", right: "3px" }}
              mine={only.booking.ownerId === user.id || only.booking.participants.some((p) => p.id === user.id)}
              timeFormat={timeFormat}
              onOpenEvent={onOpenEvent}
            />
          );
        }
        return stackLayout(cluster, spanMin).map((card) => (
          <EventCapsule
            key={card.entry.booking.id}
            entry={card.entry}
            heightPct={card.heightPct}
            style={card.style}
            stack={card.stack}
            mine={card.entry.booking.ownerId === user.id || card.entry.booking.participants.some((p) => p.id === user.id)}
            timeFormat={timeFormat}
            onOpenEvent={onOpenEvent}
          />
        ));
      })}
    </div>
  );
}

/** The time a slice shows: "08:00 - 10:00", or how it runs across days. */
function sliceTime(entry: DaySlice, timeFormat: "12h" | "24h"): string {
  const b = entry.booking;
  const s = prettyTime(b.start.slice(11, 16), timeFormat);
  const e = prettyTime(b.end.slice(11, 16), timeFormat);
  if (entry.startsHere && entry.endsHere) return `${s} - ${e}`;
  if (entry.startsHere) return `${s} - ${shortDate(entry.lastDay)}`;
  if (entry.endsHere) return `Until ${e}`;
  return "All day";
}

// Overlapping bookings stack like cards on a desk: each later one sits on
// top, nudged right (STACK_LEFT) and, when they start together, down
// (STACK_TOP) so the title underneath stays readable. Cards underneath
// stop short of the column's right edge (STACK_RIGHT). Only the part of a
// top card that actually covers another one turns see-through.
const STACK_LEFT = 14; // px per level
const STACK_RIGHT = 14; // px
const STACK_TOP = 42; // px: room for a two-line title plus padding

interface StackInfo {
  /** This card covers the one below it (it is see-through there). */
  covers: boolean;
  /** Another card sits on this one: only its title (top) stays in view. */
  covered: boolean;
  /** How much of this card's height, from the bottom, is clear of the card below (%). */
  clearBottomPct: number;
}

function stackLayout(cluster: DaySlice[], spanMin: number) {
  // first to start goes at the bottom; same start: the one booked first
  const ordered = [...cluster].sort(
    (a, b) => a.startMin - b.startMin || (a.booking.createdAt ?? "").localeCompare(b.booking.createdAt ?? "") || a.endMin - b.endMin,
  );
  let prevTop = "";
  return ordered.map((entry, i) => {
    const topPct = ((entry.startMin - DAY_START_MIN) / spanMin) * 100;
    const endPct = ((entry.endMin - DAY_START_MIN) / spanMin) * 100;
    // never higher than the card below's title line
    const top = i === 0 ? `${topPct}%` : `max(${topPct}%, calc(${prevTop} + ${STACK_TOP}px))`;
    prevTop = top;
    const last = i === ordered.length - 1;
    const below = i > 0 ? ordered[i - 1] : null;
    const clearBottomPct =
      below && entry.endMin > below.endMin ? Math.min(100, ((entry.endMin - below.endMin) / Math.max(1, entry.endMin - entry.startMin)) * 100) : 0;
    const style: React.CSSProperties = {
      top,
      height: `max(28px, calc(${endPct}% - ${top}))`,
      left: `${3 + i * STACK_LEFT}px`,
      right: last ? "3px" : `${3 + STACK_RIGHT}px`,
      zIndex: 2 + i,
    };
    return {
      entry,
      style,
      heightPct: ((entry.endMin - entry.startMin) / spanMin) * 100 - (i > 0 && entry.startMin - (below?.startMin ?? 0) < 45 ? 3.5 : 0),
      stack: { covers: i > 0, covered: !last, clearBottomPct } as StackInfo,
    };
  });
}

/**
 * One booking on the day and week grids: just its title (bold, in the
 * normal text colour) and its time, "10:00 - 12:00". Everything else is
 * one click away in the booking's details.
 */
function EventCapsule({
  entry,
  heightPct,
  style,
  stack,
  mine,
  timeFormat,
  onOpenEvent,
}: {
  entry: DaySlice;
  heightPct: number;
  style: React.CSSProperties;
  stack?: StackInfo;
  mine: boolean;
  timeFormat: "12h" | "24h";
  onOpenEvent: (booking: BookingDTO) => void;
}) {
  const b = entry.booking;
  const color = bookingColor(b);
  const time = sliceTime(entry, timeFormat);
  // one hour is 6.25% of the 16-hour grid; anything up to about 1h15m
  // gets one line (title first), since two lines don't fit that height
  const oneLine = heightPct < 8;
  const tint = `color-mix(in srgb, ${color} 17%, var(--card))`;
  // the covering part of a stacked card is see-through; the rest stays solid
  const clearX = `calc(100% - ${STACK_RIGHT}px)`;
  const clearY = `${100 - (stack?.clearBottomPct ?? 0)}%`;
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onOpenEvent(b);
      }}
      className={`event-capsule chip-hover absolute flex flex-col overflow-hidden rounded-[12px] border text-left ${oneLine && !stack?.covered ? "justify-center px-2 py-0.5" : stack ? "px-2 py-1" : "px-2 py-1.5"} ${
        mine ? "ring-[1.5px] ring-primary/50" : ""
      } ${stack?.covers ? "shadow-[0_4px_14px_-6px_rgba(0,0,0,0.35)]" : ""}`}
      style={{ ...style, borderColor: `color-mix(in srgb, ${color} 55%, transparent)`, borderLeftWidth: 3, borderLeftColor: color }}
      title={`${b.title}, ${time}`}
    >
      {stack?.covers ? (
        <>
          <span className="pointer-events-none absolute inset-0" style={{ background: tint, opacity: 0.78, clipPath: `inset(0 ${STACK_RIGHT}px ${stack.clearBottomPct}% 0)` }} aria-hidden />
          <span
            className="pointer-events-none absolute inset-0"
            style={{ background: tint, clipPath: `polygon(${clearX} 0, 100% 0, 100% 100%, 0 100%, 0 ${clearY}, ${clearX} ${clearY})` }}
            aria-hidden
          />
        </>
      ) : (
        <span className="pointer-events-none absolute inset-0" style={{ background: tint }} aria-hidden />
      )}
      {stack?.covered ? (
        // a card sits on this one: its title stays readable above it; the time is in the details
        <span className="cap-title relative line-clamp-2 min-w-0 text-[12.5px] font-bold leading-[1.25] text-foreground">{b.title}</span>
      ) : oneLine ? (
        <span className="@container relative flex min-w-0 items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-[12.5px] font-bold text-foreground">{b.title}</span>
          {/* the time only when the column has room; the title always wins */}
          <span className="hidden shrink-0 text-[10.5px] font-semibold tabular-nums text-foreground/65 @[10rem]:inline">{time.split(" - ")[0]}</span>
        </span>
      ) : (
        <>
          {/* the board measures itself (CSS container query): when a stack
              squeezes it, the time row goes first and the title keeps one line */}
          <span className={`cap-title relative min-w-0 text-[13px] font-bold leading-[1.25] text-foreground ${heightPct >= 9 ? "line-clamp-2" : "line-clamp-1"}`}>{b.title}</span>
          <span className="cap-time relative mt-auto truncate whitespace-nowrap pt-1 text-[11px] font-semibold tabular-nums text-foreground/70">{time}</span>
        </>
      )}
    </button>
  );
}

/** A multi-day booking that holds this whole visible day: shown in the all-day row. */
function isAllDaySlice(slice: DaySlice): boolean {
  return !(slice.startsHere && slice.endsHere) && slice.startMin <= DAY_START_MIN && slice.endMin >= DAY_END_MIN;
}

/** Every booking touching a day, clamped to the visible window. */
function daySlices(bookings: BookingDTO[], day: string): DaySlice[] {
  const dayStart = `${day}T00:00`;
  const dayEnd = `${addDays(day, 1)}T00:00`;
  const slices: DaySlice[] = [];
  for (const b of bookings) {
    if (b.end <= dayStart || b.start >= dayEnd) continue;
    const startDay = b.start.slice(0, 10);
    const rawEndDay = b.end.slice(0, 10);
    const endAtMidnight = b.end.slice(11, 16) === "00:00";
    const lastDay = endAtMidnight && rawEndDay > startDay ? addDays(rawEndDay, -1) : rawEndDay;
    if (day < startDay || day > lastDay) continue;
    const startsHere = startDay === day;
    const endsHere = lastDay === day;
    const startMin = startsHere ? Math.max(DAY_START_MIN, stampToMinutes(b.start)) : DAY_START_MIN;
    let endMin: number;
    if (!endsHere || endAtMidnight) {
      // runs into tomorrow, or ends exactly at midnight: the whole visible day is held
      endMin = DAY_END_MIN;
    } else {
      const raw = stampToMinutes(b.end);
      if (raw <= DAY_START_MIN) continue; // ends before the grid wakes
      endMin = Math.min(DAY_END_MIN, raw);
    }
    if (endMin <= startMin) continue;
    slices.push({ booking: b, startMin, endMin, startsHere, endsHere, startDay, lastDay });
  }
  return slices;
}

/** Group slices that overlap in time (directly or through a chain). */
function clusterSlices(slices: DaySlice[]): DaySlice[][] {
  const sorted = [...slices].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  const out: DaySlice[][] = [];
  let current: DaySlice[] = [];
  let currentEnd = -1;
  for (const slice of sorted) {
    if (current.length > 0 && slice.startMin >= currentEnd) {
      out.push(current);
      current = [];
      currentEnd = -1;
    }
    current.push(slice);
    currentEnd = Math.max(currentEnd, slice.endMin);
  }
  if (current.length) out.push(current);
  return out;
}

interface DaySlice {
  booking: BookingDTO;
  startMin: number;
  endMin: number;
  startsHere: boolean;
  endsHere: boolean;
  startDay: string;
  lastDay: string;
}

function MobileFilterPopover({
  teams,
  assets,
  filters,
  onChange,
}: {
  teams: TeamDTO[];
  assets: AssetDTO[];
  filters: CalendarFilters;
  onChange?: (next: CalendarFilters) => void;
}) {
  const [assetQuery, setAssetQuery] = useState("");
  if (!onChange) return null;
  const filtered = filters.hiddenTeams.size > 0 || filters.hiddenAssets.size > 0;
  const filteredAssets = (() => {
    const needle = assetQuery.trim().toLowerCase();
    if (!needle) return assets;
    return assets.filter(
      (a) => a.name.toLowerCase().includes(needle) || a.category.toLowerCase().includes(needle) || (a.tag ?? "").toLowerCase().includes(needle),
    );
  })();
  function toggleHidden(key: "hiddenTeams" | "hiddenAssets", value: string) {
    const next = new Set(filters[key]);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    if (key === "hiddenTeams") onChange!({ ...filters, hiddenTeams: next });
    else onChange!({ ...filters, hiddenAssets: next });
  }
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          className="relative h-10 w-10 rounded-[12px] lg:hidden"
          aria-label={filtered ? "Filter (some teams or gear hidden)" : "Filter"}
        >
          <Filter className="h-4 w-4" aria-hidden />
          {filtered ? <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary" aria-hidden /> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 space-y-3">
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold text-muted-foreground">Teams</Label>
          {teams.map((team) => (
            <label key={team.id} className="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox checked={!filters.hiddenTeams.has(team.name)} onCheckedChange={() => toggleHidden("hiddenTeams", team.name)} />
              {team.name}
            </label>
          ))}
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold text-muted-foreground">Gear and rooms (hide bookings using them)</Label>
          <div className="relative">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" aria-hidden />
            <input
              value={assetQuery}
              onChange={(e) => setAssetQuery(e.target.value)}
              placeholder="Find gear"
              className="h-8 w-full rounded-full border bg-background pl-8 pr-2 text-sm outline-none placeholder:text-muted-foreground"
              aria-label="Find gear to filter"
            />
          </div>
          <div className="relative max-h-44 space-y-0.5 overflow-y-auto scrollbar-thin">
            {filteredAssets.length === 0 ? (
              <p className="px-1 py-2 text-center text-xs text-muted-foreground">No gear matches.</p>
            ) : (
              filteredAssets.map((asset) => (
                <label key={asset.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-secondary">
                  <Checkbox checked={!filters.hiddenAssets.has(asset.id)} onCheckedChange={() => toggleHidden("hiddenAssets", asset.id)} />
                  <span className="min-w-0 flex-1 truncate">{asset.name}</span>
                  {asset.tag ? <span className="text-[10px] text-muted-foreground">{asset.tag}</span> : null}
                </label>
              ))
            )}
          </div>
        </div>
        <label className="flex cursor-pointer items-center gap-2 border-t pt-2 text-sm">
          <Checkbox checked={filters.onlyMine} onCheckedChange={(checked) => onChange({ ...filters, onlyMine: Boolean(checked) })} />
          Only where I am
        </label>
      </PopoverContent>
    </Popover>
  );
}

// ---------- phones ----------

/** ISO week number, for the "Week 47 · 2026" subtitle. */
function isoWeek(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const target = new Date(y, m - 1, d);
  const dayNum = (target.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNum + 3);
  const firstThursday = new Date(target.getFullYear(), 0, 4);
  const firstDayNum = (firstThursday.getDay() + 6) % 7;
  firstThursday.setDate(firstThursday.getDate() - firstDayNum + 3);
  return 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 24 * 3600 * 1000));
}

function bookingsOn(bookings: BookingDTO[], day: string): BookingDTO[] {
  const dayStart = `${day}T00:00`;
  const dayEnd = `${addDays(day, 1)}T00:00`;
  return bookings.filter((b) => b.start < dayEnd && b.end > dayStart).sort((a, b) => a.start.localeCompare(b.start));
}

/** "Now" on the studio's wall clock, ticking every 30 seconds. */
function useWallNow(timezone: string): string {
  const [now, setNow] = useState(() => nowStampInZone(timezone));
  useEffect(() => {
    const timer = window.setInterval(() => setNow(nowStampInZone(timezone)), 30_000);
    return () => window.clearInterval(timer);
  }, [timezone]);
  return now;
}

/**
 * The phone's day view ("praper · on the go"): the calendar week as seven
 * pills, the big date with the day's count, then tinted booking cards with
 * the red now-rule threaded in time order and the gear heads-up below.
 */
function MobileAgenda({
  cursor,
  bookings,
  loading,
  userId,
  canBook,
  weekStartsOn,
  timeFormat,
  timezone,
  onPickDay,
  onShiftWeek,
  onOpenEvent,
}: {
  cursor: string;
  bookings: BookingDTO[];
  loading: boolean;
  userId: string;
  canBook: boolean;
  weekStartsOn: 0 | 1;
  timeFormat: "12h" | "24h";
  timezone: string;
  onPickDay: (day: string) => void;
  onShiftWeek: (direction: 1 | -1) => void;
  onOpenEvent: (booking: BookingDTO) => void;
}) {
  const now = useWallNow(timezone);
  const today = now.slice(0, 10);
  const days = useMemo(() => calendarWeek(cursor, weekStartsOn), [cursor, weekStartsOn]);
  const list = useMemo(() => bookingsOn(bookings, cursor), [bookings, cursor]);
  const isToday = cursor === today;
  // the rule sits after what has started (ended or live), before what's still to come
  const firstLater = list.findIndex((b) => b.start > now);
  const ruleAt = !isToday || list.length === 0 ? -1 : firstLater === -1 ? list.length : firstLater;
  const handoffs = useMemo(() => (isToday ? findHandoffs(bookings, now) : []), [isToday, bookings, now]);

  // the header shrinks once the list scrolls, so the cards get the room
  const [compact, setCompact] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  // our own jump to the now-rule shouldn't shrink the header; the person's scrolling does
  const autoScrolled = useRef(false);

  // open with the now-rule slightly above the middle
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const rule = box.querySelector<HTMLElement>("[data-now-line]");
    if (!rule) {
      box.scrollTop = 0;
      return;
    }
    // the scroller is the rule's offset parent
    const target = Math.max(0, rule.offsetTop - box.clientHeight * 0.4);
    if (Math.abs(box.scrollTop - target) > 1) {
      autoScrolled.current = true;
      box.scrollTop = target;
    }
  }, [cursor, list.length]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <WeekStrip days={days} selected={cursor} today={today} compact={compact} onPick={onPickDay} onShiftWeek={onShiftWeek} />
      <div className={`px-0.5 transition-[margin] duration-200 motion-reduce:transition-none ${compact ? "mt-2.5" : "mt-5"}`}>
        <DayHeader day={cursor} count={list.length} compact={compact} />
      </div>
      <div
        ref={scroller}
        onScroll={(e) => {
          const top = e.currentTarget.scrollTop;
          if (autoScrolled.current) {
            autoScrolled.current = false;
            return;
          }
          if (!compact && top > 24) setCompact(true);
          else if (compact && top < 4) setCompact(false);
        }}
        className="relative mt-3 min-h-0 flex-1 overflow-y-auto scrollbar-thin px-0.5 pb-28 lg:pb-2"
      >
        {loading && list.length === 0 ? (
          <BoardSkeleton />
        ) : list.length === 0 ? (
          <EmptyDay />
        ) : (
          <div className="flex flex-col gap-2.5">
            {list.map((b, idx) => (
              <Fragment key={b.id}>
                {idx === ruleAt ? <NowRule now={now} timeFormat={timeFormat} /> : null}
                <BoardCard booking={b} day={cursor} now={now} timeFormat={timeFormat} onOpen={onOpenEvent} />
              </Fragment>
            ))}
            {ruleAt === list.length ? <NowRule now={now} timeFormat={timeFormat} /> : null}
          </div>
        )}
        {handoffs.length > 0 ? (
          <div className="mt-3">
            <HandoffBanner handoffs={handoffs} today={today} timeFormat={timeFormat} userId={userId} canNudge={canBook} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** The phone's week view: each day of the window with its cards, under a sticky day line. */
function MobileWeekList({
  days,
  bookings,
  loading,
  timeFormat,
  timezone,
  onPickDay,
  onOpenEvent,
}: {
  days: string[];
  bookings: BookingDTO[];
  loading: boolean;
  timeFormat: "12h" | "24h";
  timezone: string;
  onPickDay: (day: string) => void;
  onOpenEvent: (booking: BookingDTO) => void;
}) {
  const now = useWallNow(timezone);
  const today = now.slice(0, 10);
  const total = useMemo(() => {
    const first = `${days[0]}T00:00`;
    const last = `${addDays(days[days.length - 1], 1)}T00:00`;
    return bookings.filter((b) => b.start < last && b.end > first).length;
  }, [bookings, days]);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-baseline gap-2.5 px-0.5">
        <h2 className="font-display text-[25px] font-bold leading-none tracking-tight text-foreground">
          {shortDate(days[0])} – {shortDate(days[days.length - 1])}
        </h2>
        <span className="label-mono text-[10.5px] font-semibold uppercase tracking-[0.16em] text-primary">
          {total} {total === 1 ? "booking" : "bookings"}
        </span>
      </div>
      <div className="relative mt-3 min-h-0 flex-1 overflow-y-auto scrollbar-thin px-0.5 pb-28 lg:pb-2">
        {loading && bookings.length === 0 ? (
          <BoardSkeleton />
        ) : (
          days.map((day) => {
            const list = bookingsOn(bookings, day);
            const isToday = day === today;
            return (
              <section key={day} className="pb-4">
                <button
                  type="button"
                  onClick={() => onPickDay(day)}
                  className="flex min-h-[44px] w-full items-center gap-2 text-left"
                  aria-label={`Open ${prettyDate(day)}`}
                >
                  <span className={`font-display text-[17px] font-bold tracking-tight ${isToday ? "text-primary" : "text-foreground"}`}>
                    {prettyDate(day)}
                  </span>
                  {isToday ? <span className="label-mono rounded-full bg-primary/10 px-2 py-[3px] text-[9.5px] font-semibold uppercase tracking-[0.14em] text-primary">Today</span> : null}
                  <span className={`label-mono ml-auto text-[10px] font-semibold uppercase tracking-[0.14em] ${list.length ? "text-primary" : "text-muted-foreground"}`}>
                    {list.length === 0 ? "Free" : `${list.length} ${list.length === 1 ? "booking" : "bookings"}`}
                  </span>
                </button>
                {list.length > 0 ? (
                  <div className="mt-1 flex flex-col gap-2.5">
                    {list.map((b) => (
                      <BoardCard key={b.id} booking={b} day={day} now={now} timeFormat={timeFormat} onOpen={onOpenEvent} />
                    ))}
                  </div>
                ) : null}
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}

/** The phone's month: a compact grid with a dot per booking; tap a date to open it. */
function MobileMonth({
  cursor,
  bookings,
  settings,
  onDayClick,
}: {
  cursor: string;
  bookings: BookingDTO[];
  settings: PublicSettings;
  onDayClick: (day: string) => void;
}) {
  const today = todayInZone(settings.timezone);
  const gridStart = weekStarts(`${cursor.slice(0, 7)}-01`, settings.weekStartsOn);
  // only the weeks this month touches (5 or 6, sometimes 4)
  const [cy, cm] = cursor.split("-").map(Number);
  const nextMonth = cm === 12 ? `${cy + 1}-01-01` : `${cy}-${String(cm + 1).padStart(2, "0")}-01`;
  const monthEnd = addDays(nextMonth, -1);
  let weeks = 4;
  while (addDays(gridStart, weeks * 7 - 1) < monthEnd) weeks++;
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(gridStart, i));
  const labels = weekDays(today, settings.weekStartsOn).map(weekdayShort);
  return (
    <div className="rounded-2xl border bg-card p-2 card-shadow">
      <div className="grid grid-cols-7 pb-1 text-center text-[11px] font-semibold text-muted-foreground">
        {labels.map((l) => (
          <span key={l}>{l.slice(0, 2)}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1">
        {days.map((day) => {
          const inMonth = day.slice(0, 7) === cursor.slice(0, 7);
          const list = bookingsOn(bookings, day);
          const isToday = day === today;
          return (
            <button
              key={day}
              type="button"
              onClick={() => onDayClick(day)}
              aria-label={`Open ${day}, ${list.length} bookings`}
              className="flex h-12 flex-col items-center justify-start gap-1 rounded-xl pt-1 transition-colors hover:bg-secondary"
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full text-[13.5px] font-bold tabular-nums ${
                  isToday ? "bg-primary text-primary-foreground" : inMonth ? "text-foreground" : "text-muted-foreground/45"
                }`}
              >
                {Number(day.slice(8, 10))}
              </span>
              <span className="flex h-1.5 items-center gap-[3px]">
                {list.slice(0, 3).map((b) => (
                  <span key={b.id} className="h-1.5 w-1.5 rounded-full" style={{ background: bookingColor(b) }} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <p className="px-1 pb-1 pt-2 text-center text-[12px] text-muted-foreground">Tap a day to see its bookings.</p>
    </div>
  );
}
