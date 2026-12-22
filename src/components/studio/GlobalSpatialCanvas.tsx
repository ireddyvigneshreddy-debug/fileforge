'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame } from '@react-three/fiber';
import { MODULE_PALETTES, SpatialModule, SpatialWorldState } from './spatial-world-types';

// ============================================================================
// SHARED COMPACT 3D SIMPLEX NOISE (ASHIMA ARTS / STEFAN GUSTAVSON)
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

// ============================================================================
// LAYER 1: DEEP MINIMALIST OBSIDIAN / ALABASTER BACKDROP WITH SUBTLE BLOOM
// ============================================================================
const ASTRA_VOID_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.999, 1.0);
  }
`;

const ASTRA_VOID_FRAGMENT_SHADER = /* glsl */ `
  uniform float uAspect;
  uniform float uSpiralPresence;
  uniform float uWorkspaceMix;
  uniform float uDrag;
  uniform float uProc;
  uniform float uRipple;
  uniform float uIsDark;
  uniform vec2 uPointerNdc;
  uniform vec3 uBgColor;
  uniform vec3 uMidColor;
  uniform vec3 uColorPrimary;
  uniform vec3 uColorSecondary;

  varying vec2 vUv;

  void main() {
    vec2 centered = (vUv - 0.5) * vec2(uAspect, 1.0);
    vec2 ptr = uPointerNdc * 0.5 * vec2(uAspect, 1.0);

    // Ultra-subtle central radial aura behind the particle vortex (no harsh clouds)
    float centerDist = length(centered - vec2(0.0, 0.04));
    float vortexAura = exp(-centerDist * centerDist * 3.2) * (0.38 + 0.62 * uSpiralPresence);

    float ptrDist = length(centered - ptr);
    float cursorBloom = exp(-ptrDist * ptrDist * 3.8) * (0.2 + uRipple * 0.25);

    float contrast = mix(1.0, 0.38, uWorkspaceMix);
    float activity = 1.0 + uDrag * 0.25 + uProc * 0.2;

    vec3 col = uBgColor;
    if (uIsDark > 0.5) {
      vec3 deepVoid = mix(uBgColor, uMidColor, vortexAura * 0.42 * contrast);
      col = deepVoid;
      col += mix(uColorSecondary, uColorPrimary, 0.55) * vortexAura * 0.065 * contrast * activity;
      col += uColorPrimary * cursorBloom * 0.055 * contrast;
      // Crisp deep vignette toward screen edges
      col *= 1.0 - smoothstep(0.65, 1.55, length(centered)) * 0.25;
    } else {
      vec3 alabaster = mix(uBgColor, vec3(0.953, 0.949, 0.933), 0.38);
      col = mix(alabaster, uMidColor, vortexAura * 0.14 * contrast);
      col = mix(col, mix(uColorPrimary, vec3(1.0), 0.5), cursorBloom * 0.05 * contrast);
    }

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

// ============================================================================
// LAYER 2: GPT-6 ASTRA LUMINOUS 3D PARTICLE SPIRAL VORTEX (GPU-DRIVEN)
// ============================================================================
const ASTRA_SPIRAL_VERTEX_SHADER = /* glsl */ `
  attribute float aArm;
  attribute float aSpiralT;
  attribute float aSpread;
  attribute float aPhase;
  attribute float aSize;
  attribute float aBokeh;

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
  varying float vEnergy;
  varying float vBokeh;
  varying float vArmMix;

  ${GLSL_NOISE_3D}

  void main() {
    // Continuous streaming flow along logarithmic spiral arms
    float flowSpeed = 0.065 * (1.0 + uDrag * 0.55 + uProc * 0.85);
    float t = fract(aSpiralT + uPhase * flowSpeed);

    // Smooth entry/exit fade at spiral origin & outer tail
    float tailFade = smoothstep(0.0, 0.09, t) * (1.0 - smoothstep(0.84, 1.0, t));

    // Coiled 3-arm 3D vortex curve (curling inward/outward like GPT-6 Astra hero spiral)
    float radiusBase = mix(0.28, 6.2, pow(t, 1.15));
    // Uncoil & expand gently when scrolling down or entering a tool workspace
    float expand = 1.0 + (1.0 - uSpiralPresence) * 0.85 + uScroll * 0.45;
    float radius = radiusBase * expand;

    float spinAngle = t * 14.5 + aArm * 2.0943951 - uPhase * 0.32;
    float zRibbon = (t - 0.42) * 3.8 + sin(t * 9.0 + aArm * 1.7 + uPhase * 0.45) * 0.85;

    vec3 pos = vec3(
      cos(spinAngle) * radius,
      sin(spinAngle) * radius * 0.78 + (0.45 - t * 0.55),
      zRibbon
    );

    // Organic curl-like 3D noise dispersion around each filament ribbon
    vec3 noiseCoord = vec3(pos.xy * 0.38, t * 2.4 - uPhase * 0.28);
    float nX = snoise(noiseCoord);
    float nY = snoise(noiseCoord + vec3(13.7, 5.2, 9.1));
    float nZ = snoise(noiseCoord + vec3(-7.4, 19.3, 3.8));

    float ribbonWidth = (0.14 + t * 0.95) * (1.0 + (1.0 - uSpiralPresence) * 0.9);
    pos += vec3(nX, nY, nZ) * aSpread * ribbonWidth;

    // Gentle 3D tilt so the spiral reads volumetrically in depth
    float tiltX = -0.36 + uScroll * 0.18;
    float cx = cos(tiltX);
    float sx = sin(tiltX);
    pos.yz = vec2(pos.y * cx - pos.z * sx, pos.y * sx + pos.z * cx);

    // Interactive gravitational swirl near cursor
    vec2 toCursor = pos.xy - uPointerWorld;
    float cursorDist = length(toCursor);
    float influence = exp(-cursorDist * cursorDist * 0.24) * (0.45 + uRipple * 0.75);
    vec2 dir = cursorDist > 0.001 ? toCursor / cursorDist : vec2(0.0);
    vec2 tangent = vec2(-dir.y, dir.x);
    pos.xy += (dir * 0.42 + tangent * 0.65) * influence;
    pos.z += influence * 0.75;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float depthDist = max(1.5, -mvPos.z);
    float twinkle = 0.72 + 0.28 * sin(uPhase * 2.8 + aPhase * 6.2831);

    // Restrained ambient alpha when scrolling past hero or inside tool workspaces,
    // plus subtle center-masking so hero subtitle text stays effortlessly legible
    float centerCalm = mix(0.52, 1.0, smoothstep(0.6, 3.1, length(pos.xy)));
    float modeScale = mix(0.28, 1.0, uSpiralPresence) * (1.0 - uWorkspaceMix * 0.35) * centerCalm;
    float boost = 1.0 + uDrag * 0.4 + uProc * 0.5 + influence * 0.85;

    float sizePx = aSize * uPixelRatio * (11.5 / depthDist) * (1.0 + aBokeh * 0.95) * (1.0 + influence * 0.35);
    gl_PointSize = clamp(sizePx, 1.15 * uPixelRatio, 13.0 * uPixelRatio);

    vAlpha = clamp(tailFade * twinkle * modeScale * boost * (0.52 + 0.48 * (1.0 - t)), 0.0, 0.98);
    vEnergy = clamp((1.0 - t * 0.72) * 0.65 + influence * 0.55 + uProc * 0.25 + abs(nX) * 0.25, 0.0, 1.0);
    vBokeh = aBokeh;
    vArmMix = fract(aArm * 0.333 + t * 0.35 + aPhase * 0.15);
  }
`;

const ASTRA_SPIRAL_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorPrimary;
  uniform vec3 uColorSecondary;
  uniform float uIsDark;

  varying float vAlpha;
  varying float vEnergy;
  varying float vBokeh;
  varying float vArmMix;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    // Sharp glowing pinpoint core for focal particles; softer bokeh falloff for foreground dust
    float softness = mix(3.4, 1.85, vBokeh);
    float glow = pow(max(0.0, 1.0 - dist * 2.0), softness);
    float hotCore = exp(-dist * dist * mix(36.0, 14.0, vBokeh));

    vec3 streamCol = mix(uColorPrimary, uColorSecondary, vArmMix);

    vec3 col;
    float alpha;
    if (uIsDark > 0.5) {
      // Luminous white-cyan-indigo streams on deep obsidian void
      col = mix(streamCol, vec3(0.97, 0.99, 1.0), clamp(hotCore * 0.75 + vEnergy * 0.35, 0.0, 1.0));
      alpha = (glow * 0.65 + hotCore * 0.55) * vAlpha;
    } else {
      // Refined slate-indigo-cyan particles in light mode without white washout
      col = mix(streamCol * 0.52, vec3(0.14, 0.22, 0.42), 0.42);
      alpha = (glow * 0.48 + hotCore * 0.34) * vAlpha * 0.65;
    }

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
    #include <colorspace_fragment>
  }
