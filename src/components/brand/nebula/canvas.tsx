// === BRAIN PATTERN IMPORT ===
// Adapted from design-system PATTERNS/r3f/hero-canvas.tsx
// verified_in: pilot-hero@0.1.0 (2026-11-17) — gates green; visual verified.
// license: MIT — source: original
// ===

'use client';

import { Canvas } from '@react-three/fiber';
import { NebulaParticles } from './particles';

/**
 * 60fps canvas wrapper for the login stage. Invariants:
 *  - DPR capped at 2 (mobile Safari WebGL context-loss lesson, LESSON-0001)
 *  - antialias off for particle work (points don't need it, saves GPU)
 *  - fails SOFT: parent must render a static fallback on thrown errors.
 */
export function NebulaCanvas({
  scrollRef,
  size,
}: {
  scrollRef?: React.RefObject<number>;
  size?: number;
}) {
  return (
    <Canvas
      dpr={[1, 2]}
      camera={{ fov: 58, position: [0.6, 3.4, 8.2], near: 0.1, far: 30 }}
      gl={{ antialias: false, alpha: false, powerPreference: 'high-performance' }}
      style={{ position: 'absolute', inset: 0, touchAction: 'pan-y' }}
    >
      <color attach="background" args={['#0b0b10']} />
      <ambientLight intensity={0.4} />
      <NebulaParticles scrollRef={scrollRef} size={size} />
    </Canvas>
  );
}
