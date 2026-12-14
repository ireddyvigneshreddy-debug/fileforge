'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

const STAR_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aOpacity;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec3 uMouse3D;
  uniform float uMouseActive;
  uniform float uMouseSpeed;
  uniform float uScrollProgress;
  uniform float uScrollVel;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vMouseGlow;

  void main() {
    vec3 pos = position;

    // 1. Subtle scroll-driven spiral expansion (calm, no wavy jitter)
    pos.xy *= (1.0 + uScrollProgress * 0.16);

    // 2. Transform to world space for gentle 3D cursor interaction
    vec4 worldPos = modelMatrix * vec4(pos, 1.0);

    vec2 toStar = worldPos.xy - uMouse3D.xy;
    float mouseDist = length(toStar);
    float influenceRadius = 7.5 + uMouseSpeed * 1.5;
    float influence = smoothstep(influenceRadius, 0.0, mouseDist) * uMouseActive;

    // Gentle, restrained gravitational parting + soft wake
    vec2 dir = mouseDist > 0.001 ? normalize(toStar) : vec2(0.0);
    vec2 tangent = vec2(-dir.y, dir.x);
    float pushStrength = (0.55 + uMouseSpeed * 0.75) * influence * influence;
    worldPos.xy += dir * pushStrength + tangent * (pushStrength * 0.25);
    worldPos.z += influence * (0.85 + uMouseSpeed * 0.55);

    // Very subtle scroll momentum depth shift
    worldPos.z += uScrollVel * 0.45;

    vColor = color;
    vMouseGlow = influence;

    // Calm, barely-perceptible astronomical scintillation
    float twinkle = 0.89 + 0.11 * sin(uTime * aSpeed + aPhase);
    vAlpha = clamp(aOpacity * twinkle + influence * 0.26, 0.0, 1.0);

    vec4 mvPosition = viewMatrix * worldPos;
    float dist = max(10.0, -mvPosition.z);
    float sizeBoost = 1.0 + influence * 0.28 + abs(uScrollVel) * 0.04;
    gl_PointSize = aSize * sizeBoost * uPixelRatio * (52.0 / dist);
    gl_PointSize = clamp(gl_PointSize, 0.9, 16.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

// Razor-sharp airy-disk pinpoint stars
const STAR_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vMouseGlow;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float core = exp(-d * d * 46.0);
    float halo = exp(-d * 7.8) * (0.34 + vMouseGlow * 0.25);
    float intensity = clamp(core + halo, 0.0, 1.0);

    vec3 finalColor = mix(vColor, vec3(1.0), clamp(core * 0.65 + vMouseGlow * 0.3, 0.0, 1.0));
    gl_FragColor = vec4(finalColor, intensity * vAlpha);
  }
`;

const SPIKE_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aOpacity;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec3 uMouse3D;
  uniform float uMouseActive;
  uniform float uMouseSpeed;
  uniform float uScrollProgress;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vMouseGlow;

  void main() {
    vec3 pos = position;
    pos.xy *= (1.0 + uScrollProgress * 0.16);

    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vec2 toStar = worldPos.xy - uMouse3D.xy;
    float mouseDist = length(toStar);
    float influence = smoothstep(8.5, 0.0, mouseDist) * uMouseActive;

    vec2 dir = mouseDist > 0.001 ? normalize(toStar) : vec2(0.0);
    worldPos.xy += dir * (0.45 + uMouseSpeed * 0.5) * influence * influence;
    worldPos.z += influence * 0.75;

    vColor = color;
    vMouseGlow = influence;

    float breathe = 0.9 + 0.1 * sin(uTime * 0.65 + aPhase);
    vAlpha = clamp(aOpacity * breathe + influence * 0.22, 0.0, 1.0);

    vec4 mvPosition = viewMatrix * worldPos;
    float dist = max(12.0, -mvPosition.z);
    gl_PointSize = aSize * (1.0 + influence * 0.25) * uPixelRatio * (54.0 / dist);
    gl_PointSize = clamp(gl_PointSize, 8.0, 56.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

// Realistic 4-point Hubble/Webb diffraction spikes (signature Astra hero stars)
const SPIKE_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vMouseGlow;

  void main() {
    vec2 p = (gl_PointCoord - vec2(0.5)) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float core = exp(-r * r * 38.0);
    float softGlow = exp(-r * 5.4) * (0.24 + vMouseGlow * 0.18);

    float hSpike = exp(-abs(p.y) * 30.0) * exp(-abs(p.x) * 3.2) * 0.9;
    float vSpike = exp(-abs(p.x) * 30.0) * exp(-abs(p.y) * 3.2) * 0.9;

    float d1 = abs(p.x + p.y) * 0.7071;
    float d2 = abs(p.x - p.y) * 0.7071;
    float diag = (exp(-d1 * 36.0) + exp(-d2 * 36.0)) * exp(-r * 6.8) * (0.14 + vMouseGlow * 0.12);

    float radialMask = smoothstep(1.0, 0.2, r);
    float intensity = clamp((core + softGlow + hSpike + vSpike + diag) * radialMask, 0.0, 1.0);

    vec3 finalColor = mix(vColor, vec3(1.0), clamp(core + (hSpike + vSpike) * 0.45 + vMouseGlow * 0.2, 0.0, 1.0));
    gl_FragColor = vec4(finalColor, intensity * vAlpha);
  }
`;

// Deep background starfield with gentle scroll-depth travel
const BG_STAR_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aOpacity;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uScrollProgress;
  uniform float uScrollVel;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 pos = position;

    // Gentle Z-travel as you scroll down the page
    float travelZ = uScrollProgress * 18.0;
    pos.z = mod(pos.z + travelZ + 140.0, 140.0) - 122.0;

    vColor = color;
    float twinkle = 0.88 + 0.12 * sin(uTime * aSpeed + aPhase);
    float zFade = smoothstep(-122.0, -98.0, pos.z) * smoothstep(16.0, -4.0, pos.z);
    vAlpha = aOpacity * twinkle * zFade;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(10.0, -mvPosition.z);
    gl_PointSize = aSize * (1.0 + abs(uScrollVel) * 0.06) * uPixelRatio * (52.0 / dist);
    gl_PointSize = clamp(gl_PointSize, 0.85, 13.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const BG_STAR_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float core = exp(-d * d * 46.0);
    float halo = exp(-d * 8.0) * 0.32;
    float intensity = clamp(core + halo, 0.0, 1.0);

    vec3 finalColor = mix(vColor, vec3(1.0), core * 0.6);
    gl_FragColor = vec4(finalColor, intensity * vAlpha);
  }
`;

function createCoreGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const c = size / 2;
    const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    grad.addColorStop(0.14, 'rgba(232, 242, 255, 0.32)');
    grad.addColorStop(0.34, 'rgba(148, 197, 232, 0.09)');
    grad.addColorStop(0.65, 'rgba(30, 58, 95, 0.02)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export const RealisticGalaxyBackground: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cursorAuraRef = useRef<HTMLDivElement | null>(null);
  const [mounted, setMounted] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const container = containerRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const isMobile = window.innerWidth < 768;
    const dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setClearColor(0x020408, 1);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(
      46,
      window.innerWidth / window.innerHeight,
      0.5,
      280
    );
    camera.position.set(0, 0, 56);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    const starPalette = [
      new THREE.Color('#ffffff'),
      new THREE.Color('#f1f5f9'),
      new THREE.Color('#dbeafe'),
      new THREE.Color('#bae6fd'),
      new THREE.Color('#cbd5e1'),
      new THREE.Color('#fef9c3'),
    ];

    // -------------------------------------------------------------------------
    // 1. WELL-SPACED 3D SPIRAL STARDUST RIBBONS (Generous dark space between stars)
    // -------------------------------------------------------------------------
    const spiralGroup = new THREE.Group();
    spiralGroup.position.set(0, 1.0, -12);
    spiralGroup.rotation.set(0.24, -0.08, 0.12);
    rootGroup.add(spiralGroup);

    const spiralCount = isMobile ? 850 : 1850;
    const spPos = new Float32Array(spiralCount * 3);
    const spCol = new Float32Array(spiralCount * 3);
    const spSize = new Float32Array(spiralCount);
    const spPhase = new Float32Array(spiralCount);
    const spSpeed = new Float32Array(spiralCount);
    const spOpacity = new Float32Array(spiralCount);

    const arms = 3;
    const maxRadius = isMobile ? 32 : 42;

    for (let i = 0; i < spiralCount; i++) {
      const i3 = i * 3;
      const isCoreCluster = i < spiralCount * 0.08;

      if (isCoreCluster) {
        const r = Math.pow(Math.random(), 1.65) * 5.5;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        spPos[i3] = r * Math.sin(phi) * Math.cos(theta);
        spPos[i3 + 1] = r * Math.sin(phi) * Math.sin(theta);
        spPos[i3 + 2] = r * Math.cos(phi) * 0.85;

        const c = starPalette[i % 2];
        spCol[i3] = c.r;
        spCol[i3 + 1] = c.g;
        spCol[i3 + 2] = c.b;

        spSize[i] = 1.2 + Math.random() * 1.9;
        spOpacity[i] = 0.36 + Math.random() * 0.38;
      } else {
        const armIdx = i % arms;
        // More even radial spread so stars aren't packed tightly near the center
        const t = Math.pow(Math.random(), 0.92);
        const radius = 3.2 + t * maxRadius;
        const spiralAngle = (armIdx * Math.PI * 2) / arms + t * 4.8;

        // Generous spacing across arm width and 3D depth
        const ribbonSpread = 0.16 + t * 0.46;
        const radialScatter = (Math.random() - 0.5) * (1.4 + t * 5.2);
        const angleScatter = (Math.random() - 0.5) * ribbonSpread;
        const angle = spiralAngle + angleScatter;
        const rFinal = Math.max(2.0, radius + radialScatter);
        const zDepth = (Math.random() - 0.5) * (2.5 + t * 9.0);

        spPos[i3] = Math.cos(angle) * rFinal;
        spPos[i3 + 1] = Math.sin(angle) * rFinal;
        spPos[i3 + 2] = zDepth;

        const colorIdx =
          Math.random() < 0.05
            ? 5
            : t < 0.35
            ? i % 2
            : 2 + (i % 3);
        const c = starPalette[colorIdx];
        spCol[i3] = c.r;
        spCol[i3 + 1] = c.g;
        spCol[i3 + 2] = c.b;

        const isBrightPinpoint = Math.random() < 0.08;
        spSize[i] = isBrightPinpoint
          ? 2.2 + Math.random() * 1.9
          : 0.9 + Math.random() * 1.3;

        const edgeFade = 1.0 - Math.pow(t, 2.4) * 0.6;
        spOpacity[i] = (isBrightPinpoint ? 0.66 : 0.24 + Math.random() * 0.32) * edgeFade;
      }

      spPhase[i] = Math.random() * Math.PI * 2;
      spSpeed[i] = 0.25 + Math.random() * 0.55;
    }

    const spiralGeo = new THREE.BufferGeometry();
    spiralGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
    spiralGeo.setAttribute('color', new THREE.BufferAttribute(spCol, 3));
    spiralGeo.setAttribute('aSize', new THREE.BufferAttribute(spSize, 1));
    spiralGeo.setAttribute('aPhase', new THREE.BufferAttribute(spPhase, 1));
    spiralGeo.setAttribute('aSpeed', new THREE.BufferAttribute(spSpeed, 1));
    spiralGeo.setAttribute('aOpacity', new THREE.BufferAttribute(spOpacity, 1));

    const mouse3DVec = new THREE.Vector3(0, 0, -12);

    const spiralMat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERTEX_SHADER,
      fragmentShader: STAR_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: dpr },
        uMouse3D: { value: mouse3DVec },
        uMouseActive: { value: 0 },
        uMouseSpeed: { value: 0 },
        uScrollProgress: { value: 0 },
        uScrollVel: { value: 0 },
      },
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const spiralPoints = new THREE.Points(spiralGeo, spiralMat);
    spiralGroup.add(spiralPoints);

    // -------------------------------------------------------------------------
    // 2. SPARSE HERO STARS WITH 4-POINT DIFFRACTION SPIKES
    // -------------------------------------------------------------------------
    const spikeCount = isMobile ? 6 : 11;
    const hkPos = new Float32Array(spikeCount * 3);
    const hkCol = new Float32Array(spikeCount * 3);
    const hkSize = new Float32Array(spikeCount);
    const hkPhase = new Float32Array(spikeCount);
    const hkOpacity = new Float32Array(spikeCount);

    for (let i = 0; i < spikeCount; i++) {
      const i3 = i * 3;
      const armIdx = i % arms;
      const t = 0.16 + (i / spikeCount) * 0.72;
      const radius = 4.0 + t * maxRadius;
      const angle = (armIdx * Math.PI * 2) / arms + t * 4.8 + (Math.random() - 0.5) * 0.25;

      hkPos[i3] = Math.cos(angle) * radius;
      hkPos[i3 + 1] = Math.sin(angle) * radius;
      hkPos[i3 + 2] = (Math.random() - 0.5) * 4.0;

      const c = i % 3 === 0 ? starPalette[3] : starPalette[0];
      hkCol[i3] = c.r;
      hkCol[i3 + 1] = c.g;
      hkCol[i3 + 2] = c.b;

      hkSize[i] = 13 + Math.random() * 12;
      hkPhase[i] = Math.random() * Math.PI * 2;
      hkOpacity[i] = 0.48 + Math.random() * 0.3;
    }

    const spikeGeo = new THREE.BufferGeometry();
    spikeGeo.setAttribute('position', new THREE.BufferAttribute(hkPos, 3));
    spikeGeo.setAttribute('color', new THREE.BufferAttribute(hkCol, 3));
    spikeGeo.setAttribute('aSize', new THREE.BufferAttribute(hkSize, 1));
    spikeGeo.setAttribute('aPhase', new THREE.BufferAttribute(hkPhase, 1));
    spikeGeo.setAttribute('aOpacity', new THREE.BufferAttribute(hkOpacity, 1));

    const spikeMat = new THREE.ShaderMaterial({
      vertexShader: SPIKE_VERTEX_SHADER,
      fragmentShader: SPIKE_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: dpr },
        uMouse3D: { value: mouse3DVec },
        uMouseActive: { value: 0 },
        uMouseSpeed: { value: 0 },
        uScrollProgress: { value: 0 },
      },
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const spikeStars = new THREE.Points(spikeGeo, spikeMat);
    spiralGroup.add(spikeStars);

    // Subtle galactic core glow
    const coreTexture = createCoreGlowTexture();
    const coreSpriteMat = new THREE.SpriteMaterial({
      map: coreTexture,
      color: 0xeef6ff,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coreSprite = new THREE.Sprite(coreSpriteMat);
    coreSprite.scale.set(12, 12, 1);
    spiralGroup.add(coreSprite);

    // -------------------------------------------------------------------------
    // 3. WIDE-SPACED DEEP BACKGROUND STARFIELD
    // -------------------------------------------------------------------------
    const bgCount = isMobile ? 350 : 750;
    const bgPos = new Float32Array(bgCount * 3);
    const bgCol = new Float32Array(bgCount * 3);
    const bgSize = new Float32Array(bgCount);
    const bgPhase = new Float32Array(bgCount);
    const bgSpeed = new Float32Array(bgCount);
    const bgOpacity = new Float32Array(bgCount);

    for (let i = 0; i < bgCount; i++) {
      const i3 = i * 3;
      bgPos[i3] = (Math.random() - 0.5) * 180;
      bgPos[i3 + 1] = (Math.random() - 0.5) * 125;
      bgPos[i3 + 2] = -122 + Math.random() * 140;

      const c = starPalette[i % starPalette.length];
      bgCol[i3] = c.r;
      bgCol[i3 + 1] = c.g;
      bgCol[i3 + 2] = c.b;

      bgSize[i] = 0.85 + Math.pow(Math.random(), 2.6) * 2.1;
      bgPhase[i] = Math.random() * Math.PI * 2;
      bgSpeed[i] = 0.2 + Math.random() * 0.45;
      bgOpacity[i] = 0.14 + Math.pow(Math.random(), 2.1) * 0.36;
    }

    const bgGeo = new THREE.BufferGeometry();
    bgGeo.setAttribute('position', new THREE.BufferAttribute(bgPos, 3));
    bgGeo.setAttribute('color', new THREE.BufferAttribute(bgCol, 3));
    bgGeo.setAttribute('aSize', new THREE.BufferAttribute(bgSize, 1));
    bgGeo.setAttribute('aPhase', new THREE.BufferAttribute(bgPhase, 1));
    bgGeo.setAttribute('aSpeed', new THREE.BufferAttribute(bgSpeed, 1));
    bgGeo.setAttribute('aOpacity', new THREE.BufferAttribute(bgOpacity, 1));

    const bgMat = new THREE.ShaderMaterial({
      vertexShader: BG_STAR_VERTEX_SHADER,
      fragmentShader: BG_STAR_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: dpr },
        uScrollProgress: { value: 0 },
        uScrollVel: { value: 0 },
      },
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const bgStars = new THREE.Points(bgGeo, bgMat);
    rootGroup.add(bgStars);

    // -------------------------------------------------------------------------
    // CALM, SMOOTH MOUSE & SCROLL STATE
    // -------------------------------------------------------------------------
    let targetMouseNDCX = 0;
    let targetMouseNDCY = 0;
    let currentMouseNDCX = 0;
    let currentMouseNDCY = 0;
    let targetMousePxX = window.innerWidth * 0.5;
    let targetMousePxY = window.innerHeight * 0.5;
    let currentMousePxX = targetMousePxX;
    let currentMousePxY = targetMousePxY;
    let targetMouseActive = 0;
    let currentMouseActive = 0;
    let mouseSpeed = 0;

    let targetScrollRatio = 0;
    let currentScrollRatio = 0;
    let lastScrollY = window.scrollY || 0;
    let scrollVelocity = 0;

    const raycaster = new THREE.Raycaster();
    const mousePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 12);
    const mouseNDCVec = new THREE.Vector2(0, 0);
    const intersectPoint = new THREE.Vector3(0, 0, -12);

    let animationFrameId = 0;
    let isPaused = document.hidden;
    let isProcessingHeavy = false;
    const clock = new THREE.Clock();

    const updateScroll = () => {
      const y = window.scrollY || 0;
      const maxScroll = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight
      );
      const delta = y - lastScrollY;
      lastScrollY = y;
      scrollVelocity = Math.max(-1.6, Math.min(1.6, scrollVelocity + delta * 0.004));
      targetScrollRatio = Math.min(1, Math.max(0, y / maxScroll));
    };

    const handleMouseMove = (e: MouseEvent) => {
      const nextNDCX = (e.clientX / window.innerWidth) * 2 - 1;
      const nextNDCY = -((e.clientY / window.innerHeight) * 2 - 1);
      const dx = nextNDCX - targetMouseNDCX;
      const dy = nextNDCY - targetMouseNDCY;
      mouseSpeed = Math.min(1.2, mouseSpeed + Math.hypot(dx, dy) * 3.0);

      targetMouseNDCX = nextNDCX;
      targetMouseNDCY = nextNDCY;
      targetMousePxX = e.clientX;
      targetMousePxY = e.clientY;
      targetMouseActive = 1;
    };

    const handleMouseLeave = () => {
      targetMouseActive = 0;
    };

    const handleResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const nextDpr = Math.min(window.devicePixelRatio || 1, w < 768 ? 1.5 : 2);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(nextDpr);
      renderer.setSize(w, h);
      spiralMat.uniforms.uPixelRatio.value = nextDpr;
      spikeMat.uniforms.uPixelRatio.value = nextDpr;
      bgMat.uniforms.uPixelRatio.value = nextDpr;
    };

    const renderFrame = () => {
      if (isPaused || isProcessingHeavy) {
        animationFrameId = 0;
        return;
      }

      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();

      // Gentle, heavily damped motion
      const mouseEase = 1 - Math.exp(-4.5 * dt);
      const cameraEase = 1 - Math.exp(-2.2 * dt);
      const scrollEase = 1 - Math.exp(-3.0 * dt);

      currentMouseNDCX += (targetMouseNDCX - currentMouseNDCX) * cameraEase;
      currentMouseNDCY += (targetMouseNDCY - currentMouseNDCY) * cameraEase;
      currentMousePxX += (targetMousePxX - currentMousePxX) * mouseEase;
      currentMousePxY += (targetMousePxY - currentMousePxY) * mouseEase;
      currentMouseActive += (targetMouseActive - currentMouseActive) * (1 - Math.exp(-3.0 * dt));
      currentScrollRatio += (targetScrollRatio - currentScrollRatio) * scrollEase;

      mouseSpeed *= Math.exp(-5.0 * dt);
      scrollVelocity *= Math.exp(-4.8 * dt);

      if (cursorAuraRef.current) {
        cursorAuraRef.current.style.transform = `translate3d(${currentMousePxX}px, ${currentMousePxY}px, 0) translate(-50%, -50%)`;
        cursorAuraRef.current.style.opacity = `${(currentMouseActive * 0.36).toFixed(3)}`;
      }

      // Calm, refined scroll-driven 3D camera glide
      const s = currentScrollRatio;
      const diveZ = 56 - s * 16; // 56 -> 40
      const arcX = Math.sin(s * Math.PI * 0.75) * 3.8 + currentMouseNDCX * 1.8;
      const arcY = -s * 3.2 + currentMouseNDCY * 1.2;

      camera.position.set(arcX, arcY, diveZ);
      camera.lookAt(
        currentMouseNDCX * 0.7,
        -s * 1.4 + currentMouseNDCY * 0.45,
        -12 - s * 4
      );

      // Slow, majestic galactic rotation
      const spinBoost = 1.0 + Math.abs(scrollVelocity) * 0.45;
      spiralPoints.rotation.z -= dt * 0.012 * spinBoost;
      spikeStars.rotation.z -= dt * 0.012 * spinBoost;

      // Subtle, controlled 3D tilt on scroll & mouse
      spiralGroup.rotation.x = 0.24 + s * 0.38 - currentMouseNDCY * 0.09;
      spiralGroup.rotation.y = -0.08 + s * 0.16 + currentMouseNDCX * 0.1;
      spiralGroup.position.y = 1.0 + s * 2.0;

      // Project cursor onto 3D spiral plane
      mouseNDCVec.set(currentMouseNDCX, currentMouseNDCY);
      raycaster.setFromCamera(mouseNDCVec, camera);
      if (raycaster.ray.intersectPlane(mousePlane, intersectPoint)) {
        mouse3DVec.lerp(intersectPoint, 0.16);
      }

      spiralMat.uniforms.uTime.value = elapsed;
      spiralMat.uniforms.uMouseActive.value = currentMouseActive;
      spiralMat.uniforms.uMouseSpeed.value = mouseSpeed;
      spiralMat.uniforms.uScrollProgress.value = s;
      spiralMat.uniforms.uScrollVel.value = scrollVelocity;

      spikeMat.uniforms.uTime.value = elapsed;
      spikeMat.uniforms.uMouseActive.value = currentMouseActive;
      spikeMat.uniforms.uMouseSpeed.value = mouseSpeed;
      spikeMat.uniforms.uScrollProgress.value = s;

      bgMat.uniforms.uTime.value = elapsed;
      bgMat.uniforms.uScrollProgress.value = s;
      bgMat.uniforms.uScrollVel.value = scrollVelocity;

      const coreScale = 12 + s * 2.2 + Math.sin(elapsed * 0.7) * 0.3;
      coreSprite.scale.set(coreScale, coreScale, 1);
      coreSpriteMat.opacity = Math.max(0.16, 0.3 - s * 0.08);

      bgStars.rotation.z += dt * 0.0018;

      renderer.render(scene, camera);

      if (!prefersReducedMotion) {
        animationFrameId = requestAnimationFrame(renderFrame);
      }
    };

    const handleVisibility = () => {
      isPaused = document.hidden;
      if (!isPaused && !isProcessingHeavy && !prefersReducedMotion && !animationFrameId) {
        clock.getDelta();
        animationFrameId = requestAnimationFrame(renderFrame);
      }
    };

    const handleProcessingToggle = (e: Event) => {
      const active = Boolean((e as CustomEvent<{ active?: boolean }>).detail?.active);
      isProcessingHeavy = active;
      if (!active && !isPaused && !prefersReducedMotion && !animationFrameId) {
        clock.getDelta();
        animationFrameId = requestAnimationFrame(renderFrame);
      }
    };

    updateScroll();
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    document.addEventListener('mouseleave', handleMouseLeave);
    window.addEventListener('scroll', updateScroll, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('fileforge:processing', handleProcessingToggle);

    renderer.render(scene, camera);
    if (!prefersReducedMotion && !isPaused) {
      animationFrameId = requestAnimationFrame(renderFrame);
    }

    return () => {
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
      window.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseleave', handleMouseLeave);
      window.removeEventListener('scroll', updateScroll);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('fileforge:processing', handleProcessingToggle);

      spiralGeo.dispose();
      spiralMat.dispose();
      spikeGeo.dispose();
      spikeMat.dispose();
      bgGeo.dispose();
      bgMat.dispose();
      coreSpriteMat.dispose();
      coreTexture.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [mounted]);

  if (!mounted) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-0 overflow-hidden select-none transition-opacity duration-500 galaxy-wrapper-3d"
    >
      {!webglFailed ? (
        <div ref={containerRef} className="w-full h-full" />
      ) : (
        <div className="w-full h-full bg-[#020408]" />
      )}
      <div
        ref={cursorAuraRef}
        className="hidden md:block fixed top-0 left-0 w-[300px] h-[300px] rounded-full pointer-events-none will-change-transform"
        style={{
          opacity: 0,
          background:
            'radial-gradient(circle, rgba(226, 238, 255, 0.065) 0%, rgba(148, 197, 232, 0.02) 38%, transparent 70%)',
        }}
      />
      <div className="absolute inset-0 bg-radial-vignette pointer-events-none" />
    </div>
  );
};
