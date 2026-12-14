'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import {
  Camera,
  FileText,
  Lock,
  Sparkles,
  Zap,
  ArrowRight,
  Shield,
  Scan,
} from 'lucide-react';
import { TOOLS } from '@/lib/tools-registry';

export const Hero3DStage: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const glareRef = useRef<HTMLDivElement>(null);

  const [activeSlate, setActiveSlate] = useState<number | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);

  // Smooth spring-damped values mutated in rAF (zero React re-render jitter on mousemove)
  const targetRef = useRef({ rx: 3.5, ry: 0, gx: 50, gy: 35 });
  const currentRef = useRef({ rx: 3.5, ry: 0, gx: 50, gy: 35 });

  useEffect(() => {
    const check = () => {
      setIsDesktop(window.matchMedia('(min-width: 768px) and (hover: hover)').matches);
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  useEffect(() => {
    if (!isDesktop) return;
    let rafId = 0;

    const tick = () => {
      const t = targetRef.current;
      const c = currentRef.current;
      // Weighted, physical damping
      c.rx += (t.rx - c.rx) * 0.075;
      c.ry += (t.ry - c.ry) * 0.075;
      c.gx += (t.gx - c.gx) * 0.09;
      c.gy += (t.gy - c.gy) * 0.09;

      if (stageRef.current) {
        stageRef.current.style.transform = `rotateX(${c.rx.toFixed(2)}deg) rotateY(${c.ry.toFixed(2)}deg)`;
      }
      if (glareRef.current) {
        glareRef.current.style.background = `radial-gradient(460px circle at ${c.gx.toFixed(1)}% ${c.gy.toFixed(1)}%, rgba(255, 255, 255, 0.1) 0%, rgba(148, 163, 184, 0.03) 40%, transparent 72%)`;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isDesktop]);

  if (!isDesktop) {
    return null;
  }

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const nx = (x - rect.width / 2) / (rect.width / 2);
    const ny = (y - rect.height / 2) / (rect.height / 2);

    // Subtle, realistic physical studio tilt
    targetRef.current = {
      rx: 3.5 - ny * 6.5,
      ry: nx * 7.5,
      gx: (x / rect.width) * 100,
      gy: (y / rect.height) * 100,
    };
  };

  const handleMouseLeave = () => {
    setActiveSlate(null);
    targetRef.current = { rx: 3.5, ry: 0, gx: 50, gy: 35 };
  };

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="relative w-full max-w-5xl mx-auto py-8 sm:py-10 px-4 select-none"
      style={{ perspective: '1600px' }}
    >
      {/* Subtle dark ambient studio key-light shadow beneath stage */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[620px] h-[240px] bg-gradient-to-tr from-slate-800/20 via-blue-950/25 to-slate-900/20 blur-3xl pointer-events-none rounded-full" />

      {/* Smooth Damped 3D Physical Stage */}
      <div
        ref={stageRef}
        className="relative preserve-3d grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-7 items-center will-change-transform"
        style={{
          transform: 'rotateX(3.5deg) rotateY(0deg)',
          transformStyle: 'preserve-3d',
        }}
      >
        {/* SLATE 1: Smoked-Glass Camera Scanner */}
        <Link
          href="/tools/scan-to-pdf"
          onMouseEnter={() => setActiveSlate(1)}
          onMouseLeave={() => setActiveSlate(null)}
          className="group relative rounded-3xl p-6 bg-gradient-to-b from-[#0c1220]/95 to-[#070b14]/98 border border-white/10 hover:border-emerald-400/35 backdrop-blur-xl cursor-pointer overflow-hidden flex flex-col justify-between h-72 md:h-80"
          style={{
            transform:
              activeSlate === 1
                ? 'translateZ(42px) rotateY(-2deg) scale(1.03)'
                : 'translateZ(14px) rotateY(5deg) scale(0.985)',
            transformStyle: 'preserve-3d',
            boxShadow:
              activeSlate === 1
                ? '0 32px 64px -18px rgba(0, 0, 0, 0.92), 0 0 28px -10px rgba(16, 185, 129, 0.25), inset 0 1px 0 0 rgba(255, 255, 255, 0.16)'
                : '0 22px 46px -16px rgba(0, 0, 0, 0.85), inset 0 1px 0 0 rgba(255, 255, 255, 0.08)',
            transition:
              'transform 0.55s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.45s ease, border-color 0.3s ease',
          }}
        >
          <div className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/20 to-transparent pointer-events-none" />

          <div
            className="flex items-center justify-between relative z-10"
            style={{ transform: 'translateZ(18px)' }}
          >
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-300/90 text-[10px] font-semibold tracking-wider uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              Direct Camera
            </span>
            <div className="w-8 h-8 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-center text-emerald-400/90 group-hover:scale-105 transition-transform">
              <Camera className="w-4 h-4" />
            </div>
          </div>

          <div
            className="relative my-auto p-4 rounded-2xl bg-black/45 border border-white/[0.07] flex flex-col items-center justify-center text-center space-y-2 group-hover:border-emerald-500/25 transition-colors"
            style={{ transform: 'translateZ(26px)' }}
          >
            <div className="absolute top-2 left-2 w-2.5 h-2.5 border-t border-l border-emerald-400/50" />
            <div className="absolute top-2 right-2 w-2.5 h-2.5 border-t border-r border-emerald-400/50" />
            <div className="absolute bottom-2 left-2 w-2.5 h-2.5 border-b border-l border-emerald-400/50" />
            <div className="absolute bottom-2 right-2 w-2.5 h-2.5 border-b border-r border-emerald-400/50" />

            <div className="w-11 h-11 rounded-full bg-emerald-500/10 border border-emerald-400/25 flex items-center justify-center text-emerald-400">
              <Scan className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-100 tracking-wide">Camera Scan to PDF</p>
              <p className="text-[10px] text-slate-400">Capture documents in 4K with auto-crop</p>
            </div>
          </div>

          <div
            className="flex items-center justify-between text-xs text-emerald-400/90 font-medium relative z-10 pt-2.5 border-t border-white/[0.06]"
            style={{ transform: 'translateZ(14px)' }}
          >
            <span className="text-[11px] text-slate-500 font-normal">No app download needed</span>
            <span className="flex items-center gap-1 group-hover:translate-x-1 transition-transform">
              Launch <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </div>
        </Link>

        {/* SLATE 2: Elevated Smoked-Glass Centerpiece */}
        <Link
          href="/tools/compress-pdf"
          onMouseEnter={() => setActiveSlate(2)}
          onMouseLeave={() => setActiveSlate(null)}
          className="group relative rounded-3xl p-7 bg-gradient-to-b from-[#0e1526]/96 to-[#070b14]/98 border border-white/15 hover:border-blue-400/40 backdrop-blur-2xl cursor-pointer overflow-hidden flex flex-col justify-between h-80 md:h-92 z-20"
          style={{
            transform:
              activeSlate === 2
                ? 'translateZ(64px) scale(1.04)'
                : 'translateZ(36px) scale(1.01)',
            transformStyle: 'preserve-3d',
            boxShadow:
              activeSlate === 2
                ? '0 40px 80px -20px rgba(0, 0, 0, 0.95), 0 0 36px -12px rgba(59, 130, 246, 0.28), inset 0 1px 0 0 rgba(255, 255, 255, 0.22)'
                : '0 28px 60px -18px rgba(0, 0, 0, 0.9), inset 0 1px 0 0 rgba(255, 255, 255, 0.14)',
            transition:
              'transform 0.55s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.45s ease, border-color 0.3s ease',
          }}
        >
          {/* Realistic subtle studio glass reflection */}
          <div
            ref={glareRef}
            className="pointer-events-none absolute -inset-px rounded-3xl opacity-80"
          />
          <div className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/25 to-transparent pointer-events-none" />

          <div
            className="flex items-center justify-between relative z-10"
            style={{ transform: 'translateZ(24px)' }}
          >
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.06] border border-white/12 text-slate-200 text-[10px] font-semibold tracking-wider uppercase">
              <Sparkles className="w-3 h-3 text-blue-400" />
              Most Popular • Instant Engine
            </span>
            <div className="w-8 h-8 rounded-xl bg-white/[0.06] border border-white/12 flex items-center justify-center text-blue-400">
              <Zap className="w-4 h-4" />
            </div>
          </div>

          {/* Physical Stacked Document Deck */}
          <div
            className="relative my-auto flex flex-col items-center justify-center py-2"
            style={{ transform: 'translateZ(36px)' }}
          >
            <div
              className="absolute w-44 h-24 rounded-xl bg-slate-800/40 border border-white/[0.06] -rotate-4 transition-transform group-hover:-rotate-7 duration-500"
              style={{ transform: 'translateZ(-14px)' }}
            />
            <div
              className="absolute w-44 h-24 rounded-xl bg-slate-800/60 border border-white/[0.08] rotate-3 transition-transform group-hover:rotate-5 duration-500"
              style={{ transform: 'translateZ(-6px)' }}
            />
            <div
              className="relative w-48 h-26 rounded-2xl bg-gradient-to-br from-[#111827] to-[#090d16] border border-white/15 p-3 shadow-2xl flex items-center gap-3"
              style={{ transform: 'translateZ(12px)' }}
            >
              <div className="w-11 h-11 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div className="text-left">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-white">Compress PDF</span>
                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300 font-semibold">
                    -80%
                  </span>
                </div>
                <p className="text-[10px] text-slate-400">Shrink size with zero quality loss</p>
                <div className="w-full bg-slate-800 rounded-full h-1 mt-1.5 overflow-hidden">
                  <div className="bg-gradient-to-r from-blue-500 to-sky-400 h-full w-3/4 rounded-full" />
                </div>
              </div>
            </div>
          </div>

          <div
            className="flex items-center justify-center gap-2 relative z-10 text-[10px]"
            style={{ transform: 'translateZ(20px)' }}
          >
            <span className="px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.08] text-slate-300">Merge</span>
            <span className="px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.08] text-slate-300">Split</span>
            <span className="px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.08] text-slate-300">Word to PDF</span>
            <span className="px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.08] text-slate-300">Convert</span>
          </div>

          <div
            className="flex items-center justify-between text-xs font-semibold text-blue-400 relative z-10 pt-2.5 border-t border-white/[0.07]"
            style={{ transform: 'translateZ(18px)' }}
          >
            <span className="text-[11px] text-slate-500 font-normal">Offline Ready Engine</span>
            <span className="flex items-center gap-1 group-hover:translate-x-1 transition-transform text-slate-200 group-hover:text-white">
              Open {TOOLS.length} Tools <ArrowRight className="w-3.5 h-3.5 text-blue-400" />
            </span>
          </div>
        </Link>

        {/* SLATE 3: Smoked-Glass Offline Security Vault */}
        <Link
          href="/tools/lock-pdf"
          onMouseEnter={() => setActiveSlate(3)}
          onMouseLeave={() => setActiveSlate(null)}
          className="group relative rounded-3xl p-6 bg-gradient-to-b from-[#0c1220]/95 to-[#070b14]/98 border border-white/10 hover:border-indigo-400/35 backdrop-blur-xl cursor-pointer overflow-hidden flex flex-col justify-between h-72 md:h-80"
          style={{
            transform:
              activeSlate === 3
                ? 'translateZ(42px) rotateY(2deg) scale(1.03)'
                : 'translateZ(14px) rotateY(-5deg) scale(0.985)',
            transformStyle: 'preserve-3d',
            boxShadow:
              activeSlate === 3
                ? '0 32px 64px -18px rgba(0, 0, 0, 0.92), 0 0 28px -10px rgba(129, 140, 248, 0.25), inset 0 1px 0 0 rgba(255, 255, 255, 0.16)'
                : '0 22px 46px -16px rgba(0, 0, 0, 0.85), inset 0 1px 0 0 rgba(255, 255, 255, 0.08)',
            transition:
              'transform 0.55s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.45s ease, border-color 0.3s ease',
          }}
        >
          <div className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/20 to-transparent pointer-events-none" />

          <div
            className="flex items-center justify-between relative z-10"
            style={{ transform: 'translateZ(18px)' }}
          >
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-500/10 border border-indigo-400/20 text-indigo-300/90 text-[10px] font-semibold tracking-wider uppercase">
              <Shield className="w-3 h-3 text-indigo-400" />
              100% Client-Side
            </span>
            <div className="w-8 h-8 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-center text-indigo-400/90 group-hover:scale-105 transition-transform">
              <Lock className="w-4 h-4" />
            </div>
          </div>

          <div
            className="relative my-auto p-4 rounded-2xl bg-black/45 border border-white/[0.07] flex flex-col items-center justify-center text-center space-y-2 group-hover:border-indigo-400/25 transition-colors"
            style={{ transform: 'translateZ(26px)' }}
          >
            <div className="w-11 h-11 rounded-xl bg-indigo-500/10 border border-indigo-400/25 flex items-center justify-center text-indigo-300">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-100 tracking-wide">AES-256 Offline Vault</p>
              <p className="text-[10px] text-slate-400">Processed in RAM • Zero server logs</p>
            </div>
          </div>

          <div
            className="flex items-center justify-between text-xs text-indigo-400/90 font-medium relative z-10 pt-2.5 border-t border-white/[0.06]"
            style={{ transform: 'translateZ(14px)' }}
          >
            <span className="text-[11px] text-slate-500 font-normal">Works without internet</span>
            <span className="flex items-center gap-1 group-hover:translate-x-1 transition-transform">
              Protect <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </div>
        </Link>
      </div>
    </div>
  );
};
