"use client";

// Gear & rooms — the approved concept: the display title with its serif
// italic aside, the category chips with counts, and every item as a
// gear card carrying its live availability bar, status pill and next
// booking. Grouped by category, with CSV import/export so an existing
// gear sheet can move in as-is.

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Loader2, Package, Pencil, Plus, Search, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { AssetDTO, BookingDTO, SessionUser } from "@/types";
import { addDays, nowStamp, todayDatePart } from "@/lib/time";
import { api } from "./api";
import { ConditionPicker } from "./condition-picker";
import { offerUndo } from "./undo";

interface AssetsPanelProps {
  user: SessionUser;
  refreshKey: number;
  onChanged: () => void;
  /** Search "Open": scroll to and highlight this item. */
  focus?: { id: string; nonce: number } | null;
}

const ROOM_CATEGORY = "Studio Room";

/** The concept's pastel icon chips: a deterministic colour per category. */
function categoryStyle(category: string): { chip: React.CSSProperties; bar: string } {
  const key = category.trim().toLowerCase();
  const table: Record<string, { bg: string; ink: string }> = {
    camera: { bg: "var(--sky)", ink: "var(--sky-ink)" },
    lens: { bg: "var(--rose)", ink: "var(--rose-ink)" },
    audio: { bg: "var(--lav)", ink: "var(--lav-ink)" },
    lighting: { bg: "var(--peach)", ink: "var(--peach-ink)" },
    "studio room": { bg: "var(--mint)", ink: "var(--mint-ink)" },
    room: { bg: "var(--mint)", ink: "var(--mint-ink)" },
  };
  const hit = table[key];
  if (hit) return { chip: { background: hit.bg, color: hit.ink }, bar: hit.bg };
  return { chip: { background: "var(--butter)", color: "var(--butter-ink)" }, bar: "var(--butter)" };
}

