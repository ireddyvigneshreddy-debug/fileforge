'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame } from '@react-three/fiber';
import { MODULE_PALETTES, SpatialModule, SpatialWorldState } from './spatial-world-types';

// ============================================================================
// SHARED COMPACT 3D SIMPLEX NOISE + FBM (ASHIMA ARTS / STEFAN GUSTAVSON)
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

  float fbm3(vec3 p) {
    float value = 0.0;
    float amp = 0.52;
    for (int i = 0; i < 3; i++) {
      value += amp * snoise(p);
      p = p * 2.04 + vec3(1.7, -2.3, 1.1);
      amp *= 0.48;
    }
    return value;
  }
`;

// ============================================================================
// LAYER 1: VOLUMETRIC ASTRA SKY (FULL-VIEWPORT NEBULA + AURORA + CURSOR BLOOM)
// ============================================================================
const ASTRA_SKY_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.999, 1.0);
  }
`;

const ASTRA_SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform float uPhase;
  uniform float uScroll;
  uniform float uAspect;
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

  ${GLSL_NOISE_3D}

  void main() {
    vec2 centered = (vUv - 0.5) * vec2(uAspect, 1.0);
    vec2 ptr = uPointerNdc * 0.5 * vec2(uAspect, 1.0);

    float t = uPhase * 0.34;
    vec2 drift = vec2(centered.x, centered.y - uScroll * 0.55);

    // Domain-warped volumetric nebula & sweeping aurora currents
    vec3 p1 = vec3(drift * 1.15, t * 0.45);
    float warpA = fbm3(p1);
    float warpB = fbm3(vec3(drift * 1.65 + vec2(warpA * 0.72, -warpA * 0.58), t * 0.62 + 4.3));
    float nebula = smoothstep(-0.35, 0.78, warpA * 0.55 + warpB * 0.65);

    // Soft sweeping diagonal aurora curtain
    float bandCoord = drift.y * 1.6 + drift.x * 0.42 + warpA * 0.95;
    float aurora = exp(-abs(bandCoord - 0.12 * sin(t * 0.8)) * 3.1) * smoothstep(-0.2, 0.65, warpB);

    // Gentle cursor-following atmospheric glow
    float ptrDist = length(centered - ptr);
    float cursorBloom = exp(-ptrDist * ptrDist * 2.2) * (0.28 + uRipple * 0.25);

    // Calm workspace mode dims center behind tool panels while preserving depth
    float contrast = mix(1.0, 0.45, uWorkspaceMix);
    float activity = 1.0 + uDrag * 0.25 + uProc * 0.2;

    vec3 skyColor = uBgColor;

    if (uIsDark > 0.5) {
      vec3 deepMist = mix(uBgColor, uMidColor, nebula * 0.9 * contrast);
      vec3 prismRibbon = mix(uColorSecondary, uColorPrimary, clamp(warpB * 0.5 + 0.5, 0.0, 1.0));
      skyColor = deepMist;
      skyColor += prismRibbon * aurora * 0.32 * contrast * activity;
      skyColor += uColorPrimary * nebula * 0.11 * contrast * activity;
      skyColor += mix(uColorPrimary, uColorSecondary, 0.45) * cursorBloom * 0.18 * contrast;

      // Subtle vignette + center calm in tool workspaces
      float radial = length(centered);
      float workspaceCalm = mix(1.0, smoothstep(0.0, 0.9, radial) * 0.45 + 0.55, uWorkspaceMix);
      skyColor = mix(uBgColor, skyColor, workspaceCalm);
      skyColor *= 1.0 - smoothstep(0.7, 1.6, radial) * 0.25;
    } else {
      // Crisp alabaster sky with airy pastel prism aurora in light mode (no muddy midtones)
      vec3 brightBase = mix(uBgColor, vec3(0.90, 0.89, 0.86), 0.35);
      vec3 softTint = mix(uColorSecondary, uColorPrimary, clamp(warpB * 0.5 + 0.5, 0.0, 1.0));
      vec3 pastelMist = mix(brightBase, softTint, 0.28);
      skyColor = mix(brightBase, pastelMist, nebula * 0.45 * contrast);
      skyColor = mix(skyColor, mix(softTint, vec3(1.0), 0.35), aurora * 0.24 * contrast * activity);
      skyColor = mix(skyColor, mix(uColorPrimary, vec3(1.0), 0.45), cursorBloom * 0.12 * contrast);
    }

    gl_FragColor = vec4(skyColor, 1.0);
    #include <colorspace_fragment>
  }
