"use client";

// Profile pictures: always a plain circle. A photo fills it; people
// without one get an animal emoji on a soft tint, picked from their name so
// it never changes between visits. Anyone can upload their own photo (and
// crop it) from their profile.

import Image from "next/image";

interface StickerPfpProps {
  pfp?: string | null;
  name?: string | null;
  size?: number;
  className?: string;
  /** Kept for older call sites; pictures are always round and upright now. */
  tilt?: boolean;
  variable?: boolean;
  seed?: string | null;
  round?: boolean;
}

// Friendly animals only (no dog, donkey, pig, unicorn, cow or rat).
const EMOJI = ["🦁", "🐯", "🐱", "🐻", "🐻‍❄️", "🐰", "🦊", "🐼", "🐨", "🦉"];
const TINTS = ["#fde9c8", "#f9d9d3", "#f7d4e2", "#d8ecdc", "#e2d8f3", "#fbe8b4", "#d6e5f6", "#f3e3d3"];

function hashSeed(text: string): number {
  let seed = 0;
  for (let i = 0; i < text.length; i++) seed = (seed * 31 + text.charCodeAt(i)) >>> 0;
  return seed;
}

/** The emoji and tint someone gets when they have no photo. */
export function avatarArt(name: string | null | undefined): { emoji: string; background: string } {
  const seed = hashSeed((name ?? "?").trim().toLowerCase() || "?");
  return { emoji: EMOJI[seed % EMOJI.length], background: TINTS[Math.floor(seed / 11) % TINTS.length] };
}

// Older builds shipped die-cut face stickers as pictures. They read as
// irregular shapes, so they now fall back to the emoji like no picture.
const RETIRED_RE = /\/faces\/sticker-\d+\.png$/;

export function StickerPfp({ pfp, name, size = 24, className = "" }: StickerPfpProps) {
  const photo = pfp && !RETIRED_RE.test(pfp) ? pfp : null;
  const box: React.CSSProperties = { width: size, height: size, minWidth: size };
  if (photo) {
    return (
      <span
        className={`inline-flex shrink-0 select-none overflow-hidden rounded-full bg-secondary ring-1 ring-black/5 ${className}`}
        style={box}
        aria-hidden
      >
        <Image src={photo} alt="" width={size} height={size} unoptimized className="block h-full w-full object-cover" />
      </span>
    );
  }
  const art = avatarArt(name);
  return (
    <span
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full ring-1 ring-black/5 ${className}`}
      style={{ ...box, background: art.background, fontSize: Math.round(size * 0.58), lineHeight: 1 }}
      aria-hidden
    >
      {art.emoji}
    </span>
  );
}

export function initials(name: string | null | undefined): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
}
