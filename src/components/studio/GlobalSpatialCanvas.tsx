'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame } from '@react-three/fiber';
import { MODULE_PALETTES, SpatialModule, SpatialWorldState } from './spatial-world-types';

// ============================================================================
// SHARED COMPACT 3D SIMPLEX NOISE + SHARED GALAXY SPIRAL PARAMETRIC PATH
// ============================================================================
const GLSL_NOISE_3D = /* glsl */ `
  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

  float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

    vec3 i  = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);

    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);

    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;

    i = mod289(i);
    vec4 p = permute(permute(permute(
              i.z + vec4(0.0, i1.z, i2.z, 1.0))
            + i.y + vec4(0.0, i1.y, i2.y, 1.0))
            + i.x + vec4(0.0, i1.x, i2.x, 1.0));

    float n_ = 0.142857142857;
    vec3 ns = n_ * D.wyz - D.xzx;

    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);

    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);

    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);

    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);

    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));

    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);

    vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
    p0 *= norm.x;
    p1 *= norm.y;
    p2 *= norm.z;
    p3 *= norm.w;

    vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
  }
`;

// Parametric GPT-6 Astra spiral spine: monotonic "6"-shaped galactic spiral matching OpenAI hero
const GLSL_ASTRA_SPIRAL_PATH = /* glsl */ `
  vec3 evalAstraSpiral(float t, float arm, float strandOffset, float phase, float spiralPresence, float scroll) {
    // Monotonic spiral winding inward (t=1.0 top-right arch tip -> t=0.0 bright nucleus)
    float spin = -phase * 0.09;
    float theta = 1.02 + (1.0 - t) * 11.6 + arm * 3.14159265 + spin;

    // Radius grows tightly near the nucleus, then sweeps widely into the upper "6" arch
    float radius = 0.03 + pow(t, 1.38) * 3.25;

    // Subtle twin-filament braided split along the arm
    radius += strandOffset * (0.035 + smoothstep(0.18, 0.95, t) * 0.14);

    // Expand gracefully when scrolling down into the catalog or entering tool workspaces
    float expand = 1.0 + (1.0 - spiralPresence) * 1.15 + scroll * 0.42;
    radius *= expand;

    // Nucleus sits slightly below center so the top arch frames the hero typography
    float yShift = -0.58;
    float zDepth = (0.38 - t) * 1.15;

    return vec3(
      cos(theta) * radius,
      sin(theta) * radius * 0.92 + yShift,
      zDepth
    );
  }
`;

// ============================================================================
// LAYER 1: DEEP ASTRONOMICAL VOID WITH FAINT PERIPHERAL COSMIC WISPS
// ============================================================================
const ASTRA_VOID_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.999, 1.0);
  }
