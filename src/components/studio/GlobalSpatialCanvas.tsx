'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame } from '@react-three/fiber';
import { MODULE_PALETTES, SpatialModule, SpatialWorldState } from './spatial-world-types';

// ============================================================================
// SHARED COMPACT 3D SIMPLEX NOISE + KEPLERIAN DIFFERENTIAL "6" SPIRAL PATH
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

// Parametric GPT-6 Astra "6" spiral spine with Keplerian differential motion
const GLSL_ASTRA_SPIRAL_PATH = /* glsl */ `
  vec3 evalAstraSpiral(
    float t,
    float arm,
    float crossOffset,
    float alongOffset,
    float phase,
    float spinAngle,
    float spinShear,
    float spiralPresence,
    float scroll
  ) {
    // Keplerian differential angular velocity: inner coils orbit noticeably faster than outer arch
    float localOmega = mix(0.11, 0.018, pow(t, 0.65));
    float differentialTwist = sin(phase * 0.28 + t * 2.2) * localOmega * 0.85 + spinShear * localOmega * 1.4;
    float spin = -phase * 0.022 + spinAngle + differentialTwist;

    // 14.2 rad winding creates cleanly separated coils sweeping into the upper "6" arch
    float theta = 0.68 + (1.0 - t) * 14.2 + arm * 3.14159265 + spin + alongOffset * (0.022 + t * 0.036);

    // Tight bright inner coil expanding smoothly into the outer arch
    float radius = 0.02 + pow(t, 1.44) * 3.32;

    // Razor-tight cross-arm scatter keeps wide pitch-black gaps between coils
    float crossAmp = 0.015 + pow(t, 1.05) * 0.058;
    radius += crossOffset * crossAmp;

    // Expand smoothly on scroll or tool workspace entry
    float expand = 1.0 + (1.0 - spiralPresence) * 1.2 + scroll * 0.45;
    radius *= expand;

    float yShift = -0.58;
    float zDepth = (0.38 - t) * 1.15;

    vec3 basePos = vec3(
      cos(theta) * radius,
      sin(theta) * radius * 0.92 + yShift,
      zDepth
    );

    // Minimal organic curl preserves razor-clean coil separation
    float turbAmp = (0.01 + t * 0.03) * expand;
    float nx = snoise(vec3(basePos.xy * 0.95, t * 1.6 - phase * 0.035));
    float ny = snoise(vec3(basePos.xy * 0.95 + vec2(5.7, -3.9), t * 1.6 - phase * 0.035));
    basePos.xy += vec2(nx, ny) * turbAmp;

    return basePos;
  }
`;

// ============================================================================
// LAYER 1: PITCH-BLACK ASTRONOMICAL OBSIDIAN VOID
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
  uniform vec2 uNucleusNdc;
  uniform vec3 uVoidCenter;
  uniform vec3 uVoidEdge;
  uniform vec3 uBgColor;
  uniform vec3 uMidColor;
  uniform vec3 uColorPrimary;

  varying vec2 vUv;

  ${GLSL_NOISE_3D}

  void main() {
    vec2 centered = (vUv - 0.5) * vec2(uAspect, 1.0);
    vec2 nucleusPos = uNucleusNdc * 0.5 * vec2(uAspect, 1.0);
    vec2 ptr = uPointerNdc * 0.5 * vec2(uAspect, 1.0);

    float contrast = mix(1.0, 0.42, uWorkspaceMix);

    vec3 col = uBgColor;
    if (uIsDark > 0.5) {
      // Pure obsidian pitch-black (#000000 -> #010205) with zero wide fog wash
      float radialVignette = smoothstep(0.28, 1.32, length(centered));
      col = mix(uVoidCenter, uVoidEdge, radialVignette);

      float coreDist = length(centered - nucleusPos);
      float nucleusGlow = exp(-coreDist * coreDist * 110.0) * uSpiralPresence * (1.0 - uWorkspaceMix * 0.85);
      col += vec3(0.55, 0.78, 1.0) * nucleusGlow * 0.005;
    } else {
      float edgeMask = smoothstep(0.32, 1.15, length(centered));
      float wisp = snoise(vec3(centered * 1.8, uPhase * 0.06)) * 0.5 + 0.5;
      float wisp2 = snoise(vec3(centered * 3.2 + vec2(4.1, -2.7), uPhase * 0.09)) * 0.5 + 0.5;
      float cosmicDust = edgeMask * wisp * wisp2;
      float ptrDist = length(centered - ptr);
      float cursorBloom = exp(-ptrDist * ptrDist * 5.0);

      vec3 alabaster = mix(uBgColor, vec3(0.953, 0.949, 0.933), 0.42);
      col = mix(alabaster, uMidColor, cosmicDust * 0.22 * contrast);
      col = mix(col, mix(uColorPrimary, vec3(1.0), 0.5), cursorBloom * 0.04 * contrast);
    }

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

// ============================================================================
// LAYER 2: COMPACT WHITE-HOT GALACTIC CORE
// ============================================================================
const ASTRA_CORE_VERTEX_SHADER = /* glsl */ `
  uniform float uSpiralPresence;

  varying vec2 vUv;

  void main() {
    vUv = uv;
    // Compact crisp core anchored at spiral nucleus (0, -0.58, 0.437)
    vec4 mvCenter = modelViewMatrix * vec4(0.0, -0.58, 0.437, 1.0);
    float scale = 1.12 * (1.0 + (1.0 - uSpiralPresence) * 0.35);
    mvCenter.xy += position.xy * scale;
    gl_Position = projectionMatrix * mvCenter;
  }
`;

const ASTRA_CORE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uPhase;
  uniform float uSpiralPresence;
  uniform float uWorkspaceMix;
  uniform float uIsDark;
  uniform vec3 uIceBlue;
  uniform vec3 uColorPrimary;

  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r >= 1.0) discard;

    float edgeGuard = 1.0 - smoothstep(0.55, 1.0, r);

    // Compact white-hot center + tight ice-blue transition
    float whiteHot = exp(-r * r * 62.0) * 1.18;
    float innerBulge = exp(-r * r * 15.0) * 0.45;
    float midGlow = exp(-r * r * 6.2) * 0.065;

    vec3 iceTint = mix(uIceBlue, uColorPrimary, 0.05);
    vec3 col = iceTint * (innerBulge + midGlow) + vec3(1.0) * whiteHot;

    float breathe = 0.96 + 0.04 * sin(uPhase * 0.9);
    float visibility = uSpiralPresence * (1.0 - uWorkspaceMix * 0.88) * edgeGuard * breathe;

    if (uIsDark > 0.5) {
      gl_FragColor = vec4(col * visibility, clamp(visibility, 0.0, 1.0));
    } else {
      float lightAlpha = (whiteHot * 0.2 + innerBulge * 0.1) * visibility;
      vec3 lightCol = mix(vec3(0.16, 0.24, 0.42), uColorPrimary * 0.5, 0.2);
      gl_FragColor = vec4(lightCol, clamp(lightAlpha, 0.0, 0.24));
    }
    #include <colorspace_fragment>
  }
