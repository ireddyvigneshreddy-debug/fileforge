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

    // Subtle scroll-driven spiral expansion
    pos.xy *= (1.0 + uScrollProgress * 0.15);

    vec4 worldPos = modelMatrix * vec4(pos, 1.0);

    // Gentle gravitational stardust wake as cursor glides across stars
    vec2 toStar = worldPos.xy - uMouse3D.xy;
    float mouseDist = length(toStar);
    float influenceRadius = 8.5 + uMouseSpeed * 1.8;
    float influence = smoothstep(influenceRadius, 0.0, mouseDist) * uMouseActive;

    vec2 dir = mouseDist > 0.001 ? normalize(toStar) : vec2(0.0);
    vec2 tangent = vec2(-dir.y, dir.x);
    float pushStrength = (0.65 + uMouseSpeed * 0.8) * influence * influence;
    worldPos.xy += dir * pushStrength + tangent * (pushStrength * 0.22);
    worldPos.z += influence * (1.0 + uMouseSpeed * 0.5);

    worldPos.z += uScrollVel * 0.4;

    vColor = color;
    vMouseGlow = influence;

    // Calm astronomical twinkling
    float twinkle = 0.86 + 0.14 * sin(uTime * aSpeed + aPhase);
    vAlpha = clamp(aOpacity * twinkle + influence * 0.25, 0.0, 1.0);

    vec4 mvPosition = viewMatrix * worldPos;
    float dist = max(12.0, -mvPosition.z);
    float sizeBoost = 1.0 + influence * 0.3 + abs(uScrollVel) * 0.04;
    gl_PointSize = aSize * sizeBoost * uPixelRatio * (62.0 / dist);
    gl_PointSize = clamp(gl_PointSize, 2.0 * uPixelRatio, 16.0 * uPixelRatio);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

// Crisp, clearly visible pinpoint stars (airy-disk core + clean halo)
const STAR_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vMouseGlow;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float core = exp(-d * d * 22.0);
    float halo = exp(-d * 5.6) * (0.45 + vMouseGlow * 0.25);
    float intensity = clamp(core + halo, 0.0, 1.0);

    vec3 finalColor = mix(vColor, vec3(1.0), clamp(core * 0.7 + vMouseGlow * 0.25, 0.0, 1.0));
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
    pos.xy *= (1.0 + uScrollProgress * 0.15);

    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vec2 toStar = worldPos.xy - uMouse3D.xy;
    float mouseDist = length(toStar);
    float influence = smoothstep(9.5, 0.0, mouseDist) * uMouseActive;

    vec2 dir = mouseDist > 0.001 ? normalize(toStar) : vec2(0.0);
    worldPos.xy += dir * (0.5 + uMouseSpeed * 0.5) * influence * influence;
    worldPos.z += influence * 0.8;

    vColor = color;
    vMouseGlow = influence;

    float breathe = 0.88 + 0.12 * sin(uTime * 0.7 + aPhase);
    vAlpha = clamp(aOpacity * breathe + influence * 0.22, 0.0, 1.0);

    vec4 mvPosition = viewMatrix * worldPos;
    float dist = max(14.0, -mvPosition.z);
    gl_PointSize = aSize * (1.0 + influence * 0.25) * uPixelRatio * (60.0 / dist);
    gl_PointSize = clamp(gl_PointSize, 12.0 * uPixelRatio, 46.0 * uPixelRatio);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