`;

const ASTRA_VOID_FRAGMENT_SHADER = /* glsl */ `
  uniform float uPhase;
  uniform float uAspect;
  uniform float uSpiralPresence;
  uniform float uWorkspaceMix;
  uniform float uIsDark;
  uniform vec2 uPointerNdc;
  uniform vec3 uBgColor;
  uniform vec3 uMidColor;
  uniform vec3 uColorPrimary;
  uniform vec3 uColorSecondary;

  varying vec2 vUv;

  ${GLSL_NOISE_3D}

  void main() {
    vec2 centered = (vUv - 0.5) * vec2(uAspect, 1.0);
    vec2 ptr = uPointerNdc * 0.5 * vec2(uAspect, 1.0);

    // Subtle deep-space dust clouds only at the periphery (center stays ultra-deep black)
    float edgeMask = smoothstep(0.32, 1.15, length(centered));
    float wisp = snoise(vec3(centered * 1.8, uPhase * 0.06)) * 0.5 + 0.5;
    float wisp2 = snoise(vec3(centered * 3.2 + vec2(4.1, -2.7), uPhase * 0.09)) * 0.5 + 0.5;
    float cosmicDust = edgeMask * wisp * wisp2;

    // Tiny subtle glow right behind the spiral nucleus
    float coreDist = length(centered - vec2(0.0, -0.05));
    float nucleusGlow = exp(-coreDist * coreDist * 14.0) * uSpiralPresence;

    float ptrDist = length(centered - ptr);
    float cursorBloom = exp(-ptrDist * ptrDist * 5.0);

    float contrast = mix(1.0, 0.42, uWorkspaceMix);

    vec3 col = uBgColor;
    if (uIsDark > 0.5) {
      // Deep astronomical black void (#020306) so jewel stars and flares pop with high contrast
      vec3 trueVoid = mix(uBgColor, vec3(0.0015, 0.002, 0.0045), 0.9);
      col = mix(trueVoid, uMidColor, cosmicDust * 0.14 * contrast);
      col += mix(uColorSecondary, uColorPrimary, 0.5) * nucleusGlow * 0.035;
      col += uColorPrimary * cursorBloom * 0.02 * contrast;
    } else {
      vec3 alabaster = mix(uBgColor, vec3(0.953, 0.949, 0.933), 0.42);
      col = mix(alabaster, uMidColor, cosmicDust * 0.22 * contrast);
      col = mix(col, mix(uColorPrimary, vec3(1.0), 0.5), cursorBloom * 0.04 * contrast);
    }

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

// ============================================================================
// LAYER 2: FAINT SMOKY NEBULA DUST NESTED INSIDE THE SPIRAL ARMS
// ============================================================================
const ASTRA_ARM_MIST_VERTEX_SHADER = /* glsl */ `
  attribute float aArm;
  attribute float aT;
  attribute float aStrand;
  attribute float aJitter;
  attribute float aSize;

  uniform float uPhase;
  uniform float uScroll;
  uniform float uSpiralPresence;
  uniform float uWorkspaceMix;
  uniform float uPixelRatio;

  varying float vAlpha;

  ${GLSL_NOISE_3D}
  ${GLSL_ASTRA_SPIRAL_PATH}

  void main() {
    float t = fract(aT + uPhase * 0.025);
    vec3 pos = evalAstraSpiral(t, aArm, aStrand, uPhase, uSpiralPresence, uScroll);

    float n1 = snoise(vec3(pos.xy * 0.85, uPhase * 0.12 + aJitter));
    float n2 = snoise(vec3(pos.xy * 0.85 + vec2(9.3, -4.1), uPhase * 0.12));
    pos.xy += vec2(n1, n2) * (0.28 + t * 0.45);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float tailFade = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.8, 1.0, t));
    gl_PointSize = clamp(aSize * uPixelRatio * (18.0 / max(2.0, -mvPos.z)), 8.0, 72.0 * uPixelRatio);
    vAlpha = tailFade * uSpiralPresence * (1.0 - uWorkspaceMix) * 0.045;
  }
`;

const ASTRA_ARM_MIST_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorPrimary;
  uniform vec3 uColorSecondary;
  uniform float uIsDark;

  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float soft = pow(max(0.0, 1.0 - d * 2.0), 2.8);
    vec3 col = mix(uColorSecondary, uColorPrimary, 0.65);
    float darkScale = mix(0.25, 1.0, uIsDark);
    gl_FragColor = vec4(col, soft * vAlpha * darkScale);
    #include <colorspace_fragment>
  }
