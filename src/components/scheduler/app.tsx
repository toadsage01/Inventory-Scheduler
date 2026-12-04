"use client";

// The app shell fills the whole browser window. The top bar carries the
// Praper Studio logo (centred over the rail + sidebar, click for the
// calendar), the crews as tabs starting where the sidebar ends, the
// studio clock, the theme switch, the bell and the person's chip. The
// left rail drives the panels, with quick settings and the person's face
// at its foot. Everything updates live, without a page refresh.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { signOut, useSession } from "next-auth/react";
import {
  Bell,
  CalendarDays,
  CalendarSearch,
  ClipboardList,
  Clock,
  Ellipsis,
  ExternalLink,
  History,
  LayoutGrid,
  Loader2,
  Mail,
  Package,
  Plus,
  Search,
  Settings,
  Sparkles,
  Users,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type {
  AssetDTO,
  BookingDTO,
  CalendarViewKind,
  PublicSettings,
  SessionUser,
  TeamDTO,
  UserDTO,
} from "@/types";
import { stampFromEpochInZone, todayDatePart } from "@/lib/time";
import { teamColor } from "@/lib/colors";
import { api } from "./api";
import { AuthGate } from "./auth-gate";
import { CalendarView, EMPTY_FILTERS, timezoneChip, type CalendarFilters } from "./calendar-view";
import { BookingDialog } from "./booking-dialog";
import { EventDialog } from "./event-dialog";
import { MyBookings } from "./my-bookings";
import { AssetsPanel } from "./assets-panel";
import { PeoplePanel } from "./people-panel";
import { SettingsPanel } from "./settings-panel";
import { ProfileMenu } from "./profile-menu";
import { ThemeToggle } from "./theme-toggle";
import { StickerPfp } from "./sticker";
import { CrewCard, MyBookingsCard, SidebarMiniMonth } from "./sidebar-cards";
import { Pulse } from "./pulse";
import { ActivityPanel, OutboxPanel } from "./admin-panels";
import { BrandLogo } from "@/components/brand/brand-logo";

type TabKind = "pulse" | "calendar" | "mine" | "assets" | "people" | "settings" | "outbox" | "logs";

/** One plain sentence per page, shown by the italic "i" in the corner. */
const PAGE_INFO: Record<TabKind, string> = {
  pulse: "Pulse shows what is happening in the studio right now: who is on set, what starts next and which gear comes back today.",
  calendar: "The calendar shows every booking. Click an empty slot to book it. Gear that is already booked can't be booked twice for the same time.",
  mine: "My bookings lists the bookings you made or were added to.",
  assets: "Gear lists every camera, light and room the studio books, with its condition.",
  people: "People lists everyone with an account, their team and what they are allowed to do.",
  settings: "Settings holds the studio's options. Some sections are only visible to admins.",
  outbox: "Outbox lists every email the app tried to send, and whether it was delivered.",
  logs: "Logs show who changed what and when: bookings, people, gear, teams and settings.",
};

/** The crews shown as tabs, in this order. Guest and IT stay off the tabs. */
const TAB_TEAMS = ["Praper", "Pave", "Pratham"];

export function SchedulerApp() {
  const { data: session, status } = useSession();
  const [needsInit, setNeedsInit] = useState<boolean | null>(null);
  const [signupDomains, setSignupDomains] = useState<string[]>([]);
  const [tab, setTab] = useState<TabKind>("calendar");

  const [self, setSelf] = useState<SessionUser | null>(null);
  const [assets, setAssets] = useState<AssetDTO[]>([]);
  const [fetchedPeople, setFetchedPeople] = useState<UserDTO[]>([]);
  const [teams, setTeams] = useState<TeamDTO[]>([]);
  const [settings, setSettings] = useState<PublicSettings | null>(null);

  const [range, setRange] = useState({ from: `${todayDatePart()}T00:00`, to: `${todayDatePart()}T23:59` });
  const [rangeBookings, setRangeBookings] = useState<BookingDTO[]>([]);
  const [loadedRange, setLoadedRange] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editBooking, setEditBooking] = useState<BookingDTO | null>(null);
  // Which calendar view is active — lifted here so the sidebar can react.
  // Opens in the person's saved view; defaults to the week.
  const [calendarView, setCalendarView] = useState<CalendarViewKind>("week");
  const [dialogDefaults, setDialogDefaults] = useState({
    start: `${todayDatePart()}T10:00`,
    end: `${todayDatePart()}T11:00`,
  });
  const [openEvent, setOpenEvent] = useState<BookingDTO | null>(null);
  const [focusDay, setFocusDay] = useState<{ day: string; nonce: number } | null>(null);
  // Calendar filters live here so the team tabs and the sidebar own them.
  const [filters, setFilters] = useState<CalendarFilters>(EMPTY_FILTERS);
  // This person's own bookings (owner or participant) — they power the
  // sidebar's Next-up reminder card and the My-bookings list.
  const [mineBookings, setMineBookings] = useState<BookingDTO[]>([]);
  const viewTouched = useRef(false);
  // Search "open in People / Gear" jumps.
  const [focusPerson, setFocusPerson] = useState<{ id: string; nonce: number } | null>(null);
  const [focusAsset, setFocusAsset] = useState<{ id: string; nonce: number } | null>(null);
  const [profileSection, setProfileSection] = useState<{ section: "email"; nonce: number } | null>(null);

  const refresh = useCallback(() => setRefreshKey((key) => key + 1), []);

  // Live updates: poll a tiny change stamp; when anyone changes anything,
  // every open screen reloads its data on its own. Pauses while the tab
  // is hidden and checks again the moment it comes back.
  const lastStamp = useRef<string | null>(null);
  useEffect(() => {
    if (status !== "authenticated") return;
    let stopped = false;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/changes", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { v: string; n: string };
        const stamp = `${data.v}|${data.n}`;
        if (lastStamp.current !== null && lastStamp.current !== stamp && !stopped) refresh();
        lastStamp.current = stamp;
      } catch {
        // offline for a moment; try again on the next tick
      }
    };
    void check();
    const id = window.setInterval(check, 8000);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [status, refresh]);

  useEffect(() => {
    if (status === "unauthenticated") {
      api<{ needsInit: boolean; signupDomains?: string[] }>("/api/bootstrap")
        .then((data) => {
          setNeedsInit(data.needsInit);
          setSignupDomains(data.signupDomains ?? []);
        })
        .catch(() => setNeedsInit(false));
    }
  }, [status]);

  // Core data: self, settings, assets, teams, types.
  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;
    Promise.all([
      api<SessionUser & { notifyOnAdded: boolean; notifyReminder: boolean; defaultView: CalendarViewKind }>("/api/me"),
      api<PublicSettings>("/api/settings"),
      api<AssetDTO[]>("/api/assets"),
      api<TeamDTO[]>("/api/teams"),
    ])
      .then(([me, settingsData, assetsData, teamsData]) => {
        if (cancelled) return;
        setSelf({ ...me });
        // Open in this person's chosen view until they pick one themselves.
        // The old "year" choice folds into the month now that the switcher
        // is exactly Day / Week / Month.
        // Phones always land on the day view; computers open the person's choice.
        if (!viewTouched.current) {
          const phone = typeof window !== "undefined" && window.innerWidth < 1024;
          setCalendarView(phone ? "day" : me.defaultView === "year" ? "week" : me.defaultView || "week");
        }
        setSettings(settingsData);
        setAssets(assetsData);
        setTeams(teamsData);
      })
      .catch(() => {
        if (!cancelled) toastError("Could not load the workspace.");
      });
    return () => {
      cancelled = true;
    };
  }, [status, refreshKey]);

  // Full accounts for those who manage people; everyone else gets the
  // light roster (names, teams, pictures) for the crew picker, the
  // sidebar crew list and search.
  useEffect(() => {
    if (status !== "authenticated" || !self) return;
    const allowed = self.role === "ADMIN" || self.role === "LEAD" || self.canManagePeople;
    let cancelled = false;
    api<UserDTO[]>(allowed ? "/api/users" : "/api/users/roster")
      .then((data) => {
        if (!cancelled) setFetchedPeople(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [status, self, refreshKey]);

  // Bookings for the visible calendar range.
  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;
    const rangeKey = `${range.from}..${range.to}`;
    api<BookingDTO[]>(`/api/bookings?from=${range.from}&to=${range.to}`)
      .then((data) => {
        if (!cancelled) {
          setRangeBookings(data);
          setLoadedRange(rangeKey);
        }
      })
      .catch(() => {
        if (!cancelled) toastError("Could not load bookings.");
      });
    return () => {
      cancelled = true;
    };
  }, [status, range, refreshKey]);

  // Everyone's bookings today, for the sidebar crew list (independent of
  // which week or month the calendar is showing).
  const [todayBookings, setTodayBookings] = useState<BookingDTO[]>([]);
  const studioZone = settings?.timezone ?? "Asia/Kolkata";
  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;
    const today = stampFromEpochInZone(Date.now(), studioZone).slice(0, 10);
    api<BookingDTO[]>(`/api/bookings?from=${today}T00:00&to=${today}T23:59`)
      .then((data) => {
        if (!cancelled) setTodayBookings(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [status, refreshKey, studioZone]);

  // The person's own bookings, one fetch, refreshed with everything else.
  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;
    api<BookingDTO[]>("/api/bookings?mine=1")
      .then((data) => {
        if (!cancelled) setMineBookings(data);
      })
      .catch(() => {
        if (!cancelled) setMineBookings([]);
      });
    return () => {
      cancelled = true;
    };
  }, [status, refreshKey]);

  const people = fetchedPeople;
  const rangeLoading = loadedRange !== `${range.from}..${range.to}`;
  if (status === "loading" || (status === "unauthenticated" && needsInit === null)) {
    return (
      <main className="auth-stage flex min-h-screen flex-col items-center justify-center gap-4">
        <Loader2 className="h-6 w-6 animate-spin text-nebula-amber/80" aria-hidden />
        <p className="text-[12px] text-paper-warm/60">Loading</p>
      </main>
    );
  }

  if (status === "unauthenticated") {
    return <AuthGate needsInit={needsInit ?? false} signupDomains={signupDomains} />;
  }
  // (loading screen text colours follow the light stage)

  const sessionUser: SessionUser = { ...session!.user, role: session!.user.role as SessionUser["role"] };
  const user = self ?? sessionUser;
  const isAdmin = user.role === "ADMIN";
  const isLead = user.role === "LEAD";
  const isGuest = user.role === "GUEST";
  const canPeople = isAdmin || isLead || Boolean(user.canManagePeople);
  const canSettings = isAdmin || isLead || Boolean(user.canManageSettings);
  const canOutbox = isAdmin || isLead;
  const canLogs = isAdmin;
  const blocked =
    (tab === "people" && !canPeople) || (tab === "settings" && !canSettings) || (tab === "outbox" && !canOutbox) || (tab === "logs" && !canLogs);
  const activeTab: TabKind = blocked ? "calendar" : tab;
  // Day, week and month fill the viewport height exactly: the whole
  // window and its dates are visible at once, no scrolling.
  const fitWeekGrid = activeTab === "calendar";
  // Phones: the day and week boards scroll inside a full-height screen, so
  // their header can stay put and shrink while the cards scroll.
  const phoneBoard = activeTab === "calendar" && calendarView !== "month";

  function openNewBooking(prefill?: { start: string; end: string }) {
    if (isGuest) {
      toast.info("Guests can look but can't book. Ask an admin to make you a member.");
      return;
    }
    setEditBooking(null);
    // Without a picked slot, start now (to the next 5 minutes) for half an hour.
    const from = Math.ceil(Date.now() / 300_000) * 300_000;
    setDialogDefaults({
      start: prefill?.start ?? stampFromEpochInZone(from, settings?.timezone ?? "Asia/Kolkata"),
      end: prefill?.end ?? stampFromEpochInZone(from + 30 * 60_000, settings?.timezone ?? "Asia/Kolkata"),
    });
    setDialogOpen(true);
  }

  function openEditBooking(booking: BookingDTO) {
    setEditBooking(booking);
    setDialogOpen(true);
  }

  function focusSearch(kind: "person" | "gear", id: string, label: string) {
    setTab("calendar");
    setFilters((prev) => ({ ...prev, focus: { kind, id, label } }));
  }



  const searchSlot = (
    <HeaderSearch
      people={people}
      assets={assets}
      canOpenPanels={canPeople}
      canOpenGear={isAdmin || isLead}
      onFocusPerson={(p) => focusSearch("person", p.id, p.name)}
      onFocusAsset={(a) => focusSearch("gear", a.id, a.name)}
      onOpenPerson={(p) => {
        setTab("people");
        setFocusPerson((prev) => ({ id: p.id, nonce: (prev?.nonce ?? 0) + 1 }));
      }}
      onOpenAsset={(a) => {
        setTab("assets");
        setFocusAsset((prev) => ({ id: a.id, nonce: (prev?.nonce ?? 0) + 1 }));
      }}
    />
  );

  return (
    <div className={`flex flex-col lg:h-screen lg:overflow-hidden ${phoneBoard ? "h-dvh overflow-hidden" : "min-h-screen"}`}>
      {/* the app fills the whole browser window, edge to edge */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-card">
        {/* Top bar: logo (centred over rail + sidebar) · crew tabs · clock · theme · bell · me */}
        <header className="flex h-[62px] shrink-0 items-center gap-1.5 border-b bg-[var(--sidebar)] pr-3 sm:pr-4 lg:h-[64px] lg:gap-2">
          <button
            type="button"
            onClick={() => setTab("calendar")}
            aria-label="Praper Studio: go to the calendar"
            title="Go to the calendar"
            className="flex h-full shrink-0 items-center justify-center px-3 sm:px-4 lg:w-[322px] lg:border-r lg:px-0"
          >
            <BrandLogo size={38} />
          </button>

          {/* the crews as tabs, starting where the sidebar ends */}
          <TeamTabs teams={teams} filters={filters} onChange={setFilters} />

          <div className="flex-1" />

          <ClockChip timezone={settings?.timezone ?? "Asia/Kolkata"} className="hidden lg:inline-flex" />
          <ThemeToggle className="rounded-[10px] border" />
          <NotificationBell refreshKey={refreshKey} onOpenBooking={(id) => {
            const found = [...rangeBookings, ...mineBookings].find((b) => b.id === id);
            if (found) setOpenEvent(found);
            else setTab("calendar");
          }} />
          <ProfileMenu user={user} onUpdated={refresh} openSection={profileSection} />
        </header>

        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          {/* Rail: panels on top; quick settings and your face at the foot */}
          <nav className="hidden w-[58px] shrink-0 flex-col items-center gap-1 border-r bg-[var(--sidebar)] py-3 lg:flex" aria-label="Panels">
            <RailButton icon={Sparkles} label="Pulse" active={activeTab === "pulse"} onClick={() => setTab("pulse")} />
            <RailButton icon={CalendarDays} label="Calendar" active={activeTab === "calendar"} onClick={() => setTab("calendar")} />
            <RailButton icon={ClipboardList} label="Mine" active={activeTab === "mine"} onClick={() => setTab("mine")} />
            <RailButton icon={Package} label="Gear" active={activeTab === "assets"} onClick={() => setTab("assets")} />
            {canPeople ? <RailButton icon={Users} label="People" active={activeTab === "people"} onClick={() => setTab("people")} /> : null}
            {canOutbox ? <RailButton icon={Mail} label="Outbox" active={activeTab === "outbox"} onClick={() => setTab("outbox")} /> : null}
            {canLogs ? <RailButton icon={History} label="Logs" active={activeTab === "logs"} onClick={() => setTab("logs")} /> : null}
            <span className="flex-1" />
            <SettingsCog
              user={user}
              canSettings={canSettings}
              onOpenSettings={() => setTab("settings")}
              onOpenEmailPrefs={() => setProfileSection((prev) => ({ section: "email", nonce: (prev?.nonce ?? 0) + 1 }))}
              onUpdated={refresh}
            />
            <ProfileMenu user={user} onUpdated={refresh} variant="rail" />
          </nav>

          {/* Sidebar: mini month · my bookings today · crew */}
          <aside className="hidden w-[264px] shrink-0 border-r bg-[var(--sidebar)] lg:flex lg:flex-col" aria-label="Sidebar">
            {/* month, then today stretching down to the crew card at the bottom */}
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-3.5 scrollbar-thin">
              <section aria-label="Month overview" className="shrink-0 rounded-2xl border bg-card p-3.5 card-shadow">
                <SidebarMiniMonth
                  focusDay={focusDay?.day ?? null}
                  timezone={settings?.timezone ?? "Asia/Kolkata"}
                  onPick={(day) => {
                    setTab("calendar");
                    setFocusDay((prev) => ({ day, nonce: (prev?.nonce ?? 0) + 1 }));
                  }}
                />
              </section>
              <MyBookingsCard
                canBook={!isGuest}
                bookings={mineBookings}
                timezone={settings?.timezone ?? "Asia/Kolkata"}
                onOpenEvent={setOpenEvent}
                onNewBooking={() => openNewBooking()}
              />
              <CrewCard people={people} bookings={todayBookings} timezone={studioZone} />
            </div>
          </aside>

          {/* ── Main panel ── */}
          <main
            className={`min-w-0 flex-1 px-2.5 pt-2.5 sm:px-3.5 lg:pb-3 lg:pr-3.5 lg:pt-3 ${
              phoneBoard ? "flex min-h-0 flex-col pb-[calc(58px+env(safe-area-inset-bottom))] lg:block" : "pb-24"
            }`}
          >
            {settings === null ? (
              <div className="flex h-64 items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
              </div>
            ) : (
              <div
                className={`min-h-0 ${phoneBoard ? "max-lg:flex max-lg:flex-1 max-lg:flex-col" : ""} ${
                  fitWeekGrid ? "lg:flex lg:h-full lg:min-h-0 lg:flex-col" : "lg:h-full lg:min-h-0 lg:overflow-y-auto scrollbar-thin"
                }`}
              >
                <div
                  className={
                    activeTab === "calendar"
                      ? `${fitWeekGrid ? "flex min-h-0 flex-1 flex-col" : ""} ${phoneBoard ? "max-lg:flex max-lg:min-h-0 max-lg:flex-1 max-lg:flex-col" : ""}`
                      : "hidden"
                  }
                >
                  <CalendarView
                    user={user}
                    settings={settings}
                    teams={teams}
                    canBook={!isGuest}
                    assets={assets}
                    bookings={rangeBookings}
                    loading={rangeLoading}
                    focusDay={focusDay}
                    view={calendarView}
                    onViewChange={(next) => {
                      viewTouched.current = true;
                      setCalendarView(next);
                    }}
                    filters={filters}
                    onFiltersChange={setFilters}
                    onClearFocus={() => setFilters((prev) => ({ ...prev, focus: null }))}
                    onRangeChange={(from, to) => setRange((prev) => (prev.from === from && prev.to === to ? prev : { from, to }))}
                    onNewBooking={openNewBooking}
                    onOpenEvent={setOpenEvent}
                    searchSlot={searchSlot}
                  />
                </div>
                <div className={activeTab === "pulse" ? ("h-full") : "hidden"}>
                  <Pulse
                    user={user}
                    timezone={settings.timezone}
                    timeFormat={settings.timeFormat}
                    refreshKey={refreshKey}
                    onOpenEvent={setOpenEvent}
                    onNewBooking={() => openNewBooking()}
                  />
                </div>
                <div className={activeTab === "mine" ? "" : "hidden"}>
                  <MyBookings user={user} refreshKey={refreshKey} onChanged={refresh} />
                </div>
                <div className={activeTab === "assets" ? "" : "hidden"}>
                  <AssetsPanel user={user} refreshKey={refreshKey} onChanged={refresh} focus={focusAsset} />
                </div>
                {canPeople ? (
                  <div className={activeTab === "people" ? "" : "hidden"}>
                    <PeoplePanel self={user} refreshKey={refreshKey} onChanged={refresh} focus={focusPerson} />
                  </div>
                ) : null}
                {canOutbox && activeTab === "outbox" ? <OutboxPanel refreshKey={refreshKey} /> : null}
                {canLogs && activeTab === "logs" ? <ActivityPanel refreshKey={refreshKey} /> : null}
                {canSettings ? (
                  <div className={activeTab === "settings" ? "" : "hidden"}>
                    <SettingsPanel
                      settings={settings}
                      role={user.role ?? "MEMBER"}
                      onSettingsChanged={(next) => {
                        setSettings(next);
                        refresh();
                      }}
                      onChanged={refresh}
                    />
                  </div>
                ) : null}
              </div>
            )}
          </main>
        </div>
      </div>

      {/* The italic "i": what this page is for, in plain words */}
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="What is this page?"
            title="What is this page?"
            className="fixed bottom-6 right-7 z-30 hidden h-8 w-8 items-center justify-center rounded-full border bg-card font-serif text-[17px] italic text-muted-foreground shadow-sm transition-colors hover:text-foreground lg:flex"
          >
            i
          </button>
        </PopoverTrigger>
        <PopoverContent side="top" align="end" className="w-72 text-[13px] italic leading-relaxed text-muted-foreground">
          {PAGE_INFO[activeTab]}
        </PopoverContent>
      </Popover>

      {/* Mobile: the red new-booking button */}
      {activeTab === "calendar" && !isGuest ? (
        <button
          type="button"
          onClick={() => openNewBooking()}
          aria-label="New booking"
          className="fixed bottom-[84px] right-4 z-30 flex h-14 w-14 items-center justify-center rounded-[20px] bg-primary text-primary-foreground transition-transform hover:scale-105 lg:hidden"
          style={{ boxShadow: "0 18px 40px -8px rgba(231, 59, 69, 0.65)" }}
        >
          <Plus className="h-6 w-6" strokeWidth={2.4} aria-hidden />
        </button>
      ) : null}

      {/* Bottom nav (mobile) — fixed, safe-area aware */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t bg-card/95 pb-safe-nav backdrop-blur lg:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
        aria-label="Main"
      >
        <MobileNavItem icon={CalendarDays} label="Calendar" active={activeTab === "calendar"} onClick={() => setTab("calendar")} />
        <MobileNavItem icon={ClipboardList} label="Bookings" active={activeTab === "mine"} onClick={() => setTab("mine")} />
        <MobileNavItem icon={Package} label="Gear" active={activeTab === "assets"} onClick={() => setTab("assets")} />
        <MobileMoreMenu canPeople={canPeople} canSettings={canSettings} canOutbox={canOutbox} canLogs={canLogs} onOpenTab={setTab} />
      </nav>

      {settings ? (
        <>
          <BookingDialog
            open={dialogOpen}
            onOpenChange={(open) => {
              setDialogOpen(open);
              if (!open) setEditBooking(null);
            }}
            assets={assets}
            people={people}
            settings={settings}
            booking={editBooking}
            defaultStart={dialogDefaults.start}
            defaultEnd={dialogDefaults.end}
            rangeBookings={rangeBookings}
            onSaved={refresh}
          />
          <EventDialog
            booking={openEvent}
            user={user}
            assets={assets}
            timeFormat={settings.timeFormat}
            onOpenChange={(open) => (open ? null : setOpenEvent(null))}
            onEdit={(booking) => {
              setOpenEvent(null);
              openEditBooking(booking);
            }}
            onChanged={refresh}
          />
        </>
      ) : null}
    </div>
  );
}

/** One rail button: quiet until active, then the studio red and its name. */
function RailButton({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className="flex w-full flex-col items-center gap-0.5"
    >
      <span
        className={`flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
          active ? "bg-[var(--red-tint)] text-primary" : "text-muted-foreground/75 hover:bg-secondary hover:text-foreground"
        }`}
      >
        <Icon className="h-[18px] w-[18px]" aria-hidden />
      </span>
      <span className={`text-[9px] font-semibold leading-none ${active ? "text-primary" : "text-transparent"}`}>{label}</span>
    </button>
  );
}

/** The live studio clock: wall time in the studio's timezone. */
function ClockChip({ timezone, className = "" }: { timezone: string; className?: string }) {
  const [time, setTime] = useState(() => stampFromEpochInZone(Date.now(), timezone));
  useEffect(() => {
    const tick = () => setTime(stampFromEpochInZone(Date.now(), timezone));
    tick();
    const id = window.setInterval(tick, 15000);
    return () => window.clearInterval(id);
  }, [timezone]);
  return (
    <span
      className={`items-center gap-2 rounded-[10px] border px-3 py-[7px] text-[11.5px] font-semibold tabular-nums text-muted-foreground ${className}`}
      title={`Studio time (${timezoneChip(timezone)})`}
    >
      <Clock className="h-3.5 w-3.5" aria-hidden />
      {time.slice(11, 16)} {timezoneChip(timezone)}
    </span>
  );
}

interface InboxItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  bookingId: string | null;
  createdAt: string;
  unread: boolean;
}

/**
 * The bell: this person's notifications from the last 3 days (added,
 * changed, cancelled, reminders, gear reports). The badge counts what's
 * new since they last opened it. "Clear" removes them all.
 */
function NotificationBell({ refreshKey, onOpenBooking }: { refreshKey: number; onOpenBooking: (id: string) => void }) {
  const [data, setData] = useState<{ items: InboxItem[]; unread: number }>({ items: [], unread: 0 });
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    api<{ items: InboxItem[]; unread: number }>("/api/notifications/inbox")
      .then(setData)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    load();
  }, [load, refreshKey]);

  async function onOpenChange(next: boolean) {
    setOpen(next);
    if (next && data.unread > 0) {
      await api("/api/notifications/inbox", { method: "POST", body: JSON.stringify({ action: "seen" }) }).catch(() => undefined);
      // keep the "new" dots while the tray is open; the badge goes
      setData((prev) => ({ ...prev, unread: 0 }));
    }
    if (!next) load();
  }

  async function clearAll() {
    await api("/api/notifications/inbox", { method: "POST", body: JSON.stringify({ action: "clear" }) }).catch(() => undefined);
    setData({ items: [], unread: 0 });
  }

  return (
    <Popover open={open} onOpenChange={(v) => void onOpenChange(v)}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={data.unread > 0 ? `Notifications, ${data.unread} new` : "Notifications"}
          title="Notifications"
          className="relative flex h-9 w-9 items-center justify-center rounded-[10px] border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <Bell className="h-4 w-4" aria-hidden />
          {data.unread > 0 ? (
            <span className="absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground ring-2 ring-[var(--sidebar)]">
              {data.unread > 9 ? "9+" : data.unread}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3.5 py-2.5">
          <span className="text-[13px] font-bold">Notifications</span>
          {data.items.length > 0 ? (
            <button type="button" onClick={() => void clearAll()} className="text-[12px] font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground">
              Clear
            </button>
          ) : null}
        </div>
        {data.items.length === 0 ? (
          <p className="px-4 py-8 text-center text-[13px] text-muted-foreground">No notifications today</p>
        ) : (
          <div className="max-h-[420px] overflow-y-auto scrollbar-thin py-1">
            {data.items.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  setOpen(false);
                  if (n.bookingId) onOpenBooking(n.bookingId);
                }}
                className="flex w-full gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-secondary"
              >
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.unread ? "bg-primary" : "bg-transparent"}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold leading-snug">{n.title}</span>
                  {n.body ? <span className="mt-0.5 block text-[12px] leading-snug text-muted-foreground">{n.body}</span> : null}
                  <span className="mt-1 block text-[11px] text-muted-foreground/80">{timeAgo(n.createdAt)}</span>
                </span>
              </button>
            ))}
          </div>
        )}
        <p className="border-t px-3.5 py-2 text-[11px] text-muted-foreground">Notifications stay for 3 days.</p>
      </PopoverContent>
    </Popover>
  );
}