`;

// ============================================================================
// LAYER 3: OUTER ASTRONOMICAL STARDUST (FULL-VIEWPORT CALM DEPTH)
// ============================================================================
const ASTRA_DUST_VERTEX_SHADER = /* glsl */ `
  attribute float aScale;
  attribute float aPhase;

  uniform float uPhase;
  uniform float uScroll;
  uniform float uWorkspaceMix;
  uniform float uPixelRatio;
  uniform vec2 uPointerWorld;

  varying float vAlpha;
  varying float vAccent;

  void main() {
    vec3 pos = position;
    pos.y -= uScroll * 1.6;
    pos.x += sin(uPhase * 0.35 + aPhase) * 0.25;

    vec2 toCursor = pos.xy - uPointerWorld;
    float d = length(toCursor);
    float influence = exp(-d * d * 0.2) * 0.45;
    pos.xy += normalize(toCursor + vec2(0.0001)) * influence * 0.35;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float twinkle = 0.55 + 0.45 * sin(uPhase * 1.9 + aPhase * 5.0);
    float calm = mix(1.0, 0.55, uWorkspaceMix);
    gl_PointSize = clamp(aScale * uPixelRatio * (10.0 / max(2.0, -mvPos.z)), 1.0, 5.5 * uPixelRatio);
    vAlpha = twinkle * 0.52 * calm;
    vAccent = fract(aPhase * 0.618);
  }
