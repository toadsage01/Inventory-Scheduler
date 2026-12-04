"use client";

// Crop a new profile photo before it's saved: drag to move, slide (or
// scroll) to zoom, and the circle shows exactly what people will see.
// The result is a 256px square JPEG; the app shows it as a circle.

import { useEffect, useRef, useState } from "react";
import { Loader2, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const VIEW = 280; // the crop window on screen, in px
const OUT = 256; // the saved picture, in px

interface PhotoCropDialogProps {
  /** An object URL or data URL of the picked file; null closes the dialog. */
  source: string | null;
  busy?: boolean;
  onCancel: () => void;
  onSave: (dataUrl: string) => void;
}

export function PhotoCropDialog({ source, busy = false, onCancel, onSave }: PhotoCropDialogProps) {
  return (
    <Dialog open={source !== null} onOpenChange={(open) => (open ? null : onCancel())}>
      <DialogContent className="sm:max-w-[380px]">
        <DialogHeader>
          <DialogTitle>Crop Your Photo</DialogTitle>
          <DialogDescription>Drag to move it, and zoom until your face fits the circle.</DialogDescription>
        </DialogHeader>
        {source ? <Cropper key={source} source={source} busy={busy} onCancel={onCancel} onSave={onSave} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function Cropper({ source, busy, onCancel, onSave }: { source: string; busy: boolean; onCancel: () => void; onSave: (dataUrl: string) => void }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const image = new window.Image();
    image.onload = () => setImg(image);
    image.onerror = () => setFailed(true);
    image.src = source;
  }, [source]);

  // At zoom 1 the shorter side exactly fills the window ("cover").
  const base = img ? VIEW / Math.min(img.naturalWidth, img.naturalHeight) : 1;
  const scale = base * zoom;
  const width = img ? img.naturalWidth * scale : VIEW;
  const height = img ? img.naturalHeight * scale : VIEW;

  /** Keep the photo covering the whole window wherever it's dragged. */
  function clamp(x: number, y: number, w = width, h = height) {
    const maxX = Math.max(0, (w - VIEW) / 2);
    const maxY = Math.max(0, (h - VIEW) / 2);
    return { x: Math.min(maxX, Math.max(-maxX, x)), y: Math.min(maxY, Math.max(-maxY, y)) };
  }

  function setZoomClamped(next: number) {
    const z = Math.min(4, Math.max(1, next));
    const s = base * z;
    setZoom(z);
    if (img) setOffset((o) => clamp(o.x, o.y, img.naturalWidth * s, img.naturalHeight * s));
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y };
    setDragging(true);
  }
  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    setOffset(clamp(drag.current.ox + event.clientX - drag.current.x, drag.current.oy + event.clientY - drag.current.y));
  }
  function onPointerUp() {
    drag.current = null;
    setDragging(false);
  }

  function save() {
    if (!img) return;
    const canvas = document.createElement("canvas");
    canvas.width = OUT;
    canvas.height = OUT;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    // The window's top-left corner, in the photo's own pixels.
    const sx = (width / 2 - VIEW / 2 - offset.x) / scale;
    const sy = (height / 2 - VIEW / 2 - offset.y) / scale;
    const side = VIEW / scale;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, OUT, OUT);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, OUT, OUT);
    onSave(canvas.toDataURL("image/jpeg", 0.88));
  }

  if (failed) {
    return <p className="py-8 text-center text-sm text-muted-foreground">That file couldn&apos;t be opened as a picture. Try a JPG or PNG.</p>;
  }

  return (
    <div className="space-y-4">
      <div
        className="relative mx-auto touch-none select-none overflow-hidden rounded-xl bg-secondary"
        style={{ width: VIEW, height: VIEW, cursor: dragging ? "grabbing" : "grab" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={(event) => setZoomClamped(zoom - event.deltaY * 0.0015)}
        aria-label="Photo crop area. Drag to move."
      >
        {img ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={source}
            alt=""
            draggable={false}
            className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
            style={{ width, height, transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))` }}
          />
        ) : (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden />
          </div>
        )}
        {/* everything outside the circle is dimmed: that part won't show */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: "radial-gradient(circle at center, transparent 0, transparent 70.2%, rgba(0,0,0,0.5) 70.8%)" }}
          aria-hidden
        />
        <div className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-inset ring-white/90" aria-hidden />
      </div>

      <div className="flex items-center gap-3 px-1">
        <Button type="button" variant="ghost" size="icon" className="h-9 w-9" onClick={() => setZoomClamped(zoom - 0.2)} aria-label="Zoom out">
          <Minus className="h-4 w-4" aria-hidden />
        </Button>
        <input
          type="range"
          min={1}
          max={4}
          step={0.01}
          value={zoom}
          onChange={(e) => setZoomClamped(Number(e.target.value))}
          className="h-2 flex-1 cursor-pointer accent-[var(--primary)]"
          aria-label="Zoom"
        />
        <Button type="button" variant="ghost" size="icon" className="h-9 w-9" onClick={() => setZoomClamped(zoom + 0.2)} aria-label="Zoom in">
          <Plus className="h-4 w-4" aria-hidden />
        </Button>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="button" onClick={save} disabled={!img || busy} className="font-semibold">
          {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
          Save photo
        </Button>
      </DialogFooter>
    </div>
  );
}
