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

    // 1. Scroll-driven organic spiral unfurl & 3D breathing depth
    float radialDist = length(pos.xy);
    float unfurl = uScrollProgress * 0.42;
    pos.xy *= (1.0 + unfurl);
    pos.z += sin(radialDist * 0.22 - uScrollProgress * 4.5 + aPhase) * (uScrollProgress * 2.4);

    // 2. Transform to world space to compute true 3D cursor interaction
    vec4 worldPos = modelMatrix * vec4(pos, 1.0);

    // Smooth gravitational stardust wake as cursor glides through stars
    vec2 toStar = worldPos.xy - uMouse3D.xy;
    float mouseDist = length(toStar);
    float influenceRadius = 9.5 + uMouseSpeed * 3.5;
    float influence = smoothstep(influenceRadius, 0.0, mouseDist) * uMouseActive;

    // Gentle radial parting + subtle forward Z-lift + slight swirl
    vec2 dir = mouseDist > 0.001 ? normalize(toStar) : vec2(0.0);
    vec2 tangent = vec2(-dir.y, dir.x);
    float pushStrength = (1.65 + uMouseSpeed * 2.4) * influence * influence;
    worldPos.xy += dir * pushStrength + tangent * (pushStrength * 0.32);
    worldPos.z += influence * (2.6 + uMouseSpeed * 1.8);

    // Subtle forward Z-stretch on scroll momentum
    worldPos.z += uScrollVel * 1.4;

    vColor = color;
    vMouseGlow = influence;

    // Natural astronomical scintillation + gentle illumination near cursor
    float twinkle = 0.78 + 0.22 * sin(uTime * aSpeed + aPhase);
    vAlpha = clamp(aOpacity * twinkle + influence * 0.45, 0.0, 1.0);

    vec4 mvPosition = viewMatrix * worldPos;
    float dist = max(8.0, -mvPosition.z);
    float sizeBoost = 1.0 + influence * 0.55 + abs(uScrollVel) * 0.12;
    gl_PointSize = aSize * sizeBoost * uPixelRatio * (54.0 / dist);
    gl_PointSize = clamp(gl_PointSize, 0.9, 22.0);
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

    float core = exp(-d * d * 42.0);
    float halo = exp(-d * 7.2) * (0.4 + vMouseGlow * 0.35);
    float intensity = clamp(core + halo, 0.0, 1.0);

    vec3 finalColor = mix(vColor, vec3(1.0), clamp(core * 0.65 + vMouseGlow * 0.45, 0.0, 1.0));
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
    pos.xy *= (1.0 + uScrollProgress * 0.42);

    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vec2 toStar = worldPos.xy - uMouse3D.xy;
    float mouseDist = length(toStar);
    float influence = smoothstep(11.0, 0.0, mouseDist) * uMouseActive;

    vec2 dir = mouseDist > 0.001 ? normalize(toStar) : vec2(0.0);
    worldPos.xy += dir * (1.2 + uMouseSpeed * 1.6) * influence * influence;
    worldPos.z += influence * 2.2;

    vColor = color;
    vMouseGlow = influence;

    float breathe = 0.84 + 0.16 * sin(uTime * 1.15 + aPhase);
    vAlpha = clamp(aOpacity * breathe + influence * 0.35, 0.0, 1.0);

    vec4 mvPosition = viewMatrix * worldPos;
    float dist = max(10.0, -mvPosition.z);
    gl_PointSize = aSize * (1.0 + influence * 0.45) * uPixelRatio * (56.0 / dist);
    gl_PointSize = clamp(gl_PointSize, 8.0, 76.0);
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

    float core = exp(-r * r * 36.0);
    float softGlow = exp(-r * 5.0) * (0.28 + vMouseGlow * 0.25);

    float hSpike = exp(-abs(p.y) * 28.0) * exp(-abs(p.x) * 3.0) * 0.95;
    float vSpike = exp(-abs(p.x) * 28.0) * exp(-abs(p.y) * 3.0) * 0.95;

    float d1 = abs(p.x + p.y) * 0.7071;
    float d2 = abs(p.x - p.y) * 0.7071;
    float diag = (exp(-d1 * 34.0) + exp(-d2 * 34.0)) * exp(-r * 6.5) * (0.18 + vMouseGlow * 0.2);

    float radialMask = smoothstep(1.0, 0.18, r);
    float intensity = clamp((core + softGlow + hSpike + vSpike + diag) * radialMask, 0.0, 1.0);

    vec3 finalColor = mix(vColor, vec3(1.0), clamp(core + (hSpike + vSpike) * 0.5 + vMouseGlow * 0.3, 0.0, 1.0));
    gl_FragColor = vec4(finalColor, intensity * vAlpha);
  }