`;

const ASTRA_DUST_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorPrimary;
  uniform vec3 uColorSecondary;
  uniform float uIsDark;

  varying float vAlpha;
  varying float vAccent;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    float glow = pow(max(0.0, 1.0 - dist * 2.0), 2.4);
    vec3 col = mix(uColorPrimary, uColorSecondary, vAccent);
    col = mix(col, vec3(0.98), glow * 0.5);

    float modeScale = mix(0.26, 1.0, uIsDark);
    gl_FragColor = vec4(col, glow * vAlpha * modeScale);
    #include <colorspace_fragment>
  }
`;

// ============================================================================
// GPT-6 ASTRA PARTICLE SPIRAL SCENE RIG
// ============================================================================
const AstraSpiralRig: React.FC<{ worldRef: React.MutableRefObject<SpatialWorldState> }> = ({
  worldRef,
}) => {
  const bgColorNodeRef = useRef<THREE.Color>(null);
  const voidMeshRef = useRef<THREE.Mesh>(null);
  const spiralRef = useRef<THREE.Points>(null);
  const dustRef = useRef<THREE.Points>(null);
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

  // Reusable scratchpads (zero allocations inside useFrame)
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

  // Deterministic pseudo-random helper for pure SSR/CSR particle seeding
  const hash01 = (n: number) => {
    const s = Math.sin(n) * 43758.5453123;
    return s - Math.floor(s);
  };

  // 4,200 luminous spiral particles forming 3 intertwined helical streams
  const spiralGeo = useMemo(() => {
    const count = 4200;
    const positions = new Float32Array(count * 3);
    const arms = new Float32Array(count);
    const spiralTs = new Float32Array(count);
    const spreads = new Float32Array(count);
    const phases = new Float32Array(count);
    const sizes = new Float32Array(count);
    const bokehs = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const r1 = hash01(i * 12.9898 + 1.13);
      const r2 = hash01(i * 78.233 + 7.91);
      const r3 = hash01(i * 39.425 + 3.47);
      const r4 = hash01(i * 91.173 + 5.63);

      arms[i] = i % 3;
      spiralTs[i] = (i / count + r1 * 0.08) % 1.0;
      // Concentrate particles near the bright spine while keeping soft outer dispersion
      const centeredSpread = (r2 - 0.5) * 2.0;
      spreads[i] = Math.sign(centeredSpread) * Math.pow(Math.abs(centeredSpread), 1.45);
      phases[i] = r3;
      // Mix razor-sharp micro-pinpoints with occasional luminous bokeh motes
      const isBokeh = r4 > 0.9 ? 1.0 : 0.0;
      bokehs[i] = isBokeh * (0.45 + 0.55 * r1);
      sizes[i] = isBokeh > 0.5 ? 2.4 + r1 * 2.6 : 0.85 + r1 * 1.45;

      // Bounding position placeholder (actual 3D spiral position computed on GPU)
      positions[i * 3] = 0;
      positions[i * 3 + 1] = 0;
      positions[i * 3 + 2] = 0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aArm', new THREE.BufferAttribute(arms, 1));
    geo.setAttribute('aSpiralT', new THREE.BufferAttribute(spiralTs, 1));
    geo.setAttribute('aSpread', new THREE.BufferAttribute(spreads, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aBokeh', new THREE.BufferAttribute(bokehs, 1));
    return geo;
  }, []);

  // 260 sparse background stars for deep-space continuity
  const dustGeo = useMemo(() => {
    const count = 260;
    const positions = new Float32Array(count * 3);
    const scales = new Float32Array(count);
    const phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const r1 = hash01(i * 19.31 + 11.7);
      const r2 = hash01(i * 43.17 + 29.3);
      const r3 = hash01(i * 67.89 + 41.1);

      positions[i * 3] = (r1 - 0.5) * 28;
      positions[i * 3 + 1] = (r2 - 0.5) * 18;
      positions[i * 3 + 2] = -5.5 + r3 * 6.0;
      scales[i] = 1.0 + r3 * 2.1;
      phases[i] = r1 * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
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
          uAspect: { value: 1.6 },
          uSpiralPresence: { value: 1.0 },
          uWorkspaceMix: { value: 0 },
          uDrag: { value: 0 },
          uProc: { value: 0 },
          uRipple: { value: 0 },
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

  const spiralMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: ASTRA_SPIRAL_VERTEX_SHADER,
        fragmentShader: ASTRA_SPIRAL_FRAGMENT_SHADER,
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

  const dustMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: ASTRA_DUST_VERTEX_SHADER,
        fragmentShader: ASTRA_DUST_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.NormalBlending,
        uniforms: {
          uPhase: { value: 0 },
          uScroll: { value: 0 },
          uWorkspaceMix: { value: 0 },
          uPixelRatio: { value: 1.0 },
          uPointerWorld: { value: new THREE.Vector2(0, 0) },
          uColorPrimary: { value: new THREE.Color('#7dd3fc') },
          uColorSecondary: { value: new THREE.Color('#a5b4fc') },
          uIsDark: { value: 1.0 },
        },
      }),
    []
  );

  useEffect(() => {
    return () => {
      voidGeo.dispose();
      spiralGeo.dispose();
      dustGeo.dispose();
      voidMat.dispose();
      spiralMat.dispose();
      dustMat.dispose();
    };
  }, [voidGeo, spiralGeo, dustGeo, voidMat, spiralMat, dustMat]);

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

    // Coiled spiral centerpiece eases out into expanded ambient stardust when scrolling or opening tools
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

    // Continuous subtle cinematic camera glide
    const cam = state.camera;
    const camX = s.ndcX * 0.52 * (1 - s.workspaceMix * 0.55) + Math.sin(s.wavePhase * 0.25) * 0.22;
    const camY = s.ndcY * 0.34 * (1 - s.workspaceMix * 0.55) + 0.25;
    const camZ = 9.2 + s.workspaceMix * 1.1;
    cam.position.set(camX, camY, camZ);
    camLookAt.set(s.ndcX * 0.18, 0.1 + s.ndcY * 0.12, 0);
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
      m.uniforms.uAspect.value = aspect;
      m.uniforms.uSpiralPresence.value = s.spiralPresence;
      m.uniforms.uWorkspaceMix.value = s.workspaceMix;
      m.uniforms.uDrag.value = s.drag;
      m.uniforms.uProc.value = s.proc;
      m.uniforms.uRipple.value = s.ripple;
      m.uniforms.uIsDark.value = isDarkVal;
      m.uniforms.uPointerNdc.value.set(s.ndcX, s.ndcY);
      m.uniforms.uBgColor.value.copy(bgColor);
      m.uniforms.uMidColor.value.copy(midColor);
      m.uniforms.uColorPrimary.value.copy(primaryColor);
      m.uniforms.uColorSecondary.value.copy(secondaryColor);
    }

    if (spiralRef.current) {
      const sMat = spiralRef.current.material as THREE.ShaderMaterial;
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

    if (dustRef.current) {
      const dMat = dustRef.current.material as THREE.ShaderMaterial;
      dMat.uniforms.uPhase.value = s.wavePhase;
      dMat.uniforms.uScroll.value = s.scroll;
      dMat.uniforms.uWorkspaceMix.value = s.workspaceMix;
      dMat.uniforms.uPixelRatio.value = dpr;
      dMat.uniforms.uPointerWorld.value.copy(s.pointerWorld);
      dMat.uniforms.uColorPrimary.value.copy(primaryColor);
      dMat.uniforms.uColorSecondary.value.copy(secondaryColor);
      dMat.uniforms.uIsDark.value = isDarkVal;
    }
  });

  return (
    <>
      <color ref={bgColorNodeRef} attach="background" args={['#060609']} />

      {/* Layer 1: Minimalist Deep-Space Backdrop */}
      <mesh
        ref={voidMeshRef}
        geometry={voidGeo}
        material={voidMat}
        frustumCulled={false}
        renderOrder={-10}
      />

      {/* Layer 2: GPT-6 Astra Luminous 3D Particle Spiral Vortex */}
      <points
        ref={spiralRef}
        geometry={spiralGeo}
        material={spiralMat}
        frustumCulled={false}
        renderOrder={-2}
      />

      {/* Layer 3: Outer Astronomical Stardust */}
      <points ref={dustRef} geometry={dustGeo} material={dustMat} renderOrder={-1} />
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
        camera={{ position: [0, 0.25, 9.2], fov: 44, near: 0.1, far: 60 }}
        gl={{
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.04,
        }}
      >
        <AstraSpiralRig worldRef={worldRef} />
      </Canvas>
    </div>
  );
};
