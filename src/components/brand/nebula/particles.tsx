// === BRAIN PATTERN IMPORT ===
// Adapted from design-system PATTERNS/r3f/particle-nebula.tsx
// verified_in: pilot-hero@0.1.0 (2026-11-17) — gates: eslint + tsc --noEmit +
// next build all green; visual: headless screenshots desktop + mobile; console clean.
// Adaptation for the scheduler login: the hero does not scroll, so the morph
// target is held at 0 (spiral galaxy at rest) while rotation + pointer
// parallax stay alive. All shader invariants unchanged.
// license: MIT — source: original (noise: webgl-noise, MIT)
// ===

'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { ShaderMaterial } from 'three';

/**
 * GPU particle nebula: a spiral galaxy of ~42k points (20k on mobile) that
 * breathes on the login stage. All animation happens on the GPU — React
 * re-renders zero times per frame. Invariants honored: DPR capped by Canvas
 * (max 2), additive blending with depthWrite:false, geometry+material
 * disposed on unmount, uniform mutation only through the material ref.
 */

// Simplex noise — verbatim from webgl-noise (Ian McEwan, Ashima Arts /
// stegu), MIT license: https://github.com/stegu/webgl-noise
// Do NOT hand-rewrite this chunk; the canonical version compiles clean on
// GLSL ES 3.0 while hand-recalled variants drift into type errors.
const SIMPLEX = /* glsl */ `
vec3 mod289(vec3 x) {
  return x - floor(x * (1.0 / 289.0)) * 289.0;
}
vec4 mod289(vec4 x) {
  return x - floor(x * (1.0 / 289.0)) * 289.0;
}
vec4 permute(vec4 x) {
     return mod289(((x*34.0)+10.0)*x);
}
vec4 taylorInvSqrt(vec4 r)
{
  return 1.79284291400159 - 0.85373472095314 * r;
}
float snoise(vec3 v)
  {
  const vec2  C = vec2(1.0/6.0, 1.0/3.0) ;
  const vec4  D = vec4(0.0, 0.5, 1.0, 2.0);
// First corner
  vec3 i  = floor(v + dot(v, C.yyy) );
  vec3 x0 =   v - i + dot(i, C.xxx) ;
// Other corners
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min( g.xyz, l.zxy );
  vec3 i2 = max( g.xyz, l.zxy );
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
// Permutations
  i = mod289(i);
  vec4 p = permute( permute( permute(
             i.z + vec4(0.0, i1.z, i2.z, 1.0 ))
           + i.y + vec4(0.0, i1.y, i2.y, 1.0 ))
           + i.x + vec4(0.0, i1.x, i2.x, 1.0 ));
  float n_ = 0.142857142857;
  vec3  ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_ );
  vec4 x = x_ *ns.x + ns.yyyy;
  vec4 y = y_ *ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4( x.xy, y.xy );
  vec4 b1 = vec4( x.zw, y.zw );
  vec4 s0 = floor(b0)*2.0 + 1.0;
  vec4 s1 = floor(b1)*2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy ;
  vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww ;
  vec3 p0 = vec3(a0.xy,h.x);
  vec3 p1 = vec3(a0.zw,h.y);
  vec3 p2 = vec3(a1.xy,h.z);
  vec3 p3 = vec3(a1.zw,h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2, p2), dot(p3,p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;
  vec4 m = max(0.5 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
  m = m * m;
  return 105.0 * dot( m*m, vec4( dot(p0,x0), dot(p1,x1),
                                dot(p2,x2), dot(p3,x3) ) );
  }`;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uMorph;