`;

// ============================================================================
// LAYER 2: HERO 3D PLASMA CORE ("ASTRA ORB") + OUTER ATMOSPHERIC HALO
// ============================================================================
const ASTRA_CORE_VERTEX_SHADER = /* glsl */ `
  uniform float uPhase;
  uniform float uCorePresence;
  uniform float uDrag;
  uniform float uProc;
  uniform float uRipple;
  uniform vec2 uPointerNdc;

  varying vec3 vLocalPos;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying float vDisplace;

  ${GLSL_NOISE_3D}

  void main() {
    vec3 pos = position;
    float t = uPhase * 0.95;

    // Gentle breathing + organic plasma surface undulation
    float breath = sin(t * 1.15) * 0.035;
    float swirl = fbm3(pos * 1.15 + vec3(t * 0.32, -t * 0.24, t * 0.28));
    float energy = 1.0 + uDrag * 0.45 + uProc * 0.55 + uRipple * 0.35;
    float disp = (breath + swirl * 0.11 * energy) * uCorePresence;

    // Subtle directional lean toward cursor
    vec3 pointerPull = vec3(uPointerNdc.x * 0.18, uPointerNdc.y * 0.14, 0.0);
    float pullMask = max(0.0, dot(normalize(pos), normalize(pointerPull + vec3(0.0001))));
    pos += normal * (disp + pullMask * 0.06 * uRipple);

    vLocalPos = pos;
    vDisplace = swirl;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const ASTRA_CORE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uPhase;
  uniform float uCorePresence;
  uniform float uDrag;
  uniform float uProc;
  uniform float uRipple;
  uniform float uIsDark;
  uniform vec3 uBgColor;
  uniform vec3 uMidColor;
  uniform vec3 uColorPrimary;
  uniform vec3 uColorSecondary;

  varying vec3 vLocalPos;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying float vDisplace;

  ${GLSL_NOISE_3D}

  void main() {
    if (uCorePresence <= 0.004) discard;

    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.15);

    // Dual-layer domain-warped 3D swirling plasma filaments (pole-free spherical coords)
    float t = uPhase * 0.65;
    vec3 q = vLocalPos * 1.15 + vec3(t * 0.42, -t * 0.28, t * 0.35);
    float f1 = fbm3(q);
    float f2 = fbm3(vLocalPos * 2.1 + vec3(f1 * 1.35) - vec3(t * 0.35, t * 0.48, -t * 0.2));

    float filament = smoothstep(-0.22, 0.72, f1 * 0.55 + f2 * 0.65 + vDisplace * 0.35);
    float crest = smoothstep(0.42, 0.88, f2 * 0.7 + f1 * 0.4);
    float energy = 1.0 + uDrag * 0.35 + uProc * 0.45 + uRipple * 0.28;

    vec3 plasmaHue = mix(uColorSecondary, uColorPrimary, clamp(filament * 0.85 + fresnel * 0.35, 0.0, 1.0));
    vec3 highlight = mix(plasmaHue, vec3(0.97, 0.98, 1.0), 0.62);

    vec3 col;
    float alpha;

    if (uIsDark > 0.5) {
      vec3 innerCore = mix(uBgColor, uMidColor, 0.72);
      col = mix(innerCore, plasmaHue, filament * 0.78);
      col += highlight * crest * 0.42 * energy;
      col += uColorPrimary * fresnel * 0.78 * energy;
      // Soft spherical edge fade so the orb melts organically into the volumetric sky
      float edgeSoft = smoothstep(0.0, 0.4, ndotv);
      alpha = clamp((0.26 + filament * 0.36 + fresnel * 0.48) * edgeSoft * uCorePresence * 0.76, 0.0, 0.85);
    } else {
      // Light mode: subtle translucent iridescent glass aura so dark hero copy stays crisp
      col = mix(vec3(0.95), plasmaHue, 0.45 + filament * 0.35);
      col = mix(col, vec3(1.0), crest * 0.4);
      float edgeSoft = smoothstep(0.0, 0.45, ndotv);
      alpha = clamp((0.1 + filament * 0.14 + fresnel * 0.24) * edgeSoft * uCorePresence * 0.52, 0.0, 0.28);
    }

    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

const ASTRA_HALO_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ASTRA_HALO_FRAGMENT_SHADER = /* glsl */ `
  uniform float uPhase;
  uniform float uCorePresence;
  uniform float uDrag;
  uniform float uProc;
  uniform float uRipple;
  uniform float uIsDark;
  uniform vec3 uColorPrimary;
  uniform vec3 uColorSecondary;

  varying vec2 vUv;

  void main() {
    if (uCorePresence <= 0.004) discard;

    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r >= 1.0) discard;

    float angle = r > 0.0001 ? atan(p.y, p.x) : 0.0;
    float shimmer = 0.88 + 0.12 * sin(angle * 3.0 + uPhase * 0.9) * cos(angle * 2.0 - uPhase * 0.6);

    float corona = exp(-r * r * 4.4) * smoothstep(1.0, 0.15, r) * shimmer;
    float energy = 1.0 + uDrag * 0.3 + uProc * 0.4 + uRipple * 0.25;

    vec3 col = mix(uColorSecondary, uColorPrimary, clamp(1.0 - r * 0.85, 0.0, 1.0));
    float modeAlpha = mix(0.14, 0.44, uIsDark);
    float alpha = clamp(corona * modeAlpha * energy * uCorePresence, 0.0, 0.52);

    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

// ============================================================================
// LAYER 3: DEPTH STARLIGHT & AMBIENT ORBITAL MOTES (GPU-DRIVEN)
// ============================================================================
const ASTRA_STAR_VERTEX_SHADER = /* glsl */ `
  attribute float aScale;
  attribute float aPhase;
  attribute float aDrift;

  uniform float uPhase;
  uniform float uScroll;
  uniform float uWorkspaceMix;
  uniform float uDrag;
  uniform float uProc;
  uniform float uRipple;
  uniform vec2 uPointerWorld;

  varying float vAlpha;
  varying float vAccent;

  void main() {
    vec3 pos = position;

    float t = uPhase * 0.72 + aPhase;
    pos.x += sin(t * 0.62 + aDrift) * 0.42;
    pos.y += cos(t * 0.48 + aPhase) * 0.35 - mod(uScroll * 4.2, 8.0) * 0.22;
    pos.z += sin(t * 0.8 + pos.x * 0.25) * 0.32;

    // Gentle gravitational wake near cursor
    vec2 toCursor = pos.xy - uPointerWorld;
    float d = length(toCursor);
    float influence = exp(-d * d * 0.2) * (0.4 + uRipple * 0.6);
    pos.xy += normalize(toCursor + vec2(0.0001)) * influence * 0.48;
    pos.z += influence * 0.65;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float twinkle = 0.58 + 0.42 * sin(uPhase * 2.1 + aPhase * 3.7);
    float calm = mix(1.0, 0.48, uWorkspaceMix);
    float boost = 1.0 + uDrag * 0.4 + uProc * 0.45 + influence * 0.55;

    gl_PointSize = clamp(aScale * (18.5 / max(1.0, -mvPos.z)) * boost, 1.6, 14.5);
    vAlpha = clamp(twinkle * 0.84 * calm * boost, 0.14, 0.96);
    vAccent = fract(aPhase * 0.618 + sin(t * 0.25) * 0.2);
  }
`;

const ASTRA_STAR_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorPrimary;
  uniform vec3 uColorSecondary;
  uniform float uIsDark;

  varying float vAlpha;
  varying float vAccent;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    float glow = pow(1.0 - dist * 2.0, 2.0);
    vec3 col = mix(uColorPrimary, uColorSecondary, vAccent);
    col = mix(col, vec3(0.98, 0.98, 0.97), glow * 0.55);

    float lightModeScale = mix(0.24, 1.0, uIsDark);
    gl_FragColor = vec4(col, glow * vAlpha * lightModeScale);
    #include <colorspace_fragment>
  }
`;

// ============================================================================
// HYBRID ASTRA LIVE SCENE RIG
// ============================================================================
const AstraLiveRig: React.FC<{ worldRef: React.MutableRefObject<SpatialWorldState> }> = ({
  worldRef,
}) => {
  const bgColorNodeRef = useRef<THREE.Color>(null);
  const skyMeshRef = useRef<THREE.Mesh>(null);
  const coreGroupRef = useRef<THREE.Group>(null);
  const coreMeshRef = useRef<THREE.Mesh>(null);
  const haloMeshRef = useRef<THREE.Mesh>(null);
  const starsRef = useRef<THREE.Points>(null);

  const hasSeededRef = useRef(false);

  const smooth = useRef({
    ndcX: 0,
    ndcY: 0,
    velX: 0,
    velY: 0,
    scroll: 0,
    workspaceMix: 0,
    corePresence: 1,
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
  const starPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), []);
  const hitPoint = useMemo(() => new THREE.Vector3(), []);
  const camLookAt = useMemo(() => new THREE.Vector3(), []);

  // Geometries
  const skyGeo = useMemo(() => new THREE.PlaneGeometry(2, 2), []);
  const coreGeo = useMemo(() => new THREE.SphereGeometry(1.75, 96, 96), []);
  const haloGeo = useMemo(() => new THREE.PlaneGeometry(9.0, 9.0), []);

  const starGeo = useMemo(() => {
    const count = 180;
    const positions = new Float32Array(count * 3);
    const scales = new Float32Array(count);
    const phases = new Float32Array(count);
    const drifts = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      // Deterministic pseudo-random spread so SSR/CSR stays pure
      const s1 = Math.sin(i * 12.9898) * 43758.5453;
      const s2 = Math.sin((i + 17) * 78.233) * 43758.5453;
      const s3 = Math.sin((i + 53) * 39.425) * 43758.5453;
      const r1 = s1 - Math.floor(s1);
      const r2 = s2 - Math.floor(s2);
      const r3 = s3 - Math.floor(s3);

      positions[i * 3] = (r1 - 0.5) * 26;
      positions[i * 3 + 1] = (r2 - 0.5) * 16;
      positions[i * 3 + 2] = -3.8 + r3 * 6.8;
      scales[i] = 1.25 + r3 * 2.6;
      phases[i] = r1 * Math.PI * 2;
      drifts[i] = r2 * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aDrift', new THREE.BufferAttribute(drifts, 1));
    return geo;
  }, []);

  // Shader Materials
  const skyMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: ASTRA_SKY_VERTEX_SHADER,
        fragmentShader: ASTRA_SKY_FRAGMENT_SHADER,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        uniforms: {
          uPhase: { value: 0 },
          uScroll: { value: 0 },
          uAspect: { value: 1.6 },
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

  const coreMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: ASTRA_CORE_VERTEX_SHADER,
        fragmentShader: ASTRA_CORE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        uniforms: {
          uPhase: { value: 0 },
          uCorePresence: { value: 1.0 },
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

  const haloMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: ASTRA_HALO_VERTEX_SHADER,
        fragmentShader: ASTRA_HALO_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        uniforms: {
          uPhase: { value: 0 },
          uCorePresence: { value: 1.0 },
          uDrag: { value: 0 },
          uProc: { value: 0 },
          uRipple: { value: 0 },
          uIsDark: { value: 1.0 },
          uColorPrimary: { value: new THREE.Color('#7dd3fc') },
          uColorSecondary: { value: new THREE.Color('#a5b4fc') },
        },
      }),
    []
  );

  const starMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: ASTRA_STAR_VERTEX_SHADER,
        fragmentShader: ASTRA_STAR_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.NormalBlending,
        uniforms: {
          uPhase: { value: 0 },
          uScroll: { value: 0 },
          uWorkspaceMix: { value: 0 },
          uDrag: { value: 0 },
          uProc: { value: 0 },
          uRipple: { value: 0 },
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
      skyGeo.dispose();
      coreGeo.dispose();
      haloGeo.dispose();
      starGeo.dispose();
      skyMat.dispose();
      coreMat.dispose();
      haloMat.dispose();
      starMat.dispose();
    };
  }, [skyGeo, coreGeo, haloGeo, starGeo, skyMat, coreMat, haloMat, starMat]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const w = worldRef.current;
    const s = smooth.current;

    // Seed initial state on frame 0 so direct /tools/[slug] or light-mode loads never flash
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
      const initScrollT = Math.min(1, Math.max(0, (s.scroll - 0.02) / 0.16));
      const initScrollFade = 1 - initScrollT * initScrollT * (3 - 2 * initScrollT);
      s.corePresence = initScrollFade * (1 - s.workspaceMix);
      s.waveSpeed = initPalette.waveSpeed;

      bgColor.set(w.isDark ? initPalette.fogDark : initPalette.fogLight);
      midColor.set(w.isDark ? initPalette.midDark : initPalette.midLight);
      primaryColor.set(initPalette.primary);
      secondaryColor.set(initPalette.secondary);
    }

    // 1. Damp cursor, scroll, drag, and processing activity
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

    // Smooth scroll + tool-mode fade for the hero 3D plasma core
    const scrollT = Math.min(1, Math.max(0, (s.scroll - 0.02) / 0.16));
    const scrollFade = 1 - scrollT * scrollT * (3 - 2 * scrollT);
    const targetCorePresence = scrollFade * (1 - s.workspaceMix);
    s.corePresence += (targetCorePresence - s.corePresence) * (1 - Math.exp(-6.5 * dt));

    // 2. Module palette interpolation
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
    const calmFactor = 1.0 - s.workspaceMix * 0.52;
    const activitySpeed = 1.0 + s.drag * 0.4 + s.proc * 0.7 + w.pulse * 0.5;
    s.wavePhase += dt * s.waveSpeed * calmFactor * activitySpeed;

    // 3. Subtle camera parallax
    const cam = state.camera;
    const camX = s.ndcX * 0.42 * (1 - s.workspaceMix * 0.55);
    const camY = s.ndcY * 0.28 * (1 - s.workspaceMix * 0.55) + 0.15;
    const camZ = 9.4 + s.workspaceMix * 0.9;
    cam.position.set(camX, camY, camZ);
    camLookAt.set(s.ndcX * 0.15, s.ndcY * 0.1, 0);
    cam.lookAt(camLookAt);

    // Project cursor NDC onto z = 0 plane for starlight wake
    pointerNdcVec.set(s.ndcX, s.ndcY);
    raycaster.setFromCamera(pointerNdcVec, cam);
    if (raycaster.ray.intersectPlane(starPlane, hitPoint)) {
      s.pointerWorld.x += (hitPoint.x - s.pointerWorld.x) * 0.18;
      s.pointerWorld.y += (hitPoint.y - s.pointerWorld.y) * 0.18;
    }

    const isDarkVal = w.isDark ? 1.0 : 0.0;
    const aspect = state.size.width / Math.max(1, state.size.height);

    // 4. Update Volumetric Sky uniforms
    if (skyMeshRef.current) {
      const m = skyMeshRef.current.material as THREE.ShaderMaterial;
      m.uniforms.uPhase.value = s.wavePhase;
      m.uniforms.uScroll.value = s.scroll;
      m.uniforms.uAspect.value = aspect;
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

    // 5. Update Hero Plasma Core + Atmospheric Halo
    if (coreGroupRef.current) {
      const coreVisible = s.corePresence > 0.005;
      coreGroupRef.current.visible = coreVisible;
      if (coreVisible) {
        const coreScale = 0.72 + 0.28 * s.corePresence + s.drag * 0.05 + s.proc * 0.04;
        coreGroupRef.current.position.set(
          s.ndcX * 0.35,
          0.45 + s.scroll * 1.1 + s.ndcY * 0.22,
          -0.6
        );
        coreGroupRef.current.scale.setScalar(coreScale);
      }
    }

    if (coreMeshRef.current && coreGroupRef.current?.visible) {
      coreMeshRef.current.rotation.y = s.wavePhase * 0.22 + s.ndcX * 0.25;
      coreMeshRef.current.rotation.x = Math.sin(s.wavePhase * 0.16) * 0.15 - s.ndcY * 0.18;
      const cMat = coreMeshRef.current.material as THREE.ShaderMaterial;
      cMat.uniforms.uPhase.value = s.wavePhase;
      cMat.uniforms.uCorePresence.value = s.corePresence;
      cMat.uniforms.uDrag.value = s.drag;
      cMat.uniforms.uProc.value = s.proc;
      cMat.uniforms.uRipple.value = s.ripple;
      cMat.uniforms.uIsDark.value = isDarkVal;
      cMat.uniforms.uPointerNdc.value.set(s.ndcX, s.ndcY);
      cMat.uniforms.uBgColor.value.copy(bgColor);
      cMat.uniforms.uMidColor.value.copy(midColor);
      cMat.uniforms.uColorPrimary.value.copy(primaryColor);
      cMat.uniforms.uColorSecondary.value.copy(secondaryColor);
    }

    if (haloMeshRef.current && coreGroupRef.current?.visible) {
      haloMeshRef.current.quaternion.copy(cam.quaternion);
      const hMat = haloMeshRef.current.material as THREE.ShaderMaterial;
      hMat.uniforms.uPhase.value = s.wavePhase;
      hMat.uniforms.uCorePresence.value = s.corePresence;
      hMat.uniforms.uDrag.value = s.drag;
      hMat.uniforms.uProc.value = s.proc;
      hMat.uniforms.uRipple.value = s.ripple;
      hMat.uniforms.uIsDark.value = isDarkVal;
      hMat.uniforms.uColorPrimary.value.copy(primaryColor);
      hMat.uniforms.uColorSecondary.value.copy(secondaryColor);
    }

    // 6. Update Depth Starlight uniforms
    if (starsRef.current) {
      const sMat = starsRef.current.material as THREE.ShaderMaterial;
      sMat.uniforms.uPhase.value = s.wavePhase;
      sMat.uniforms.uScroll.value = s.scroll;
      sMat.uniforms.uWorkspaceMix.value = s.workspaceMix;
      sMat.uniforms.uDrag.value = s.drag;
      sMat.uniforms.uProc.value = s.proc;
      sMat.uniforms.uRipple.value = s.ripple;
      sMat.uniforms.uPointerWorld.value.copy(s.pointerWorld);
      sMat.uniforms.uColorPrimary.value.copy(primaryColor);
      sMat.uniforms.uColorSecondary.value.copy(secondaryColor);
      sMat.uniforms.uIsDark.value = isDarkVal;
    }
  });

  return (
    <>
      <color ref={bgColorNodeRef} attach="background" args={['#060609']} />

      {/* Layer 1: Full-Viewport Volumetric Astra Sky */}
      <mesh
        ref={skyMeshRef}
        geometry={skyGeo}
        material={skyMat}
        frustumCulled={false}
        renderOrder={-10}
      />

      {/* Layer 2: Hero-Centered 3D Swirling Plasma Core + Atmospheric Halo */}
      <group ref={coreGroupRef} position={[0, 0.45, -0.6]}>
        <mesh ref={haloMeshRef} geometry={haloGeo} material={haloMat} renderOrder={-4} />
        <mesh ref={coreMeshRef} geometry={coreGeo} material={coreMat} renderOrder={-2} />
      </group>

      {/* Layer 3: Depth Starlight & Ambient Motes */}
      <points ref={starsRef} geometry={starGeo} material={starMat} renderOrder={-1} />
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
        camera={{ position: [0, 0.15, 9.4], fov: 44, near: 0.1, far: 60 }}
        gl={{
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.04,
        }}
      >
        <AstraLiveRig worldRef={worldRef} />
      </Canvas>
    </div>
  );
};
