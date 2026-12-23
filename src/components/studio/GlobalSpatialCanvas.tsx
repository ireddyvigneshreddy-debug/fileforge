'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame } from '@react-three/fiber';
import { MODULE_PALETTES, SpatialModule, SpatialWorldState } from './spatial-world-types';

// ============================================================================
// SHARED COMPACT 3D SIMPLEX NOISE + RAZOR-CLEAR "6" SPIRAL PARAMETRIC PATH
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

// Parametric GPT-6 Astra "6" spiral spine: tight luminous inner coil -> sweeping upper arch
const GLSL_ASTRA_SPIRAL_PATH = /* glsl */ `
  vec3 evalAstraSpiral(
    float t,
    float arm,
    float crossOffset,
    float alongOffset,
    float phase,
    float spiralPresence,
    float scroll
  ) {
    // Slow cinematic orbital rotation
    float spin = -phase * 0.024;
    float theta = 0.72 + (1.0 - t) * 11.2 + arm * 3.14159265 + spin + alongOffset * (0.025 + t * 0.04);

    // Tight inner coil spiraling out into a bold sweeping upper "6" arch
    float radius = 0.02 + pow(t, 1.42) * 3.28;

    // Razor-tight cross-arm width so neighboring coils stay separated by pitch-black gaps
    float crossAmp = 0.018 + pow(t, 1.05) * 0.068;
    radius += crossOffset * crossAmp;

    // Smoothly expand outward when scrolling down or entering tool workspaces
    float expand = 1.0 + (1.0 - spiralPresence) * 1.2 + scroll * 0.45;
    radius *= expand;

    float yShift = -0.58;
    float zDepth = (0.38 - t) * 1.15;

    vec3 basePos = vec3(
      cos(theta) * radius,
      sin(theta) * radius * 0.92 + yShift,
      zDepth
    );

    // Minimal organic curl so filaments stay razor-clean without blurring inter-arm gaps
    float turbAmp = (0.012 + t * 0.035) * expand;
    float nx = snoise(vec3(basePos.xy * 0.95, t * 1.7 - phase * 0.035));
    float ny = snoise(vec3(basePos.xy * 0.95 + vec2(5.7, -3.9), t * 1.7 - phase * 0.035));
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
      // Pure obsidian pitch-black (#000000 -> #020307) with ultra-tight sub-1% nucleus trace
      float radialVignette = smoothstep(0.25, 1.3, length(centered));
      col = mix(uVoidCenter, uVoidEdge, radialVignette);

      float coreDist = length(centered - nucleusPos);
      float nucleusGlow = exp(-coreDist * coreDist * 95.0) * uSpiralPresence * (1.0 - uWorkspaceMix * 0.85);
      col += vec3(0.55, 0.78, 1.0) * nucleusGlow * 0.008;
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
// LAYER 2: COMPACT PHOTOGRAPHIC WHITE-HOT GALACTIC CORE
// ============================================================================
const ASTRA_CORE_VERTEX_SHADER = /* glsl */ `
  uniform float uSpiralPresence;

  varying vec2 vUv;

  void main() {
    vUv = uv;
    // Compact billboard anchored at spiral nucleus (0, -0.58, 0.437)
    vec4 mvCenter = modelViewMatrix * vec4(0.0, -0.58, 0.437, 1.0);
    float scale = 1.24 * (1.0 + (1.0 - uSpiralPresence) * 0.35);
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

    // Zero hard edge near quad boundary
    float edgeGuard = 1.0 - smoothstep(0.55, 1.0, r);

    // Compact white-hot spherical core + tight ice-blue transition (no wide spotlight haze)
    float whiteHot = exp(-r * r * 58.0) * 1.15;
    float innerBulge = exp(-r * r * 14.0) * 0.48;
    float midGlow = exp(-r * r * 5.8) * 0.075;

    vec3 iceTint = mix(uIceBlue, uColorPrimary, 0.06);
    vec3 col = iceTint * (innerBulge + midGlow) + vec3(1.0) * whiteHot;

    float breathe = 0.96 + 0.04 * sin(uPhase * 0.85);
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
// LAYER 3: ULTRA-TIGHT LOW-ALPHA ARM CLUSTER BEADS
// ============================================================================
const ASTRA_ARM_CLUSTER_VERTEX_SHADER = /* glsl */ `
  attribute float aArm;
  attribute float aT;
  attribute float aCross;
  attribute float aAlong;
  attribute float aSize;
  attribute float aBrightness;

  uniform float uPhase;
  uniform float uScroll;
  uniform float uSpiralPresence;
  uniform float uWorkspaceMix;
  uniform float uPixelRatio;

  varying float vAlpha;

  ${GLSL_NOISE_3D}
  ${GLSL_ASTRA_SPIRAL_PATH}

  void main() {
    float t = fract(aT + uPhase * 0.0055);
    float armFade = aArm > 0.5 ? (1.0 - smoothstep(0.45, 0.78, t)) : (1.0 - smoothstep(0.88, 1.0, t));
    float ridgeFade = smoothstep(0.02, 0.09, t) * armFade;

    vec3 pos = evalAstraSpiral(t, aArm, aCross * 0.45, aAlong, uPhase, uSpiralPresence, uScroll);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float depthDist = max(2.0, -mvPos.z);
    gl_PointSize = clamp(aSize * uPixelRatio * (14.0 / depthDist), 1.5, 10.0 * uPixelRatio);
    vAlpha = ridgeFade * aBrightness * uSpiralPresence * (1.0 - uWorkspaceMix * 0.9) * 0.011;
  }
`;

const ASTRA_ARM_CLUSTER_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uIceBlue;
  uniform vec3 uColorPrimary;
  uniform float uIsDark;

  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv) * 2.0;
    if (d >= 1.0) discard;

    float falloff = exp(-d * d * 6.5) * (1.0 - smoothstep(0.65, 1.0, d));
    vec3 col = mix(uIceBlue, uColorPrimary, 0.08);
    float darkScale = mix(0.22, 1.0, uIsDark);

    gl_FragColor = vec4(col, falloff * vAlpha * darkScale);
    #include <colorspace_fragment>
  }