`;

// ============================================================================
// LAYER 3: DIFFERENTIAL SPIRAL STARFIELD + VELOCITY WAKE + SWIRL + RIPPLE
// ============================================================================
const ASTRA_STAR_SPIRAL_VERTEX_SHADER = /* glsl */ `
  attribute float aArm;
  attribute float aT;
  attribute float aCross;
  attribute float aAlong;
  attribute float aBulge;
  attribute vec3 aBulgeDir;
  attribute float aTemp;
  attribute float aSize;
  attribute float aBrightness;
  attribute float aSpike;
  attribute float aPhase;

  uniform float uPhase;
  uniform float uSpinAngle;
  uniform float uSpinShear;
  uniform float uScroll;
  uniform float uSpiralPresence;
  uniform float uWorkspaceMix;
  uniform float uDrag;
  uniform float uProc;
  uniform float uRipple;
  uniform float uPixelRatio;
  uniform vec2 uPointerWorld;
  uniform vec2 uPointerVel;
  uniform float uPointerSpeed;
  uniform vec2 uRippleOrigin;
  uniform float uRippleAge;
  uniform float uRippleActive;

  varying float vAlpha;
  varying float vTemp;
  varying float vSpike;
  varying float vCoreBoost;
  varying float vPearlWeight;

  ${GLSL_NOISE_3D}
  ${GLSL_ASTRA_SPIRAL_PATH}

  void main() {
    float streamSpeed = 0.0085 * (1.0 + uDrag * 0.35 + uProc * 0.65);
    // Nonlinear Keplerian flow along spiral: inner stars visibly orbit faster around core than outer arch
    float u = fract(aT + (uPhase + uSpinAngle * 1.8) * streamSpeed);
    float t = aSpike > 0.5 ? aT : pow(u, 0.64);

    vec3 pos;
    float tailFade = 1.0;

    if (aBulge > 0.5) {
      // Compact sparkling star cluster orbiting briskly inside the galactic core
      float coreSpin = -uPhase * 0.085 + uSpinAngle * 1.6;
      float c = cos(coreSpin);
      float s = sin(coreSpin);
      vec3 dir = vec3(
        aBulgeDir.x * c - aBulgeDir.y * s,
        aBulgeDir.x * s + aBulgeDir.y * c,
        aBulgeDir.z * 0.6
      );
      float expand = 1.0 + (1.0 - uSpiralPresence) * 1.1 + uScroll * 0.35;
      pos = vec3(0.0, -0.58, 0.437) + dir * expand;
      tailFade = 1.0;
    } else {
      // Main "6" arm keeps full luminosity up to t=0.96; companion arm complements inner coil cleanly
      float armFade = aArm > 0.5
        ? (1.0 - smoothstep(0.52, 0.8, t))
        : (1.0 - smoothstep(0.955, 1.0, t));
      tailFade = smoothstep(0.0, 0.03, t) * armFade;
      pos = evalAstraSpiral(
        t,
        aArm,
        aCross,
        aAlong,
        uPhase,
        uSpinAngle,
        uSpinShear,
        uSpiralPresence,
        uScroll
      );
      pos.z += sin(aPhase * 6.2831 + t * 4.2) * 0.08;
    }

    // 1) Velocity-driven directional wake + generous tangential gravity swirl around cursor
    vec2 toCursor = pos.xy - uPointerWorld;
    float cDist = length(toCursor);
    float wakeRadius = exp(-cDist * cDist * 0.25);

    vec2 velDir = uPointerSpeed > 0.005 ? uPointerVel / uPointerSpeed : vec2(0.0);
    vec2 velPerp = vec2(-velDir.y, velDir.x);
    float sideSign = dot(toCursor, velPerp);
    vec2 wakeDisp = (uPointerVel * 0.24 + velPerp * sideSign * uPointerSpeed * 0.14) * wakeRadius;

    vec2 radialDir = cDist > 0.001 ? toCursor / cDist : vec2(0.0);
    vec2 swirlDir = vec2(-radialDir.y, radialDir.x);
    vec2 gravitySwirl = swirlDir * wakeRadius * (0.32 + uPointerSpeed * 0.24 + uRipple * 0.22);
    vec2 radialPush = radialDir * wakeRadius * (0.1 + uPointerSpeed * 0.08);

    pos.xy += wakeDisp + gravitySwirl + radialPush;
    pos.z += wakeRadius * (0.22 + uPointerSpeed * 0.2);

    // 2) Expanding click/tap ripple shockwave across spiral coils
    float waveR = uRippleAge * 3.8;
    float distToClick = length(pos.xy - uRippleOrigin);
    float ringDist = abs(distToClick - waveR);
    float waveEnv = exp(-uRippleAge * 1.35) * step(0.0, 2.4 - uRippleAge) * uRippleActive;
    float clickWave = exp(-ringDist * ringDist * 4.8) * waveEnv;
    vec2 clickDir = distToClick > 0.001 ? (pos.xy - uRippleOrigin) / distToClick : vec2(0.0);
    pos.xy += clickDir * clickWave * 0.26;
    pos.z += clickWave * 0.36;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float depthDist = max(2.0, -mvPos.z);
    float twinkle = 0.85 + 0.15 * sin(uPhase * 2.5 + aPhase * 6.2831);

    float isNucleus = aBulge > 0.5 ? 1.0 : (1.0 - smoothstep(0.0, 0.08, t));
    float modeScale = mix(0.14, 1.0, uSpiralPresence) * (1.0 - uWorkspaceMix * 0.68);
    float speedBloom = wakeRadius * (0.18 + uPointerSpeed * 0.22);
    float boost = 1.0 + uDrag * 0.28 + uProc * 0.35 + speedBloom + clickWave * 0.68;

    float spikeScale = aSpike > 0.5 ? 5.6 : 1.0;
    float pxSize =
      aSize *
      spikeScale *
      uPixelRatio *
      (16.5 / depthDist) *
      (1.0 + wakeRadius * (0.12 + uPointerSpeed * 0.14) + clickWave * 0.44);
    float maxPx = aSpike > 0.5 ? 46.0 * uPixelRatio : 17.5 * uPixelRatio;
    gl_PointSize = clamp(pxSize, 1.05 * uPixelRatio, maxPx);

    vAlpha = clamp(tailFade * twinkle * aBrightness * modeScale * boost, 0.0, 1.0);
    vTemp = aTemp;
    vSpike = aSpike;
    vCoreBoost = clamp(isNucleus * 0.5 + wakeRadius * 0.35 + clickWave * 0.5, 0.0, 1.0);
    vPearlWeight = smoothstep(1.65, 3.0, aSize);
  }
