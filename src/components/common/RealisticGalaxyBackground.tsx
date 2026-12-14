'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

function createSoftStarTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    grad.addColorStop(0.16, 'rgba(241, 245, 249, 0.55)');
    grad.addColorStop(0.45, 'rgba(148, 163, 184, 0.12)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function createNebulaCloudTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size / 2;
    // Layered off-center soft clouds for organic, non-geometric cosmic dust
    const blobs = [
      { x: half, y: half, r: half, a: 0.28 },
      { x: half - 28, y: half - 18, r: half * 0.72, a: 0.2 },
      { x: half + 32, y: half + 20, r: half * 0.65, a: 0.18 },
      { x: half + 12, y: half - 30, r: half * 0.55, a: 0.14 },
    ];
    for (const b of blobs) {
      const grad = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
      grad.addColorStop(0, `rgba(255, 255, 255, ${b.a})`);
      grad.addColorStop(0.45, `rgba(200, 220, 255, ${b.a * 0.35})`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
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
        antialias: false,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const isMobile = window.innerWidth < 768;
    const dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.25 : 1.5);
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setClearColor(0x03050a, 1);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x03050a, 0.012);

    const camera = new THREE.PerspectiveCamera(
      52,
      window.innerWidth / window.innerHeight,
      0.5,
      240
    );
    camera.position.set(0, 1.5, 48);

    const starTexture = createSoftStarTexture();
    const nebulaTexture = createNebulaCloudTexture();

    const cosmosGroup = new THREE.Group();
    scene.add(cosmosGroup);

    // 1. REALISTIC DEEP-FIELD STARFIELD (Three physical depth layers, natural star temperatures, low luminance)
    const totalStars = isMobile ? 900 : 2200;
    const positions = new Float32Array(totalStars * 3);
    const colors = new Float32Array(totalStars * 3);

    // Realistic astronomical star color temperatures (muted, never neon)
    const starTemps = [
      new THREE.Color('#cbd5e1'), // neutral cool white
      new THREE.Color('#94a3b8'), // dim distant star
      new THREE.Color('#bae6fd'), // faint blue-white giant
      new THREE.Color('#e2e8f0'), // soft white
      new THREE.Color('#fde68a'), // faint warm K-type star
    ];

    for (let i = 0; i < totalStars; i++) {
      const i3 = i * 3;
      if (i < totalStars * 0.55) {
        // Distant tilted Milky Way / spiral dust band
        const arm = i % 2;
        const radius = 6 + Math.pow(Math.random(), 1.6) * 78;
        const twist = radius * 0.11;
        const angle = arm * Math.PI + twist + (Math.random() - 0.5) * 1.15;
        const verticalSpread = (Math.random() - 0.5) * (10 * (1 - radius / 110) + 4);

        positions[i3] = Math.cos(angle) * radius;
        positions[i3 + 1] = verticalSpread * 0.85 - 2;
        positions[i3 + 2] = Math.sin(angle) * radius - 26;
      } else {
        // Wide volumetric deep-space field
        const r = 18 + Math.random() * 95;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        positions[i3] = r * Math.sin(phi) * Math.cos(theta);
        positions[i3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.72;
        positions[i3 + 2] = r * Math.cos(phi) - 22;
      }

      const baseColor = starTemps[i % starTemps.length];
      // Natural brightness distribution (most stars faint, very few bright)
      const brightness = 0.25 + Math.pow(Math.random(), 2.8) * 0.6;
      colors[i3] = baseColor.r * brightness;
      colors[i3 + 1] = baseColor.g * brightness;
      colors[i3 + 2] = baseColor.b * brightness;
    }

    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const starMaterial = new THREE.PointsMaterial({
      size: isMobile ? 0.65 : 0.78,
      map: starTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const starField = new THREE.Points(starGeometry, starMaterial);
    starField.rotation.x = 0.32;
    starField.rotation.z = -0.14;
    cosmosGroup.add(starField);

    // 2. SUBTLE VOLUMETRIC COSMIC NEBULA CLOUDS (Real depth layers, very dark & restrained)
    const nebulaGroup = new THREE.Group();
    cosmosGroup.add(nebulaGroup);

    const nebulaSpecs = [
      { x: -24, y: 10, z: -48, scale: 72, color: 0x0c2d57, opacity: 0.16 },
      { x: 28, y: -8, z: -56, scale: 80, color: 0x1e1b4b, opacity: 0.14 },
      { x: 0, y: 4, z: -64, scale: 90, color: 0x0f3057, opacity: 0.12 },
      { x: -16, y: -14, z: -38, scale: 54, color: 0x0b2545, opacity: 0.11 },
      { x: 20, y: 16, z: -42, scale: 58, color: 0x172554, opacity: 0.1 },
    ];

    const nebulaMaterials: THREE.SpriteMaterial[] = [];
    for (const spec of nebulaSpecs) {
      const mat = new THREE.SpriteMaterial({
        map: nebulaTexture,
        color: spec.color,
        transparent: true,
        opacity: spec.opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(spec.x, spec.y, spec.z);
      sprite.scale.set(spec.scale, spec.scale * 0.7, 1);
      nebulaGroup.add(sprite);
      nebulaMaterials.push(mat);
    }

    // Smooth, inertial camera state (zero jarring motion)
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
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, w < 768 ? 1.25 : 1.5));
      renderer.setSize(w, h);
    };

    const renderFrame = () => {
      if (isPaused || isProcessingHeavy) {
        animationFrameId = 0;
        return;
      }

      const dt = Math.min(clock.getDelta(), 0.05);
      // Frame-rate independent exponential smoothing for cinematic, weighted motion
      const ease = 1 - Math.exp(-2.8 * dt);
      const scrollEase = 1 - Math.exp(-3.5 * dt);

      currentMouseX += (targetMouseX - currentMouseX) * ease;
      currentMouseY += (targetMouseY - currentMouseY) * ease;
      currentScrollRatio += (targetScrollRatio - currentScrollRatio) * scrollEase;

      // Subtle, realistic 3D parallax & calm forward depth glide on scroll
      camera.position.x = currentMouseX * 2.6;
      camera.position.y = 1.5 + currentMouseY * 1.8 - currentScrollRatio * 3.2;
      camera.position.z = 48 - currentScrollRatio * 14;
      camera.lookAt(currentMouseX * 0.6, -currentScrollRatio * 2.2, -30);

      // Majestic, barely perceptible deep-space rotation
      starField.rotation.y += dt * 0.0085;
      nebulaGroup.rotation.z += dt * 0.003;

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

      starGeometry.dispose();
      starMaterial.dispose();
      nebulaMaterials.forEach((m) => m.dispose());
      starTexture.dispose();
      nebulaTexture.dispose();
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
        <div className="w-full h-full bg-[#03050a]" />
      )}
      <div className="absolute inset-0 bg-radial-vignette pointer-events-none" />
    </div>
  );
};