`;

// ============================================================================
// LAYER 4: HIGH-CONTRAST ASTRO BEADS, MICRO-DUST, FLARES + VELOCITY WAKE/RIPPLE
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
  uniform float uScroll;
  uniform float uSpiralPresence;
  uniform float uWorkspaceMix;
  uniform float uDrag;
  uniform float uProc;
  uniform float uRipple;
  uniform float uPixelRatio;
  uniform vec2 uPointerWorld;
  uniform vec2 uPointerVel;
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
    float streamSpeed = 0.0055 * (1.0 + uDrag * 0.35 + uProc * 0.65);
    float t = aSpike > 0.5 ? aT : fract(aT + uPhase * streamSpeed);

    vec3 pos;
    float tailFade = 1.0;

    if (aBulge > 0.5) {
      // Compact sparkling star cluster tightly inside the galactic core
      float spin = -uPhase * 0.02;
      float c = cos(spin);
      float s = sin(spin);
      vec3 dir = vec3(
        aBulgeDir.x * c - aBulgeDir.y * s,
        aBulgeDir.x * s + aBulgeDir.y * c,
        aBulgeDir.z * 0.6
      );
      float expand = 1.0 + (1.0 - uSpiralPresence) * 1.1 + uScroll * 0.35;
      pos = vec3(0.0, -0.58, 0.437) + dir * expand;
      tailFade = 1.0;
    } else {
      // Main "6" arm keeps full visibility up to t=0.96; companion arm complements inner coil cleanly
      float armFade = aArm > 0.5
        ? (1.0 - smoothstep(0.55, 0.82, t))
        : (1.0 - smoothstep(0.955, 1.0, t));
      tailFade = smoothstep(0.0, 0.03, t) * armFade;
      pos = evalAstraSpiral(t, aArm, aCross, aAlong, uPhase, uSpiralPresence, uScroll);
      pos.z += sin(aPhase * 6.2831 + t * 4.2) * 0.08;
    }

    // 1) Fluid cursor velocity wake + gentle magnetic hover deflection
    vec2 toCursor = pos.xy - uPointerWorld;
    float cDist = length(toCursor);
    float wakeRadius = exp(-cDist * cDist * 0.38);
    float pointerSpeed = clamp(length(uPointerVel), 0.0, 2.4);

    vec2 velDir = pointerSpeed > 0.005 ? uPointerVel / pointerSpeed : vec2(0.0);
    vec2 velPerp = vec2(-velDir.y, velDir.x);
    float sideSign = dot(toCursor, velPerp);
    vec2 wakeDisp = (uPointerVel * 0.34 + velPerp * sideSign * pointerSpeed * 0.2) * wakeRadius;

    vec2 radialDir = cDist > 0.001 ? toCursor / cDist : vec2(0.0);
    vec2 swirlDir = vec2(-radialDir.y, radialDir.x);
    vec2 hoverDisp = (radialDir * 0.14 + swirlDir * 0.22) * wakeRadius * (0.38 + uRipple * 0.32);

    pos.xy += wakeDisp + hoverDisp;
    pos.z += wakeRadius * (0.24 + pointerSpeed * 0.22);

    // 2) Expanding click/tap ripple shockwave across spiral coils
    float waveR = uRippleAge * 3.8;
    float distToClick = length(pos.xy - uRippleOrigin);
    float ringDist = abs(distToClick - waveR);
    float waveEnv = exp(-uRippleAge * 1.35) * step(0.0, 2.4 - uRippleAge) * uRippleActive;
    float clickWave = exp(-ringDist * ringDist * 4.8) * waveEnv;
    vec2 clickDir = distToClick > 0.001 ? (pos.xy - uRippleOrigin) / distToClick : vec2(0.0);
    pos.xy += clickDir * clickWave * 0.24;
    pos.z += clickWave * 0.36;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float depthDist = max(2.0, -mvPos.z);
    float twinkle = 0.85 + 0.15 * sin(uPhase * 2.4 + aPhase * 6.2831);

    float isNucleus = aBulge > 0.5 ? 1.0 : (1.0 - smoothstep(0.0, 0.08, t));
    float modeScale = mix(0.14, 1.0, uSpiralPresence) * (1.0 - uWorkspaceMix * 0.68);
    float boost =
      1.0 +
      uDrag * 0.28 +
      uProc * 0.35 +
      wakeRadius * (0.22 + pointerSpeed * 0.24) +
      clickWave * 0.65;

    float spikeScale = aSpike > 0.5 ? 5.6 : 1.0;
    float pxSize =
      aSize *
      spikeScale *
      uPixelRatio *
      (16.5 / depthDist) *
      (1.0 + wakeRadius * (0.14 + pointerSpeed * 0.12) + clickWave * 0.42);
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
// LAYER 5: DEEP-SPACE BACKGROUND STARS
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
    pos.y -= uScroll * 1.25;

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
  const armMistRef = useRef<THREE.Points>(null);
  const spiralStarsRef = useRef<THREE.Points>(null);
  const bgStarsRef = useRef<THREE.Points>(null);
  const hasSeededRef = useRef(false);

  const pendingClickRef = useRef<{ ndcX: number; ndcY: number } | null>(null);

  const smooth = useRef({
    ndcX: 0,
    ndcY: 0,
    velX: 0,
    velY: 0,
    wakeVel: new THREE.Vector2(0, 0),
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
  const voidEdgeColor = useMemo(() => new THREE.Color('#020307'), []);
  const iceBlueColor = useMemo(() => new THREE.Color('#d8ecff'), []);
  const warmGoldColor = useMemo(() => new THREE.Color('#ffe0b2'), []);

  const bgColor = useMemo(() => new THREE.Color('#000000'), []);
  const targetBgColor = useMemo(() => new THREE.Color('#000000'), []);
  const midColor = useMemo(() => new THREE.Color('#020307'), []);
  const targetMidColor = useMemo(() => new THREE.Color('#020307'), []);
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

  // Clamped tightly to [-1.5, 1.5] so spiral coils remain separated by pitch-black gaps
  const gaussianPair = (u1Raw: number, u2Raw: number): [number, number] => {
    const u1 = Math.max(1e-6, u1Raw);
    const r = Math.sqrt(-2.0 * Math.log(u1));
    const theta = 2.0 * Math.PI * u2Raw;
    return [
      Math.max(-1.5, Math.min(1.5, r * Math.cos(theta))),
      Math.max(-1.5, Math.min(1.5, r * Math.sin(theta))),
    ];
  };

  // Capture exact click/tap coordinates for expanding shockwave ripple
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPointerDown = (e: PointerEvent) => {
      const ndcX = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ndcY = -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
      pendingClickRef.current = { ndcX, ndcY };
    };
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, []);

  // Ultra-tight, very low-alpha ridge beads (zero muddy blue cloud between coils)
  const armMistGeo = useMemo(() => {
    const count = 480;
    const positions = new Float32Array(count * 3);
    const arms = new Float32Array(count);
    const ts = new Float32Array(count);
    const crossOffsets = new Float32Array(count);
    const alongOffsets = new Float32Array(count);
    const sizes = new Float32Array(count);
    const brightnesses = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const r1 = hash01(i * 15.73 + 2.1);
      const r2 = hash01(i * 41.29 + 6.7);
      const r3 = hash01(i * 73.11 + 9.4);
      const r4 = hash01(i * 27.91 + 4.3);
      const [gCross, gAlong] = gaussianPair(r2, r3);

      arms[i] = i % 3 === 0 ? 1.0 : 0.0;
      ts[i] = Math.pow(r1, 1.35) * 0.9;
      crossOffsets[i] = gCross;
      alongOffsets[i] = gAlong * 0.45;
      sizes[i] = 2.0 + r4 * 2.5;
      brightnesses[i] = 0.45 + 0.55 * Math.pow(1.0 - ts[i] * 0.7, 1.2);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aArm', new THREE.BufferAttribute(arms, 1));
    geo.setAttribute('aT', new THREE.BufferAttribute(ts, 1));
    geo.setAttribute('aCross', new THREE.BufferAttribute(crossOffsets, 1));
    geo.setAttribute('aAlong', new THREE.BufferAttribute(alongOffsets, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aBrightness', new THREE.BufferAttribute(brightnesses, 1));
    return geo;
  }, []);

  // 4,200 high-contrast spiral beads + micro-dust + 280 tight core stars + 5 diffraction flares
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
        // Tight compact core sparkle stars (max radius ~0.26, gentle brightness 0.22-0.52)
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
        // Main "6" arm keeps solid star density all the way across the sweeping top arch (t -> 0.96)
        ts[i] = armIdx < 0.5 ? Math.pow(u, 1.08) * 0.965 : Math.pow(u, 1.25) * 0.8;

        crossOffsets[i] = gCross;
        alongOffsets[i] = gAlong;
        temps[i] = r4;

        // 2 optical tiers: ~68% crisp micro-dust pinpoints, ~32% bright luminous pearl beads (2.2..4.8)
        const isPearlBead = r5 > 0.68;
        sizes[i] = isPearlBead
          ? 2.2 + Math.pow((r5 - 0.68) / 0.32, 1.35) * 2.6
          : 0.78 + Math.pow(r5 / 0.68, 2.0) * 0.75;
        brightnesses[i] = isPearlBead
          ? 0.82 + r6 * 0.18
          : 0.42 + Math.pow(r6, 1.5) * 0.48;
      }

      phases[i] = r1;
      spikes[i] = 0.0;
    }

    // 5 delicate 4-point diffraction-flare hero stars along brightest bends & upper arch
    const heroIndices = [520, 1240, 2050, 2940, 3820];
    const heroTs = [0.26, 0.44, 0.62, 0.78, 0.91];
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
          uMidColor: { value: new THREE.Color('#020307') },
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

  const armMistMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: ASTRA_ARM_CLUSTER_VERTEX_SHADER,
        fragmentShader: ASTRA_ARM_CLUSTER_FRAGMENT_SHADER,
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
          uIceBlue: { value: iceBlueColor },
          uColorPrimary: { value: new THREE.Color('#7dd3fc') },
          uIsDark: { value: 1.0 },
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
          uScroll: { value: 0 },
          uSpiralPresence: { value: 1.0 },
          uWorkspaceMix: { value: 0 },
          uDrag: { value: 0 },
          uProc: { value: 0 },
          uRipple: { value: 0 },
          uPixelRatio: { value: 1.0 },
          uPointerWorld: { value: new THREE.Vector2(0, 0) },
          uPointerVel: { value: new THREE.Vector2(0, 0) },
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
      armMistGeo.dispose();
      spiralStarGeo.dispose();
      bgStarGeo.dispose();
      voidMat.dispose();
      coreMat.dispose();
      armMistMat.dispose();
      spiralStarMat.dispose();
      bgStarMat.dispose();
    };
  }, [
    voidGeo,
    coreGeo,
    armMistGeo,
    spiralStarGeo,
    bgStarGeo,
    voidMat,
    coreMat,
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

      bgColor.set(w.isDark ? '#000000' : initPalette.fogLight);
      midColor.set(w.isDark ? '#020307' : initPalette.midLight);
      primaryColor.set(initPalette.primary);
    }

    const ptrEase = 1 - Math.exp(-7.5 * dt);
    s.ndcX += (w.ndcX - s.ndcX) * ptrEase;
    s.ndcY += (w.ndcY - s.ndcY) * ptrEase;
    s.velX += (w.velX - s.velX) * (1 - Math.exp(-10.0 * dt));
    s.velY += (w.velY - s.velY) * (1 - Math.exp(-10.0 * dt));

    // Silky elastic wake velocity: rises quickly on cursor sweep, springs back smoothly
    const wakeRise = 1 - Math.exp(-14.0 * dt);
    s.wakeVel.x += (w.velX - s.wakeVel.x) * wakeRise;
    s.wakeVel.y += (w.velY - s.wakeVel.y) * wakeRise;
    s.wakeVel.multiplyScalar(Math.exp(-3.8 * dt));

    s.scroll += (w.scrollProgress - s.scroll) * (1 - Math.exp(-4.5 * dt));

    w.velX *= Math.exp(-6.0 * dt);
    w.velY *= Math.exp(-6.0 * dt);
    w.impulse *= Math.exp(-3.0 * dt);
    w.pulse *= Math.exp(-2.6 * dt);

    const speedEnergy = Math.min(1.0, Math.hypot(s.velX, s.velY) * 0.4);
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

    targetBgColor.set(w.isDark ? '#000000' : palette.fogLight);
    targetMidColor.set(w.isDark ? '#020307' : palette.midLight);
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

    // Smooth 3D spiral tilt toward cursor NDC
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

    if (armMistRef.current) {
      const amMat = armMistRef.current.material as THREE.ShaderMaterial;
      amMat.blending = w.isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
      amMat.uniforms.uPhase.value = s.wavePhase;
      amMat.uniforms.uScroll.value = s.scroll;
      amMat.uniforms.uSpiralPresence.value = s.spiralPresence;
      amMat.uniforms.uWorkspaceMix.value = s.workspaceMix;
      amMat.uniforms.uPixelRatio.value = dpr;
      amMat.uniforms.uColorPrimary.value.copy(primaryColor);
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
      sMat.uniforms.uPointerVel.value.copy(s.wakeVel);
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

        {/* Layer 3: Ultra-Tight Low-Alpha Spiral Ridge Beads */}
        <points
          ref={armMistRef}
          geometry={armMistGeo}
          material={armMistMat}
          frustumCulled={false}
          renderOrder={-4}
        />

        {/* Layer 4: High-Contrast Pearl Beads, Micro-Dust & 4-Point Diffraction Flares */}
        <points
          ref={spiralStarsRef}
          geometry={spiralStarGeo}
          material={spiralStarMat}
          frustumCulled={false}
          renderOrder={-2}
        />
      </group>

      {/* Layer 5: Multi-Depth Deep-Space Background Stars */}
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