`;

// ============================================================================
// LAYER 3: REALISTIC ASTRONOMICAL STAR SPIRAL + 4-POINT DIFFRACTION FLARES
// ============================================================================
const ASTRA_STAR_SPIRAL_VERTEX_SHADER = /* glsl */ `
  attribute float aArm;
  attribute float aT;
  attribute float aStrand;
  attribute float aSpreadX;
  attribute float aSpreadY;
  attribute float aTemp;
  attribute float aSize;
  attribute float aSpike;
  attribute float aPhase;

  uniform float uPhase;
  uniform float uScroll;
  uniform float uSpiralPresence;
  uniform float uWorkspaceMix;
  uniform float uDrag;
  uniform float uProc;
  uniform float uRipple;
  uniform float uPixelRatio;
  uniform vec2 uPointerWorld;

  varying float vAlpha;
  varying float vTemp;
  varying float vSpike;
  varying float vCoreBoost;

  ${GLSL_NOISE_3D}
  ${GLSL_ASTRA_SPIRAL_PATH}

  void main() {
    float streamSpeed = 0.032 * (1.0 + uDrag * 0.5 + uProc * 0.85);
    float t = fract(aT + uPhase * streamSpeed);

    // Companion arm (arm 1) tapers cleanly around t=0.68 so only arm 0 forms the iconic top "6" arch
    float armFade = aArm > 0.5 ? (1.0 - smoothstep(0.46, 0.72, t)) : 1.0;
    float tailFade = smoothstep(0.0, 0.03, t) * (1.0 - smoothstep(0.93, 1.0, t)) * armFade;

    vec3 pos = evalAstraSpiral(t, aArm, aStrand, uPhase, uSpiralPresence, uScroll);

    // Tight filament scatter so spiral coils stay distinctly separated with dark space between arms
    float spreadAmp = (0.035 + pow(t, 0.95) * 0.145) * (1.0 + (1.0 - uSpiralPresence) * 1.6);
    float turb = snoise(vec3(pos.xy * 1.25, t * 2.5 - uPhase * 0.16));
    pos.x += (aSpreadX + turb * 0.16) * spreadAmp;
    pos.y += (aSpreadY - turb * 0.14) * spreadAmp;
    pos.z += sin(aPhase * 6.2831 + t * 5.0) * 0.14;

    // Gentle magnetic swirl near cursor
    vec2 toCursor = pos.xy - uPointerWorld;
    float cDist = length(toCursor);
    float influence = exp(-cDist * cDist * 0.35) * (0.35 + uRipple * 0.65);
    vec2 dir = cDist > 0.001 ? toCursor / cDist : vec2(0.0);
    vec2 tangent = vec2(-dir.y, dir.x);
    pos.xy += (dir * 0.28 + tangent * 0.42) * influence;
    pos.z += influence * 0.45;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float depthDist = max(2.0, -mvPos.z);
    float twinkle = 0.78 + 0.22 * sin(uPhase * 3.1 + aPhase * 6.2831);

    // Center-text calm softly dims non-spike stars behind the hero subtitle
    float isNucleus = 1.0 - smoothstep(0.0, 0.09, t);
    float centerMask = mix(0.62, 1.0, smoothstep(0.45, 2.35, length(pos.xy)));
    float modeScale = mix(0.22, 1.0, uSpiralPresence) * (1.0 - uWorkspaceMix * 0.42) * mix(centerMask, 1.0, aSpike);
    float boost = 1.0 + uDrag * 0.35 + uProc * 0.45 + influence * 0.7;

    // Diffraction-spike hero stars get large crisp quad area; spiral arch stars stay luminous all the way to the tip
    float spikeScale = aSpike > 0.5 ? 6.4 : (1.0 + smoothstep(0.45, 0.95, t) * 0.45);
    float pxSize = aSize * spikeScale * uPixelRatio * (17.0 / depthDist) * (1.0 + influence * 0.25);
    float maxPx = aSpike > 0.5 ? 48.0 * uPixelRatio : 14.5 * uPixelRatio;
    gl_PointSize = clamp(pxSize, 1.4 * uPixelRatio, maxPx);

    vAlpha = clamp(tailFade * twinkle * modeScale * boost * (0.76 + isNucleus * 0.24), 0.0, 1.0);
    vTemp = aTemp;
    vSpike = aSpike;
    vCoreBoost = clamp(isNucleus * 0.65 + influence * 0.5, 0.0, 1.0);
  }
`;

const ASTRA_STAR_SPIRAL_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorPrimary;
  uniform vec3 uColorSecondary;
  uniform float uIsDark;

  varying float vAlpha;
  varying float vTemp;
  varying float vSpike;
  varying float vCoreBoost;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    // Realistic stellar blackbody spectrum: sapphire-ice -> pure white -> rich warm amber-gold
    vec3 coolStar = mix(vec3(0.48, 0.76, 1.0), uColorPrimary, 0.2);
    vec3 warmStar = vec3(1.0, 0.62, 0.24);
    vec3 whiteStar = vec3(0.99, 0.99, 1.0);

    vec3 starTint = vTemp < 0.42
      ? mix(coolStar, whiteStar, vTemp / 0.42)
      : mix(whiteStar, warmStar, (vTemp - 0.42) / 0.58);

    float intensity = 0.0;
    vec3 col = starTint;

    if (vSpike > 0.5) {
      // Crisp 4-point astronomical diffraction spike cross + bright pinpoint core
      float dScaled = dist * 2.0;
      float core = exp(-dScaled * dScaled * 34.0);
      float halo = exp(-dScaled * 5.8) * 0.35;
      float rayX = exp(-abs(uv.y) * 38.0) * exp(-abs(uv.x) * 4.2);
      float rayY = exp(-abs(uv.x) * 38.0) * exp(-abs(uv.y) * 4.2);
      float spikes = max(rayX, rayY) * 0.95;
      intensity = core + halo + spikes;
      col = mix(starTint, whiteStar, clamp(core + spikes * 0.85, 0.0, 1.0));
    } else {
      // Hyper-crisp pinpoint star preserving rich ice-blue and warm-gold hues
      float dScaled = dist * 2.0;
      float pinpoint = exp(-dScaled * dScaled * 13.5);
      float corona = exp(-dScaled * 4.2) * 0.36;
      intensity = pinpoint + corona;
      col = mix(starTint, whiteStar, clamp(pinpoint * 0.44 + vCoreBoost * 0.35, 0.0, 1.0));
    }

    float alpha;
    if (uIsDark > 0.5) {
      alpha = clamp(intensity * vAlpha, 0.0, 1.0);
    } else {
      // Refined slate/cobalt/bronze pinpoints on light alabaster
      col = mix(col * 0.42, vec3(0.12, 0.18, 0.36), 0.35);
      alpha = clamp(intensity * vAlpha * 0.55, 0.0, 0.85);
    }

    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

// ============================================================================
// LAYER 4: FULL-VIEWPORT DEEP-SPACE BACKGROUND STARS
// ============================================================================
const ASTRA_BG_STAR_VERTEX_SHADER = /* glsl */ `
  attribute float aScale;
  attribute float aPhase;
  attribute float aTemp;

  uniform float uPhase;
  uniform float uScroll;
  uniform float uWorkspaceMix;
  uniform float uPixelRatio;

  varying float vAlpha;
  varying float vTemp;

  void main() {
    vec3 pos = position;
    pos.y -= uScroll * 1.4;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float twinkle = 0.65 + 0.35 * sin(uPhase * 2.2 + aPhase * 6.2831);
    float calm = mix(1.0, 0.6, uWorkspaceMix);
    gl_PointSize = clamp(aScale * uPixelRatio * (10.5 / max(2.0, -mvPos.z)), 1.0, 4.5 * uPixelRatio);
    vAlpha = twinkle * 0.72 * calm;
    vTemp = aTemp;
  }
