"use client";

import { useState } from "react";
import { CalendarDays, Loader2, NotebookPen, Package, Pencil, Trash2, UserRound } from "lucide-react";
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { AssetDTO, BookingDTO, SessionUser } from "@/types";
import { prettyDateLong, prettyTime, shortDate } from "@/lib/time";
import { ConditionBadge, ConditionPicker } from "./condition-picker";
import { bookingColor } from "@/lib/colors";
import { StickerPfp } from "./sticker";
import { api } from "./api";
import { offerUndo } from "./undo";

interface EventDialogProps {
  booking: BookingDTO | null;
  user: SessionUser;
  /** Full gear list, for each item's condition. */
  assets?: AssetDTO[];
  timeFormat?: "12h" | "24h";
  onOpenChange: (open: boolean) => void;
  onEdit: (booking: BookingDTO) => void;
  onChanged: () => void;
}

export function EventDialog({ booking, user, assets = [], timeFormat = "24h", onOpenChange, onEdit, onChanged }: EventDialogProps) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  // Hold the last booking through the close animation so the dialog never
  // flashes as an empty white box while it fades out.
  const [lastBooking, setLastBooking] = useState<BookingDTO | null>(null);
  if (booking && booking !== lastBooking) setLastBooking(booking);
  const shown = booking ?? lastBooking;
  if (!shown) return null;

  const isOwner = shown.ownerId === user.id;
  const onIt = shown.participants.some((p) => p.id === user.id);
  const guest = user.role === "GUEST";
  const canEdit = !guest && (isOwner || onIt || user.role === "ADMIN" || user.role === "LEAD" || Boolean(user.canManageBookings));
  const color = bookingColor(shown);
  const s = prettyTime(shown.start.slice(11, 16), timeFormat);
  const e = prettyTime(shown.end.slice(11, 16), timeFormat);
  const sameDay = shown.start.slice(0, 10) === shown.end.slice(0, 10);
  const timeLine = sameDay ? `${s} - ${e}` : `${shortDate(shown.start.slice(0, 10))} ${s} - ${shortDate(shown.end.slice(0, 10))} ${e}`;
  const assetById = new Map(assets.map((a) => [a.id, a]));

  async function cancelBooking() {
    if (!booking) return;
    setBusy(true);
    try {
      await api(`/api/bookings/${booking.id}`, { method: "DELETE" });
      offerUndo("booking", booking.id, "Booking cancelled. Everyone on it is notified. Undo to restore it.", onChanged);
      setConfirming(false);
      onOpenChange(false);
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not cancel the booking.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Dialog open={Boolean(booking)} onOpenChange={onOpenChange}>
        {/* phones: a bottom sheet that slides up; laptops keep the centred dialog */}
        <DialogContent className="sm:max-w-md max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:max-h-[88dvh] max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:overflow-y-auto max-sm:rounded-b-none max-sm:rounded-t-[22px] max-sm:pb-[calc(1.5rem+env(safe-area-inset-bottom))] max-sm:data-[state=open]:zoom-in-100 max-sm:data-[state=closed]:zoom-out-100 max-sm:data-[state=open]:slide-in-from-bottom max-sm:data-[state=closed]:slide-out-to-bottom">
          <span className="mx-auto -mt-2 mb-1 block h-1 w-10 rounded-full bg-border sm:hidden" aria-hidden />
          <DialogHeader>
            <div className="flex items-center gap-2">
              <span className="inline-block h-3 w-3 rounded-full" style={{ background: color }} aria-hidden />
              <DialogTitle className="text-left">{shown.title}</DialogTitle>
            </div>
            <DialogDescription className="text-left">{timeLine}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-sm">
            {/* The day itself, first: the thing people came for. */}
            <div className="flex items-start gap-2.5 rounded-lg border bg-secondary/50 px-2.5 py-2">
              <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold leading-tight">{prettyDateLong(shown.start.slice(0, 10))}</div>
                <div className="mt-0.5 text-xs text-muted-foreground">{timeLine}</div>
              </div>
            </div>

            {/* who booked it, highlighted, with the crew straight under */}
            <div className="rounded-xl border bg-card">
              <div className="flex items-center gap-2.5 rounded-t-xl px-2.5 py-2" style={{ background: "color-mix(in srgb, var(--primary) 9%, transparent)" }}>
                <StickerPfp pfp={shown.ownerPfp} name={shown.ownerName} size={32} />
                <div className="min-w-0">
                  <div className="text-[11.5px] font-semibold text-muted-foreground">Booked by</div>
                  <div className="truncate text-[14.5px] font-bold leading-tight text-foreground">
                    {shown.ownerName}
                    {shown.teamName ? <span className="ml-1.5 text-[12px] font-semibold text-primary">{shown.teamName}</span> : null}
                  </div>
                </div>
              </div>
              <div className="border-t px-2.5 py-2">
                <div className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                  <UserRound className="h-3 w-3" aria-hidden /> Crew
                  <span className="ml-auto font-normal">{shown.participants.length === 0 ? "Nobody added" : `${shown.participants.length} on it`}</span>
                </div>
                {shown.participants.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {shown.participants.map((person) => (
                      <span key={person.id} className="flex items-center gap-1.5 rounded-full border bg-secondary/40 py-0.5 pl-0.5 pr-2.5 text-xs font-medium">
                        <StickerPfp pfp={person.pfp} name={person.name} size={20} />
                        {person.name}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            {shown.assets.length > 0 ? (
              <div>
                <div className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                  <Package className="h-3 w-3" aria-hidden /> Gear and rooms
                  <span className="ml-auto font-normal">{guest ? `${shown.assets.length} booked` : `${shown.assets.length} booked · tap a condition to report it`}</span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {shown.assets.map((asset) => {
                    const full = assetById.get(asset.id);
                    return (
                      <div key={asset.id} className="flex items-center gap-2 rounded-lg border bg-secondary/40 px-2.5 py-1.5">
                        <span className="min-w-0 flex-1 truncate text-[13px]">{asset.name}</span>
                        {guest ? (
                          <ConditionBadge condition={full?.condition} />
                        ) : (
                          <ConditionPicker assetId={asset.id} assetName={asset.name} condition={full?.condition} note={full?.conditionNote} onChanged={onChanged} />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {shown.notes ? (
              <div>
                <div className="mb-1 flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                  <NotebookPen className="h-3 w-3" aria-hidden /> Notes
                </div>
                <p className="whitespace-pre-wrap rounded-md border bg-secondary/40 p-2 text-xs leading-relaxed">{shown.notes}</p>
              </div>
            ) : null}
          </div>

          {canEdit ? (
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => { onOpenChange(false); onEdit(shown); }}>
                <Pencil className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                Edit
              </Button>
              <Button variant="destructive" onClick={() => setConfirming(true)}>
                <Trash2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                Cancel booking
              </Button>
            </DialogFooter>
          ) : null}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel &quot;{shown.title}&quot;?</AlertDialogTitle>
            <AlertDialogDescription>
              The gear frees up for everyone, and {shown.ownerName === user.name ? "the crew is" : `${shown.ownerName} and the crew are`} notified.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Keep it</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                void cancelBooking();
              }}
            >
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              Cancel booking
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
