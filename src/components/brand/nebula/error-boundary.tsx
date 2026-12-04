// === BRAIN PATTERN IMPORT ===
// Adapted from design-system PATTERNS/r3f/canvas-error-boundary.tsx
// verified_in: pilot-hero@0.1.0 (2026-11-17) — gates green; fallback verified.
// license: MIT — source: original
// ===

'use client';

import { Component, ReactNode } from 'react';

/**
 * Kills the "beautiful site that is a black rectangle" failure class:
 * any WebGL/runtime error swaps to a static CSS poster instead.
 */
type Props = { children: ReactNode; fallback: ReactNode };
type State = { failed: boolean };

export class CanvasErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn('[nebula] falling back to static poster:', error);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(
      window.WebGLRenderingContext &&
      (c.getContext('webgl2') || c.getContext('webgl'))
    );
  } catch {
    return false;
  }
}
