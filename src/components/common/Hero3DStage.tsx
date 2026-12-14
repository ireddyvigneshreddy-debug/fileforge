'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import * as THREE from 'three';
import {
  Camera,
  FileText,
  Lock,
  Sparkles,
  Zap,
  ArrowRight,
  Shield,
  Scan,
  Cpu,
} from 'lucide-react';
import { TOOLS } from '@/lib/tools-registry';

interface ForgeCore3DProps {
  activeSlate: number | null;
  pointer: { x: number; y: number };
}

const ForgeCore3D: React.FC<ForgeCore3DProps> = ({ activeSlate, pointer }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({ activeSlate, pointer });

  useEffect(() => {
    stateRef.current = { activeSlate, pointer };
  }, [activeSlate, pointer]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    const width = container.clientWidth || 320;
    const height = container.clientHeight || 220;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 0, 7.2);

    // Lighting
    const ambient = new THREE.AmbientLight(0x93c5fd, 0.9);
    scene.add(ambient);

    const keyLight = new THREE.PointLight(0x38bdf8, 38, 30, 1.5);
    keyLight.position.set(4, 4, 5);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(0xa855f7, 30, 30, 1.5);
    rimLight.position.set(-4.5, -2.5, 4);
    scene.add(rimLight);

    const coreGroup = new THREE.Group();
    scene.add(coreGroup);

    // 1. Inner Glowing Crystal Core
    const innerGeo = new THREE.IcosahedronGeometry(1.15, 0);
    const innerMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x06b6d4,
      emissiveIntensity: 0.75,
      metalness: 0.85,
      roughness: 0.12,
      flatShading: true,
    });
    const innerCore = new THREE.Mesh(innerGeo, innerMat);
    coreGroup.add(innerCore);

    // 2. Outer Holographic Wireframe Shell
    const outerGeo = new THREE.IcosahedronGeometry(1.62, 1);
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
    });
    const outerShell = new THREE.Mesh(outerGeo, outerMat);
    coreGroup.add(outerShell);

    // 3. Three Gyroscopic 3D Energy Rings (Emerald, Cyan, Purple)
    const ring1Geo = new THREE.TorusGeometry(2.15, 0.032, 16, 96);
    const ring1Mat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
    });
    const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);
    ring1.rotation.set(1.2, 0.35, 0);
    coreGroup.add(ring1);

    const ring2Geo = new THREE.TorusGeometry(2.45, 0.028, 16, 96);
    const ring2Mat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
    });
    const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
    ring2.rotation.set(0.55, 1.15, 0.3);
    coreGroup.add(ring2);

    const ring3Geo = new THREE.TorusGeometry(2.75, 0.024, 16, 96);
    const ring3Mat = new THREE.MeshBasicMaterial({
      color: 0xc084fc,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
    });
    const ring3 = new THREE.Mesh(ring3Geo, ring3Mat);
    ring3.rotation.set(-0.9, 0.6, 0.8);
    coreGroup.add(ring3);

    // 4. Orbiting 3D Satellite Nodes
    const satGeo = new THREE.OctahedronGeometry(0.16, 0);
    const satColors = [0x34d399, 0x38bdf8, 0xc084fc];
    const satMats = satColors.map(
      (c) =>
        new THREE.MeshBasicMaterial({
          color: c,
        })
    );
    const satellites = satMats.map((m) => {
      const mesh = new THREE.Mesh(satGeo, m);
      coreGroup.add(mesh);
      return mesh;
    });

    // 5. Orbiting Energy Particle Halo
    const pCount = 160;
    const pPos = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      const r = 1.9 + Math.random() * 1.45;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      pPos[i * 3 + 2] = r * Math.cos(phi);
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    const pMat = new THREE.PointsMaterial({
      color: 0x7dd3fc,
      size: 0.065,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
    });
    const haloParticles = new THREE.Points(pGeo, pMat);
    coreGroup.add(haloParticles);

    const targetColor = new THREE.Color(0x06b6d4);
    const currentColor = new THREE.Color(0x06b6d4);
    let rafId = 0;
    let isProcessing = false;
    const clock = new THREE.Clock();

    const animate = () => {
      if (document.hidden || isProcessing) {
        rafId = 0;
        return;
      }

      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.getElapsedTime();
      const { activeSlate: slate, pointer: ptr } = stateRef.current;

      // Color morph depending on hovered 3D slate
      if (slate === 1) targetColor.setHex(0x10b981);
      else if (slate === 2) targetColor.setHex(0x06b6d4);
      else if (slate === 3) targetColor.setHex(0xa855f7);
      else targetColor.setHex(0x38bdf8);

      currentColor.lerp(targetColor, 0.08);
      innerMat.emissive.copy(currentColor);
      outerMat.color.copy(currentColor);
      keyLight.color.copy(currentColor);

      const boost = slate !== null ? 1.85 : 1.0;

      innerCore.rotation.x += dt * 0.55 * boost;
      innerCore.rotation.y += dt * 0.85 * boost;
      outerShell.rotation.x -= dt * 0.3 * boost;
      outerShell.rotation.y -= dt * 0.45 * boost;

      ring1.rotation.z += dt * 0.9 * boost;
      ring1.rotation.x += dt * 0.25;
      ring2.rotation.z -= dt * 0.75 * boost;
      ring2.rotation.y += dt * 0.3;
      ring3.rotation.z += dt * 0.6 * boost;
      ring3.rotation.x -= dt * 0.2;

      haloParticles.rotation.y += dt * 0.22 * boost;
      haloParticles.rotation.x = Math.sin(t * 0.4) * 0.2;

      // Orbit satellites
      satellites.forEach((sat, idx) => {
        const a = t * (1.1 + idx * 0.35) * boost + idx * 2.1;
        const r = 2.25 + idx * 0.28;
        sat.position.set(
          Math.cos(a) * r,
          Math.sin(a * 1.3) * (r * 0.55),
          Math.sin(a) * r
        );
        sat.rotation.y += dt * 2.5;
      });

      // Smooth pointer parallax on entire 3D core
      const targetRotY = ptr.x * 0.55 + (slate === 1 ? -0.35 : slate === 3 ? 0.35 : 0);
      const targetRotX = -ptr.y * 0.35;
      coreGroup.rotation.y += (targetRotY - coreGroup.rotation.y) * 0.07;
      coreGroup.rotation.x += (targetRotX - coreGroup.rotation.x) * 0.07;
      coreGroup.position.y = Math.sin(t * 1.6) * 0.14;

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 320;
      const h = container.clientHeight || 220;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const handleVisibility = () => {
      if (!document.hidden && !isProcessing && !rafId) {
        clock.getDelta();
        rafId = requestAnimationFrame(animate);
      }
    };

    const handleProcessing = (e: Event) => {
      isProcessing = Boolean((e as CustomEvent<{ active?: boolean }>).detail?.active);
      if (!isProcessing && !document.hidden && !rafId) {
        clock.getDelta();
        rafId = requestAnimationFrame(animate);
      }
    };

    window.addEventListener('resize', handleResize);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('fileforge:processing', handleProcessing);
    rafId = requestAnimationFrame(animate);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('fileforge:processing', handleProcessing);
      [innerGeo, outerGeo, ring1Geo, ring2Geo, ring3Geo, satGeo, pGeo].forEach((g) =>
        g.dispose()
      );
      [innerMat, outerMat, ring1Mat, ring2Mat, ring3Mat, pMat, ...satMats].forEach((m) =>
        m.dispose()
      );
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={mountRef} className="w-full h-full" />;
};

