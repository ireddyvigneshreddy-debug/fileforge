'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame } from '@react-three/fiber';
import { MODULE_PALETTES, SpatialModule, SpatialWorldState } from './spatial-world-types';

// ============================================================================
// PURE SOFT 3D FLUID / SILK GLSL SHADERS (SIMPLEX NOISE + SUBSURFACE SHEEN)
// ============================================================================
const SILK_VERTEX_SHADER = /* glsl */ `
  uniform float uPhase;
  uniform float uScroll;
  uniform float uWaveAmp;
  uniform float uWorkspaceMix;
  uniform vec2 uPointerWorld;
  uniform vec2 uPointerVel;
  uniform float uRipple;
  uniform float uDrag;
  uniform float uProc;
  uniform float uLayerDepth;

  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying float vElevation;
  varying float vCrest;
  varying float vRippleGlow;
  varying vec2 vWorldXY;

  // Compact 3D Simplex Noise (Ashima Arts / Stefan Gustavson)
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

  // Evaluate soft liquid-silk elevation at any (x, y) point
  float silkHeight(vec2 p, out float outRipple) {
    float scrollGlide = uScroll * 4.8;
    float t = uPhase + uLayerDepth * 2.4;

    // Domain-warped organic silk folds
    vec2 q = vec2(
      p.x * 0.14 + sin(p.y * 0.16 + t * 0.35) * 0.45,
      (p.y - scrollGlide) * 0.15 + cos(p.x * 0.14 - t * 0.28) * 0.42
    );

    float n1 = snoise(vec3(q, t * 0.22));
    float n2 = snoise(vec3(q * 1.95 + vec2(3.1, -1.7), t * 0.34 + 5.0));
    float silkBillow = sin(p.x * 0.24 + n1 * 1.65 + t * 0.45) * cos((p.y - scrollGlide) * 0.22 + n2 * 1.1 - t * 0.32);

    // Calm workspace mode gently flattens height; drag & processing add soft organic swells
    float ampScale = uWaveAmp * mix(1.0, 0.56, uWorkspaceMix) * (1.0 + uDrag * 0.16 + uProc * 0.12);
    float baseWave = (n1 * 1.05 + n2 * 0.38 + silkBillow * 0.62) * ampScale;

    // Organic liquid cursor ripple + directional velocity wake
    vec2 toCursor = p - uPointerWorld;
    float dist = length(toCursor);
    float bend = exp(-dist * dist * 0.085) * (0.36 + uRipple * 0.55);
    float radialRipple = sin(dist * 2.15 - uPhase * 4.6) * exp(-dist * 0.26) * (0.14 + uRipple * 0.42);
    float velWake = dot(toCursor, uPointerVel) * exp(-dist * dist * 0.12) * 0.22;

    // Subtle concentric swell during file drag-over or processing
    float centerDist = length(p);
    float activitySwell = sin(centerDist * 0.85 - uPhase * 3.2) * exp(-centerDist * 0.08) * (uDrag * 0.32 + uProc * 0.18);

    outRipple = clamp(bend * 0.75 + abs(radialRipple) * 1.3 + activitySwell * 0.8, 0.0, 1.0);
    return baseWave + bend * 0.55 + radialRipple + velWake + activitySwell;
  }

  void main() {
    vec3 pos = position;

    float rip = 0.0;
    float hC = silkHeight(pos.xy, rip);

    // Finite-difference normal computation for silky-smooth dynamic lighting
    float eps = 0.09;
    float ripUnused = 0.0;
    float hX = silkHeight(pos.xy + vec2(eps, 0.0), ripUnused);
    float hY = silkHeight(pos.xy + vec2(0.0, eps), ripUnused);

    vec3 tangentX = normalize(vec3(eps, 0.0, hX - hC));
    vec3 tangentY = normalize(vec3(0.0, eps, hY - hC));
    vec3 displacedNormal = normalize(cross(tangentX, tangentY));

    // Gentle lateral silk fold drift for lush volumetric motion
    pos.x += (hX - hC) * 1.25;
    pos.y += (hY - hC) * 1.25;
    pos.z += hC;

    vElevation = hC;
    vCrest = clamp(abs(hX - hC) + abs(hY - hC), 0.0, 1.0);
    vRippleGlow = rip;
    vWorldXY = pos.xy;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalView = normalize(normalMatrix * displacedNormal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const SILK_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uBgColor;
  uniform vec3 uMidColor;
  uniform vec3 uColorPrimary;
  uniform vec3 uColorSecondary;
  uniform float uWorkspaceMix;
  uniform float uDrag;
  uniform float uProc;
  uniform float uLayerOpacity;
  uniform float uIsDark;

  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying float vElevation;
  varying float vCrest;
  varying float vRippleGlow;
  varying vec2 vWorldXY;

  void main() {
    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);

    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.35);

    // Soft dual studio light directions
    vec3 L1 = normalize(vec3(0.55, 0.78, 0.65));
    vec3 L2 = normalize(vec3(-0.72, -0.35, 0.52));

    // Wrap diffuse creates soft subsurface silk scatter rather than harsh shading
    float wrap1 = clamp((dot(N, L1) + 0.55) / 1.55, 0.0, 1.0);
    float wrap2 = clamp((dot(N, L2) + 0.45) / 1.45, 0.0, 1.0);

    // Velvety satin specular sheen (broad, soft, zero plastic pinpoint glare)
    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);
    float sheen1 = pow(max(dot(N, H1), 0.0), 14.0);
    float sheen2 = pow(max(dot(N, H2), 0.0), 10.0);

    // Subsurface elevation & crest blend
    float elevFactor = smoothstep(-1.45, 1.45, vElevation);
    float subsurface = smoothstep(-0.35, 1.25, vElevation) * (0.45 + 0.55 * fresnel);

    vec3 gradientAccent = mix(uColorSecondary, uColorPrimary, clamp(elevFactor * 0.75 + wrap1 * 0.35, 0.0, 1.0));
    vec3 silkBase = mix(uBgColor, uMidColor, clamp(elevFactor * 0.85 + 0.15, 0.0, 1.0));

    // Softly calm contrast inside tool workspaces while preserving fluid depth
    float contrast = mix(1.0, 0.42, uWorkspaceMix);
    float activityBoost = 1.0 + uDrag * 0.28 + uProc * 0.18;

    vec3 color = silkBase;
    color = mix(color, gradientAccent, wrap1 * 0.36 * contrast);
    color += uColorSecondary * wrap2 * 0.18 * contrast;
    color += gradientAccent * subsurface * 0.42 * contrast * activityBoost;
    color += mix(uColorPrimary, vec3(0.97, 0.97, 0.95), 0.45) * (sheen1 * 0.28 + sheen2 * 0.14) * contrast;
    color += uColorPrimary * fresnel * (0.28 + vRippleGlow * 0.26) * contrast * activityBoost;
    color += uColorSecondary * vCrest * 0.35 * contrast;

    // In dark mode, gently dim center behind tool workspace cards for crisp legibility
    float radialCenter = smoothstep(0.0, 9.5, length(vWorldXY));
    float centerCalm = mix(1.0, mix(0.62, 1.0, radialCenter), uWorkspaceMix * uIsDark);
    color = mix(uBgColor, color, centerCalm);

    // Seamless infinite horizon fade so no plane edges ever appear
    float edgeFadeX = 1.0 - smoothstep(10.5, 16.2, abs(vWorldXY.x));
    float edgeFadeY = 1.0 - smoothstep(6.8, 11.2, abs(vWorldXY.y));
    float horizonAlpha = edgeFadeX * edgeFadeY;
    color = mix(uBgColor, color, horizonAlpha);

    gl_FragColor = vec4(color, uLayerOpacity * horizonAlpha);
  }
`;