`;

// Deep background starfield with scroll-depth fly-through wrapping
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

    // Seamless infinite Z-travel as you scroll down the page
    float travelZ = uScrollProgress * 46.0;
    pos.z = mod(pos.z + travelZ + 110.0, 110.0) - 95.0;

    vColor = color;
    float twinkle = 0.76 + 0.24 * sin(uTime * aSpeed + aPhase);
    // Soft fade near far & near clip planes so stars emerge smoothly
    float zFade = smoothstep(-95.0, -75.0, pos.z) * smoothstep(14.0, -4.0, pos.z);
    vAlpha = aOpacity * twinkle * zFade;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(8.0, -mvPosition.z);
    gl_PointSize = aSize * (1.0 + abs(uScrollVel) * 0.18) * uPixelRatio * (52.0 / dist);
    gl_PointSize = clamp(gl_PointSize, 0.85, 16.0);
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

    float core = exp(-d * d * 42.0);
    float halo = exp(-d * 7.5) * 0.38;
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
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
    grad.addColorStop(0.12, 'rgba(232, 242, 255, 0.42)');
    grad.addColorStop(0.32, 'rgba(148, 197, 232, 0.12)');
    grad.addColorStop(0.62, 'rgba(30, 58, 95, 0.03)');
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
      260
    );
    camera.position.set(0, 0, 52);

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
    // 1. SCULPTED 3D SPIRAL STARDUST RIBBONS
    // -------------------------------------------------------------------------
    const spiralGroup = new THREE.Group();
    spiralGroup.position.set(0, 1.2, -10);
    spiralGroup.rotation.set(0.26, -0.1, 0.14);
    rootGroup.add(spiralGroup);

    const spiralCount = isMobile ? 2200 : 5000;
    const spPos = new Float32Array(spiralCount * 3);
    const spCol = new Float32Array(spiralCount * 3);
    const spSize = new Float32Array(spiralCount);
    const spPhase = new Float32Array(spiralCount);
    const spSpeed = new Float32Array(spiralCount);
    const spOpacity = new Float32Array(spiralCount);

    const arms = 3;
    const maxRadius = isMobile ? 22 : 28;

    for (let i = 0; i < spiralCount; i++) {
      const i3 = i * 3;
      const isCoreCluster = i < spiralCount * 0.14;

      if (isCoreCluster) {
        const r = Math.pow(Math.random(), 2.2) * 3.4;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        spPos[i3] = r * Math.sin(phi) * Math.cos(theta);
        spPos[i3 + 1] = r * Math.sin(phi) * Math.sin(theta);
        spPos[i3 + 2] = r * Math.cos(phi) * 0.65;

        const c = starPalette[i % 2];
        spCol[i3] = c.r;
        spCol[i3 + 1] = c.g;
        spCol[i3 + 2] = c.b;

        spSize[i] = 1.4 + Math.random() * 2.4;
        spOpacity[i] = 0.45 + Math.random() * 0.45;
      } else {
        const armIdx = i % arms;
        const t = Math.pow(Math.random(), 1.18);
        const radius = 1.6 + t * maxRadius;
        const spiralAngle = (armIdx * Math.PI * 2) / arms + t * 5.4;

        const ribbonTightness = 0.08 + t * 0.28;
        const radialScatter = (Math.random() - 0.5) * (0.6 + t * 2.8);
        const angleScatter = (Math.random() - 0.5) * ribbonTightness;
        const strandOffset = i % 2 === 0 ? 0.12 : -0.12;
        const angle = spiralAngle + angleScatter + strandOffset * (1.0 - t * 0.5);
        const rFinal = Math.max(0.8, radius + radialScatter);
        const zDepth = (Math.random() - 0.5) * (1.4 + t * 5.4);

        spPos[i3] = Math.cos(angle) * rFinal;
        spPos[i3 + 1] = Math.sin(angle) * rFinal;
        spPos[i3 + 2] = zDepth;

        const colorIdx =
          Math.random() < 0.06
            ? 5
            : t < 0.35
            ? i % 2
            : 2 + (i % 3);
        const c = starPalette[colorIdx];
        spCol[i3] = c.r;
        spCol[i3 + 1] = c.g;
        spCol[i3 + 2] = c.b;

        const isBrightPinpoint = Math.random() < 0.09;
        spSize[i] = isBrightPinpoint
          ? 2.6 + Math.random() * 2.4
          : 0.9 + Math.random() * 1.5;

        const edgeFade = 1.0 - Math.pow(t, 2.6) * 0.65;
        spOpacity[i] = (isBrightPinpoint ? 0.72 : 0.28 + Math.random() * 0.34) * edgeFade;
      }

      spPhase[i] = Math.random() * Math.PI * 2;
      spSpeed[i] = 0.6 + Math.random() * 1.6;
    }

    const spiralGeo = new THREE.BufferGeometry();
    spiralGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
    spiralGeo.setAttribute('color', new THREE.BufferAttribute(spCol, 3));
    spiralGeo.setAttribute('aSize', new THREE.BufferAttribute(spSize, 1));
    spiralGeo.setAttribute('aPhase', new THREE.BufferAttribute(spPhase, 1));
    spiralGeo.setAttribute('aSpeed', new THREE.BufferAttribute(spSpeed, 1));
    spiralGeo.setAttribute('aOpacity', new THREE.BufferAttribute(spOpacity, 1));

    const mouse3DVec = new THREE.Vector3(0, 0, -10);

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
    // 2. HERO STARS WITH 4-POINT DIFFRACTION SPIKES
    // -------------------------------------------------------------------------
    const spikeCount = isMobile ? 12 : 24;
    const hkPos = new Float32Array(spikeCount * 3);
    const hkCol = new Float32Array(spikeCount * 3);
    const hkSize = new Float32Array(spikeCount);
    const hkPhase = new Float32Array(spikeCount);
    const hkOpacity = new Float32Array(spikeCount);

    for (let i = 0; i < spikeCount; i++) {
      const i3 = i * 3;
      const armIdx = i % arms;
      const t = 0.14 + (i / spikeCount) * 0.76;
      const radius = 2.0 + t * maxRadius;
      const angle = (armIdx * Math.PI * 2) / arms + t * 5.4 + (Math.random() - 0.5) * 0.18;

      hkPos[i3] = Math.cos(angle) * radius;
      hkPos[i3 + 1] = Math.sin(angle) * radius;
      hkPos[i3 + 2] = (Math.random() - 0.5) * 3.2;

      const c = i % 3 === 0 ? starPalette[3] : starPalette[0];
      hkCol[i3] = c.r;
      hkCol[i3 + 1] = c.g;
      hkCol[i3 + 2] = c.b;

      hkSize[i] = 16 + Math.random() * 18;
      hkPhase[i] = Math.random() * Math.PI * 2;
      hkOpacity[i] = 0.55 + Math.random() * 0.35;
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

    // Tight galactic core glow
    const coreTexture = createCoreGlowTexture();
    const coreSpriteMat = new THREE.SpriteMaterial({
      map: coreTexture,
      color: 0xeef6ff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coreSprite = new THREE.Sprite(coreSpriteMat);
    coreSprite.scale.set(13, 13, 1);
    spiralGroup.add(coreSprite);

    // -------------------------------------------------------------------------
    // 3. INFINITE SCROLL-FLYTHROUGH DEEP BACKGROUND STARFIELD
    // -------------------------------------------------------------------------
    const bgCount = isMobile ? 900 : 2100;
    const bgPos = new Float32Array(bgCount * 3);
    const bgCol = new Float32Array(bgCount * 3);
    const bgSize = new Float32Array(bgCount);
    const bgPhase = new Float32Array(bgCount);
    const bgSpeed = new Float32Array(bgCount);
    const bgOpacity = new Float32Array(bgCount);

    for (let i = 0; i < bgCount; i++) {
      const i3 = i * 3;
      bgPos[i3] = (Math.random() - 0.5) * 120;
      bgPos[i3 + 1] = (Math.random() - 0.5) * 82;
      bgPos[i3 + 2] = -95 + Math.random() * 110;

      const c = starPalette[i % starPalette.length];
      bgCol[i3] = c.r;
      bgCol[i3 + 1] = c.g;
      bgCol[i3 + 2] = c.b;

      bgSize[i] = 0.85 + Math.pow(Math.random(), 2.5) * 2.4;
      bgPhase[i] = Math.random() * Math.PI * 2;
      bgSpeed[i] = 0.4 + Math.random() * 1.2;
      bgOpacity[i] = 0.16 + Math.pow(Math.random(), 2.0) * 0.44;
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
    // INTERACTIVE MOUSE-THROUGH-STARDUST & SCROLL CHOREOGRAPHY STATE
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
    const mousePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 10); // z = -10
    const mouseNDCVec = new THREE.Vector2(0, 0);
    const intersectPoint = new THREE.Vector3(0, 0, -10);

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
      scrollVelocity = Math.max(-3.0, Math.min(3.0, scrollVelocity + delta * 0.008));
      targetScrollRatio = Math.min(1, Math.max(0, y / maxScroll));
    };

    const handleMouseMove = (e: MouseEvent) => {
      const nextNDCX = (e.clientX / window.innerWidth) * 2 - 1;
      const nextNDCY = -((e.clientY / window.innerHeight) * 2 - 1);
      const dx = nextNDCX - targetMouseNDCX;
      const dy = nextNDCY - targetMouseNDCY;
      mouseSpeed = Math.min(2.2, mouseSpeed + Math.hypot(dx, dy) * 5.5);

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

      // Frame-rate independent exponential smoothing
      const mouseEase = 1 - Math.exp(-6.0 * dt);
      const cameraEase = 1 - Math.exp(-3.2 * dt);
      const scrollEase = 1 - Math.exp(-4.2 * dt);

      currentMouseNDCX += (targetMouseNDCX - currentMouseNDCX) * cameraEase;
      currentMouseNDCY += (targetMouseNDCY - currentMouseNDCY) * cameraEase;
      currentMousePxX += (targetMousePxX - currentMousePxX) * mouseEase;
      currentMousePxY += (targetMousePxY - currentMousePxY) * mouseEase;
      currentMouseActive += (targetMouseActive - currentMouseActive) * (1 - Math.exp(-4.0 * dt));
      currentScrollRatio += (targetScrollRatio - currentScrollRatio) * scrollEase;

      mouseSpeed *= Math.exp(-5.5 * dt);
      scrollVelocity *= Math.exp(-5.0 * dt);

      // Update whisper-soft silver cursor starlight wake overlay
      if (cursorAuraRef.current) {
        cursorAuraRef.current.style.transform = `translate3d(${currentMousePxX}px, ${currentMousePxY}px, 0) translate(-50%, -50%)`;
        cursorAuraRef.current.style.opacity = `${(currentMouseActive * 0.55).toFixed(3)}`;
      }

      // -----------------------------------------------------------------------
      // SCROLL-DRIVEN CINEMATIC 3D CAMERA CHOREOGRAPHY (GPT-6 Astra style)
      // -----------------------------------------------------------------------
      // Phase 1 (0..0.5): Smooth dive forward into the luminous spiral arms
      // Phase 2 (0.5..1.0): Orbital sweep across the tilted galactic plane
      const s = currentScrollRatio;
      const diveZ = 52 - s * 30; // 52 -> 22
      const arcX = Math.sin(s * Math.PI * 0.85) * 8.5 + currentMouseNDCX * 3.8;
      const arcY = -s * 7.5 + currentMouseNDCY * 2.4;

      camera.position.set(arcX, arcY, diveZ);
      camera.lookAt(
        currentMouseNDCX * 1.4,
        -s * 3.2 + currentMouseNDCY * 0.9,
        -10 - s * 8
      );

      // Dynamic spiral rotation & 3D tilt choreography on scroll + cursor
      const spinBoost = 1.0 + Math.abs(scrollVelocity) * 1.4;
      spiralPoints.rotation.z -= dt * 0.036 * spinBoost;
      spikeStars.rotation.z -= dt * 0.036 * spinBoost;

      // As you scroll down, the spiral opens and tilts into a dramatic 3D orbital view
      spiralGroup.rotation.x = 0.26 + s * 0.82 - currentMouseNDCY * 0.18;
      spiralGroup.rotation.y = -0.1 + s * 0.35 + currentMouseNDCX * 0.2;
      spiralGroup.position.y = 1.2 + s * 4.5;

      // Project cursor cleanly onto the 3D spiral plane for stardust wake physics
      mouseNDCVec.set(currentMouseNDCX, currentMouseNDCY);
      raycaster.setFromCamera(mouseNDCVec, camera);
      if (raycaster.ray.intersectPlane(mousePlane, intersectPoint)) {
        mouse3DVec.lerp(intersectPoint, 0.25);
      }

      // Update shader uniforms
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

      // Subtle core breathing as you dive closer
      const coreScale = 13 + s * 5 + Math.sin(elapsed * 1.2) * 0.6;
      coreSprite.scale.set(coreScale, coreScale, 1);
      coreSpriteMat.opacity = Math.max(0.2, 0.42 - s * 0.14);

      bgStars.rotation.z += dt * 0.004;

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
      {/* Whisper-soft silver cursor starlight wake */}
      <div
        ref={cursorAuraRef}
        className="hidden md:block fixed top-0 left-0 w-[340px] h-[340px] rounded-full pointer-events-none will-change-transform"
        style={{
          opacity: 0,
          background:
            'radial-gradient(circle, rgba(226, 238, 255, 0.085) 0%, rgba(148, 197, 232, 0.03) 38%, transparent 70%)',
        }}
      />
      <div className="absolute inset-0 bg-radial-vignette pointer-events-none" />
    </div>
  );
};