uniform float uSize;
uniform float uPixelRatio;
attribute vec3 aTarget;
attribute vec3 aColor;
attribute float aScale;
attribute float aRand;
varying vec3 vColor;
varying float vFade;
${SIMPLEX}
void main(){
  vec3 pos = mix(position, aTarget, uMorph);
  // organic wobble: two octaves of simplex, cheap and GPU-side
  float n1 = snoise(pos * 0.55 + uTime * 0.12);
  float n2 = snoise(pos * 1.6 - uTime * 0.20);
  pos += normalize(pos + 0.001) * n1 * 0.28 * aRand;
  pos += vec3(n2, n2 * 0.6, -n2) * 0.10;

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;

  float twinkle = 0.75 + 0.25 * sin(uTime * (1.5 + aRand * 2.0) + aRand * 40.0);
  gl_PointSize = uSize * aScale * twinkle * uPixelRatio * (5.6 / -mv.z);
  vColor = aColor;
  // distance fade so the far side dissolves into the background
  vFade = smoothstep(16.0, 5.5, -mv.z) * smoothstep(0.4, 1.8, -mv.z) * 0.54;
}`;

const FRAG = /* glsl */ `
varying vec3 vColor;
varying float vFade;
void main(){
  vec2 uv = gl_PointCoord - 0.5;
  float d = length(uv);
  if (d > 0.5) discard;
  float alpha = smoothstep(0.5, 0.06, d);
  gl_FragColor = vec4(vColor, alpha * vFade);
}`;

const PALETTE = {
  core: new THREE.Color('#ffcf8f'),   // warm amber heart (editorial cream heritage)
  mid: new THREE.Color('#7c5cff'),    // brand violet
  edge: new THREE.Color('#2230c8'),   // deep signal blue
  ember: new THREE.Color('#e5484d'),  // rare red embers (editorial accent)
};

function buildGeometry(count: number) {
  const positions = new Float32Array(count * 3);
  const targets = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const scales = new Float32Array(count);
  const rands = new Float32Array(count);

  const ARMS = 3;
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const t = Math.pow(Math.random(), 0.6);          // radial density bias
    const r = 0.35 + t * 4.4;                        // galaxy radius
    const branch = ((i % ARMS) / ARMS) * Math.PI * 2;
    const spin = r * 1.35;                           // spiral twist
    const spread = (Math.random() - 0.5) ** 3 * (0.35 + t * 1.3);
    const yOff = (Math.random() - 0.5) ** 3 * (0.9 - t * 0.55);

    // spiral galaxy position
    positions[i3] = Math.cos(branch + spin) * r + spread;
    positions[i3 + 1] = yOff;
    positions[i3 + 2] = Math.sin(branch + spin) * r + spread;

    // morph target: tilted orbital ring (kept for the scroll-morph variant)
    const a = Math.random() * Math.PI * 2;
    const ringR = 2.7 + (Math.random() - 0.5) * 0.7;
    const tilt = 0.42;
    const rx = Math.cos(a) * ringR;
    const rz = Math.sin(a) * ringR;
    targets[i3] = rx;
    targets[i3 + 1] = rz * Math.sin(tilt) + (Math.random() - 0.5) * 0.22;
    targets[i3 + 2] = rz * Math.cos(tilt);

    // color: core -> mid -> edge by radius, 4% embers
    const c = new THREE.Color();
    if (Math.random() < 0.04) {
      c.copy(PALETTE.ember);
    } else if (t < 0.22) {
      c.copy(PALETTE.core).lerp(PALETTE.mid, t / 0.22);
    } else {
      c.copy(PALETTE.mid).lerp(PALETTE.edge, (t - 0.22) / 0.78);
    }
    colors[i3] = c.r;
    colors[i3 + 1] = c.g;
    colors[i3 + 2] = c.b;

    scales[i] = Math.random() < 0.06 ? 2.2 + Math.random() * 1.6 : 0.6 + Math.random() * 1.1;
    rands[i] = Math.random();
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('aTarget', new THREE.BufferAttribute(targets, 3));
  g.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
  g.setAttribute('aRand', new THREE.BufferAttribute(rands, 1));
  return g;
}

export function NebulaParticles({
  scrollRef,
  size = 10,
}: {
  /** Viewport-normalized scroll ("screens"). 0 = spiral at rest. */
  scrollRef?: React.RefObject<number>;
  /** Particle base size; the tuned desktop range is 9-12. */
  size?: number;
}) {
  const isMobile = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches,
    []
  );
  const COUNT = isMobile ? 20000 : 42000;

  const geometry = useMemo(() => buildGeometry(COUNT), [COUNT]);
  // material params built once; mutations happen through the ref below,
  // keeping the memoized object immutable from React's perspective
  const materialArgs = useMemo(
    () => ({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uMorph: { value: 0 },
        uSize: { value: size },
        uPixelRatio: {
          value: Math.min(
            2,
            typeof window !== 'undefined' ? window.devicePixelRatio : 1
          ),
        },
      },
    }),
    [size]
  );
  const materialRef = useRef<ShaderMaterial>(null);

  const group = useRef<THREE.Group>(null);
  const reducedMotion = useMemo(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    []
  );

  useEffect(() => {
    const material = materialRef.current;
    return () => {
      geometry.dispose();
      material?.dispose();
    };
  }, [geometry]);

  useFrame((state, delta) => {
    const mat = materialRef.current;
    if (!mat) return;
    const dt = Math.min(delta, 0.05);
    mat.uniforms.uTime.value += reducedMotion ? dt * 0.08 : dt;
    // scroll morph with smooth damping — 0 keeps the spiral at rest
    const screens = scrollRef?.current ?? 0;
    const target = Math.min(1, Math.max(0, (screens - 0.15) / 1.75));
    const u = mat.uniforms.uMorph;
    u.value += (target - u.value) * (reducedMotion ? 1 : 1 - Math.exp(-4.5 * dt));
    if (group.current && !reducedMotion) {
      group.current.rotation.y += dt * 0.055;
      // pointer parallax, heavily damped
      const px = state.pointer.x * 0.22;
      const py = state.pointer.y * 0.14;
      group.current.rotation.x += (py - group.current.rotation.x) * (1 - Math.exp(-2.2 * dt));
      group.current.rotation.z += (px - group.current.rotation.z) * (1 - Math.exp(-2.2 * dt)) * 0.5;
    }
  });

  return (
    <group ref={group} rotation={[0.12, 0, 0]}>
      <points geometry={geometry} frustumCulled={false}>
        <shaderMaterial ref={materialRef} args={[materialArgs]} />
      </points>
    </group>
  );
}
