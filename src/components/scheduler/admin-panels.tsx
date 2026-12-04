"use client";

// Outbox (leads and admins): every email the app tried to send.
// Logs (admins only): who changed what, and when.

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, ChevronDown, Loader2, RefreshCw, Search, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "./api";

interface OutboxRow {
  id: string;
  kind: string;
  toEmail: string;
  subject: string;
  ok: boolean;
  error: string | null;
  createdAt: string;
}

const KIND_LABEL: Record<string, string> = {
  ADDED: "Added",
  CHANGED: "Changed",
  CANCELLED: "Cancelled",
  REMINDER: "Reminder",
  DIGEST: "Morning agenda",
  INVITE: "Invite",
  RESET: "Password reset",
  TEST: "Test",
  BACKUP: "Backup",
};

function when(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
}

function PanelHeader({ title, subtitle, onRefresh, busy }: { title: string; subtitle: string; onRefresh: () => void; busy: boolean }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-[26px] font-bold tracking-tight">{title}</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">{subtitle}</p>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={onRefresh} disabled={busy}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden />}
        <span className="ml-1.5">Refresh</span>
      </Button>
    </div>
  );
}

export function OutboxPanel({ refreshKey }: { refreshKey: number }) {
  const [rows, setRows] = useState<OutboxRow[] | null>(null);
  const [busy, setBusy] = useState(true);
  const [onlyFailed, setOnlyFailed] = useState(false);

  const load = useCallback(() => {
    return api<OutboxRow[]>("/api/notifications")
      .then(setRows)
      .catch(() => setRows([]))
      .finally(() => setBusy(false));
  }, []);
  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const shown = (rows ?? []).filter((r) => !onlyFailed || !r.ok);
  const failed = (rows ?? []).filter((r) => !r.ok).length;

  return (
    <div className="mx-auto max-w-5xl">
      <PanelHeader title="Outbox" subtitle="The last 100 emails the app tried to send." onRefresh={() => { setBusy(true); void load(); }} busy={busy} />
      <div className="mb-3 flex items-center gap-2 text-[13px]">
        <button
          type="button"
          onClick={() => setOnlyFailed(false)}
          className={`rounded-full border px-3 py-1 font-semibold ${!onlyFailed ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"}`}
        >
          All ({rows?.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setOnlyFailed(true)}
          className={`rounded-full border px-3 py-1 font-semibold ${onlyFailed ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"}`}
        >
          Failed ({failed})
        </button>
      </div>
      <div className="overflow-hidden rounded-2xl border bg-card card-shadow">
        {rows === null ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden />
          </div>
        ) : shown.length === 0 ? (
          <p className="py-12 text-center text-[13px] text-muted-foreground">{onlyFailed ? "No failed emails." : "No emails sent yet."}</p>
        ) : (
          <table className="w-full text-left text-[13px]">
            <thead className="border-b bg-secondary/50 text-[12px] text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 font-semibold">Type</th>
                <th className="px-4 py-2.5 font-semibold">To</th>
                <th className="px-4 py-2.5 font-semibold">Subject</th>
                <th className="px-4 py-2.5 font-semibold">Sent</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-b last:border-b-0 align-top">
                  <td className="px-4 py-2.5">
                    {r.ok ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-600">
                        <CheckCircle2 className="h-4 w-4" aria-hidden /> Sent
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-semibold text-destructive" title={r.error ?? ""}>
                        <XCircle className="h-4 w-4" aria-hidden /> Failed
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">{KIND_LABEL[r.kind] ?? r.kind}</td>
                  <td className="max-w-[200px] truncate px-4 py-2.5" title={r.toEmail}>
                    {r.toEmail}
                  </td>
                  <td className="px-4 py-2.5">
                    {r.subject}
                    {!r.ok && r.error ? <span className="mt-0.5 block text-[11.5px] text-destructive">{r.error}</span> : null}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">{when(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

interface LogRow {
  id: string;
  at: string;
  actorName: string;
  action: string;
  entity: string;
  entityId: string | null;
  summary: string;
  details: unknown;
}

const ENTITY_FILTERS = [
  { key: "", label: "Everything" },
  { key: "booking", label: "Bookings" },
  { key: "user", label: "People" },
  { key: "asset", label: "Gear" },
  { key: "team", label: "Teams" },
  { key: "settings", label: "Settings" },
];

export function ActivityPanel({ refreshKey }: { refreshKey: number }) {
  const [rows, setRows] = useState<LogRow[] | null>(null);
  const [busy, setBusy] = useState(true);
  const [entity, setEntity] = useState("");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [more, setMore] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const url = useMemo(() => {
    const params = new URLSearchParams({ take: "100" });
    if (entity) params.set("entity", entity);
    if (debounced) params.set("q", debounced);
    return `/api/activity?${params.toString()}`;
  }, [entity, debounced]);

  const load = useCallback(() => {
    return api<LogRow[]>(url)
      .then((r) => {
        setRows(r);
        setMore(r.length === 100);
      })
      .catch(() => setRows([]))
      .finally(() => setBusy(false));
  }, [url]);
  useEffect(() => {
    load();
  }, [load, refreshKey]);

  async function loadMore() {
    if (!rows || rows.length === 0) return;
    setBusy(true);
    try {
      const older = await api<LogRow[]>(`${url}&before=${encodeURIComponent(rows[rows.length - 1].at)}`);
      setRows([...rows, ...older]);
      setMore(older.length === 100);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PanelHeader title="Logs" subtitle="Every change in the studio, and who made it. Only admins can see this page." onRefresh={() => { setBusy(true); void load(); }} busy={busy} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {ENTITY_FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setEntity(f.key)}
            className={`rounded-full border px-3 py-1 text-[13px] font-semibold ${entity === f.key ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"}`}
          >
            {f.label}
          </button>
        ))}
        <div className="relative ml-auto w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by person or words"
            aria-label="Search the logs"
            className="h-9 w-full rounded-full border bg-card pl-9 pr-3 text-[13px] outline-none focus:ring-2 focus:ring-primary/30"
          />
        </div>
      </div>
      <div className="overflow-hidden rounded-2xl border bg-card card-shadow">
        {rows === null ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden />
          </div>
        ) : rows.length === 0 ? (
          <p className="py-12 text-center text-[13px] text-muted-foreground">Nothing logged yet.</p>
        ) : (
          <ul>
            {rows.map((r) => (
              <li key={r.id} className="border-b last:border-b-0">
                <button
                  type="button"
                  onClick={() => setOpen(open === r.id ? null : r.id)}
                  className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-secondary/50"
                  aria-expanded={open === r.id}
                >
                  <span className="w-32 shrink-0 text-[12px] tabular-nums text-muted-foreground">{when(r.at)}</span>
                  <span className="min-w-0 flex-1 text-[13.5px] leading-snug">{r.summary}</span>
                  <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">{r.entity}</span>
                  {r.details ? <ChevronDown className={`mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open === r.id ? "rotate-180" : ""}`} aria-hidden /> : null}
                </button>
                {open === r.id && r.details ? (
                  <pre className="mx-4 mb-3 overflow-x-auto rounded-xl bg-secondary/60 p-3 text-[11.5px] leading-relaxed">{JSON.stringify(r.details, null, 2)}</pre>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
      {rows && rows.length > 0 && more ? (
        <div className="mt-3 flex justify-center">
          <Button type="button" variant="outline" size="sm" onClick={() => void loadMore()} disabled={busy}>
            Load older
          </Button>
        </div>
      ) : null}
    </div>
  );
}