// ============================================================================
// AMBIENT SPATIAL LUMINESCENCE PARTICLES (GPU-DRIVEN)
// ============================================================================
const PARTICLE_VERTEX_SHADER = /* glsl */ `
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

    float t = uPhase * 0.85 + aPhase;
    pos.x += sin(t * 0.7 + aDrift) * 0.55;
    pos.y += cos(t * 0.55 + aPhase) * 0.42 - mod(uScroll * 3.5, 6.0) * 0.25;
    pos.z += sin(t * 0.9 + pos.x * 0.3) * 0.45;

    // Gentle magnetic repulsion/swirl near cursor
    vec2 toCursor = pos.xy - uPointerWorld;
    float d = length(toCursor);
    float influence = exp(-d * d * 0.18) * (0.45 + uRipple * 0.65);
    pos.xy += normalize(toCursor + vec2(0.0001)) * influence * 0.55;
    pos.z += influence * 0.75;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float pulse = 0.55 + 0.45 * sin(uPhase * 2.2 + aPhase * 3.0);
    float calm = mix(1.0, 0.48, uWorkspaceMix);
    float boost = 1.0 + uDrag * 0.45 + uProc * 0.5 + influence * 0.6;

    gl_PointSize = clamp(aScale * (18.0 / max(1.0, -mvPos.z)) * boost, 1.5, 16.0);
    vAlpha = clamp(pulse * 0.62 * calm * boost, 0.08, 0.92);
    vAccent = fract(aPhase * 0.618 + sin(t * 0.3) * 0.2);
  }
`;

