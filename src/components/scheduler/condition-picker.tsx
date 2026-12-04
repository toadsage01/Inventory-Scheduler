"use client";

// Gear condition, set with buttons instead of free-text notes. Anyone can
// report it (the person returning the gear knows best); damaged, missing
// and "needs a check" reports ping leads and admins on their bell.

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { AssetCondition } from "@/types";
import { api } from "./api";

export const CONDITION_INFO: Record<AssetCondition, { label: string; dot: string; bg: string; ink: string }> = {
  GOOD: { label: "Good", dot: "#2f9e5b", bg: "rgba(47, 158, 91, 0.12)", ink: "#1f7a44" },
  NEEDS_CHECK: { label: "Needs check", dot: "#d69a1e", bg: "rgba(214, 154, 30, 0.14)", ink: "#8a5d06" },
  DAMAGED: { label: "Damaged", dot: "#d8343e", bg: "rgba(216, 52, 62, 0.12)", ink: "#a8202a" },
  IN_REPAIR: { label: "In repair", dot: "#3e7fd8", bg: "rgba(62, 127, 216, 0.12)", ink: "#1f5aa8" },
  MISSING: { label: "Missing", dot: "#6b5f66", bg: "rgba(107, 95, 102, 0.14)", ink: "#4a3f45" },
};

const ORDER: AssetCondition[] = ["GOOD", "NEEDS_CHECK", "DAMAGED", "IN_REPAIR", "MISSING"];

export function ConditionBadge({ condition }: { condition?: AssetCondition | null }) {
  const info = CONDITION_INFO[condition ?? "GOOD"];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-[3px] text-[11px] font-semibold" style={{ background: info.bg, color: info.ink }}>
      <span className="h-[7px] w-[7px] rounded-full" style={{ background: info.dot }} aria-hidden />
      {info.label}
    </span>
  );
}

/** Click the badge to report a new condition, with an optional short note. */
export function ConditionPicker({
  assetId,
  assetName,
  condition,
  note,
  onChanged,
}: {
  assetId: string;
  assetName: string;
  condition?: AssetCondition | null;
  note?: string | null;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<AssetCondition>(condition ?? "GOOD");
  const [text, setText] = useState(note ?? "");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      await api(`/api/assets/${assetId}/condition`, { method: "POST", body: JSON.stringify({ condition: picked, note: text.trim() || null }) });
      toast.success(`${assetName} marked ${CONDITION_INFO[picked].label.toLowerCase()}.`);
      setOpen(false);
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the condition.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) {
          setPicked(condition ?? "GOOD");
          setText(note ?? "");
        }
      }}
    >
      <PopoverTrigger asChild>
        <button type="button" className="rounded-full transition-transform hover:scale-[1.03]" title={`Condition of ${assetName}. Click to report.`} onClick={(e) => e.stopPropagation()}>
          <ConditionBadge condition={condition} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-3" onClick={(e) => e.stopPropagation()}>
        <p className="mb-2 text-[13px] font-semibold">Condition of {assetName}</p>
        <div className="grid grid-cols-2 gap-1.5">
          {ORDER.map((c) => {
            const info = CONDITION_INFO[c];
            const on = picked === c;
            return (
              <button
                key={c}
                type="button"
                aria-pressed={on}
                onClick={() => setPicked(c)}
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[12.5px] font-semibold transition-colors ${on ? "ring-2 ring-primary/40" : "hover:bg-secondary"}`}
                style={on ? { background: info.bg, color: info.ink, borderColor: info.dot } : undefined}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: info.dot }} aria-hidden />
                {info.label}
              </button>
            );
          })}
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="What's wrong? (optional)"
          maxLength={300}
          rows={2}
          className="mt-2.5 min-h-[56px] w-full resize-y rounded-lg border bg-background px-2.5 py-2 text-[13px] outline-none focus:ring-2 focus:ring-primary/30"
          aria-label="Condition note"
        />
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy}
          className="mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary text-[13px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          Save condition
        </button>
      </PopoverContent>
    </Popover>
  );
}
