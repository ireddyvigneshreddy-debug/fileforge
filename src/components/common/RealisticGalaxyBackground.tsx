'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

function createGlowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      0,
      size / 2,
      size / 2,
      size / 2
    );
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.22, 'rgba(224, 242, 254, 0.85)');
    grad.addColorStop(0.55, 'rgba(56, 189, 248, 0.25)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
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
        antialias: window.innerWidth >= 768,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const isMobile = window.innerWidth < 768;
    const dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.25 : 1.75);
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setClearColor(0x040711, 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x040711, 0.011);

    const camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / window.innerHeight,
      0.1,
      260
    );
    camera.position.set(0, 2.5, 42);

    // Dynamic 3D Lighting
    const ambientLight = new THREE.AmbientLight(0x3b82f6, 0.65);
    scene.add(ambientLight);

    const cyanLight = new THREE.PointLight(0x06b6d4, 55, 110, 1.4);
    cyanLight.position.set(16, 12, 18);
    scene.add(cyanLight);

    const purpleLight = new THREE.PointLight(0x8b5cf6, 50, 110, 1.4);
    purpleLight.position.set(-18, -10, 12);
    scene.add(purpleLight);

    const emeraldLight = new THREE.PointLight(0x10b981, 32, 95, 1.5);
    emeraldLight.position.set(0, 18, -12);
    scene.add(emeraldLight);

    const worldGroup = new THREE.Group();
    scene.add(worldGroup);

    const glowTexture = createGlowTexture();

    // 1. VOLUMETRIC 3D SPIRAL GALAXY + DEEP STARFIELD
    const starCount = isMobile ? 1200 : 3200;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);

    const palette = [
      new THREE.Color('#38bdf8'), // cyan
      new THREE.Color('#60a5fa'), // blue
      new THREE.Color('#818cf8'), // indigo
      new THREE.Color('#c084fc'), // purple
      new THREE.Color('#34d399'), // emerald
      new THREE.Color('#fef3c7'), // warm core starlight
    ];

    for (let i = 0; i < starCount; i++) {
      const i3 = i * 3;
      if (i < starCount * 0.62) {
        // 3D spiral galaxy arms
        const arm = i % 3;
        const radius = 4 + Math.pow(Math.random(), 1.35) * 68;
        const spin = radius * 0.14;
        const angle = (arm * Math.PI * 2) / 3 + spin + (Math.random() - 0.5) * 0.85;
        const spreadY = (Math.random() - 0.5) * (14 * (1 - radius / 90) + 3);

        starPositions[i3] = Math.cos(angle) * radius;
        starPositions[i3 + 1] = spreadY;
        starPositions[i3 + 2] = Math.sin(angle) * radius - 14;

        const c = radius < 16 ? palette[5] : palette[i % 4];
        starColors[i3] = c.r;
        starColors[i3 + 1] = c.g;
        starColors[i3 + 2] = c.b;
      } else {
        // Deep 3D warp tunnel starfield along Z-axis
        const r = 10 + Math.random() * 75;
        const theta = Math.random() * Math.PI * 2;
        starPositions[i3] = Math.cos(theta) * r;
        starPositions[i3 + 1] = Math.sin(theta) * r;
        starPositions[i3 + 2] = (Math.random() - 0.5) * 190 - 20;

        const c = palette[i % palette.length];
        starColors[i3] = c.r;
        starColors[i3 + 1] = c.g;
        starColors[i3 + 2] = c.b;
      }
    }

    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    starGeometry.setAttribute('color', new THREE.BufferAttribute(starColors, 3));

    const starMaterial = new THREE.PointsMaterial({
      size: isMobile ? 0.95 : 1.15,
      map: glowTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const starField = new THREE.Points(starGeometry, starMaterial);
    worldGroup.add(starField);

    // 2. HOLOGRAPHIC 3D ORBITAL RINGS
    const ringGroup = new THREE.Group();
    ringGroup.position.set(0, 1, -18);
    worldGroup.add(ringGroup);

    const ringConfigs = [
      { radius: 22, tube: 0.06, color: 0x38bdf8, opacity: 0.28, rx: 1.18, ry: 0.25 },
      { radius: 31, tube: 0.05, color: 0x8b5cf6, opacity: 0.22, rx: 1.35, ry: -0.45 },
      { radius: 42, tube: 0.045, color: 0x10b981, opacity: 0.16, rx: 1.05, ry: 0.65 },
    ];

    const ringMeshes: THREE.Mesh[] = [];
    const disposableGeometries: THREE.BufferGeometry[] = [starGeometry];
    const disposableMaterials: THREE.Material[] = [starMaterial];

    for (const cfg of ringConfigs) {
      const geo = new THREE.TorusGeometry(cfg.radius, cfg.tube, 12, 120);
      const mat = new THREE.MeshBasicMaterial({
        color: cfg.color,
        transparent: true,
        opacity: cfg.opacity,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.set(cfg.rx, cfg.ry, 0);
      ringGroup.add(mesh);
      ringMeshes.push(mesh);
      disposableGeometries.push(geo);
      disposableMaterials.push(mat);
    }

    // 3. FLOATING 3D CRYSTAL / FILE SHARDS IN SPACE
    interface FloatingShard {
      mesh: THREE.Mesh;
      basePos: THREE.Vector3;
      rotSpeed: THREE.Vector3;
      floatSpeed: number;
      floatPhase: number;
    }

    const shards: FloatingShard[] = [];
    const shardCount = isMobile ? 10 : 26;
    const shardGeos = [
      new THREE.OctahedronGeometry(1.15, 0),
      new THREE.IcosahedronGeometry(1.0, 0),
      new THREE.BoxGeometry(1.4, 1.85, 0.12), // 3D glass document slate
    ];
    shardGeos.forEach((g) => disposableGeometries.push(g));

    const shardColors = [0x38bdf8, 0x3b82f6, 0x8b5cf6, 0x10b981, 0xf43f5e];
    const shardMats = shardColors.map((col) => {
      const mat = new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 0.35,
        metalness: 0.72,
        roughness: 0.18,
        transparent: true,
        opacity: 0.32,
        wireframe: false,
      });
      disposableMaterials.push(mat);
      return mat;
    });

    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.24,
      wireframe: true,
    });
    disposableMaterials.push(wireMat);

    for (let i = 0; i < shardCount; i++) {
      const geo = shardGeos[i % shardGeos.length];
      const mat = i % 4 === 0 ? wireMat : shardMats[i % shardMats.length];
      const mesh = new THREE.Mesh(geo, mat);

      // Place shards around the periphery so center text stays crisp
      const angle = (i / shardCount) * Math.PI * 2 + Math.random() * 0.4;
      const dist = 16 + Math.random() * 34;
      const x = Math.cos(angle) * dist;
      const y = (Math.random() - 0.5) * 32;
      const z = -65 + Math.random() * 88;

      const scale = 0.55 + Math.random() * 1.15;
      mesh.scale.setScalar(scale);
      mesh.position.set(x, y, z);
      mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      worldGroup.add(mesh);

      shards.push({
        mesh,
        basePos: new THREE.Vector3(x, y, z),
        rotSpeed: new THREE.Vector3(
          (Math.random() - 0.5) * 0.45,
          (Math.random() - 0.5) * 0.55,
          (Math.random() - 0.5) * 0.35
        ),
        floatSpeed: 0.45 + Math.random() * 0.7,
        floatPhase: Math.random() * Math.PI * 2,
      });
    }

    // 4. 3D PERSPECTIVE CYBER HORIZON GRID (Deep Below)
    const gridHelper = new THREE.GridHelper(180, 48, 0x06b6d4, 0x1e3a8a);
    gridHelper.position.set(0, -24, -20);
    const gridMats = Array.isArray(gridHelper.material)
      ? gridHelper.material
      : [gridHelper.material];
    gridMats.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.16;
      disposableMaterials.push(m);
    });
    disposableGeometries.push(gridHelper.geometry);
    worldGroup.add(gridHelper);

    // Interactive state
    let targetMouseX = 0;
    let targetMouseY = 0;
    let currentMouseX = 0;
    let currentMouseY = 0;
    let targetScrollRatio = 0;
    let currentScrollRatio = 0;
    let scrollVelocity = 0;
    let lastScrollY = window.scrollY || 0;

    let animationFrameId = 0;
    let isPaused = document.hidden;
    let isProcessingHeavy = false;
    const clock = new THREE.Clock();

    const updateScroll = () => {
      const maxScroll = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight
      );
      const y = window.scrollY || 0;
      const delta = Math.abs(y - lastScrollY);
      lastScrollY = y;
      scrollVelocity = Math.min(2.5, scrollVelocity + delta * 0.004);
      targetScrollRatio = Math.min(1, Math.max(0, y / maxScroll));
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
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, w < 768 ? 1.25 : 1.75));
      renderer.setSize(w, h);
    };

    const renderFrame = () => {
      if (isPaused || isProcessingHeavy) {
        animationFrameId = 0;
        return;
      }

      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();

      // Smoothly damp mouse & scroll
      currentMouseX += (targetMouseX - currentMouseX) * 0.045;
      currentMouseY += (targetMouseY - currentMouseY) * 0.045;
      currentScrollRatio += (targetScrollRatio - currentScrollRatio) * 0.06;
      scrollVelocity *= 0.92;

      // Scroll-driven 3D camera fly-through (dive deeper into Z-space as you scroll)
      const camZ = 42 - currentScrollRatio * 26;
      const camY = 2.5 - currentScrollRatio * 5.5 + currentMouseY * 3.8;
      const camX = currentMouseX * 5.2 + Math.sin(elapsed * 0.25) * 1.1;

      camera.position.set(camX, camY, camZ);
      camera.lookAt(
        currentMouseX * 2.2,
        -currentScrollRatio * 3.5 + currentMouseY * 1.6,
        -22 - currentScrollRatio * 14
      );
      camera.rotation.z = -currentMouseX * 0.045;

      // Subtle warp-speed spin on galaxy & rings
      const warpFactor = 1 + scrollVelocity * 2.2;
      starField.rotation.y += dt * 0.032 * warpFactor;
      starField.rotation.z += dt * 0.008;

      ringMeshes[0].rotation.z += dt * 0.14 * warpFactor;
      ringMeshes[1].rotation.z -= dt * 0.1 * warpFactor;
      ringMeshes[2].rotation.z += dt * 0.07 * warpFactor;

      // Orbit dynamic point lights for living reflections on 3D shards
      cyanLight.position.x = Math.cos(elapsed * 0.45) * 24;
      cyanLight.position.z = Math.sin(elapsed * 0.45) * 20 + 8;
      purpleLight.position.x = Math.sin(elapsed * 0.35) * -26;
      purpleLight.position.y = Math.cos(elapsed * 0.4) * 14;

      // Animate floating 3D shards
      for (let i = 0; i < shards.length; i++) {
        const s = shards[i];
        s.mesh.rotation.x += s.rotSpeed.x * dt;
        s.mesh.rotation.y += s.rotSpeed.y * dt;
        s.mesh.rotation.z += s.rotSpeed.z * dt;
        s.mesh.position.y =
          s.basePos.y + Math.sin(elapsed * s.floatSpeed + s.floatPhase) * 1.6;
      }

      // Subtle grid glide
      gridHelper.position.z = -20 + ((elapsed * 2.4 + currentScrollRatio * 24) % 7.5);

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

    // Paint initial frame immediately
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

      disposableGeometries.forEach((g) => g.dispose());
      disposableMaterials.forEach((m) => m.dispose());
      glowTexture.dispose();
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
        <div className="w-full h-full bg-gradient-to-b from-[#040711] via-[#091224] to-[#040711]" />
      )}
      <div className="absolute inset-0 bg-radial-vignette pointer-events-none" />
    </div>
  );
};