function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/**
 * The crews as tabs: All, Praper, Pave, Pratham. Picking a crew shows
 * only its bookings; All clears that.
 */
function TeamTabs({
  teams,
  filters,
  onChange,
}: {
  teams: TeamDTO[];
  filters: CalendarFilters;
  onChange: (next: CalendarFilters) => void;
}) {
  const crews = TAB_TEAMS.map((name) => teams.find((t) => t.name.toLowerCase() === name.toLowerCase())).filter(
    (t): t is TeamDTO => Boolean(t),
  );
  if (crews.length === 0) return null;
  const isolated = filters.hiddenTeams.size > 0 ? (crews.find((t) => !filters.hiddenTeams.has(t.name)) ?? null) : null;

  function pick(name: string | null) {
    if (name === null) onChange({ ...filters, hiddenTeams: new Set() });
    else onChange({ ...filters, hiddenTeams: new Set(teams.filter((t) => t.name !== name).map((t) => t.name)) });
  }

  const tabClass = (active: boolean) =>
    `flex items-center gap-2 rounded-[10px] px-2.5 py-[6px] text-[12.5px] font-semibold transition-colors ${
      active ? "border border-[var(--input)] bg-card text-foreground card-shadow" : "border border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground"
    }`;

  return (
    <div className="hidden items-center gap-1 md:flex lg:pl-3" role="tablist" aria-label="Crews">
      <button type="button" role="tab" aria-selected={isolated === null} onClick={() => pick(null)} className={tabClass(isolated === null)}>
        <span className="flex h-[17px] w-[17px] items-center justify-center rounded-[6px] text-white" style={{ background: "var(--primary)" }} aria-hidden>
          <LayoutGrid className="h-[9px] w-[9px]" strokeWidth={2.8} />
        </span>
        All
      </button>
      {crews.map((team) => {
        const active = isolated?.id === team.id;
        return (
          <button key={team.id} type="button" role="tab" aria-selected={active} onClick={() => pick(active ? null : team.name)} className={tabClass(active)}>
            <span
              className="flex h-[17px] w-[17px] items-center justify-center rounded-[6px] text-[8.5px] font-extrabold text-white"
              style={{ background: teamColor(team.name) }}
              aria-hidden
            >
              {team.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="max-w-[110px] truncate">{team.name}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Quick settings on the rail cog: which view the calendar opens in,
 * email preferences, the full settings, and signing out. The theme
 * switch sits right above it on the rail.
 */
function SettingsCog({
  user,
  canSettings,
  onOpenSettings,
  onOpenEmailPrefs,
  onUpdated,
}: {
  user: SessionUser & { defaultView?: CalendarViewKind };
  canSettings: boolean;
  onOpenSettings: () => void;
  onOpenEmailPrefs: () => void;
  onUpdated: () => void;
}) {
  async function patch(body: Record<string, unknown>) {
    try {
      await api("/api/me", { method: "PATCH", body: JSON.stringify(body) });
      onUpdated();
    } catch {
      toast.error("Could not save that.");
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Quick settings"
          title="Quick settings"
          className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <Settings className="h-[18px] w-[18px]" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="end" className="w-60">
        <DropdownMenuLabel className="text-[11.5px] font-semibold text-muted-foreground">Open the calendar in</DropdownMenuLabel>
        {(["day", "week", "month"] as CalendarViewKind[]).map((kind) => (
          <DropdownMenuItem key={kind} className="capitalize" onSelect={() => void patch({ defaultView: kind })}>
            {kind} view
            {(user.defaultView ?? "week") === kind ? <span className="ml-auto text-[11px] font-bold normal-case text-primary">Current</span> : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="gap-2" onSelect={() => onOpenEmailPrefs()}>
          <Bell className="h-4 w-4" aria-hidden />
          Email preferences
        </DropdownMenuItem>
        {canSettings ? (
          <DropdownMenuItem className="gap-2" onSelect={() => onOpenSettings()}>
            <Settings className="h-4 w-4" aria-hidden />
            All settings
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="gap-2" onSelect={() => signOut({ callbackUrl: window.location.origin })}>
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MobileNavItem({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-col items-center gap-0.5 py-2 text-[10.5px] font-medium transition-colors ${active ? "text-primary" : "text-muted-foreground"}`}
      aria-current={active ? "page" : undefined}
    >
      <Icon className="h-[18px] w-[18px]" aria-hidden />
      {label}
    </button>
  );
}

function MobileMoreMenu({
  canPeople,
  canSettings,
  canOutbox,
  canLogs,
  onOpenTab,
}: {
  canPeople: boolean;
  canSettings: boolean;
  canOutbox: boolean;
  canLogs: boolean;
  onOpenTab: (tab: TabKind) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="flex flex-col items-center gap-0.5 py-2 text-[10.5px] font-medium text-muted-foreground transition-colors" aria-label="More">
          <Ellipsis className="h-[18px] w-[18px]" aria-hidden />
          More
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" className="min-w-48">
        <DropdownMenuItem onSelect={() => onOpenTab("pulse")}>
          <Sparkles className="h-4 w-4" aria-hidden /> Pulse
        </DropdownMenuItem>
        {canPeople ? (
          <DropdownMenuItem onSelect={() => onOpenTab("people")}>
            <Users className="h-4 w-4" aria-hidden /> People
          </DropdownMenuItem>
        ) : null}
        {canOutbox ? (
          <DropdownMenuItem onSelect={() => onOpenTab("outbox")}>
            <Mail className="h-4 w-4" aria-hidden /> Outbox
          </DropdownMenuItem>
        ) : null}
        {canLogs ? (
          <DropdownMenuItem onSelect={() => onOpenTab("logs")}>
            <History className="h-4 w-4" aria-hidden /> Logs
          </DropdownMenuItem>
        ) : null}
        {canSettings ? (
          <DropdownMenuItem onSelect={() => onOpenTab("settings")}>
            <Settings className="h-4 w-4" aria-hidden /> Settings
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => signOut({ callbackUrl: window.location.origin })}>Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The header search for people and gear. Each result has two actions:
 * "Find in calendar" (everyone) narrows the calendar to that person's or
 * that gear's bookings; "Open" (leads and admins) jumps to them on the
 * People or Gear page. Cmd/Ctrl+K jumps to the box.
 */
function HeaderSearch({
  people,
  assets,
  canOpenPanels,
  canOpenGear,
  onFocusPerson,
  onFocusAsset,
  onOpenPerson,
  onOpenAsset,
}: {
  people: UserDTO[];
  assets: AssetDTO[];
  canOpenPanels: boolean;
  canOpenGear: boolean;
  onFocusPerson: (person: UserDTO) => void;
  onFocusAsset: (asset: AssetDTO) => void;
  onOpenPerson: (person: UserDTO) => void;
  onOpenAsset: (asset: AssetDTO) => void;
}) {
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const needle = query.trim().toLowerCase();
  const peopleHits = useMemo(() => {
    if (!needle) return [];
    return people.filter((p) => p.name.toLowerCase().includes(needle) || p.email.toLowerCase().includes(needle)).slice(0, 6);
  }, [people, needle]);
  const assetHits = useMemo(() => {
    if (!needle) return [];
    return assets
      .filter((a) => a.name.toLowerCase().includes(needle) || (a.tag ?? "").toLowerCase().includes(needle) || a.category.toLowerCase().includes(needle))
      .slice(0, 6);
  }, [assets, needle]);

  const open = focused && needle.length > 0;
  const nothing = open && peopleHits.length === 0 && assetHits.length === 0;

  function done() {
    setQuery("");
  }

  const actionBtn =
    "inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11.5px] font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:bg-[var(--red-tint)] hover:text-primary";

  return (
    <div
      className="relative hidden w-full max-w-[360px] md:block"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => setFocused(true)}
        placeholder="Search people or gear"
        aria-label="Search people and gear"
        className="h-10 w-full rounded-full border bg-card pl-10 pr-14 text-[13.5px] outline-none transition-[box-shadow] placeholder:text-muted-foreground/80 focus:ring-2 focus:ring-primary/35"
      />
      <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border bg-secondary px-1.5 py-0.5 text-[9.5px] font-semibold text-muted-foreground lg:block">
        ⌘K
      </kbd>
      {open || nothing ? (
        <div className="card-shadow scrollbar-thin absolute left-0 top-[calc(100%+8px)] z-50 max-h-96 w-[400px] overflow-y-auto rounded-2xl border bg-popover p-2">
          {nothing ? (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">No person or gear matches &quot;{query.trim()}&quot;.</p>
          ) : (
            <>
              {peopleHits.length > 0 ? (
                <SearchSection label="People">
                  {peopleHits.map((p) => (
                    <div key={p.id} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-secondary/60">
                      <StickerPfp pfp={p.pfp} name={p.name} size={24} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold">{p.name}</span>
                        {p.teamName ? <span className="block text-[10.5px] text-muted-foreground">{p.teamName}</span> : null}
                      </span>
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onFocusPerson(p); done(); }} className={actionBtn} title={`Show ${p.name}'s bookings on the calendar`}>
                        <CalendarSearch className="h-3.5 w-3.5" aria-hidden /> Find in calendar
                      </button>
                      {canOpenPanels ? (
                        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onOpenPerson(p); done(); }} className={actionBtn} title={`Open ${p.name} on the People page`}>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden /> Open
                        </button>
                      ) : null}
                    </div>
                  ))}
                </SearchSection>
              ) : null}
              {assetHits.length > 0 ? (
                <SearchSection label="Gear and rooms">
                  {assetHits.map((a) => (
                    <div key={a.id} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-secondary/60">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-secondary">
                        <Package className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium">{a.name}</span>
                        {a.tag ? <span className="block text-[10px] text-muted-foreground">{a.tag}</span> : null}
                      </span>
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onFocusAsset(a); done(); }} className={actionBtn} title={`Show bookings using ${a.name}`}>
                        <CalendarSearch className="h-3.5 w-3.5" aria-hidden /> Find in calendar
                      </button>
                      {canOpenGear ? (
                        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onOpenAsset(a); done(); }} className={actionBtn} title={`Open ${a.name} on the Gear page`}>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden /> Open
                        </button>
                      ) : null}
                    </div>
                  ))}
                </SearchSection>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

function SearchSection({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-0.5">
      <div className="px-2 pb-1 pt-1.5 text-[11px] font-bold text-muted-foreground">{label}</div>
      {children}
    </div>
  );
}

function toastError(message: string) {
  toast.error(message);
}