`;

const ASTRA_STAR_SPIRAL_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uIceBlue;
  uniform vec3 uWarmGold;
  uniform vec3 uColorPrimary;
  uniform float uIsDark;

  varying float vAlpha;
  varying float vTemp;
  varying float vSpike;
  varying float vCoreBoost;
  varying float vPearlWeight;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    // Predominantly pure white & #d8ecff cool ice-blue with sparse subtle #ffe0b2 warm gold
    vec3 coolStar = mix(uIceBlue, uColorPrimary, 0.05);
    vec3 whiteStar = vec3(1.0);

    vec3 starTint = vTemp < 0.88
      ? mix(coolStar, whiteStar, smoothstep(0.18, 0.68, vTemp))
      : mix(whiteStar, uWarmGold, smoothstep(0.88, 1.0, vTemp));

    float intensity = 0.0;
    vec3 col = starTint;

    if (vSpike > 0.5) {
      // Delicate 4-point diffraction-flare hero star: razor-thin needles & tight crisp core
      float dScaled = dist * 2.0;
      float core = exp(-dScaled * dScaled * 62.0);
      float bloom = exp(-dScaled * dScaled * 10.5) * 0.34;

      float needleFade = 1.0 - smoothstep(0.30, 0.5, max(abs(uv.x), abs(uv.y)));
      float rayX = exp(-abs(uv.y) * 98.0) * exp(-abs(uv.x) * 3.6);
      float rayY = exp(-abs(uv.x) * 98.0) * exp(-abs(uv.y) * 3.6);
      float spikes = max(rayX, rayY) * 0.92 * needleFade;

      intensity = core + bloom + spikes;
      col = mix(starTint, whiteStar, clamp(core + spikes * 0.82, 0.0, 1.0));
    } else {
      // Micro-dust pinpoints vs bright luminous pearl beads with tight circular bloom
      float dScaled = dist * 2.0;
      float pinpoint = exp(-dScaled * dScaled * mix(26.0, 14.5, vPearlWeight));
      float pearlBloom = exp(-dScaled * dScaled * 4.4) * (0.04 + 0.44 * vPearlWeight)
                       + exp(-dScaled * 5.2) * (0.05 + 0.14 * vPearlWeight);
      intensity = pinpoint + pearlBloom;
      col = mix(starTint, whiteStar, clamp(pinpoint * 0.72 + vPearlWeight * 0.25 + vCoreBoost * 0.25, 0.0, 1.0));
    }

    float alpha;
    if (uIsDark > 0.5) {
      alpha = clamp(intensity * vAlpha, 0.0, 1.0);
    } else {
      col = mix(col * 0.42, vec3(0.12, 0.18, 0.36), 0.35);
      alpha = clamp(intensity * vAlpha * 0.55, 0.0, 0.85);
    }

    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

// ============================================================================
// LAYER 4: MULTI-DEPTH BACKGROUND STARS WITH SLOWER PARALLAX
// ============================================================================
const ASTRA_BG_STAR_VERTEX_SHADER = /* glsl */ `
  attribute float aScale;
  attribute float aPhase;
  attribute float aTemp;

  uniform float uPhase;
  uniform float uScroll;
  uniform float uWorkspaceMix;
  uniform float uPixelRatio;
  uniform vec2 uPointerNdc;

  varying float vAlpha;
  varying float vTemp;

  void main() {
    vec3 pos = position;
    pos.y -= uScroll * 1.25;

    // Slower far-layer depth parallax relative to foreground spiral tilt
    float parallaxFactor = (0.14 + (-pos.z) * 0.025) * (1.0 - uWorkspaceMix * 0.65);
    pos.xy -= uPointerNdc * parallaxFactor;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float twinkle = 0.70 + 0.30 * sin(uPhase * 1.6 + aPhase * 6.2831);
    float calm = mix(1.0, 0.45, uWorkspaceMix);
    gl_PointSize = clamp(aScale * uPixelRatio * (10.5 / max(2.0, -mvPos.z)), 1.0, 4.0 * uPixelRatio);
    vAlpha = twinkle * 0.62 * calm;
    vTemp = aTemp;
  }
