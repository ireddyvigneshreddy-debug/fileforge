'use client';

import React, { useEffect, useRef, useState } from 'react';

interface Star {
  radius: number;
  angle: number;
  speed: number;
  z: number;
  size: number;
  alpha: number;
  colorIdx: number;
}

interface ShootingStar {
  x: number;
  y: number;
  length: number;
  speed: number;
  angle: number;
  alpha: number;
  active: boolean;
}

const STAR_PALETTE = [
  'rgba(255, 246, 224, 0.38)',
  'rgba(253, 230, 176, 0.30)',
  'rgba(56, 189, 248, 0.28)',
  'rgba(96, 165, 250, 0.26)',
  'rgba(129, 140, 248, 0.25)',
  'rgba(192, 132, 252, 0.24)',
];

export const RealisticGalaxyBackground: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let animationFrameId = 0;
    let isPaused = document.hidden;
    let isProcessingHeavy = false;
    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let targetTiltX = 0;
    let targetTiltY = 0;
    let currentTiltX = 0;
    let currentTiltY = 0;

    // Offscreen cache for static space backdrop + distant stars + radial nebulae
    const backdropCanvas = document.createElement('canvas');
    const backdropCtx = backdropCanvas.getContext('2d', { alpha: false });

    let screenW = window.innerWidth;
    let screenH = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, screenW < 768 ? 1 : 1.5);
    let galaxyMaxRadius = Math.max(screenW, screenH) * 0.55;

    const renderStaticBackdrop = () => {
      if (!backdropCtx) return;
      backdropCanvas.width = Math.max(1, Math.floor(screenW * dpr));
      backdropCanvas.height = Math.max(1, Math.floor(screenH * dpr));
      backdropCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      backdropCtx.fillStyle = '#060a14';
      backdropCtx.fillRect(0, 0, screenW, screenH);

      const cx = screenW * 0.5;
      const cy = screenH * 0.44;

      const neb1 = backdropCtx.createRadialGradient(cx - 60, cy - 30, 30, cx - 60, cy - 30, galaxyMaxRadius * 0.85);
      neb1.addColorStop(0, 'rgba(6, 182, 212, 0.07)');
      neb1.addColorStop(0.45, 'rgba(59, 130, 246, 0.035)');
      neb1.addColorStop(1, 'rgba(6, 10, 20, 0)');
      backdropCtx.fillStyle = neb1;
      backdropCtx.fillRect(0, 0, screenW, screenH);

      const neb2 = backdropCtx.createRadialGradient(cx + 90, cy + 50, 20, cx + 90, cy + 50, galaxyMaxRadius * 0.7);
      neb2.addColorStop(0, 'rgba(217, 70, 239, 0.045)');
      neb2.addColorStop(0.5, 'rgba(147, 51, 234, 0.02)');
      neb2.addColorStop(1, 'rgba(6, 10, 20, 0)');
      backdropCtx.fillStyle = neb2;
      backdropCtx.fillRect(0, 0, screenW, screenH);

      const core = backdropCtx.createRadialGradient(cx, cy, 0, cx, cy, galaxyMaxRadius * 0.36);
      core.addColorStop(0, 'rgba(255, 248, 235, 0.28)');
      core.addColorStop(0.18, 'rgba(254, 235, 200, 0.14)');
      core.addColorStop(0.42, 'rgba(56, 189, 248, 0.05)');
      core.addColorStop(1, 'rgba(6, 10, 20, 0)');
      backdropCtx.fillStyle = core;
      backdropCtx.fillRect(0, 0, screenW, screenH);

      // Static distant stars
      const bgCount = screenW < 768 ? 90 : 160;
      for (let i = 0; i < bgCount; i++) {
        const x = Math.random() * screenW;
        const y = Math.random() * screenH;
        const s = 0.7 + Math.random() * 1.1;
        const a = (0.14 + Math.random() * 0.25).toFixed(2);
        backdropCtx.fillStyle = `rgba(226, 232, 240, ${a})`;
        backdropCtx.fillRect(x, y, s, s);
      }
    };

    const handleMouseMove = (e: MouseEvent) => {
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      targetTiltX = nx * 0.14;
      targetTiltY = ny * 0.10;
    };

    const handleResize = () => {
      if (!canvas) return;
      screenW = window.innerWidth;
      screenH = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, screenW < 768 ? 1 : 1.5);
      galaxyMaxRadius = Math.max(screenW, screenH) * 0.55;
      canvas.width = Math.max(1, Math.floor(screenW * dpr));
      canvas.height = Math.max(1, Math.floor(screenH * dpr));
      canvas.style.width = `${screenW}px`;
      canvas.style.height = `${screenH}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderStaticBackdrop();
    };

    handleResize();

    const starCount = screenW < 768 ? 420 : 950;
    const armsCount = 3;
    const galaxyStars: Star[] = [];

    for (let i = 0; i < starCount; i++) {
      const rRatio = Math.pow(Math.random(), 1.65);
      const radius = 12 + rRatio * galaxyMaxRadius;
      const armIndex = i % armsCount;
      const armAngleOffset = (armIndex * 2 * Math.PI) / armsCount;
      const spiralTwist = Math.log(radius / 12 + 1) * 3.0;
      const dispersion = (Math.random() - 0.5) * (0.34 + (radius / galaxyMaxRadius) * 0.45);
      const angle = armAngleOffset + spiralTwist + dispersion;
      const diskThickness = (1 - radius / galaxyMaxRadius) * 55 + 14;
      const z = (Math.random() - 0.5) * diskThickness;
      const speed = (0.0014 / Math.pow(radius / 20, 0.46)) * (0.85 + Math.random() * 0.3);
      const isCore = radius < galaxyMaxRadius * 0.22;
      const colorIdx = isCore ? (i % 2) : 2 + (i % (STAR_PALETTE.length - 2));
      const size = Math.random() < 0.15 ? 1.7 : 1.05;

      galaxyStars.push({
        radius,
        angle,
        speed,
        z,
        size,
        alpha: isCore ? 0.38 : 0.26,
        colorIdx,
      });
    }

    const shootingStars: ShootingStar[] = [];
    let nextShootingStarTime = performance.now() + 5000;
    const BASE_TILT_X = 1.08;
    const BASE_TILT_Z = 0.38;
    let lastTime = performance.now();
    const bucketCoords: number[][] = STAR_PALETTE.map(() => []);

    const drawFrame = (time: number, advance: boolean) => {
      const dt = Math.min((time - lastTime) / 1000, 0.05);
      lastTime = time;

      if (advance) {
        currentTiltX += (targetTiltX - currentTiltX) * 0.04;
        currentTiltY += (targetTiltY - currentTiltY) * 0.04;
      }

      const tiltX = BASE_TILT_X + currentTiltY;
      const tiltZ = BASE_TILT_Z + currentTiltX;
      const centerX = screenW * 0.5;
      const centerY = screenH * 0.44;

      // Blit cached backdrop in a single GPU copy
      ctx.drawImage(backdropCanvas, 0, 0, screenW, screenH);

      const cosX = Math.cos(tiltX);
      const sinX = Math.sin(tiltX);
      const cosZ = Math.cos(tiltZ);
      const sinZ = Math.sin(tiltZ);
      const fov = 850;

      for (let b = 0; b < bucketCoords.length; b++) bucketCoords[b].length = 0;

      for (let i = 0; i < galaxyStars.length; i++) {
        const star = galaxyStars[i];
        if (advance) {
          star.angle += star.speed * (dt * 60);
        }

        const rawX = Math.cos(star.angle) * star.radius;
        const rawY = Math.sin(star.angle) * star.radius;
        const rotX = rawX * cosZ - rawY * sinZ;
        const rotY = rawX * sinZ + rawY * cosZ;
        const tiltedY = rotY * cosX - star.z * sinX;
        const tiltedZ = rotY * sinX + star.z * cosX;

        const depth = fov / (fov + tiltedZ);
        const screenX = centerX + rotX * depth;
        const screenY = centerY + tiltedY * depth;

        if (screenX >= -4 && screenX <= screenW + 4 && screenY >= -4 && screenY <= screenH + 4) {
          const coords = bucketCoords[star.colorIdx];
          coords.push(screenX, screenY, Math.max(0.8, star.size * depth));
        }
      }

      // Draw batched by palette color (only 6 fillStyle calls instead of 1,800!)
      for (let b = 0; b < bucketCoords.length; b++) {
        const coords = bucketCoords[b];
        if (coords.length === 0) continue;
        ctx.fillStyle = STAR_PALETTE[b];
        for (let k = 0; k < coords.length; k += 3) {
          const s = coords[k + 2];
          ctx.fillRect(coords[k], coords[k + 1], s, s);
        }
      }

      if (advance) {
        if (time > nextShootingStarTime) {
          shootingStars.push({
            x: Math.random() * screenW * 0.7 + screenW * 0.15,
            y: Math.random() * screenH * 0.35,
            length: 50 + Math.random() * 65,
            speed: 9 + Math.random() * 6,
            angle: Math.PI / 4 + (Math.random() - 0.5) * 0.25,
            alpha: 0.45,
            active: true,
          });
          nextShootingStarTime = time + 7000 + Math.random() * 8000;
        }

        for (let i = shootingStars.length - 1; i >= 0; i--) {
          const ms = shootingStars[i];
          ms.x += Math.cos(ms.angle) * ms.speed;
          ms.y += Math.sin(ms.angle) * ms.speed;
          ms.alpha -= 0.012;

          if (ms.alpha <= 0 || ms.x > screenW + 100 || ms.y > screenH + 100) {
            shootingStars.splice(i, 1);
            continue;
          }

          const tailX = ms.x - Math.cos(ms.angle) * ms.length;
          const tailY = ms.y - Math.sin(ms.angle) * ms.length;
          const grad = ctx.createLinearGradient(tailX, tailY, ms.x, ms.y);
          grad.addColorStop(0, 'rgba(56, 189, 248, 0)');
          grad.addColorStop(1, `rgba(255, 255, 255, ${(ms.alpha * 0.45).toFixed(2)})`);
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(tailX, tailY);
          ctx.lineTo(ms.x, ms.y);
          ctx.stroke();
        }
      }
    };

    const scheduleNext = () => {
      if (isPaused || isProcessingHeavy || prefersReducedMotion) return;
      animationFrameId = requestAnimationFrame(render);
    };

    const render = (time: number) => {
      if (isPaused || isProcessingHeavy) {
        animationFrameId = 0;
        return;
      }
      drawFrame(time, true);
      scheduleNext();
    };

    const handleVisibility = () => {
      isPaused = document.hidden;
      if (!isPaused && !isProcessingHeavy && !prefersReducedMotion && !animationFrameId) {
        lastTime = performance.now();
        scheduleNext();
      }
    };

    const handleProcessingToggle = (e: Event) => {
      const active = Boolean((e as CustomEvent<{ active?: boolean }>).detail?.active);
      isProcessingHeavy = active;
      if (!active && !isPaused && !prefersReducedMotion && !animationFrameId) {
        lastTime = performance.now();
        scheduleNext();
      }
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('fileforge:processing', handleProcessingToggle);

    // Paint initial frame immediately
    drawFrame(performance.now(), false);
    if (!prefersReducedMotion && !isPaused) {
      scheduleNext();
    }

    return () => {
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('fileforge:processing', handleProcessingToggle);
    };
  }, [mounted]);

  if (!mounted) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-0 overflow-hidden select-none transition-opacity duration-500"
      style={{ opacity: 0.72 }}
    >
      <canvas ref={canvasRef} className="block w-full h-full" />
      <div className="absolute inset-0 bg-radial-vignette pointer-events-none" />
    </div>
  );
};