`;

const ASTRA_BG_STAR_FRAGMENT_SHADER = /* glsl */ `
  uniform float uIsDark;

  varying float vAlpha;
  varying float vTemp;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv) * 2.0;
    if (d > 1.0) discard;

    float pinpoint = exp(-d * d * 14.0);
    vec3 cool = vec3(0.76, 0.88, 1.0);
    vec3 warm = vec3(1.0, 0.82, 0.58);
    vec3 col = mix(cool, warm, vTemp);

    if (uIsDark <= 0.5) {
      col = vec3(0.18, 0.24, 0.38);
    }

    float darkScale = mix(0.28, 1.0, uIsDark);
    gl_FragColor = vec4(col, pinpoint * vAlpha * darkScale);
    #include <colorspace_fragment>
  }
`;

// ============================================================================
// GPT-6 ASTRA PHOTOREALISTIC GALAXY SPIRAL RIG
// ============================================================================
const AstraGalaxyRig: React.FC<{ worldRef: React.MutableRefObject<SpatialWorldState> }> = ({
  worldRef,
}) => {
  const bgColorNodeRef = useRef<THREE.Color>(null);
  const voidMeshRef = useRef<THREE.Mesh>(null);
  const armMistRef = useRef<THREE.Points>(null);
  const spiralStarsRef = useRef<THREE.Points>(null);
  const bgStarsRef = useRef<THREE.Points>(null);
  const hasSeededRef = useRef(false);

  const smooth = useRef({
    ndcX: 0,
    ndcY: 0,
    velX: 0,
    velY: 0,
    scroll: 0,
    workspaceMix: 0,
    spiralPresence: 1,
    drag: 0,
    proc: 0,
    ripple: 0,
    wavePhase: 0,
    waveSpeed: 0.42,
    pointerWorld: new THREE.Vector2(0, 0),
  });

  // Pre-allocated scratchpads
  const bgColor = useMemo(() => new THREE.Color('#060609'), []);
  const targetBgColor = useMemo(() => new THREE.Color('#060609'), []);
  const midColor = useMemo(() => new THREE.Color('#101526'), []);
  const targetMidColor = useMemo(() => new THREE.Color('#101526'), []);
  const primaryColor = useMemo(() => new THREE.Color('#7dd3fc'), []);
  const targetPrimaryColor = useMemo(() => new THREE.Color('#7dd3fc'), []);
  const secondaryColor = useMemo(() => new THREE.Color('#a5b4fc'), []);
  const targetSecondaryColor = useMemo(() => new THREE.Color('#a5b4fc'), []);

  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const pointerNdcVec = useMemo(() => new THREE.Vector2(), []);
  const interactionPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), []);
  const hitPoint = useMemo(() => new THREE.Vector3(), []);
  const camLookAt = useMemo(() => new THREE.Vector3(), []);

  const voidGeo = useMemo(() => new THREE.PlaneGeometry(2, 2), []);

  const hash01 = (n: number) => {
    const s = Math.sin(n) * 43758.5453123;
    return s - Math.floor(s);
  };

  // Faint nebula mist tucked inside the spiral arms
  const armMistGeo = useMemo(() => {
    const count = 420;
    const positions = new Float32Array(count * 3);
    const arms = new Float32Array(count);
    const ts = new Float32Array(count);
    const strands = new Float32Array(count);
    const jitters = new Float32Array(count);
    const sizes = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const r1 = hash01(i * 15.73 + 2.1);
      const r2 = hash01(i * 41.29 + 6.7);
      const r3 = hash01(i * 73.11 + 9.4);
      arms[i] = i % 3 === 0 ? 1.0 : 0.0;
      ts[i] = r1;
      strands[i] = r2 > 0.5 ? 0.5 : -0.5;
      jitters[i] = r3 * 12.0;
      sizes[i] = 16.0 + r3 * 22.0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aArm', new THREE.BufferAttribute(arms, 1));
    geo.setAttribute('aT', new THREE.BufferAttribute(ts, 1));
    geo.setAttribute('aStrand', new THREE.BufferAttribute(strands, 1));
    geo.setAttribute('aJitter', new THREE.BufferAttribute(jitters, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    return geo;
  }, []);

  // 3,600 realistic multi-temperature stars + 5 hero 4-point diffraction-flare stars
  const spiralStarGeo = useMemo(() => {
    const count = 3600;
    const positions = new Float32Array(count * 3);
    const arms = new Float32Array(count);
    const ts = new Float32Array(count);
    const strands = new Float32Array(count);
    const spreadXs = new Float32Array(count);
    const spreadYs = new Float32Array(count);
    const temps = new Float32Array(count);
    const sizes = new Float32Array(count);
    const spikes = new Float32Array(count);
    const phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const r1 = hash01(i * 12.9898 + 1.13);
      const r2 = hash01(i * 78.233 + 7.91);
      const r3 = hash01(i * 39.425 + 3.47);
      const r4 = hash01(i * 91.173 + 5.63);
      const r5 = hash01(i * 53.719 + 8.21);

      // Weight arm 0 heavier so the sweeping "6" outer arch has crisp dual-stream density
      arms[i] = i % 5 < 3 ? 0.0 : 1.0;

      // Bias density slightly toward the bright galactic nucleus + outer arch
      const u = i / count;
      ts[i] = Math.pow(u, 1.15);

      // Twin braided strands along the spiral arm
      strands[i] = i % 2 === 0 ? -0.45 : 0.45;

      // Gaussian-like cross-section distribution around each strand
      const angle = r2 * Math.PI * 2;
      const rad = Math.pow(r3, 1.6);
      spreadXs[i] = Math.cos(angle) * rad;
      spreadYs[i] = Math.sin(angle) * rad;

      temps[i] = r4; // 0..0.48 cool ice-blue/white, 0.48..1.0 white/warm-amber
      sizes[i] = 1.05 + Math.pow(r5, 2.2) * 3.1;
      phases[i] = r1;
      spikes[i] = 0.0;
    }

    // Place 5 hero stars with 4-point diffraction spikes along the spiral & upper arch
    const heroIndices = [310, 920, 1680, 2450, 3180];
    const heroTs = [0.24, 0.42, 0.58, 0.74, 0.86];
    const heroArms = [1.0, 0.0, 1.0, 0.0, 0.0];
    heroIndices.forEach((idx, k) => {
      arms[idx] = heroArms[k];
      ts[idx] = heroTs[k];
      spreadXs[idx] = 0.0;
      spreadYs[idx] = 0.0;
      temps[idx] = k % 2 === 0 ? 0.42 : 0.52;
      sizes[idx] = 3.2;
      spikes[idx] = 1.0;
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aArm', new THREE.BufferAttribute(arms, 1));
    geo.setAttribute('aT', new THREE.BufferAttribute(ts, 1));
    geo.setAttribute('aStrand', new THREE.BufferAttribute(strands, 1));
    geo.setAttribute('aSpreadX', new THREE.BufferAttribute(spreadXs, 1));
    geo.setAttribute('aSpreadY', new THREE.BufferAttribute(spreadYs, 1));
    geo.setAttribute('aTemp', new THREE.BufferAttribute(temps, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aSpike', new THREE.BufferAttribute(spikes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    return geo;
  }, []);

  // 240 sparse astronomical background stars across the full sky
  const bgStarGeo = useMemo(() => {
    const count = 240;
    const positions = new Float32Array(count * 3);
    const scales = new Float32Array(count);
    const phases = new Float32Array(count);
    const temps = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const r1 = hash01(i * 19.31 + 11.7);
      const r2 = hash01(i * 43.17 + 29.3);
      const r3 = hash01(i * 67.89 + 41.1);
      const r4 = hash01(i * 29.53 + 17.9);

      positions[i * 3] = (r1 - 0.5) * 26;
      positions[i * 3 + 1] = (r2 - 0.5) * 16;
      positions[i * 3 + 2] = -4.5 + r3 * 4.5;
      scales[i] = 1.0 + Math.pow(r3, 2.0) * 2.4;
      phases[i] = r1;
      temps[i] = r4;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aTemp', new THREE.BufferAttribute(temps, 1));
    return geo;
  }, []);

  const voidMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: ASTRA_VOID_VERTEX_SHADER,
        fragmentShader: ASTRA_VOID_FRAGMENT_SHADER,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        uniforms: {
          uPhase: { value: 0 },
          uAspect: { value: 1.6 },
          uSpiralPresence: { value: 1.0 },
          uWorkspaceMix: { value: 0 },
          uIsDark: { value: 1.0 },
          uPointerNdc: { value: new THREE.Vector2(0, 0) },
          uBgColor: { value: new THREE.Color('#060609') },
          uMidColor: { value: new THREE.Color('#101526') },
          uColorPrimary: { value: new THREE.Color('#7dd3fc') },
          uColorSecondary: { value: new THREE.Color('#a5b4fc') },
        },
      }),
    []
  );

  const armMistMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: ASTRA_ARM_MIST_VERTEX_SHADER,
        fragmentShader: ASTRA_ARM_MIST_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uPhase: { value: 0 },
          uScroll: { value: 0 },
          uSpiralPresence: { value: 1.0 },
          uWorkspaceMix: { value: 0 },
          uPixelRatio: { value: 1.0 },
          uColorPrimary: { value: new THREE.Color('#7dd3fc') },
          uColorSecondary: { value: new THREE.Color('#a5b4fc') },
          uIsDark: { value: 1.0 },
        },
      }),
    []
  );

  const spiralStarMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: ASTRA_STAR_SPIRAL_VERTEX_SHADER,
        fragmentShader: ASTRA_STAR_SPIRAL_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uPhase: { value: 0 },
          uScroll: { value: 0 },
          uSpiralPresence: { value: 1.0 },
          uWorkspaceMix: { value: 0 },
          uDrag: { value: 0 },
          uProc: { value: 0 },
          uRipple: { value: 0 },
          uPixelRatio: { value: 1.0 },
          uPointerWorld: { value: new THREE.Vector2(0, 0) },
          uColorPrimary: { value: new THREE.Color('#7dd3fc') },
          uColorSecondary: { value: new THREE.Color('#a5b4fc') },
          uIsDark: { value: 1.0 },
        },
      }),
    []
  );

  const bgStarMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: ASTRA_BG_STAR_VERTEX_SHADER,
        fragmentShader: ASTRA_BG_STAR_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.NormalBlending,
        uniforms: {
          uPhase: { value: 0 },
          uScroll: { value: 0 },
          uWorkspaceMix: { value: 0 },
          uPixelRatio: { value: 1.0 },
          uIsDark: { value: 1.0 },
        },
      }),
    []
  );

  useEffect(() => {
    return () => {
      voidGeo.dispose();
      armMistGeo.dispose();
      spiralStarGeo.dispose();
      bgStarGeo.dispose();
      voidMat.dispose();
      armMistMat.dispose();
      spiralStarMat.dispose();
      bgStarMat.dispose();
    };
  }, [
    voidGeo,
    armMistGeo,
    spiralStarGeo,
    bgStarGeo,
    voidMat,
    armMistMat,
    spiralStarMat,
    bgStarMat,
  ]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const w = worldRef.current;
    const s = smooth.current;

    if (!hasSeededRef.current) {
      hasSeededRef.current = true;
      const initModule: SpatialModule =
        w.mode === 'tool'
          ? w.activeModule === 'hero'
            ? 'pdf'
            : w.activeModule
          : w.hoveredModule || w.activeModule;
      const initPalette = MODULE_PALETTES[initModule];

      s.ndcX = w.ndcX;
      s.ndcY = w.ndcY;
      s.scroll = w.scrollProgress;
      s.workspaceMix = w.mode === 'tool' ? 1 : 0;
      const initScrollT = Math.min(1, Math.max(0, (s.scroll - 0.02) / 0.22));
      const initScrollFade = 1 - initScrollT * initScrollT * (3 - 2 * initScrollT);
      s.spiralPresence = initScrollFade * (1 - s.workspaceMix);
      s.waveSpeed = initPalette.waveSpeed;

      bgColor.set(w.isDark ? initPalette.fogDark : initPalette.fogLight);
      midColor.set(w.isDark ? initPalette.midDark : initPalette.midLight);
      primaryColor.set(initPalette.primary);
      secondaryColor.set(initPalette.secondary);
    }

    const ptrEase = 1 - Math.exp(-6.0 * dt);
    s.ndcX += (w.ndcX - s.ndcX) * ptrEase;
    s.ndcY += (w.ndcY - s.ndcY) * ptrEase;
    s.velX += (w.velX - s.velX) * (1 - Math.exp(-8.0 * dt));
    s.velY += (w.velY - s.velY) * (1 - Math.exp(-8.0 * dt));
    s.scroll += (w.scrollProgress - s.scroll) * (1 - Math.exp(-4.5 * dt));

    w.velX *= Math.exp(-6.5 * dt);
    w.velY *= Math.exp(-6.5 * dt);
    w.impulse *= Math.exp(-3.0 * dt);
    w.pulse *= Math.exp(-2.6 * dt);

    const speedEnergy = Math.min(1.0, Math.hypot(s.velX, s.velY) * 0.35);
    const targetRipple = Math.min(1.4, speedEnergy + w.impulse * 0.85 + w.pulse * 0.65);
    s.ripple += (targetRipple - s.ripple) * (1 - Math.exp(-5.0 * dt));

    const targetWorkspace = w.mode === 'tool' ? 1 : 0;
    s.workspaceMix += (targetWorkspace - s.workspaceMix) * (1 - Math.exp(-3.4 * dt));

    const targetDrag = w.isDragging ? 1 : 0;
    s.drag += (targetDrag - s.drag) * (1 - Math.exp(-5.5 * dt));

    const targetProc = w.isProcessing ? 1 : 0;
    s.proc += (targetProc - s.proc) * (1 - Math.exp(-3.6 * dt));

    const scrollT = Math.min(1, Math.max(0, (s.scroll - 0.02) / 0.22));
    const scrollFade = 1 - scrollT * scrollT * (3 - 2 * scrollT);
    const targetPresence = scrollFade * (1 - s.workspaceMix);
    s.spiralPresence += (targetPresence - s.spiralPresence) * (1 - Math.exp(-5.5 * dt));

    const activeModule: SpatialModule =
      w.mode === 'tool'
        ? w.activeModule === 'hero'
          ? 'pdf'
          : w.activeModule
        : w.hoveredModule || w.activeModule;

    const palette = MODULE_PALETTES[activeModule];
    const colorEase = 1 - Math.exp(-2.8 * dt);

    targetBgColor.set(w.isDark ? palette.fogDark : palette.fogLight);
    targetMidColor.set(w.isDark ? palette.midDark : palette.midLight);
    targetPrimaryColor.set(palette.primary);
    targetSecondaryColor.set(palette.secondary);

    bgColor.lerp(targetBgColor, colorEase);
    midColor.lerp(targetMidColor, colorEase);
    primaryColor.lerp(targetPrimaryColor, colorEase);
    secondaryColor.lerp(targetSecondaryColor, colorEase);

    if (bgColorNodeRef.current) {
      bgColorNodeRef.current.copy(bgColor);
    }

    s.waveSpeed += (palette.waveSpeed - s.waveSpeed) * colorEase;
    const calmFactor = 1.0 - s.workspaceMix * 0.55;
    const activitySpeed = 1.0 + s.drag * 0.45 + s.proc * 0.75 + w.pulse * 0.5;
    s.wavePhase += dt * s.waveSpeed * calmFactor * activitySpeed;

    const cam = state.camera;
    const camX = s.ndcX * 0.42 * (1 - s.workspaceMix * 0.55);
    const camY = s.ndcY * 0.28 * (1 - s.workspaceMix * 0.55) + 0.15;
    const camZ = 9.2 + s.workspaceMix * 1.1;
    cam.position.set(camX, camY, camZ);
    camLookAt.set(s.ndcX * 0.12, 0.08 + s.ndcY * 0.08, 0);
    cam.lookAt(camLookAt);

    pointerNdcVec.set(s.ndcX, s.ndcY);
    raycaster.setFromCamera(pointerNdcVec, cam);
    if (raycaster.ray.intersectPlane(interactionPlane, hitPoint)) {
      s.pointerWorld.x += (hitPoint.x - s.pointerWorld.x) * 0.2;
      s.pointerWorld.y += (hitPoint.y - s.pointerWorld.y) * 0.2;
    }

    const isDarkVal = w.isDark ? 1.0 : 0.0;
    const aspect = state.size.width / Math.max(1, state.size.height);
    const dpr = state.gl.getPixelRatio();

    if (voidMeshRef.current) {
      const m = voidMeshRef.current.material as THREE.ShaderMaterial;
      m.uniforms.uPhase.value = s.wavePhase;
      m.uniforms.uAspect.value = aspect;
      m.uniforms.uSpiralPresence.value = s.spiralPresence;
      m.uniforms.uWorkspaceMix.value = s.workspaceMix;
      m.uniforms.uIsDark.value = isDarkVal;
      m.uniforms.uPointerNdc.value.set(s.ndcX, s.ndcY);
      m.uniforms.uBgColor.value.copy(bgColor);
      m.uniforms.uMidColor.value.copy(midColor);
      m.uniforms.uColorPrimary.value.copy(primaryColor);
      m.uniforms.uColorSecondary.value.copy(secondaryColor);
    }

    if (armMistRef.current) {
      const amMat = armMistRef.current.material as THREE.ShaderMaterial;
      amMat.blending = w.isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
      amMat.uniforms.uPhase.value = s.wavePhase;
      amMat.uniforms.uScroll.value = s.scroll;
      amMat.uniforms.uSpiralPresence.value = s.spiralPresence;
      amMat.uniforms.uWorkspaceMix.value = s.workspaceMix;
      amMat.uniforms.uPixelRatio.value = dpr;
      amMat.uniforms.uColorPrimary.value.copy(primaryColor);
      amMat.uniforms.uColorSecondary.value.copy(secondaryColor);
      amMat.uniforms.uIsDark.value = isDarkVal;
    }

    if (spiralStarsRef.current) {
      const sMat = spiralStarsRef.current.material as THREE.ShaderMaterial;
      sMat.blending = w.isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
      sMat.uniforms.uPhase.value = s.wavePhase;
      sMat.uniforms.uScroll.value = s.scroll;
      sMat.uniforms.uSpiralPresence.value = s.spiralPresence;
      sMat.uniforms.uWorkspaceMix.value = s.workspaceMix;
      sMat.uniforms.uDrag.value = s.drag;
      sMat.uniforms.uProc.value = s.proc;
      sMat.uniforms.uRipple.value = s.ripple;
      sMat.uniforms.uPixelRatio.value = dpr;
      sMat.uniforms.uPointerWorld.value.copy(s.pointerWorld);
      sMat.uniforms.uColorPrimary.value.copy(primaryColor);
      sMat.uniforms.uColorSecondary.value.copy(secondaryColor);
      sMat.uniforms.uIsDark.value = isDarkVal;
    }

    if (bgStarsRef.current) {
      const bMat = bgStarsRef.current.material as THREE.ShaderMaterial;
      bMat.uniforms.uPhase.value = s.wavePhase;
      bMat.uniforms.uScroll.value = s.scroll;
      bMat.uniforms.uWorkspaceMix.value = s.workspaceMix;
      bMat.uniforms.uPixelRatio.value = dpr;
      bMat.uniforms.uIsDark.value = isDarkVal;
    }
  });

  return (
    <>
      <color ref={bgColorNodeRef} attach="background" args={['#060609']} />

      {/* Layer 1: Ultra-Deep Space Backdrop */}
      <mesh
        ref={voidMeshRef}
        geometry={voidGeo}
        material={voidMat}
        frustumCulled={false}
        renderOrder={-10}
      />

      {/* Layer 2: Faint Nebula Mist Tucked Along the Spiral Arms */}
      <points
        ref={armMistRef}
        geometry={armMistGeo}
        material={armMistMat}
        frustumCulled={false}
        renderOrder={-4}
      />

      {/* Layer 3: Photorealistic GPT-6 Astra Spiral Starfield + Diffraction Flares */}
      <points
        ref={spiralStarsRef}
        geometry={spiralStarGeo}
        material={spiralStarMat}
        frustumCulled={false}
        renderOrder={-2}
      />

      {/* Layer 4: Outer Astronomical Background Stars */}
      <points ref={bgStarsRef} geometry={bgStarGeo} material={bgStarMat} renderOrder={-1} />
    </>
  );
};

// ============================================================================
// SINGLE PERSISTENT ROOT CANVAS COMPONENT
// ============================================================================
export const GlobalSpatialCanvas: React.FC<{
  worldRef: React.MutableRefObject<SpatialWorldState>;
}> = ({ worldRef }) => {
  const [isTabHidden, setIsTabHidden] = useState(false);

  useEffect(() => {
    const onVisibility = () => setIsTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  return (
    <div className="fixed inset-0 z-0 pointer-events-none select-none overflow-hidden" aria-hidden="true">
      <Canvas
        dpr={[1, 2]}
        frameloop={isTabHidden ? 'demand' : 'always'}
        camera={{ position: [0, 0.15, 9.2], fov: 44, near: 0.1, far: 60 }}
        gl={{
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.04,
        }}
      >
        <AstraGalaxyRig worldRef={worldRef} />
      </Canvas>
    </div>
  );
};