export function AssetsPanel({ user, refreshKey, onChanged, focus }: AssetsPanelProps) {
  const [highlight, setHighlight] = useState<string | null>(null);
  const [assets, setAssets] = useState<AssetDTO[] | null>(null);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [editing, setEditing] = useState<AssetDTO | "new" | null>(null);
  const [deleting, setDeleting] = useState<AssetDTO | null>(null);
  const [todayBookings, setTodayBookings] = useState<BookingDTO[]>([]);
  const canManage = user.role === "ADMIN" || user.role === "LEAD" || Boolean(user.canManageAssets);

  const focusNonce = focus?.nonce ?? 0;
  // A new focus request clears filters so the item is visible...
  const [seenFocus, setSeenFocus] = useState(focusNonce);
  if (focusNonce !== seenFocus) {
    setSeenFocus(focusNonce);
    if (focus && focusNonce > 0) {
      setSearch("");
      setCategoryFilter(null);
    }
  }
  // ...then scrolls to it and flashes it.
  useEffect(() => {
    if (!focus || focusNonce === 0) return;
    const t1 = setTimeout(() => {
      document.getElementById(`asset-${focus.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      setHighlight(focus.id);
    }, 120);
    const t2 = setTimeout(() => setHighlight(null), 2600);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusNonce]);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    api<AssetDTO[]>("/api/assets")
      .then((data) => {
        if (!cancelled) setAssets(data);
      })
      .catch(() => {
        if (!cancelled) setAssets([]);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  // Today + the week ahead, so each gear card can show its live status
  // and its next booking.
  useEffect(() => {
    let cancelled = false;
    const today = todayDatePart();
    api<BookingDTO[]>(`/api/bookings?from=${today}T00:00&to=${addDays(today, 7)}T00:00`)
      .then((data) => {
        if (!cancelled) setTodayBookings(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const groups = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const filtered = (assets ?? []).filter(
      (asset) =>
        (!categoryFilter || asset.category === categoryFilter) &&
        (!needle || asset.name.toLowerCase().includes(needle) || asset.category.toLowerCase().includes(needle) || (asset.tag ?? "").toLowerCase().includes(needle)),
    );
    const map = new Map<string, AssetDTO[]>();
    for (const asset of filtered) {
      const list = map.get(asset.category) ?? [];
      list.push(asset);
      map.set(asset.category, list);
    }
    // Rooms float to the top — they're the spaces everything happens in.
    return [...map.entries()].sort(([a], [b]) => (a === ROOM_CATEGORY ? -1 : b === ROOM_CATEGORY ? 1 : a.localeCompare(b)));
  }, [assets, search, categoryFilter]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const asset of assets ?? []) map.set(asset.category, (map.get(asset.category) ?? 0) + 1);
    return [...map.entries()].sort(([a], [b]) => (a === ROOM_CATEGORY ? -1 : b === ROOM_CATEGORY ? 1 : a.localeCompare(b)));
  }, [assets]);

  // Per-asset live status + next booking, from the real bookings.
  const assetUsage = useMemo(() => {
    const today = todayDatePart();
    const now = nowStamp();
    const weekEnd = `${addDays(today, 7)}T00:00`;
    const map = new Map<string, { status: "live" | "later" | "free"; note: string; loadPct: number; next: { title: string; when: string } | null }>();
    const byAsset = new Map<string, BookingDTO[]>();
    for (const b of todayBookings) {
      if (b.start >= weekEnd) continue;
      for (const a of b.assets) {
        const list = byAsset.get(a.id) ?? [];
        list.push(b);
        byAsset.set(a.id, list);
      }
    }
    for (const asset of assets ?? []) {
      const list = byAsset.get(asset.id) ?? [];
      const live = list.find((b) => b.start <= now && b.end > now);
      const laterToday = list.find((b) => b.start > now && b.start.slice(0, 10) === today);
      const upcoming = list.filter((b) => b.start > now).sort((x, y) => x.start.localeCompare(y.start))[0] ?? null;
      let status: "live" | "later" | "free" = "free";
      let note = "open today";
      if (live) {
        status = "live";
        note = `in use · until ${live.end.slice(11, 16)}`;
      } else if (laterToday) {
        status = "later";
        note = `reserved ${laterToday.start.slice(11, 16)}`;
      }
      // Load = booked minutes inside today's 07:00–23:00 window (string
      // clamps — stamps compare correctly as plain strings).
      const windowStart = `${today}T07:00`;
      const windowEnd = `${addDays(today, 1)}T00:00`;
      const bookedMin = list
        .filter((b) => b.start < windowEnd && b.end > windowStart)
        .reduce((sum, b) => {
          const s = b.start > windowStart ? b.start : windowStart;
          const e = b.end < windowEnd ? b.end : windowEnd;
          return sum + Math.max(0, (Date.parse(e.replace("T", " ")) - Date.parse(s.replace("T", " "))) / 60000);
        }, 0);
      map.set(asset.id, {
        status,
        note,
        loadPct: Math.min(100, Math.round((bookedMin / (16 * 60)) * 100)),
        next: upcoming
          ? {
              title: upcoming.title,
              when:
                upcoming.start.slice(0, 10) === today
                  ? upcoming.start.slice(11, 16)
                  : `${upcoming.start.slice(0, 10).slice(8, 10)} ${upcoming.start.slice(11, 16)}`,
            }
          : null,
      });
    }
    return map;
  }, [assets, todayBookings]);

  const quickMatches = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return [];
    return (assets ?? [])
      .filter(
        (asset) =>
          asset.name.toLowerCase().includes(needle) ||
          asset.category.toLowerCase().includes(needle) ||
          (asset.tag ?? "").toLowerCase().includes(needle),
      )
      .slice(0, 8);
  }, [assets, search]);

  async function remove(asset: AssetDTO) {
    try {
      await api(`/api/assets/${asset.id}`, { method: "DELETE" });
      offerUndo("asset", asset.id, `Removed “${asset.name}” from Gear.`, onChanged);
      setDeleting(null);
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove that.");
    }
  }

  async function onImportFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const result = await api<{ created: number; updated: number; errors: string[] }>("/api/import", {
        method: "POST",
        body: JSON.stringify({ area: "assets", format: "csv", payload: text }),
      });
      toast.success(`Imported ${result.created} new, updated ${result.updated}.`);
      if (result.errors.length > 0) toast.warning(`${result.errors.length} rows need attention`, { description: result.errors.slice(0, 3).join(" · ") });
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Import failed.");
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <CardTitle className="font-display text-[22px] font-bold tracking-tight">Gear and Rooms</CardTitle>
            </div>
            <p className="label-mono mt-1 text-[11px] text-muted-foreground">
              {assets ? `${assets.length} items` : "Loading"}
            </p>
          </div>
          <div className="flex-1" />
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" aria-hidden />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search gear, tags, rooms" className="h-9 w-56 pl-8" aria-label="Search gear" />
              {search.trim() ? (
                <div className="absolute right-0 top-11 z-30 w-80 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg">
                  {quickMatches.length === 0 ? (
                    <p className="px-3 py-3 text-center text-sm text-muted-foreground">No gear matches that search.</p>
                  ) : (
                    <>
                      {quickMatches.map((asset) => (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() => setSearch(asset.name)}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent"
                        >
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-xs font-bold ${
                              asset.category === ROOM_CATEGORY ? "bg-violet-400/20 text-violet-500" : "bg-primary/15 text-primary"
                            }`}
                            aria-hidden
                          >
                            {asset.name.slice(0, 1).toUpperCase()}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{asset.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {asset.category}
                              {asset.tag ? ` · ${asset.tag}` : ""}
                            </span>
                          </span>
                        </button>
                      ))}
                      <p className="border-t px-3 py-1.5 text-[11px] text-muted-foreground">
                        Click a result to jump to it. The list below updates as you type.
                      </p>
                    </>
                  )}
                </div>
              ) : null}
            </div>
            <Button variant="outline" size="sm" asChild>
              <a href="/api/export?area=assets&format=csv" download>
                <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Export
              </a>
            </Button>
            {canManage ? (
              <>
                <Button variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
                  <Upload className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Import CSV
                </Button>
                <Button size="sm" onClick={() => setEditing("new")} className="font-bold" style={{ boxShadow: "0 10px 26px -8px rgba(231, 59, 69, 0.6)" }}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Add gear
                </Button>
              </>
            ) : null}
          </div>
        </div>
        {/* the concept's category chips, with counts */}
        {categoryCounts.length > 1 ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setCategoryFilter(null)}
              aria-pressed={categoryFilter === null}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-[6px] text-[12px] font-semibold transition-colors ${
                categoryFilter === null
                  ? "border-[var(--input)] bg-[var(--panel)] text-foreground"
                  : "border-[var(--input)] bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              All <span className="label-mono text-[11px] opacity-70">{assets?.length ?? 0}</span>
            </button>
            {categoryCounts.map(([category, count]) => {
              const style = categoryStyle(category);
              const on = categoryFilter === category;
              return (
                <button
                  key={category}
                  type="button"
                  onClick={() => setCategoryFilter(on ? null : category)}
                  aria-pressed={on}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-[6px] text-[12px] font-semibold transition-colors ${
                    on ? "border-transparent text-white" : "border-[var(--input)] bg-card text-muted-foreground hover:text-foreground"
                  }`}
                  style={on ? { background: "var(--foreground)" } : undefined}
                >
                  <span className="h-2 w-2 rounded-full" style={on ? { background: "#fff" } : { background: style.bar }} aria-hidden />
                  {category} <span className="label-mono text-[11px] opacity-70">{count}</span>
                </button>
              );
            })}
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-5">
        <input ref={fileInput} type="file" accept=".csv,text/csv" className="hidden" onChange={onImportFile} aria-label="Import gear CSV" />

        {assets === null ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Loading</p>
        ) : assets.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
            <Package className="h-8 w-8" aria-hidden />
            <p>The inventory is empty.</p>
            {canManage ? <p>Add the first item, or import a CSV from your gear sheet.</p> : <p>Ask a team lead to add gear.</p>}
          </div>
        ) : (
          groups.map(([category, list]) => (
            <div key={category}>
              <div className="mb-2 flex items-center gap-2">
                <h3 className="text-[13.5px] font-bold text-muted-foreground">{category}</h3>
                <span className="rounded-full bg-secondary px-1.5 text-[10px] text-muted-foreground">{list.length}</span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {list.map((asset) => {
                  const usage = assetUsage.get(asset.id);
                  const style = categoryStyle(asset.category);
                  return (
                    <div
                      key={asset.id}
                      id={`asset-${asset.id}`}
                      className={`card-hover flex flex-col gap-2.5 rounded-2xl border p-3.5 ${asset.active ? "" : "opacity-55"} ${highlight === asset.id ? "ring-2 ring-primary" : ""}`}
                      style={{ background: "var(--card)" }}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[13px] font-bold" style={style.chip} aria-hidden>
                          {asset.category === ROOM_CATEGORY ? "R" : asset.name.slice(0, 1).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[14px] font-bold">{asset.name}</span>
                            {!asset.active ? <span className="shrink-0 rounded bg-secondary px-1 text-[10px] text-muted-foreground">Out of service</span> : null}
                          </div>
                          <div className="label-mono truncate text-[10.5px] text-muted-foreground">
                            {asset.tag ?? "No tag"}
                          </div>
                        </div>
                        <span
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-[3px] text-[9px] font-bold"
                          style={
                            usage?.status === "live"
                              ? { background: "var(--red-tint)", color: "var(--primary)" }
                              : usage?.status === "later"
                                ? { background: "var(--sky)", color: "var(--sky-ink)" }
                                : { background: "var(--mint)", color: "var(--mint-ink)" }
                          }
                        >
                          <span
                            className="h-[6px] w-[6px] rounded-full"
                            style={{ background: usage?.status === "live" ? "#e5484d" : usage?.status === "later" ? "#4a8ed0" : "#4caf6d" }}
                            aria-hidden
                          />
                          {usage?.status === "live" ? "In use" : usage?.status === "later" ? "Booked later" : "Free"}
                        </span>
                      </div>
                      {/* today's availability bar */}
                      <div className="relative h-[6px] overflow-hidden rounded-full border" style={{ background: "var(--panel)", borderColor: "var(--border)" }}>
                        <span
                          className="absolute inset-y-0 left-0 rounded-full"
                          style={{ width: `${usage?.loadPct ?? 0}%`, background: usage?.status === "live" ? "linear-gradient(90deg, var(--primary), var(--bright))" : style.bar }}
                          aria-hidden
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <ConditionPicker assetId={asset.id} assetName={asset.name} condition={asset.condition} note={asset.conditionNote} onChanged={onChanged} />
                        <span className="label-mono min-w-0 truncate text-[10.5px] text-muted-foreground">Today: {usage?.note ?? "free"}</span>
                        {canManage ? (
                          <span className="ml-auto flex shrink-0 gap-0.5">
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground" aria-label={`Edit ${asset.name}`} onClick={() => setEditing(asset)}>
                              <Pencil className="h-3.5 w-3.5" aria-hidden />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" aria-label={`Remove ${asset.name}`} onClick={() => setDeleting(asset)}>
                              <Trash2 className="h-3.5 w-3.5" aria-hidden />
                            </Button>
                          </span>
                        ) : null}
                      </div>
                      {/* next booking — dashed footer row like the concept */}
                      {usage?.next ? (
                        <div className="flex items-center gap-2 border-t border-dashed pt-2" style={{ borderColor: "var(--border)" }}>
                          <span className="h-[6px] w-[6px] shrink-0 rounded-full" style={{ background: "var(--primary)" }} aria-hidden />
                          <span className="min-w-0 flex-1 truncate text-[11.5px] font-semibold text-muted-foreground">
                            Next: {usage.next.title}
                          </span>
                          <span className="label-mono shrink-0 text-[11px] text-muted-foreground">{usage.next.when}</span>
                        </div>
                      ) : asset.conditionNote && asset.condition !== "GOOD" ? (
                        <div className="truncate border-t border-dashed pt-2 text-[11.5px] text-muted-foreground" style={{ borderColor: "var(--border)" }} title={asset.conditionNote}>
                          {asset.conditionBy ? `${asset.conditionBy}: ` : ""}
                          {asset.conditionNote}
                        </div>
                      ) : asset.notes ? (
                        <div className="truncate border-t border-dashed pt-2 text-[11.5px] text-muted-foreground" style={{ borderColor: "var(--border)" }}>
                          {asset.notes}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </CardContent>

      {editing ? (
        <AssetDialog
          asset={editing === "new" ? null : editing}
          onOpenChange={(open) => (open ? null : setEditing(null))}
          onSaved={() => {
            setEditing(null);
            onChanged();
          }}
        />
      ) : null}

      <Dialog open={Boolean(deleting)} onOpenChange={(open) => (open ? null : setDeleting(null))}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Remove “{deleting?.name}”?</DialogTitle>
            <DialogDescription>
              It leaves the gear list straight away. Nothing is lost: restore it from Settings, Trash.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>Keep it</Button>
            <Button variant="destructive" onClick={() => deleting && void remove(deleting)}>Remove</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function AssetDialog({
  asset,
  onOpenChange,
  onSaved,
}: {
  asset: AssetDTO | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(asset?.name ?? "");
  const [category, setCategory] = useState(asset?.category ?? "Camera");
  const [customCategory, setCustomCategory] = useState("");
  const [tag, setTag] = useState(asset?.tag ?? "");
  const [notes, setNotes] = useState(asset?.notes ?? "");
  const [active, setActive] = useState(asset?.active ?? true);
  const [busy, setBusy] = useState(false);

  const effectiveCategory = customCategory.trim() || category;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const payload = { name: name.trim(), category: effectiveCategory, tag: tag.trim() || null, notes: notes.trim() || null, active };
      if (asset) {
        await api(`/api/assets/${asset.id}`, { method: "PATCH", body: JSON.stringify(payload) });
        toast.success("Item updated.");
      } else {
        await api("/api/assets", { method: "POST", body: JSON.stringify(payload) });
        toast.success(`“${name.trim()}” added to Gear.`);
      }
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save that.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{asset ? "Edit item" : "Add to the inventory"}</DialogTitle>
          <DialogDescription>A camera, lens, light, audio kit or a whole studio room.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="asset-name">Name</Label>
            <Input id="asset-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Sony A7 IV body" required maxLength={120} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Category</Label>
              {!asset ? (
                <Select value={category === "__custom" ? "" : category} onValueChange={setCategory}>
                  <SelectTrigger><SelectValue placeholder="Pick one" /></SelectTrigger>
                  <SelectContent>
                    {["Camera", "Lens", "Audio", "Lighting", "Support", "Drone", "Storage", ROOM_CATEGORY, "__custom"].map((c) => (
                      <SelectItem key={c} value={c}>{c === "__custom" ? "Custom" : c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input value={category} onChange={(e) => setCategory(e.target.value)} maxLength={60} />
              )}
              {category === "__custom" && !asset ? (
                <Input value={customCategory} onChange={(e) => setCustomCategory(e.target.value)} placeholder="Custom category" maxLength={60} />
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="asset-tag">Tag / ID</Label>
              <Input id="asset-tag" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="GEAR-013" maxLength={60} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="asset-notes">Notes</Label>
            <textarea
              id="asset-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Kit bag, batteries, quirks"
              maxLength={500}
              rows={3}
              className="min-h-[72px] w-full resize-y rounded-md border bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            />
          </div>
          <label className="flex items-center justify-between rounded-lg border p-3 text-sm">
            <span>
              Bookable
              <span className="block text-xs text-muted-foreground">Inactive items can&apos;t be picked for new bookings.</span>
            </span>
            <Switch checked={active} onCheckedChange={setActive} aria-label="Bookable" />
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              {asset ? "Save" : "Add item"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