const PARTICLE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorPrimary;
  uniform vec3 uColorSecondary;
  uniform float uIsDark;

  varying float vAlpha;
  varying float vAccent;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    float glow = pow(1.0 - dist * 2.0, 2.2);
    vec3 col = mix(uColorPrimary, uColorSecondary, vAccent);
    col = mix(col, vec3(0.98, 0.98, 0.96), glow * 0.35);

    float lightModeScale = mix(0.45, 1.0, uIsDark);
    gl_FragColor = vec4(col, glow * vAlpha * lightModeScale);
  }
`;

// ============================================================================
// SOFT FLUID SILK SCENE RIG
// ============================================================================
const SilkWaveRig: React.FC<{ worldRef: React.MutableRefObject<SpatialWorldState> }> = ({
  worldRef,
}) => {
  const bgColorNodeRef = useRef<THREE.Color>(null);
  const primarySilkRef = useRef<THREE.Mesh>(null);
  const mistSilkRef = useRef<THREE.Mesh>(null);
  const particlesRef = useRef<THREE.Points>(null);
  const forgeGroupRef = useRef<THREE.Group>(null);
  const forgeInnerRef = useRef<THREE.Mesh>(null);
  const forgeWireRef = useRef<THREE.Mesh>(null);
  const forgeRingRef = useRef<THREE.Mesh>(null);

  const smooth = useRef({
    ndcX: 0,
    ndcY: 0,
    velX: 0,
    velY: 0,
    scroll: 0,
    workspaceMix: 0,
    drag: 0,
    proc: 0,
    ripple: 0,
    wavePhase: 0,
    waveSpeed: 0.42,
    waveAmp: 1.0,
    pointerWorld: new THREE.Vector2(0, 0),
  });

  // Reusable scratchpads (no allocations inside useFrame)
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
  const silkPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 0.32, 0.95).normalize(), 0.2), []);
  const hitPoint = useMemo(() => new THREE.Vector3(), []);
  const camLookAt = useMemo(() => new THREE.Vector3(), []);

  // Two high-subdivision organic silk surfaces (zero hard edges or discrete meshes)
  const primaryGeo = useMemo(() => new THREE.PlaneGeometry(34, 24, 176, 128), []);
  const mistGeo = useMemo(() => new THREE.PlaneGeometry(38, 26, 110, 80), []);

  // Subtle 3D Refractive Forge Core centerpiece (scales down cleanly in tool workspaces)
  const coreInnerGeo = useMemo(() => new THREE.IcosahedronGeometry(1.55, 0), []);
  const coreWireGeo = useMemo(() => new THREE.IcosahedronGeometry(1.72, 1), []);
  const coreRingGeo = useMemo(() => new THREE.TorusGeometry(2.35, 0.012, 8, 96), []);

  const coreInnerMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#7dd3fc',
        transparent: true,
        opacity: 0.075,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    []
  );

  const coreWireMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#a5b4fc',
        wireframe: true,
        transparent: true,
        opacity: 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    []
  );

  const coreRingMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#7dd3fc',
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    []
  );

  const particleGeo = useMemo(() => {
    const count = 135;
    const positions = new Float32Array(count * 3);
    const scales = new Float32Array(count);
    const phases = new Float32Array(count);
    const drifts = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      // Deterministic golden-ratio spread so SSR/CSR stays pure without Math.random instability
      const s1 = Math.sin(i * 12.9898) * 43758.5453;
      const s2 = Math.sin((i + 17) * 78.233) * 43758.5453;
      const s3 = Math.sin((i + 53) * 39.425) * 43758.5453;
      const r1 = s1 - Math.floor(s1);
      const r2 = s2 - Math.floor(s2);
      const r3 = s3 - Math.floor(s3);

      positions[i * 3] = (r1 - 0.5) * 24;
      positions[i * 3 + 1] = (r2 - 0.5) * 14;
      positions[i * 3 + 2] = 0.6 + r3 * 3.8;
      scales[i] = 1.6 + r3 * 2.8;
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

  const particleMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: PARTICLE_VERTEX_SHADER,
        fragmentShader: PARTICLE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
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

  const primaryMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SILK_VERTEX_SHADER,
        fragmentShader: SILK_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uPhase: { value: 0 },
          uScroll: { value: 0 },
          uWaveAmp: { value: 1.0 },
          uWorkspaceMix: { value: 0 },
          uPointerWorld: { value: new THREE.Vector2(0, 0) },
          uPointerVel: { value: new THREE.Vector2(0, 0) },
          uRipple: { value: 0 },
          uDrag: { value: 0 },
          uProc: { value: 0 },
          uLayerDepth: { value: 0 },
          uBgColor: { value: new THREE.Color('#060609') },
          uMidColor: { value: new THREE.Color('#101526') },
          uColorPrimary: { value: new THREE.Color('#7dd3fc') },
          uColorSecondary: { value: new THREE.Color('#a5b4fc') },
          uLayerOpacity: { value: 0.96 },
          uIsDark: { value: 1.0 },
        },
      }),
    []
  );

  const mistMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SILK_VERTEX_SHADER,
        fragmentShader: SILK_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uPhase: { value: 0 },
          uScroll: { value: 0 },
          uWaveAmp: { value: 1.25 },
          uWorkspaceMix: { value: 0 },
          uPointerWorld: { value: new THREE.Vector2(0, 0) },
          uPointerVel: { value: new THREE.Vector2(0, 0) },
          uRipple: { value: 0 },
          uDrag: { value: 0 },
          uProc: { value: 0 },
          uLayerDepth: { value: 1.0 },
          uBgColor: { value: new THREE.Color('#060609') },
          uMidColor: { value: new THREE.Color('#101526') },
          uColorPrimary: { value: new THREE.Color('#7dd3fc') },
          uColorSecondary: { value: new THREE.Color('#a5b4fc') },
          uLayerOpacity: { value: 0.45 },
          uIsDark: { value: 1.0 },
        },
      }),
    []
  );

  useEffect(() => {
    return () => {
      primaryGeo.dispose();
      mistGeo.dispose();
      particleGeo.dispose();
      coreInnerGeo.dispose();
      coreWireGeo.dispose();
      coreRingGeo.dispose();
      primaryMat.dispose();
      mistMat.dispose();
      particleMat.dispose();
      coreInnerMat.dispose();
      coreWireMat.dispose();
      coreRingMat.dispose();
    };
  }, [
    primaryGeo,
    mistGeo,
    particleGeo,
    coreInnerGeo,
    coreWireGeo,
    coreRingGeo,
    primaryMat,
    mistMat,
    particleMat,
    coreInnerMat,
    coreWireMat,
    coreRingMat,
  ]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const w = worldRef.current;
    const s = smooth.current;

    // 1. Smoothly damp cursor, pointer velocity, scroll, and workspace activity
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
    s.workspaceMix += (targetWorkspace - s.workspaceMix) * (1 - Math.exp(-3.2 * dt));

    const targetDrag = w.isDragging ? 1 : 0;
    s.drag += (targetDrag - s.drag) * (1 - Math.exp(-5.5 * dt));

    const targetProc = w.isProcessing ? 1 : 0;
    s.proc += (targetProc - s.proc) * (1 - Math.exp(-3.6 * dt));

    // 2. Seamless atmosphere & wave cadence interpolation across modules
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
    s.waveAmp += (palette.waveAmp - s.waveAmp) * colorEase;

    // Monotonic phase accumulator so slowing/accelerating wave cadence never jumps
    const calmFactor = 1.0 - s.workspaceMix * 0.56;
    const activitySpeed = 1.0 + s.drag * 0.38 + s.proc * 0.65 + w.pulse * 0.45;
    s.wavePhase += dt * s.waveSpeed * calmFactor * activitySpeed;

    // 3. Soft camera glide synced to Lenis scroll & damped pointer
    const cam = state.camera;
    const camX = s.ndcX * 0.55 * (1 - s.workspaceMix * 0.5) + Math.sin(s.scroll * Math.PI * 1.4) * 0.65;
    const camY = s.ndcY * 0.35 * (1 - s.workspaceMix * 0.5) + 1.35 - s.scroll * 0.55;
    const camZ = 9.8 - Math.sin(s.scroll * Math.PI * 0.9) * 0.85 + s.workspaceMix * 1.1;

    cam.position.set(camX, camY, camZ);
    camLookAt.set(s.ndcX * 0.25, -0.35 + s.ndcY * 0.15, -1.2);
    cam.lookAt(camLookAt);

    // Project cursor NDC onto the tilted silk surface plane for true liquid ripples under cursor
    pointerNdcVec.set(s.ndcX, s.ndcY);
    raycaster.setFromCamera(pointerNdcVec, cam);
    if (raycaster.ray.intersectPlane(silkPlane, hitPoint)) {
      s.pointerWorld.x += (hitPoint.x - s.pointerWorld.x) * 0.18;
      s.pointerWorld.y += (hitPoint.y - s.pointerWorld.y) * 0.18;
    }

    // 4. Push uniforms to both silk layers via refs (React Compiler safe)
    const layers = [
      { mesh: primarySilkRef.current, ampScale: 1.0, opacity: 0.96 },
      { mesh: mistSilkRef.current, ampScale: 1.25, opacity: w.isDark ? 0.46 : 0.34 },
    ];

    for (const layer of layers) {
      if (!layer.mesh) continue;
      const mat = layer.mesh.material as THREE.ShaderMaterial;
      mat.uniforms.uPhase.value = s.wavePhase;
      mat.uniforms.uScroll.value = s.scroll;
      mat.uniforms.uWaveAmp.value = s.waveAmp * layer.ampScale;
      mat.uniforms.uWorkspaceMix.value = s.workspaceMix;
      mat.uniforms.uPointerWorld.value.copy(s.pointerWorld);
      mat.uniforms.uPointerVel.value.set(s.velX, s.velY);
      mat.uniforms.uRipple.value = s.ripple;
      mat.uniforms.uDrag.value = s.drag;
      mat.uniforms.uProc.value = s.proc;
      mat.uniforms.uBgColor.value.copy(bgColor);
      mat.uniforms.uMidColor.value.copy(midColor);
      mat.uniforms.uColorPrimary.value.copy(primaryColor);
      mat.uniforms.uColorSecondary.value.copy(secondaryColor);
      mat.uniforms.uLayerOpacity.value = layer.opacity;
      mat.uniforms.uIsDark.value = w.isDark ? 1.0 : 0.0;
    }

    if (particlesRef.current) {
      const pMat = particlesRef.current.material as THREE.ShaderMaterial;
      pMat.uniforms.uPhase.value = s.wavePhase;
      pMat.uniforms.uScroll.value = s.scroll;
      pMat.uniforms.uWorkspaceMix.value = s.workspaceMix;
      pMat.uniforms.uDrag.value = s.drag;
      pMat.uniforms.uProc.value = s.proc;
      pMat.uniforms.uRipple.value = s.ripple;
      pMat.uniforms.uPointerWorld.value.copy(s.pointerWorld);
      pMat.uniforms.uColorPrimary.value.copy(primaryColor);
      pMat.uniforms.uColorSecondary.value.copy(secondaryColor);
      pMat.uniforms.uIsDark.value = w.isDark ? 1.0 : 0.0;
    }

    if (forgeGroupRef.current) {
      const calmScale = 1.0 - s.workspaceMix * 0.45;
      const scrollFade = Math.max(0.25, 1.0 - s.scroll * 0.85);
      const activeScale = calmScale * (1.0 + s.drag * 0.08 + s.proc * 0.06);
      forgeGroupRef.current.scale.setScalar(activeScale);
      forgeGroupRef.current.position.set(
        1.15 + s.ndcX * 0.45 * (1 - s.workspaceMix * 0.5),
        0.55 + s.ndcY * 0.3 * (1 - s.workspaceMix * 0.5) - s.scroll * 0.9,
        1.1 - s.workspaceMix * 1.4
      );
      forgeGroupRef.current.rotation.y = s.wavePhase * 0.45 + s.ndcX * 0.35;
      forgeGroupRef.current.rotation.x = Math.sin(s.wavePhase * 0.35) * 0.25 - s.ndcY * 0.25;

      const darkFactor = w.isDark ? 1.0 : 0.45;
      if (forgeInnerRef.current) {
        const mat = forgeInnerRef.current.material as THREE.MeshBasicMaterial;
        mat.color.copy(primaryColor);
        mat.opacity = 0.075 * scrollFade * (1 - s.workspaceMix * 0.65) * darkFactor;
      }
      if (forgeWireRef.current) {
        const mat = forgeWireRef.current.material as THREE.MeshBasicMaterial;
        mat.color.copy(secondaryColor);
        mat.opacity = (0.18 + s.drag * 0.14) * scrollFade * (1 - s.workspaceMix * 0.6) * darkFactor;
        forgeWireRef.current.rotation.y = -s.wavePhase * 0.32;
        forgeWireRef.current.rotation.z = s.wavePhase * 0.2;
      }
      if (forgeRingRef.current) {
        const mat = forgeRingRef.current.material as THREE.MeshBasicMaterial;
        mat.color.copy(primaryColor);
        mat.opacity = 0.24 * scrollFade * (1 - s.workspaceMix * 0.65) * darkFactor;
        forgeRingRef.current.rotation.z = s.wavePhase * 0.5;
      }
    }
  });

  return (
    <>
      <color ref={bgColorNodeRef} attach="background" args={['#060609']} />

      {/* Deeper Atmospheric Silk Mist Veil */}
      <mesh
        ref={mistSilkRef}
        geometry={mistGeo}
        material={mistMat}
        position={[0, 0.4, -3.4]}
        rotation={[-0.24, 0, 0.04]}
      />

      {/* Primary Soft 3D Liquid Silk Surface */}
      <mesh
        ref={primarySilkRef}
        geometry={primaryGeo}
        material={primaryMat}
        position={[0, -0.35, -0.3]}
        rotation={[-0.34, 0, -0.02]}
      />

      {/* Sculptural 3D Refractive Forge Core */}
      <group ref={forgeGroupRef} position={[1.15, 0.55, 1.1]}>
        <mesh ref={forgeInnerRef} geometry={coreInnerGeo} material={coreInnerMat} />
        <mesh ref={forgeWireRef} geometry={coreWireGeo} material={coreWireMat} />
        <mesh
          ref={forgeRingRef}
          geometry={coreRingGeo}
          material={coreRingMat}
          rotation={[Math.PI * 0.36, Math.PI * 0.18, 0]}
        />
      </group>

      {/* Spatial Luminescence Particle Field */}
      <points ref={particlesRef} geometry={particleGeo} material={particleMat} />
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
        camera={{ position: [0, 1.35, 9.8], fov: 44, near: 0.1, far: 60 }}
        gl={{
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
      >
        <SilkWaveRig worldRef={worldRef} />
      </Canvas>
    </div>
  );
};