export const Hero3DStage: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ rotateX: 6, rotateY: 0, glareX: 50, glareY: 50 });
  const [pointer, setPointer] = useState({ x: 0, y: 0 });
  const [isInteracting, setIsInteracting] = useState(false);
  const [activeSlate, setActiveSlate] = useState<number | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    const check = () => {
      setIsDesktop(window.matchMedia('(min-width: 768px) and (hover: hover)').matches);
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  if (!isDesktop) {
    return null;
  }

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;

    const nx = (x - centerX) / centerX;
    const ny = (y - centerY) / centerY;

    const rotateX = 6 - ny * 13;
    const rotateY = nx * 16;
    const glareX = (x / rect.width) * 100;
    const glareY = (y / rect.height) * 100;

    setPointer({ x: nx, y: ny });
    setTilt({ rotateX, rotateY, glareX, glareY });
  };

  const handleMouseEnter = () => setIsInteracting(true);
  const handleMouseLeave = () => {
    setIsInteracting(false);
    setActiveSlate(null);
    setPointer({ x: 0, y: 0 });
    setTilt({ rotateX: 6, rotateY: 0, glareX: 50, glareY: 50 });
  };

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="relative w-full max-w-6xl mx-auto pt-2 pb-12 px-4 perspective-1200 select-none"
      style={{ perspective: '1300px' }}
    >
      {/* Live WebGL 3D FileForge Crystal Core floating above the stage */}
      <div className="relative mx-auto w-full max-w-md h-52 -mb-8 z-30 pointer-events-none">
        <ForgeCore3D activeSlate={activeSlate} pointer={pointer} />
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-950/75 border border-cyan-400/35 backdrop-blur-md text-[10px] font-bold tracking-widest uppercase text-cyan-300 shadow-[0_0_20px_rgba(6,182,212,0.3)]">
          <Cpu className="w-3 h-3 text-cyan-400 animate-pulse" />
          <span>Interactive WebGL 3D Core</span>
        </div>
      </div>

      {/* 3D Floor Perspective Ground Plane */}
      <div
        className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[90%] h-56 cyber-grid-3d pointer-events-none opacity-55 transition-opacity duration-500"
        style={{
          transform: `rotateX(74deg) translateZ(-45px) scale(${isInteracting ? 1.07 : 1})`,
          transformOrigin: 'bottom center',
        }}
      />

      {/* Ambient 3D Spotlight Aura */}
      <div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[340px] bg-gradient-to-tr from-blue-600/25 via-cyan-500/20 to-purple-600/25 blur-3xl pointer-events-none rounded-full transition-transform duration-700"
        style={{
          transform: `translate(-50%, -50%) rotate(${tilt.rotateY * 2.2}deg) scale(${isInteracting ? 1.18 : 1})`,
        }}
      />

      {/* 3D Floating Isometric Stage */}
      <div
        className="relative preserve-3d transition-transform duration-200 ease-out grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8 items-center"
        style={{
          transform: `rotateX(${tilt.rotateX.toFixed(2)}deg) rotateY(${tilt.rotateY.toFixed(2)}deg)`,
          transformStyle: 'preserve-3d',
        }}
      >
        {/* SLATE 1: 3D Camera Scanner */}
        <Link
          href="/tools/scan-to-pdf"
          onMouseEnter={() => setActiveSlate(1)}
          onMouseLeave={() => setActiveSlate(null)}
          className="group relative rounded-3xl p-6 bg-gradient-to-b from-slate-900/90 via-slate-900/80 to-slate-950/95 border border-emerald-500/35 hover:border-emerald-400 transition-all duration-300 backdrop-blur-xl shadow-2xl cursor-pointer overflow-hidden flex flex-col justify-between h-72 md:h-80 holo-border"
          style={{
            transform:
              activeSlate === 1
                ? 'translateZ(75px) rotateY(-4deg) scale(1.06)'
                : 'translateZ(24px) rotateY(10deg) scale(0.98)',
            transformStyle: 'preserve-3d',
            boxShadow:
              activeSlate === 1
                ? '0 34px 68px -14px rgba(16, 185, 129, 0.42), 0 0 40px rgba(16, 185, 129, 0.3), inset 0 1px 1px 0 rgba(255, 255, 255, 0.28)'
                : '0 22px 44px -15px rgba(0, 0, 0, 0.78), inset 0 1px 1px 0 rgba(255, 255, 255, 0.12)',
            transition:
              'transform 0.35s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.35s ease, border-color 0.25s ease',
          }}
        >
          <div className="absolute inset-x-0 h-1 bg-gradient-to-r from-transparent via-emerald-400 to-transparent blur-[1px] animate-laser shadow-[0_0_14px_#34d399] z-20 pointer-events-none" />
          <div className="absolute inset-0 bg-[radial-gradient(#10b981_1px,transparent_1px)] [background-size:16px_16px] opacity-15 pointer-events-none" />

          <div
            className="flex items-center justify-between relative z-10"
            style={{ transform: 'translateZ(30px)' }}
          >
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-bold tracking-wider uppercase shadow-inner">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
              Direct Camera
            </span>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400 group-hover:scale-110 group-hover:rotate-6 transition-transform">
              <Camera className="w-4 h-4" />
            </div>
          </div>

          <div
            className="relative my-auto p-4 rounded-2xl bg-black/55 border border-emerald-500/25 flex flex-col items-center justify-center text-center space-y-2 group-hover:border-emerald-400/60 transition-colors"
            style={{ transform: 'translateZ(42px)' }}
          >
            <div className="absolute top-2 left-2 w-3 h-3 border-t-2 border-l-2 border-emerald-400" />
            <div className="absolute top-2 right-2 w-3 h-3 border-t-2 border-r-2 border-emerald-400" />
            <div className="absolute bottom-2 left-2 w-3 h-3 border-b-2 border-l-2 border-emerald-400" />
            <div className="absolute bottom-2 right-2 w-3 h-3 border-b-2 border-r-2 border-emerald-400" />

            <div className="w-12 h-12 rounded-full bg-emerald-500/15 border border-emerald-400/45 flex items-center justify-center text-emerald-400 shadow-lg shadow-emerald-500/25 group-hover:scale-110 transition-transform">
              <Scan className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <p className="text-xs font-bold text-white tracking-wide">Camera Scan to PDF</p>
              <p className="text-[10px] text-emerald-300/80">Capture documents in 4K with auto-crop</p>
            </div>
          </div>

          <div
            className="flex items-center justify-between text-xs text-emerald-400 font-semibold relative z-10 pt-2 border-t border-emerald-500/20"
            style={{ transform: 'translateZ(22px)' }}
          >
            <span className="text-[11px] text-slate-400 font-normal">No app download needed</span>
            <span className="flex items-center gap-1 group-hover:translate-x-1 transition-transform">
              Launch Scanner <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </div>
        </Link>

        {/* SLATE 2: 3D Central File Forge Studio */}
        <Link
          href="/tools/compress-pdf"
          onMouseEnter={() => setActiveSlate(2)}
          onMouseLeave={() => setActiveSlate(null)}
          className="group relative rounded-3xl p-7 bg-gradient-to-b from-slate-900/95 via-slate-900/90 to-slate-950/95 border-2 border-cyan-400/45 hover:border-cyan-300 transition-all duration-300 backdrop-blur-2xl shadow-2xl cursor-pointer overflow-hidden flex flex-col justify-between h-80 md:h-92 z-20 holo-border"
          style={{
            transform:
              activeSlate === 2
                ? 'translateZ(98px) scale(1.09)'
                : 'translateZ(56px) scale(1.03)',
            transformStyle: 'preserve-3d',
            boxShadow:
              activeSlate === 2
                ? '0 40px 80px -15px rgba(59, 130, 246, 0.55), 0 0 55px rgba(6, 182, 212, 0.42), inset 0 1px 1px 0 rgba(255, 255, 255, 0.35)'
                : '0 28px 56px -15px rgba(59, 130, 246, 0.35), 0 0 30px rgba(6, 182, 212, 0.22), inset 0 1px 1px 0 rgba(255, 255, 255, 0.22)',
            transition:
              'transform 0.35s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.35s ease, border-color 0.25s ease',
          }}
        >
          <div
            className="pointer-events-none absolute -inset-px rounded-3xl opacity-60 transition-opacity duration-300"
            style={{
              background: `radial-gradient(circle at ${tilt.glareX}% ${tilt.glareY}%, rgba(255, 255, 255, 0.34) 0%, rgba(56, 189, 248, 0.14) 40%, transparent 75%)`,
            }}
          />

          <div
            className="flex items-center justify-between relative z-10"
            style={{ transform: 'translateZ(38px)' }}
          >
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gradient-to-r from-blue-600/35 to-cyan-500/35 border border-cyan-400/55 text-cyan-200 text-[10px] font-extrabold tracking-wider uppercase shadow-lg shadow-cyan-500/25">
              <Sparkles className="w-3 h-3 text-cyan-300 animate-spin" />
              Most Popular • Instant Engine
            </span>
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 to-cyan-500 p-[1px] shadow-lg shadow-blue-500/35 group-hover:scale-110 transition-transform">
              <div className="w-full h-full bg-slate-950/80 rounded-[11px] flex items-center justify-center text-cyan-400">
                <Zap className="w-4 h-4 fill-cyan-400" />
              </div>
            </div>
          </div>

          <div
            className="relative my-auto flex flex-col items-center justify-center py-2"
            style={{ transform: 'translateZ(56px)' }}
          >
            <div
              className="absolute w-44 h-24 rounded-xl bg-blue-900/35 border border-blue-400/25 -rotate-6 transition-transform group-hover:-rotate-12 duration-300"
              style={{ transform: 'translateZ(-18px)' }}
            />
            <div
              className="absolute w-44 h-24 rounded-xl bg-indigo-900/45 border border-cyan-400/25 rotate-4 transition-transform group-hover:rotate-8 duration-300"
              style={{ transform: 'translateZ(-6px)' }}
            />
            <div
              className="relative w-48 h-26 rounded-2xl bg-gradient-to-br from-slate-900 to-slate-950 border border-white/25 p-3 shadow-2xl flex items-center gap-3"
              style={{ transform: 'translateZ(18px)' }}
            >
              <div className="w-12 h-12 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-400 flex items-center justify-center shrink-0 shadow-md">
                <FileText className="w-6 h-6" />
              </div>
              <div className="text-left">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-black text-white">Compress PDF</span>
                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                    -80%
                  </span>
                </div>
                <p className="text-[10px] text-slate-400">Shrink size with zero quality loss</p>
                <div className="w-full bg-slate-800 rounded-full h-1.5 mt-1.5 overflow-hidden">
                  <div className="bg-gradient-to-r from-blue-500 to-cyan-400 h-full w-3/4 rounded-full animate-pulse" />
                </div>
              </div>
            </div>
          </div>

          <div
            className="flex items-center justify-center gap-2 relative z-10 text-[10px]"
            style={{ transform: 'translateZ(34px)' }}
          >
            <span className="px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-slate-300">Merge</span>
            <span className="px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-slate-300">Split</span>
            <span className="px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-slate-300">Word to PDF</span>
            <span className="px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-slate-300">Convert</span>
          </div>

          <div
            className="flex items-center justify-between text-xs font-bold text-cyan-400 relative z-10 pt-2 border-t border-white/10"
            style={{ transform: 'translateZ(28px)' }}
          >
            <span className="text-[11px] text-slate-400 font-normal">Offline Ready Engine</span>
            <span className="flex items-center gap-1 group-hover:translate-x-1.5 transition-transform text-white group-hover:text-cyan-300">
              Open {TOOLS.length} Tools <ArrowRight className="w-4 h-4 text-cyan-400" />
            </span>
          </div>
        </Link>

        {/* SLATE 3: 3D Offline Security Vault */}
        <Link
          href="/tools/lock-pdf"
          onMouseEnter={() => setActiveSlate(3)}
          onMouseLeave={() => setActiveSlate(null)}
          className="group relative rounded-3xl p-6 bg-gradient-to-b from-slate-900/90 via-slate-900/80 to-slate-950/95 border border-purple-500/35 hover:border-purple-400 transition-all duration-300 backdrop-blur-xl shadow-2xl cursor-pointer overflow-hidden flex flex-col justify-between h-72 md:h-80 holo-border"
          style={{
            transform:
              activeSlate === 3
                ? 'translateZ(75px) rotateY(4deg) scale(1.06)'
                : 'translateZ(24px) rotateY(-10deg) scale(0.98)',
            transformStyle: 'preserve-3d',
            boxShadow:
              activeSlate === 3
                ? '0 34px 68px -14px rgba(168, 85, 247, 0.42), 0 0 40px rgba(168, 85, 247, 0.3), inset 0 1px 1px 0 rgba(255, 255, 255, 0.28)'
                : '0 22px 44px -15px rgba(0, 0, 0, 0.78), inset 0 1px 1px 0 rgba(255, 255, 255, 0.12)',
            transition:
              'transform 0.35s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.35s ease, border-color 0.25s ease',
          }}
        >
          <div className="absolute inset-0 bg-[radial-gradient(#a855f7_1px,transparent_1px)] [background-size:16px_16px] opacity-15 pointer-events-none" />

          <div
            className="flex items-center justify-between relative z-10"
            style={{ transform: 'translateZ(30px)' }}
          >
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-purple-500/15 border border-purple-500/35 text-purple-300 text-[10px] font-bold tracking-wider uppercase shadow-inner">
              <Shield className="w-3 h-3 text-purple-400" />
              100% Client-Side
            </span>
            <div className="w-8 h-8 rounded-xl bg-purple-500/15 border border-purple-500/35 flex items-center justify-center text-purple-400 group-hover:scale-110 group-hover:rotate-6 transition-transform">
              <Lock className="w-4 h-4" />
            </div>
          </div>

          <div
            className="relative my-auto p-4 rounded-2xl bg-black/55 border border-purple-500/25 flex flex-col items-center justify-center text-center space-y-2 group-hover:border-purple-400/60 transition-colors"
            style={{ transform: 'translateZ(42px)' }}
          >
            <div className="relative w-14 h-14 flex items-center justify-center">
              <div className="absolute inset-0 rounded-full border border-dashed border-purple-400/50 animate-[spin_10s_linear_infinite]" />
              <div className="absolute inset-2 rounded-full border border-purple-500/35" />
              <div className="w-10 h-10 rounded-xl bg-purple-500/20 border border-purple-400/50 flex items-center justify-center text-purple-300 shadow-lg shadow-purple-500/30 group-hover:scale-110 transition-transform">
                <Lock className="w-5 h-5" />
              </div>
            </div>

            <div>
              <p className="text-xs font-bold text-white tracking-wide">AES-256 Offline Vault</p>
              <p className="text-[10px] text-purple-300/80">Processed in RAM • Zero server logs</p>
            </div>
          </div>

          <div
            className="flex items-center justify-between text-xs text-purple-400 font-semibold relative z-10 pt-2 border-t border-purple-500/20"
            style={{ transform: 'translateZ(22px)' }}
          >
            <span className="text-[11px] text-slate-400 font-normal">Works without internet</span>
            <span className="flex items-center gap-1 group-hover:translate-x-1 transition-transform">
              Protect Files <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </div>
        </Link>
      </div>

      {/* 3D Interactive Badge Footer */}
      <div className="mt-8 flex flex-wrap items-center justify-center gap-4 sm:gap-8 text-xs text-slate-400">
        <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-950/60 border border-white/10 backdrop-blur-md">
          <div className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
          <span className="text-slate-200 font-medium">3D WebGL Spatial Stage</span>
          <span className="text-slate-600 hidden sm:inline">•</span>
          <span className="text-slate-400 text-[11px] hidden sm:inline">
            Move cursor &amp; hover slates to steer the 3D core
          </span>
        </div>
      </div>
    </div>
  );
};
