// === BRAIN PATTERN IMPORT ===
// Adapted from design-system PATTERNS/r3f/hero-canvas-loader.tsx
// verified_in: pilot-hero@0.1.0 (2026-11-17) — gates green; fallback verified.
// Login-stage variant: no scroll morph, gentler particle size on mobile.
// license: MIT — source: original
// ===

'use client';

import dynamic from 'next/dynamic';
import { useSyncExternalStore } from 'react';
import { CanvasErrorBoundary, webglAvailable } from './error-boundary';

// Client-only load: the three.js bundle never touches SSR.
const NebulaCanvas = dynamic(
  () => import('./canvas').then((m) => m.NebulaCanvas),
  { ssr: false }
);

const emptySubscribe = () => () => {};

/**
 * The cinematic backdrop for the sign-in screen. Renders the GPU nebula
 * when WebGL exists and survives; otherwise paints the exact same scene
 * as a CSS poster — no black rectangles, ever.
 */
export function NebulaScene() {
  // external capability check: no cascading setState, no hydration mismatch
  const webgl = useSyncExternalStore(emptySubscribe, webglAvailable, () => false);

  const poster = <div aria-hidden className="nebula-poster absolute inset-0" />;

  return (
    <div aria-hidden className="absolute inset-0">
      <CanvasErrorBoundary fallback={poster}>
        {webgl ? <NebulaCanvas size={9} /> : poster}
      </CanvasErrorBoundary>
    </div>
  );
}
