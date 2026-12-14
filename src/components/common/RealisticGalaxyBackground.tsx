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

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = color;

    // Gentle, realistic astronomical scintillation (twinkling)
    float twinkle = 0.78 + 0.22 * sin(uTime * aSpeed + aPhase);
    vAlpha = aOpacity * twinkle;

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float dist = max(12.0, -mvPosition.z);
    gl_PointSize = aSize * uPixelRatio * (52.0 / dist);
    gl_PointSize = clamp(gl_PointSize, 0.9, 18.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

// Razor-sharp airy-disk pinpoint stars (no blurry cotton balls)
const STAR_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    // Sharp pinpoint core + tight realistic atmospheric halo
    float core = exp(-d * d * 42.0);
    float halo = exp(-d * 7.5) * 0.42;
    float intensity = clamp(core + halo, 0.0, 1.0);

    vec3 finalColor = mix(vColor, vec3(1.0), core * 0.65);
    gl_FragColor = vec4(finalColor, intensity * vAlpha);
  }
`;

const SPIKE_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aOpacity;

  uniform float uTime;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = color;
    float breathe = 0.84 + 0.16 * sin(uTime * 1.15 + aPhase);
    vAlpha = aOpacity * breathe;

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float dist = max(15.0, -mvPosition.z);
    gl_PointSize = aSize * uPixelRatio * (54.0 / dist);
    gl_PointSize = clamp(gl_PointSize, 8.0, 68.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

// Realistic 4-point Hubble/Webb diffraction spikes (signature Astra hero stars)
const SPIKE_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 p = (gl_PointCoord - vec2(0.5)) * 2.0; // -1..1
    float r = length(p);
    if (r > 1.0) discard;

    // Bright crisp stellar core
    float core = exp(-r * r * 36.0);
    float softGlow = exp(-r * 5.2) * 0.28;

    // Razor-thin horizontal & vertical 4-point diffraction flares
    float hSpike = exp(-abs(p.y) * 28.0) * exp(-abs(p.x) * 3.1) * 0.92;
    float vSpike = exp(-abs(p.x) * 28.0) * exp(-abs(p.y) * 3.1) * 0.92;

    // Subtle secondary diagonal glints
    float d1 = abs(p.x + p.y) * 0.7071;
    float d2 = abs(p.x - p.y) * 0.7071;
    float diag = (exp(-d1 * 34.0) + exp(-d2 * 34.0)) * exp(-r * 6.5) * 0.18;

    float radialMask = smoothstep(1.0, 0.2, r);
    float intensity = clamp((core + softGlow + hSpike + vSpike + diag) * radialMask, 0.0, 1.0);

    vec3 finalColor = mix(vColor, vec3(1.0), clamp(core + (hSpike + vSpike) * 0.5, 0.0, 1.0));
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

    // Subtle monochrome-silver + faint ice-blue starlight palette (authentic Astra aesthetic)
    const starPalette = [
      new THREE.Color('#ffffff'),
      new THREE.Color('#f1f5f9'),
      new THREE.Color('#dbeafe'),
      new THREE.Color('#bae6fd'),
      new THREE.Color('#cbd5e1'),
      new THREE.Color('#fef9c3'), // rare warm ivory star
    ];

    // -------------------------------------------------------------------------
    // 1. SCULPTED 3D SPIRAL STARDUST RIBBONS (GPT-6 Astra Signature Spiral)
    // -------------------------------------------------------------------------
    const spiralGroup = new THREE.Group();
    // Slight artistic offset & tilt so it frames the page naturally in 3D space
    spiralGroup.position.set(0, 1.5, -10);
    spiralGroup.rotation.set(0.28, -0.12, 0.15);
    rootGroup.add(spiralGroup);

    const spiralCount = isMobile ? 2200 : 4800;
    const spPos = new Float32Array(spiralCount * 3);
    const spCol = new Float32Array(spiralCount * 3);
    const spSize = new Float32Array(spiralCount);
    const spPhase = new Float32Array(spiralCount);
    const spSpeed = new Float32Array(spiralCount);
    const spOpacity = new Float32Array(spiralCount);

    const arms = 3;
    const maxRadius = isMobile ? 21 : 27;

    for (let i = 0; i < spiralCount; i++) {
      const i3 = i * 3;
      const isCoreCluster = i < spiralCount * 0.14;

      if (isCoreCluster) {
        // Dense radiant white galactic nucleus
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
        // Tightly woven luminous logarithmic spiral streams
        const armIdx = i % arms;
        const t = Math.pow(Math.random(), 1.18); // 0..1 from core outward
        const radius = 1.6 + t * maxRadius;

        // Multi-turn graceful spiral sweep
        const spiralAngle = (armIdx * Math.PI * 2) / arms + t * 5.4;

        // Tight ribbon width near core, gently fanning stardust outward
        const ribbonTightness = 0.08 + t * 0.28;
        const radialScatter = (Math.random() - 0.5) * (0.6 + t * 2.8);
        const angleScatter = (Math.random() - 0.5) * ribbonTightness;

        // Sub-filament double strand for extra photographic realism
        const strandOffset = i % 2 === 0 ? 0.12 : -0.12;
        const angle = spiralAngle + angleScatter + strandOffset * (1.0 - t * 0.5);
        const rFinal = Math.max(0.8, radius + radialScatter);

        // True 3D thickness along Z so tilting the camera reveals volumetric spiral depth
        const zDepth = (Math.random() - 0.5) * (1.4 + t * 5.2);

        spPos[i3] = Math.cos(angle) * rFinal;
        spPos[i3 + 1] = Math.sin(angle) * rFinal;
        spPos[i3 + 2] = zDepth;

        // Mostly silver-white with faint cool ice-blue outer stardust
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

        // Realistic power-law star sizes: thousands of fine dust motes + occasional crisp stars
        const isBrightPinpoint = Math.random() < 0.09;
        spSize[i] = isBrightPinpoint
          ? 2.6 + Math.random() * 2.4
          : 0.9 + Math.random() * 1.5;

        // Fade softly at the very outer tips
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

    const spiralMat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERTEX_SHADER,
      fragmentShader: STAR_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: dpr },
      },
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const spiralPoints = new THREE.Points(spiralGeo, spiralMat);
    spiralGroup.add(spiralPoints);

    // -------------------------------------------------------------------------
    // 2. HERO STARS WITH 4-POINT DIFFRACTION SPIKES (Along Spiral Arms)
    // -------------------------------------------------------------------------
    const spikeCount = isMobile ? 12 : 22;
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
      hkPos[i3 + 2] = (Math.random() - 0.5) * 3.0;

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
      },
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const spikeStars = new THREE.Points(spikeGeo, spikeMat);
    spiralGroup.add(spikeStars);

    // Tight, realistic white-silver galactic core glow sprite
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
    // 3. DEEP-FIELD BACKGROUND STARFIELD (Crisp distant pinpoint stars)
    // -------------------------------------------------------------------------
    const bgCount = isMobile ? 850 : 1900;
    const bgPos = new Float32Array(bgCount * 3);
    const bgCol = new Float32Array(bgCount * 3);
    const bgSize = new Float32Array(bgCount);
    const bgPhase = new Float32Array(bgCount);
    const bgSpeed = new Float32Array(bgCount);
    const bgOpacity = new Float32Array(bgCount);

    for (let i = 0; i < bgCount; i++) {
      const i3 = i * 3;
      const spreadX = 115;
      const spreadY = 78;
      bgPos[i3] = (Math.random() - 0.5) * spreadX;
      bgPos[i3 + 1] = (Math.random() - 0.5) * spreadY;
      bgPos[i3 + 2] = -25 - Math.random() * 85;

      const c = starPalette[i % starPalette.length];
      bgCol[i3] = c.r;
      bgCol[i3 + 1] = c.g;
      bgCol[i3 + 2] = c.b;

      bgSize[i] = 0.85 + Math.pow(Math.random(), 2.6) * 2.4;
      bgPhase[i] = Math.random() * Math.PI * 2;
      bgSpeed[i] = 0.4 + Math.random() * 1.2;
      bgOpacity[i] = 0.16 + Math.pow(Math.random(), 2.0) * 0.42;
    }

    const bgGeo = new THREE.BufferGeometry();
    bgGeo.setAttribute('position', new THREE.BufferAttribute(bgPos, 3));
    bgGeo.setAttribute('color', new THREE.BufferAttribute(bgCol, 3));
    bgGeo.setAttribute('aSize', new THREE.BufferAttribute(bgSize, 1));
    bgGeo.setAttribute('aPhase', new THREE.BufferAttribute(bgPhase, 1));
    bgGeo.setAttribute('aSpeed', new THREE.BufferAttribute(bgSpeed, 1));
    bgGeo.setAttribute('aOpacity', new THREE.BufferAttribute(bgOpacity, 1));

    const bgMat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERTEX_SHADER,
      fragmentShader: STAR_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: dpr },
      },
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const bgStars = new THREE.Points(bgGeo, bgMat);
    rootGroup.add(bgStars);

    // Smooth inertial camera & parallax state
    let targetMouseX = 0;
    let targetMouseY = 0;
    let currentMouseX = 0;
    let currentMouseY = 0;
    let targetScrollRatio = 0;
    let currentScrollRatio = 0;

    let animationFrameId = 0;
    let isPaused = document.hidden;
    let isProcessingHeavy = false;
    const clock = new THREE.Clock();

    const updateScroll = () => {
      const maxScroll = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight
      );
      targetScrollRatio = Math.min(1, Math.max(0, (window.scrollY || 0) / maxScroll));
    };

    const handleMouseMove = (e: MouseEvent) => {
      targetMouseX = (e.clientX / window.innerWidth) * 2 - 1;
      targetMouseY = -((e.clientY / window.innerHeight) * 2 - 1);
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

      spiralMat.uniforms.uTime.value = elapsed;
      spikeMat.uniforms.uTime.value = elapsed;
      bgMat.uniforms.uTime.value = elapsed;

      // Silky, frame-rate-independent inertial damping
      const ease = 1 - Math.exp(-2.4 * dt);
      const scrollEase = 1 - Math.exp(-3.0 * dt);

      currentMouseX += (targetMouseX - currentMouseX) * ease;
      currentMouseY += (targetMouseY - currentMouseY) * ease;
      currentScrollRatio += (targetScrollRatio - currentScrollRatio) * scrollEase;

      // Majestic, slow galactic spiral rotation
      spiralPoints.rotation.z -= dt * 0.032;
      spikeStars.rotation.z -= dt * 0.032;

      // Subtle 3D tilt of the spiral plane in response to cursor
      spiralGroup.rotation.x = 0.28 - currentMouseY * 0.14;
      spiralGroup.rotation.y = -0.12 + currentMouseX * 0.16;

      // Calm forward depth glide on scroll
      camera.position.x = currentMouseX * 2.4;
      camera.position.y = currentMouseY * 1.6 - currentScrollRatio * 2.5;
      camera.position.z = 52 - currentScrollRatio * 12;
      camera.lookAt(0, -currentScrollRatio * 1.5, -14);

      // Faint background starfield counter-drift for true 3D depth separation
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
      <div className="absolute inset-0 bg-radial-vignette pointer-events-none" />
    </div>
  );
};