// Realistic 4-point Hubble/Webb diffraction-spike hero stars
const SPIKE_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vMouseGlow;

  void main() {
    vec2 p = (gl_PointCoord - vec2(0.5)) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float core = exp(-r * r * 30.0);
    float softGlow = exp(-r * 4.8) * (0.3 + vMouseGlow * 0.18);

    float hSpike = exp(-abs(p.y) * 26.0) * exp(-abs(p.x) * 2.8) * 0.95;
    float vSpike = exp(-abs(p.x) * 26.0) * exp(-abs(p.y) * 2.8) * 0.95;

    float d1 = abs(p.x + p.y) * 0.7071;
    float d2 = abs(p.x - p.y) * 0.7071;
    float diag = (exp(-d1 * 34.0) + exp(-d2 * 34.0)) * exp(-r * 6.0) * 0.16;

    float radialMask = smoothstep(1.0, 0.18, r);
    float intensity = clamp((core + softGlow + hSpike + vSpike + diag) * radialMask, 0.0, 1.0);

    vec3 finalColor = mix(vColor, vec3(1.0), clamp(core + (hSpike + vSpike) * 0.5, 0.0, 1.0));
    gl_FragColor = vec4(finalColor, intensity * vAlpha);
  }
`;

// Full-screen evenly-spread deep space starfield with gentle scroll glide
const BG_STAR_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aOpacity;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec3 uMouse3D;
  uniform float uMouseActive;
  uniform float uScrollProgress;
  uniform float uScrollVel;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 pos = position;

    // Gentle Z-glide on scroll with seamless wrap across visible range (-52..+14)
    float travelZ = uScrollProgress * 20.0;
    pos.z = mod(pos.z + travelZ + 52.0, 66.0) - 52.0;

    // Subtle mouse parallax response on background stars too
    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vec2 toStar = worldPos.xy - uMouse3D.xy;
    float mouseDist = length(toStar);
    float influence = smoothstep(10.0, 0.0, mouseDist) * uMouseActive;
    vec2 dir = mouseDist > 0.001 ? normalize(toStar) : vec2(0.0);
    worldPos.xy += dir * (0.4 * influence * influence);

    vColor = color;
    float twinkle = 0.86 + 0.14 * sin(uTime * aSpeed + aPhase);
    float zFade = smoothstep(-52.0, -40.0, pos.z) * smoothstep(14.0, 2.0, pos.z);
    vAlpha = clamp(aOpacity * twinkle * zFade + influence * 0.18, 0.0, 1.0);

    vec4 mvPosition = viewMatrix * worldPos;
    float dist = max(12.0, -mvPosition.z);
    gl_PointSize = aSize * (1.0 + abs(uScrollVel) * 0.05) * uPixelRatio * (62.0 / dist);
    gl_PointSize = clamp(gl_PointSize, 1.8 * uPixelRatio, 11.0 * uPixelRatio);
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

    float core = exp(-d * d * 24.0);
    float halo = exp(-d * 5.8) * 0.42;
    float intensity = clamp(core + halo, 0.0, 1.0);

    vec3 finalColor = mix(vColor, vec3(1.0), core * 0.65);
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
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.68)');
    grad.addColorStop(0.14, 'rgba(232, 242, 255, 0.28)');
    grad.addColorStop(0.34, 'rgba(148, 197, 232, 0.08)');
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
      48,
      window.innerWidth / window.innerHeight,
      0.5,
      260
    );
    camera.position.set(0, 0, 50);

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

    const mouse3DVec = new THREE.Vector3(0, 0, -8);

    // -------------------------------------------------------------------------
    // 1. FULL-VIEWPORT EVENLY SPREAD STARFIELD (Stratified grid + natural jitter)
    //    Ensures crisp, clearly visible stars spread across the entire screen
    // -------------------------------------------------------------------------
    const cols = isMobile ? 22 : 38;
    const rows = isMobile ? 16 : 26;
    const bgCount = cols * rows;
    const bgPos = new Float32Array(bgCount * 3);
    const bgCol = new Float32Array(bgCount * 3);
    const bgSize = new Float32Array(bgCount);
    const bgPhase = new Float32Array(bgCount);
    const bgSpeed = new Float32Array(bgCount);
    const bgOpacity = new Float32Array(bgCount);

    const fieldW = 136;
    const fieldH = 88;
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i3 = idx * 3;
        // Stratified cell + organic jitter so stars cover the whole screen evenly without clumping
        const cellX = ((c + 0.15 + Math.random() * 0.7) / cols - 0.5) * fieldW;
        const cellY = ((r + 0.15 + Math.random() * 0.7) / rows - 0.5) * fieldH;
        const cellZ = -50 + Math.random() * 62;

        bgPos[i3] = cellX;
        bgPos[i3 + 1] = cellY;
        bgPos[i3 + 2] = cellZ;

        const colColor = starPalette[idx % starPalette.length];
        bgCol[i3] = colColor.r;
        bgCol[i3 + 1] = colColor.g;
        bgCol[i3 + 2] = colColor.b;

        const isBright = Math.random() < 0.16;
        bgSize[idx] = isBright ? 3.2 + Math.random() * 2.2 : 1.7 + Math.random() * 1.5;
        bgPhase[idx] = Math.random() * Math.PI * 2;
        bgSpeed[idx] = 0.25 + Math.random() * 0.55;
        bgOpacity[idx] = isBright ? 0.72 + Math.random() * 0.24 : 0.36 + Math.random() * 0.34;
        idx++;
      }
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
        uMouse3D: { value: mouse3DVec },
        uMouseActive: { value: 0 },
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
    // 2. OPEN, WELL-SPACED 3D SPIRAL STARDUST ARMS (Visible Astra signature)
    // -------------------------------------------------------------------------
    const spiralGroup = new THREE.Group();
    spiralGroup.position.set(0, 1.0, -8);
    spiralGroup.rotation.set(0.24, -0.08, 0.12);
    rootGroup.add(spiralGroup);

    const spiralCount = isMobile ? 550 : 1200;
    const spPos = new Float32Array(spiralCount * 3);
    const spCol = new Float32Array(spiralCount * 3);
    const spSize = new Float32Array(spiralCount);
    const spPhase = new Float32Array(spiralCount);
    const spSpeed = new Float32Array(spiralCount);
    const spOpacity = new Float32Array(spiralCount);

    const arms = 3;
    const maxRadius = isMobile ? 24 : 33;

    for (let i = 0; i < spiralCount; i++) {
      const i3 = i * 3;
      const armIdx = i % arms;
      // Evenly distributed from inner ring (radius 3.5) out across the viewport
      const t = (i / spiralCount + Math.random() * 0.04) % 1;
      const radius = 3.5 + Math.pow(t, 0.88) * maxRadius;
      const spiralAngle = (armIdx * Math.PI * 2) / arms + t * 4.5;

      const angleScatter = (Math.random() - 0.5) * (0.22 + t * 0.52);
      const radialScatter = (Math.random() - 0.5) * (1.8 + t * 5.0);
      const angle = spiralAngle + angleScatter;
      const rFinal = Math.max(2.5, radius + radialScatter);
      const zDepth = (Math.random() - 0.5) * (2.5 + t * 8.0);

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

      const isBright = Math.random() < 0.14;
      spSize[i] = isBright ? 3.4 + Math.random() * 2.2 : 1.9 + Math.random() * 1.6;
      spPhase[i] = Math.random() * Math.PI * 2;
      spSpeed[i] = 0.25 + Math.random() * 0.55;
      const edgeFade = 1.0 - Math.pow(t, 2.8) * 0.45;
      spOpacity[i] = (isBright ? 0.85 : 0.46 + Math.random() * 0.34) * edgeFade;
    }

    const spiralGeo = new THREE.BufferGeometry();
    spiralGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
    spiralGeo.setAttribute('color', new THREE.BufferAttribute(spCol, 3));
    spiralGeo.setAttribute('aSize', new THREE.BufferAttribute(spSize, 1));
    spiralGeo.setAttribute('aPhase', new THREE.BufferAttribute(spPhase, 1));
    spiralGeo.setAttribute('aSpeed', new THREE.BufferAttribute(spSpeed, 1));
    spiralGeo.setAttribute('aOpacity', new THREE.BufferAttribute(spOpacity, 1));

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
    // 3. SPREAD-OUT HERO STARS WITH 4-POINT DIFFRACTION SPIKES
    // -------------------------------------------------------------------------
    const spikeCount = isMobile ? 8 : 14;
    const hkPos = new Float32Array(spikeCount * 3);
    const hkCol = new Float32Array(spikeCount * 3);
    const hkSize = new Float32Array(spikeCount);
    const hkPhase = new Float32Array(spikeCount);
    const hkOpacity = new Float32Array(spikeCount);

    for (let i = 0; i < spikeCount; i++) {
      const i3 = i * 3;
      // Golden-angle spread across the whole sky so hero stars never bunch up
      const frac = (i + 0.5) / spikeCount;
      const radius = 6.0 + Math.sqrt(frac) * (isMobile ? 22 : 34);
      const angle = i * 2.39996; // golden angle in radians

      hkPos[i3] = Math.cos(angle) * radius * 1.25;
      hkPos[i3 + 1] = Math.sin(angle) * radius * 0.85;
      hkPos[i3 + 2] = (Math.random() - 0.5) * 4.5;

      const c = i % 3 === 0 ? starPalette[3] : starPalette[0];
      hkCol[i3] = c.r;
      hkCol[i3 + 1] = c.g;
      hkCol[i3 + 2] = c.b;

      hkSize[i] = 18 + Math.random() * 14;
      hkPhase[i] = Math.random() * Math.PI * 2;
      hkOpacity[i] = 0.72 + Math.random() * 0.24;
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
      opacity: 0.28,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coreSprite = new THREE.Sprite(coreSpriteMat);
    coreSprite.scale.set(11, 11, 1);
    spiralGroup.add(coreSprite);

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
    const mousePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 8);
    const mouseNDCVec = new THREE.Vector2(0, 0);
    const intersectPoint = new THREE.Vector3(0, 0, -8);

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
      scrollVelocity = Math.max(-1.5, Math.min(1.5, scrollVelocity + delta * 0.004));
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
      const diveZ = 50 - s * 14;
      const arcX = Math.sin(s * Math.PI * 0.75) * 3.4 + currentMouseNDCX * 1.8;
      const arcY = -s * 2.8 + currentMouseNDCY * 1.2;

      camera.position.set(arcX, arcY, diveZ);
      camera.lookAt(
        currentMouseNDCX * 0.7,
        -s * 1.2 + currentMouseNDCY * 0.45,
        -8 - s * 4
      );

      // Slow, majestic galactic rotation
      const spinBoost = 1.0 + Math.abs(scrollVelocity) * 0.4;
      spiralPoints.rotation.z -= dt * 0.011 * spinBoost;
      spikeStars.rotation.z -= dt * 0.011 * spinBoost;

      spiralGroup.rotation.x = 0.24 + s * 0.36 - currentMouseNDCY * 0.09;
      spiralGroup.rotation.y = -0.08 + s * 0.14 + currentMouseNDCX * 0.1;
      spiralGroup.position.y = 1.0 + s * 1.8;

      mouseNDCVec.set(currentMouseNDCX, currentMouseNDCY);
      raycaster.setFromCamera(mouseNDCVec, camera);
      if (raycaster.ray.intersectPlane(mousePlane, intersectPoint)) {
        mouse3DVec.lerp(intersectPoint, 0.18);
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
      bgMat.uniforms.uMouseActive.value = currentMouseActive;
      bgMat.uniforms.uScrollProgress.value = s;
      bgMat.uniforms.uScrollVel.value = scrollVelocity;

      const coreScale = 11 + s * 2.0 + Math.sin(elapsed * 0.7) * 0.25;
      coreSprite.scale.set(coreScale, coreScale, 1);
      coreSpriteMat.opacity = Math.max(0.16, 0.28 - s * 0.06);

      bgStars.rotation.z += dt * 0.0015;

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