`;

const ASTRA_BG_STAR_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uIceBlue;
  uniform vec3 uWarmGold;
  uniform float uIsDark;

  varying float vAlpha;
  varying float vTemp;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv) * 2.0;
    if (d > 1.0) discard;

    float pinpoint = exp(-d * d * 18.0);
    vec3 col = vTemp < 0.86
      ? mix(uIceBlue, vec3(1.0), vTemp / 0.86)
      : mix(vec3(1.0), uWarmGold, (vTemp - 0.86) / 0.14);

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
  const spiralGroupRef = useRef<THREE.Group>(null);
  const voidMeshRef = useRef<THREE.Mesh>(null);
  const coreMeshRef = useRef<THREE.Mesh>(null);
  const spiralStarsRef = useRef<THREE.Points>(null);
  const bgStarsRef = useRef<THREE.Points>(null);
  const hasSeededRef = useRef(false);

  const pointerRef = useRef({ ndcX: 0, ndcY: 0, hasMoved: false });
  const pendingClickRef = useRef<{ ndcX: number; ndcY: number } | null>(null);

  const smooth = useRef({
    ndcX: 0,
    ndcY: 0,
    prevRawNdcX: 0,
    prevRawNdcY: 0,
    wakeVel: new THREE.Vector2(0, 0),
    pointerSpeed: 0,
    spinMomentum: 0,
    spinAngle: 0,
    spinShear: 0,
    scroll: 0,
    workspaceMix: 0,
    spiralPresence: 1,
    drag: 0,
    proc: 0,
    ripple: 0,
    rippleOrigin: new THREE.Vector2(0, -0.58),
    rippleAge: 10,
    rippleActive: 0,
    tiltX: 0,
    tiltY: 0,
    wavePhase: 0,
    waveSpeed: 0.42,
    pointerWorld: new THREE.Vector2(0, 0),
  });

  // Pre-allocated color & math scratchpads
  const voidCenterColor = useMemo(() => new THREE.Color('#000000'), []);
  const voidEdgeColor = useMemo(() => new THREE.Color('#010205'), []);
  const iceBlueColor = useMemo(() => new THREE.Color('#d8ecff'), []);
  const warmGoldColor = useMemo(() => new THREE.Color('#ffe0b2'), []);

  const bgColor = useMemo(() => new THREE.Color('#000000'), []);
  const targetBgColor = useMemo(() => new THREE.Color('#000000'), []);
  const midColor = useMemo(() => new THREE.Color('#010205'), []);
  const targetMidColor = useMemo(() => new THREE.Color('#010205'), []);
  const primaryColor = useMemo(() => new THREE.Color('#7dd3fc'), []);
  const targetPrimaryColor = useMemo(() => new THREE.Color('#7dd3fc'), []);

  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const pointerNdcVec = useMemo(() => new THREE.Vector2(), []);
  const clickNdcVec = useMemo(() => new THREE.Vector2(), []);
  const interactionPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), []);
  const hitPoint = useMemo(() => new THREE.Vector3(), []);
  const localHitPoint = useMemo(() => new THREE.Vector3(), []);
  const camLookAt = useMemo(() => new THREE.Vector3(), []);
  const nucleusWorld = useMemo(() => new THREE.Vector3(0, -0.58, 0.437), []);
  const nucleusNdc = useMemo(() => new THREE.Vector3(), []);

  const voidGeo = useMemo(() => new THREE.PlaneGeometry(2, 2), []);
  const coreGeo = useMemo(() => new THREE.PlaneGeometry(1, 1), []);

  const hash01 = (n: number) => {
    const s = Math.sin(n) * 43758.5453123;
    return s - Math.floor(s);
  };

  // Clamped tightly to [-1.5, 1.5] so spiral coils remain separated by crisp pitch-black gaps
  const gaussianPair = (u1Raw: number, u2Raw: number): [number, number] => {
    const u1 = Math.max(1e-6, u1Raw);
    const r = Math.sqrt(-2.0 * Math.log(u1));
    const theta = 2.0 * Math.PI * u2Raw;
    return [
      Math.max(-1.5, Math.min(1.5, r * Math.cos(theta))),
      Math.max(-1.5, Math.min(1.5, r * Math.sin(theta))),
    ];
  };

  // Direct pointermove & pointerdown listeners inside GlobalSpatialCanvas for true per-frame velocity & ripples
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPointerMove = (e: PointerEvent) => {
      pointerRef.current.ndcX = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      pointerRef.current.ndcY = -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
      pointerRef.current.hasMoved = true;
    };
    const onPointerDown = (e: PointerEvent) => {
      const ndcX = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ndcY = -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
      pointerRef.current.ndcX = ndcX;
      pointerRef.current.ndcY = ndcY;
      pointerRef.current.hasMoved = true;
      pendingClickRef.current = { ndcX, ndcY };
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  // 4,200 high-contrast spiral stars (~66% micro-dust, ~34% pearl beads) + 280 core stars + 5 flares
  const spiralStarGeo = useMemo(() => {
    const count = 4200;
    const bulgeCount = 280;
    const positions = new Float32Array(count * 3);
    const arms = new Float32Array(count);
    const ts = new Float32Array(count);
    const crossOffsets = new Float32Array(count);
    const alongOffsets = new Float32Array(count);
    const bulges = new Float32Array(count);
    const bulgeDirs = new Float32Array(count * 3);
    const temps = new Float32Array(count);
    const sizes = new Float32Array(count);
    const brightnesses = new Float32Array(count);
    const spikes = new Float32Array(count);
    const phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const r1 = hash01(i * 12.9898 + 1.13);
      const r2 = hash01(i * 78.233 + 7.91);
      const r3 = hash01(i * 39.425 + 3.47);
      const r4 = hash01(i * 91.173 + 5.63);
      const r5 = hash01(i * 53.719 + 8.21);
      const r6 = hash01(i * 67.317 + 2.59);

      const [gCross, gAlong] = gaussianPair(r2, r3);
      const isBulge = i < bulgeCount;

      bulges[i] = isBulge ? 1.0 : 0.0;

      if (isBulge) {
        const phi = r1 * Math.PI * 2.0;
        const cosTheta = r2 * 2.0 - 1.0;
        const sinTheta = Math.sqrt(Math.max(0.0, 1.0 - cosTheta * cosTheta));
        const rad = 0.012 + Math.pow(r3, 2.0) * 0.245;

        bulgeDirs[i * 3] = sinTheta * Math.cos(phi) * rad;
        bulgeDirs[i * 3 + 1] = sinTheta * Math.sin(phi) * rad;
        bulgeDirs[i * 3 + 2] = cosTheta * rad;

        arms[i] = 0.0;
        ts[i] = 0.0;
        crossOffsets[i] = 0.0;
        alongOffsets[i] = 0.0;

        temps[i] = 0.35 + r4 * 0.45;
        sizes[i] = 0.72 + Math.pow(r5, 2.4) * 0.85;
        brightnesses[i] = 0.22 + 0.3 * (1.0 - rad / 0.26);
      } else {
        const armIdx = (i - bulgeCount) % 10 < 7 ? 0.0 : 1.0;
        const u = (i - bulgeCount) / (count - bulgeCount);

        arms[i] = armIdx;
        // Compensate u -> t = pow(u, 0.64) inverse so static density stays smooth up to t=0.965
        const tBase = armIdx < 0.5 ? Math.pow(u, 1.08) * 0.965 : Math.pow(u, 1.25) * 0.8;
        ts[i] = Math.pow(Math.min(0.999, tBase), 1.0 / 0.64);

        crossOffsets[i] = gCross;
        alongOffsets[i] = gAlong;
        temps[i] = r4;

        // 2 optical tiers: ~66% crisp micro-dust pinpoints, ~34% bright luminous pearl beads
        const isPearlBead = r5 > 0.66;
        sizes[i] = isPearlBead
          ? 2.15 + Math.pow((r5 - 0.66) / 0.34, 1.35) * 2.6
          : 0.75 + Math.pow(r5 / 0.66, 2.0) * 0.73;
        brightnesses[i] = isPearlBead
          ? 0.82 + r6 * 0.18
          : 0.42 + Math.pow(r6, 1.5) * 0.48;
      }

      phases[i] = r1;
      spikes[i] = 0.0;
    }

    // 5 razor-thin 4-point diffraction-flare hero stars along brightest bends & upper arch
    const heroIndices = [520, 1240, 2050, 2940, 3820];
    const heroTs = [0.24, 0.42, 0.58, 0.76, 0.91];
    const heroArms = [1.0, 0.0, 1.0, 0.0, 0.0];
    const heroCross = [0.06, -0.08, 0.04, -0.06, 0.04];
    heroIndices.forEach((idx, k) => {
      bulges[idx] = 0.0;
      arms[idx] = heroArms[k];
      ts[idx] = heroTs[k];
      crossOffsets[idx] = heroCross[k];
      alongOffsets[idx] = 0.0;
      temps[idx] = k === 2 ? 0.92 : 0.62;
      sizes[idx] = k === 1 || k === 3 ? 3.25 : 2.85;
      brightnesses[idx] = 1.0;
      spikes[idx] = 1.0;
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aArm', new THREE.BufferAttribute(arms, 1));
    geo.setAttribute('aT', new THREE.BufferAttribute(ts, 1));
    geo.setAttribute('aCross', new THREE.BufferAttribute(crossOffsets, 1));
    geo.setAttribute('aAlong', new THREE.BufferAttribute(alongOffsets, 1));
    geo.setAttribute('aBulge', new THREE.BufferAttribute(bulges, 1));
    geo.setAttribute('aBulgeDir', new THREE.BufferAttribute(bulgeDirs, 3));
    geo.setAttribute('aTemp', new THREE.BufferAttribute(temps, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aBrightness', new THREE.BufferAttribute(brightnesses, 1));
    geo.setAttribute('aSpike', new THREE.BufferAttribute(spikes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    return geo;
  }, []);

  // 340 sparse multi-depth deep-space background stars
  const bgStarGeo = useMemo(() => {
    const count = 340;
    const positions = new Float32Array(count * 3);
    const scales = new Float32Array(count);
    const phases = new Float32Array(count);
    const temps = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const r1 = hash01(i * 19.31 + 11.7);
      const r2 = hash01(i * 43.17 + 29.3);
      const r3 = hash01(i * 67.89 + 41.1);
      const r4 = hash01(i * 29.53 + 17.9);

      positions[i * 3] = (r1 - 0.5) * 32;
      positions[i * 3 + 1] = (r2 - 0.5) * 20;
      positions[i * 3 + 2] = -7.5 + r3 * 7.5;
      scales[i] = 0.85 + Math.pow(r3, 2.2) * 2.1;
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
          uNucleusNdc: { value: new THREE.Vector2(0, -0.18) },
          uVoidCenter: { value: voidCenterColor },
          uVoidEdge: { value: voidEdgeColor },
          uBgColor: { value: new THREE.Color('#000000') },
          uMidColor: { value: new THREE.Color('#010205') },
          uColorPrimary: { value: new THREE.Color('#7dd3fc') },
        },
      }),
    [voidCenterColor, voidEdgeColor]
  );

  const coreMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: ASTRA_CORE_VERTEX_SHADER,
        fragmentShader: ASTRA_CORE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uPhase: { value: 0 },
          uSpiralPresence: { value: 1.0 },
          uWorkspaceMix: { value: 0 },
          uIsDark: { value: 1.0 },
          uIceBlue: { value: iceBlueColor },
          uColorPrimary: { value: new THREE.Color('#7dd3fc') },
        },
      }),
    [iceBlueColor]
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
          uSpinAngle: { value: 0 },
          uSpinShear: { value: 0 },
          uScroll: { value: 0 },
          uSpiralPresence: { value: 1.0 },
          uWorkspaceMix: { value: 0 },
          uDrag: { value: 0 },
          uProc: { value: 0 },
          uRipple: { value: 0 },
          uPixelRatio: { value: 1.0 },
          uPointerWorld: { value: new THREE.Vector2(0, 0) },
          uPointerVel: { value: new THREE.Vector2(0, 0) },
          uPointerSpeed: { value: 0 },
          uRippleOrigin: { value: new THREE.Vector2(0, -0.58) },
          uRippleAge: { value: 10 },
          uRippleActive: { value: 0 },
          uIceBlue: { value: iceBlueColor },
          uWarmGold: { value: warmGoldColor },
          uColorPrimary: { value: new THREE.Color('#7dd3fc') },
          uIsDark: { value: 1.0 },
        },
      }),
    [iceBlueColor, warmGoldColor]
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
          uPointerNdc: { value: new THREE.Vector2(0, 0) },
          uIceBlue: { value: iceBlueColor },
          uWarmGold: { value: warmGoldColor },
          uIsDark: { value: 1.0 },
        },
      }),
    [iceBlueColor, warmGoldColor]
  );

  useEffect(() => {
    return () => {
      voidGeo.dispose();
      coreGeo.dispose();
      spiralStarGeo.dispose();
      bgStarGeo.dispose();
      voidMat.dispose();
      coreMat.dispose();
      spiralStarMat.dispose();
      bgStarMat.dispose();
    };
  }, [
    voidGeo,
    coreGeo,
    spiralStarGeo,
    bgStarGeo,
    voidMat,
    coreMat,
    spiralStarMat,
    bgStarMat,
  ]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const w = worldRef.current;
    const s = smooth.current;

    const rawNdcX = pointerRef.current.hasMoved ? pointerRef.current.ndcX : w.ndcX;
    const rawNdcY = pointerRef.current.hasMoved ? pointerRef.current.ndcY : w.ndcY;

    if (!hasSeededRef.current) {
      hasSeededRef.current = true;
      const initModule: SpatialModule =
        w.mode === 'tool'
          ? w.activeModule === 'hero'
            ? 'pdf'
            : w.activeModule
          : w.hoveredModule || w.activeModule;
      const initPalette = MODULE_PALETTES[initModule];

      s.ndcX = rawNdcX;
      s.ndcY = rawNdcY;
      s.prevRawNdcX = rawNdcX;
      s.prevRawNdcY = rawNdcY;
      s.scroll = w.scrollProgress;
      s.workspaceMix = w.mode === 'tool' ? 1 : 0;
      const initScrollT = Math.min(1, Math.max(0, (s.scroll - 0.02) / 0.22));
      const initScrollFade = 1 - initScrollT * initScrollT * (3 - 2 * initScrollT);
      s.spiralPresence = initScrollFade * (1 - s.workspaceMix);
      s.waveSpeed = initPalette.waveSpeed;

      bgColor.set(w.isDark ? '#000000' : initPalette.fogLight);
      midColor.set(w.isDark ? '#010205' : initPalette.midLight);
      primaryColor.set(initPalette.primary);
    }

    // Real per-frame pointer NDC velocity (independent of pre-decayed w.velX/w.velY)
    const safeDt = Math.max(0.004, dt);
    const instVelX = THREE.MathUtils.clamp((rawNdcX - s.prevRawNdcX) / safeDt, -5.0, 5.0);
    const instVelY = THREE.MathUtils.clamp((rawNdcY - s.prevRawNdcY) / safeDt, -5.0, 5.0);
    s.prevRawNdcX = rawNdcX;
    s.prevRawNdcY = rawNdcY;

    const ptrEase = 1 - Math.exp(-7.5 * dt);
    s.ndcX += (rawNdcX - s.ndcX) * ptrEase;
    s.ndcY += (rawNdcY - s.ndcY) * ptrEase;

    // Velocity-driven wake & bloom vector: responsive attack, smooth spring recovery
    const wakeIntake = 1 - Math.exp(-12.0 * dt);
    s.wakeVel.x += (instVelX * 0.48 - s.wakeVel.x) * wakeIntake;
    s.wakeVel.y += (instVelY * 0.48 - s.wakeVel.y) * wakeIntake;
    s.wakeVel.multiplyScalar(Math.exp(-4.0 * dt));
    const targetSpeed = Math.min(2.6, Math.hypot(s.wakeVel.x, s.wakeVel.y));
    s.pointerSpeed += (targetSpeed - s.pointerSpeed) * (1 - Math.exp(-10.0 * dt));

    // Angular momentum impulse from sweeping cursor around galactic center
    const relX = rawNdcX - nucleusNdc.x;
    const relY = rawNdcY - nucleusNdc.y;
    const crossTorque = relX * instVelY - relY * instVelX;
    const horizSweep = -instVelX * 0.35;
    const torque = THREE.MathUtils.clamp(
      (crossTorque * 0.65 + horizSweep * 0.25) * (1 - s.workspaceMix * 0.8),
      -3.0,
      3.0
    );
    s.spinMomentum = THREE.MathUtils.clamp(
      s.spinMomentum + torque * (1 - Math.exp(-5.5 * dt)) * 0.45,
      -2.2,
      2.2
    );
    s.spinMomentum *= Math.exp(-1.4 * dt);
    s.spinAngle += s.spinMomentum * dt;
    s.spinShear += (s.spinMomentum - s.spinShear) * (1 - Math.exp(-4.5 * dt));
    s.spinShear *= Math.exp(-1.4 * dt);

    s.scroll += (w.scrollProgress - s.scroll) * (1 - Math.exp(-4.5 * dt));
    w.impulse *= Math.exp(-3.0 * dt);
    w.pulse *= Math.exp(-2.6 * dt);

    const targetRipple = Math.min(1.4, s.pointerSpeed * 0.45 + w.impulse * 0.85 + w.pulse * 0.65);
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

    targetBgColor.set(w.isDark ? '#000000' : palette.fogLight);
    targetMidColor.set(w.isDark ? '#010205' : palette.midLight);
    targetPrimaryColor.set(palette.primary);

    bgColor.lerp(targetBgColor, colorEase);
    midColor.lerp(targetMidColor, colorEase);
    primaryColor.lerp(targetPrimaryColor, colorEase);

    if (bgColorNodeRef.current) {
      bgColorNodeRef.current.copy(bgColor);
    }

    s.waveSpeed += (palette.waveSpeed - s.waveSpeed) * colorEase;
    const calmFactor = 1.0 - s.workspaceMix * 0.55;
    const activitySpeed = 1.0 + s.drag * 0.35 + s.proc * 0.6 + w.pulse * 0.4;
    s.wavePhase += dt * s.waveSpeed * calmFactor * activitySpeed;

    // 3-layer depth parallax: subtle 3D spiral tilt toward cursor NDC
    const tiltEase = 1 - Math.exp(-5.5 * dt);
    const targetTiltY = s.ndcX * 0.16 * (1 - s.workspaceMix * 0.65);
    const targetTiltX = -s.ndcY * 0.12 * (1 - s.workspaceMix * 0.65);
    s.tiltX += (targetTiltX - s.tiltX) * tiltEase;
    s.tiltY += (targetTiltY - s.tiltY) * tiltEase;

    if (spiralGroupRef.current) {
      spiralGroupRef.current.rotation.set(s.tiltX, s.tiltY, 0);
      spiralGroupRef.current.updateMatrixWorld();
    }

    const cam = state.camera;
    const camX = s.ndcX * 0.36 * (1 - s.workspaceMix * 0.55);
    const camY = s.ndcY * 0.24 * (1 - s.workspaceMix * 0.55) + 0.15;
    const camZ = 9.2 + s.workspaceMix * 1.1;
    cam.position.set(camX, camY, camZ);
    camLookAt.set(s.ndcX * 0.1, 0.08 + s.ndcY * 0.07, 0);
    cam.lookAt(camLookAt);
    cam.updateMatrixWorld();

    nucleusNdc.copy(nucleusWorld);
    if (spiralGroupRef.current) {
      nucleusNdc.applyMatrix4(spiralGroupRef.current.matrixWorld);
    }
    nucleusNdc.project(cam);

    pointerNdcVec.set(s.ndcX, s.ndcY);
    raycaster.setFromCamera(pointerNdcVec, cam);
    if (raycaster.ray.intersectPlane(interactionPlane, hitPoint)) {
      localHitPoint.copy(hitPoint);
      if (spiralGroupRef.current) {
        spiralGroupRef.current.worldToLocal(localHitPoint);
      }
      s.pointerWorld.x += (localHitPoint.x - s.pointerWorld.x) * 0.28;
      s.pointerWorld.y += (localHitPoint.y - s.pointerWorld.y) * 0.28;
    }

    // Trigger expanding ripple wave on click/tap
    if (pendingClickRef.current) {
      clickNdcVec.set(pendingClickRef.current.ndcX, pendingClickRef.current.ndcY);
      pendingClickRef.current = null;
      raycaster.setFromCamera(clickNdcVec, cam);
      if (raycaster.ray.intersectPlane(interactionPlane, hitPoint)) {
        localHitPoint.copy(hitPoint);
        if (spiralGroupRef.current) {
          spiralGroupRef.current.worldToLocal(localHitPoint);
        }
        s.rippleOrigin.set(localHitPoint.x, localHitPoint.y);
        s.rippleAge = 0;
        s.rippleActive = 1;
      }
    }
    if (s.rippleActive > 0) {
      s.rippleAge += dt;
      if (s.rippleAge > 2.5) {
        s.rippleActive = 0;
      }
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
      m.uniforms.uNucleusNdc.value.set(nucleusNdc.x, nucleusNdc.y);
      m.uniforms.uBgColor.value.copy(bgColor);
      m.uniforms.uMidColor.value.copy(midColor);
      m.uniforms.uColorPrimary.value.copy(primaryColor);
    }

    if (coreMeshRef.current) {
      const cMat = coreMeshRef.current.material as THREE.ShaderMaterial;
      cMat.blending = w.isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
      cMat.uniforms.uPhase.value = s.wavePhase;
      cMat.uniforms.uSpiralPresence.value = s.spiralPresence;
      cMat.uniforms.uWorkspaceMix.value = s.workspaceMix;
      cMat.uniforms.uIsDark.value = isDarkVal;
      cMat.uniforms.uColorPrimary.value.copy(primaryColor);
    }

    if (spiralStarsRef.current) {
      const sMat = spiralStarsRef.current.material as THREE.ShaderMaterial;
      sMat.blending = w.isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
      sMat.uniforms.uPhase.value = s.wavePhase;
      sMat.uniforms.uSpinAngle.value = s.spinAngle;
      sMat.uniforms.uSpinShear.value = s.spinShear;
      sMat.uniforms.uScroll.value = s.scroll;
      sMat.uniforms.uSpiralPresence.value = s.spiralPresence;
      sMat.uniforms.uWorkspaceMix.value = s.workspaceMix;
      sMat.uniforms.uDrag.value = s.drag;
      sMat.uniforms.uProc.value = s.proc;
      sMat.uniforms.uRipple.value = s.ripple;
      sMat.uniforms.uPixelRatio.value = dpr;
      sMat.uniforms.uPointerWorld.value.copy(s.pointerWorld);
      sMat.uniforms.uPointerVel.value.copy(s.wakeVel);
      sMat.uniforms.uPointerSpeed.value = s.pointerSpeed;
      sMat.uniforms.uRippleOrigin.value.copy(s.rippleOrigin);
      sMat.uniforms.uRippleAge.value = s.rippleAge;
      sMat.uniforms.uRippleActive.value = s.rippleActive;
      sMat.uniforms.uColorPrimary.value.copy(primaryColor);
      sMat.uniforms.uIsDark.value = isDarkVal;
    }

    if (bgStarsRef.current) {
      const bMat = bgStarsRef.current.material as THREE.ShaderMaterial;
      bMat.uniforms.uPhase.value = s.wavePhase;
      bMat.uniforms.uScroll.value = s.scroll;
      bMat.uniforms.uWorkspaceMix.value = s.workspaceMix;
      bMat.uniforms.uPixelRatio.value = dpr;
      bMat.uniforms.uPointerNdc.value.set(s.ndcX, s.ndcY);
      bMat.uniforms.uIsDark.value = isDarkVal;
    }
  });

  return (
    <>
      <color ref={bgColorNodeRef} attach="background" args={['#000000']} />

      {/* Layer 1: Pitch-Black Astronomical Obsidian Void */}
      <mesh
        ref={voidMeshRef}
        geometry={voidGeo}
        material={voidMat}
        frustumCulled={false}
        renderOrder={-10}
      />

      {/* Tilted 3D Parallax Spiral Galaxy Group */}
      <group ref={spiralGroupRef}>
        {/* Layer 2: Compact White-Hot Galactic Core */}
        <mesh
          ref={coreMeshRef}
          geometry={coreGeo}
          material={coreMat}
          frustumCulled={false}
          renderOrder={-5}
        />

        {/* Layer 3: Differential Spiral Starfield + Pearl Beads + 4-Point Diffraction Flares */}
        <points
          ref={spiralStarsRef}
          geometry={spiralStarGeo}
          material={spiralStarMat}
          frustumCulled={false}
          renderOrder={-2}
        />
      </group>

      {/* Layer 4: Multi-Depth Background Stars with Slower Parallax */}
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
