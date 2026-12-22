'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import {
  Camera,
  FileText,
  Lock,
  Sparkles,
  Zap,
  ArrowUpRight,
  Shield,
  Scan,
} from 'lucide-react';
import { TOOLS } from '@/lib/tools-registry';
import { CrosshairCorners } from '@/components/studio/EditorialPrimitives';

export const Hero3DStage: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const glareRef = useRef<HTMLDivElement>(null);

  const [activeSlate, setActiveSlate] = useState<number | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);

  const targetRef = useRef({ rx: 3.0, ry: 0, gx: 50, gy: 35, hovering: false });
  const currentRef = useRef({ rx: 3.0, ry: 0, gx: 50, gy: 35 });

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
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const tick = (now: number) => {
      const t = targetRef.current;
      const c = currentRef.current;

      // Subtle living 3D idle sway when cursor is outside the stage
      const idleRx = !t.hovering && !prefersReduced ? 2.8 + Math.sin(now * 0.0011) * 1.8 : t.rx;
      const idleRy = !t.hovering && !prefersReduced ? Math.cos(now * 0.00085) * 2.6 : t.ry;
      const idleGx = !t.hovering && !prefersReduced ? 50 + Math.sin(now * 0.0009) * 18 : t.gx;
      const idleGy = !t.hovering && !prefersReduced ? 35 + Math.cos(now * 0.0011) * 12 : t.gy;

      c.rx += (idleRx - c.rx) * 0.065;
      c.ry += (idleRy - c.ry) * 0.065;
      c.gx += (idleGx - c.gx) * 0.08;
      c.gy += (idleGy - c.gy) * 0.08;

      if (stageRef.current) {
        stageRef.current.style.transform = `rotateX(${c.rx.toFixed(2)}deg) rotateY(${c.ry.toFixed(2)}deg)`;
      }
      if (glareRef.current) {
        glareRef.current.style.background = `radial-gradient(460px circle at ${c.gx.toFixed(1)}% ${c.gy.toFixed(1)}%, rgba(243, 242, 238, 0.11) 0%, rgba(125, 211, 252, 0.04) 40%, transparent 72%)`;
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

    targetRef.current = {
      rx: 3.0 - ny * 6.0,
      ry: nx * 7.0,
      gx: (x / rect.width) * 100,
      gy: (y / rect.height) * 100,
      hovering: true,
    };
  };

  const handleMouseLeave = () => {
    setActiveSlate(null);
    targetRef.current = { rx: 3.0, ry: 0, gx: 50, gy: 35, hovering: false };
  };

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="relative w-full max-w-6xl mx-auto py-8 px-4 select-none"
      style={{ perspective: '1600px' }}
    >
      <div
        ref={stageRef}
        className="relative preserve-3d grid grid-cols-1 md:grid-cols-3 gap-6 items-center will-change-transform"
        style={{
          transform: 'rotateX(3deg) rotateY(0deg)',
          transformStyle: 'preserve-3d',
        }}
      >
        {/* SLATE 1: Smoked-Glass Camera Scanner */}
        <Link
          href="/tools/scan-to-pdf"
          onMouseEnter={() => setActiveSlate(1)}
          onMouseLeave={() => setActiveSlate(null)}
          className="group relative rounded-3xl p-6 bg-gradient-to-b from-[#0d0e14]/92 to-[#07080c]/96 border border-[#f3f2ee]/12 hover:border-emerald-300/40 backdrop-blur-xl cursor-pointer overflow-hidden flex flex-col justify-between h-80"
          style={{
            transform:
              activeSlate === 1
                ? 'translateZ(42px) rotateY(-2deg) scale(1.03)'
                : 'translateZ(14px) rotateY(5deg) scale(0.985)',
            transformStyle: 'preserve-3d',
            boxShadow:
              activeSlate === 1
                ? '0 32px 64px -18px rgba(0, 0, 0, 0.92), 0 0 28px -10px rgba(110, 231, 183, 0.24), inset 0 1px 0 0 rgba(243, 242, 238, 0.18)'
                : '0 22px 46px -16px rgba(0, 0, 0, 0.85), inset 0 1px 0 0 rgba(243, 242, 238, 0.08)',
            transition:
              'transform 0.55s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.45s ease, border-color 0.3s ease',
          }}
        >
          <CrosshairCorners />
          <div
            className="flex items-center justify-between relative z-10"
            style={{ transform: 'translateZ(18px)' }}
          >
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[100px] bg-emerald-500/10 border border-emerald-400/25 text-emerald-300 text-[10px] font-mono-studio tracking-wider uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              01 // Camera
            </span>
            <div className="w-8 h-8 rounded-full bg-[#f3f2ee]/[0.05] border border-[#f3f2ee]/12 flex items-center justify-center text-emerald-300">
              <Camera className="w-4 h-4" />
            </div>
          </div>

          <div
            className="relative my-auto p-4 rounded-2xl bg-[#060609]/65 border border-[#f3f2ee]/10 flex flex-col items-center justify-center text-center space-y-2.5 group-hover:border-emerald-400/30 transition-colors overflow-hidden"
            style={{ transform: 'translateZ(26px)' }}
          >
            {/* Live Camera Scanner Laser Sweep */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-2 right-2 top-0 h-[2px] bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_12px_rgba(52,211,153,0.9)] animate-scan-beam"
            />
            <div className="relative w-11 h-11 rounded-full bg-emerald-500/10 border border-emerald-400/25 flex items-center justify-center text-emerald-300">
              <span className="absolute inset-0 rounded-full border border-emerald-400/40 animate-ping" />
              <Scan className="w-5 h-5 relative z-10" />
            </div>
            <div>
              <p className="font-display text-sm font-bold text-[#f3f2ee]">Camera Scan to PDF</p>
              <p className="text-[11px] text-[#9395a0] mt-0.5">Capture documents directly into crisp PDFs</p>
            </div>
          </div>

          <div
            className="flex items-center justify-between text-[11px] font-mono-studio text-emerald-300 relative z-10 pt-3 border-t border-[#f3f2ee]/10"
            style={{ transform: 'translateZ(14px)' }}
          >
            <span className="text-[#9395a0]">OFFLINE ENGINE</span>
            <span className="flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
              OPEN <ArrowUpRight className="w-3.5 h-3.5" />
            </span>
          </div>
        </Link>

        {/* SLATE 2: Elevated Centerpiece */}
        <Link
          href="/tools/compress-pdf"
          onMouseEnter={() => setActiveSlate(2)}
          onMouseLeave={() => setActiveSlate(null)}
          className="group relative rounded-3xl p-7 bg-gradient-to-b from-[#11131b]/95 to-[#07080c]/98 border border-[#f3f2ee]/18 hover:border-[#7dd3fc]/45 backdrop-blur-2xl cursor-pointer overflow-hidden flex flex-col justify-between h-92 z-20"
          style={{
            transform:
              activeSlate === 2
                ? 'translateZ(64px) scale(1.04)'
                : 'translateZ(36px) scale(1.01)',
            transformStyle: 'preserve-3d',
            boxShadow:
              activeSlate === 2
                ? '0 40px 80px -20px rgba(0, 0, 0, 0.95), 0 0 36px -12px rgba(125, 211, 252, 0.28), inset 0 1px 0 0 rgba(243, 242, 238, 0.24)'
                : '0 28px 60px -18px rgba(0, 0, 0, 0.9), inset 0 1px 0 0 rgba(243, 242, 238, 0.14)',
            transition:
              'transform 0.55s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.45s ease, border-color 0.3s ease',
          }}
        >
          <CrosshairCorners tone="bright" />
          <div
            ref={glareRef}
            className="pointer-events-none absolute -inset-px rounded-3xl opacity-80"
          />

          <div
            className="flex items-center justify-between relative z-10"
            style={{ transform: 'translateZ(24px)' }}
          >
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[100px] bg-[#f3f2ee]/[0.07] border border-[#f3f2ee]/15 text-[#f3f2ee] text-[10px] font-mono-studio tracking-wider uppercase">
              <Sparkles className="w-3 h-3 text-[#7dd3fc]" />
              02 // Core Engine
            </span>
            <div className="w-8 h-8 rounded-full bg-[#f3f2ee]/[0.07] border border-[#f3f2ee]/15 flex items-center justify-center text-[#7dd3fc]">
              <Zap className="w-4 h-4" />
            </div>
          </div>

          {/* Physical Stacked Document Deck */}
          <div
            className="relative my-auto flex flex-col items-center justify-center py-2"
            style={{ transform: 'translateZ(36px)' }}
          >
            <div
              className="absolute w-48 h-24 rounded-2xl bg-[#f3f2ee]/[0.03] border border-[#f3f2ee]/10 -rotate-4 transition-transform group-hover:-rotate-7 duration-500"
              style={{ transform: 'translateZ(-14px)' }}
            />
            <div
              className="absolute w-48 h-24 rounded-2xl bg-[#f3f2ee]/[0.05] border border-[#f3f2ee]/12 rotate-3 transition-transform group-hover:rotate-5 duration-500"
              style={{ transform: 'translateZ(-6px)' }}
            />
            <div
              className="relative w-52 h-26 rounded-2xl bg-gradient-to-br from-[#141620] to-[#08090e] border border-[#f3f2ee]/20 p-3.5 shadow-2xl flex items-center gap-3"
              style={{ transform: 'translateZ(12px)' }}
            >
              <div className="w-11 h-11 rounded-xl bg-rose-500/12 border border-rose-400/25 text-rose-300 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div className="text-left min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="font-display text-xs font-bold text-[#f3f2ee]">Compress PDF</span>
                  <span className="font-mono-studio text-[9px] px-1.5 py-0.2 rounded-[100px] bg-emerald-400/15 text-emerald-300 animate-pulse">
                    -80%
                  </span>
                </div>
                <p className="text-[10px] text-[#9395a0] mt-0.5">Target KB precision</p>
                <div className="w-full bg-[#f3f2ee]/10 rounded-full h-1.5 mt-2 overflow-hidden">
                  <div className="bg-gradient-to-r from-[#7dd3fc] via-[#a5b4fc] to-[#7dd3fc] h-full w-4/5 rounded-full animate-progress-flow" />
                </div>
              </div>
            </div>
          </div>

          <div
            className="flex items-center justify-center gap-1.5 relative z-10 text-[10px] font-mono-studio"
            style={{ transform: 'translateZ(20px)' }}
          >
            {['Merge', 'Split', 'Word→PDF', 'OCR'].map((tag) => (
              <span
                key={tag}
                className="px-2.5 py-0.5 rounded-[100px] bg-[#f3f2ee]/[0.05] border border-[#f3f2ee]/10 text-[#d8d7d0]"
              >
                {tag}
              </span>
            ))}
          </div>

          <div
            className="flex items-center justify-between text-[11px] font-mono-studio text-[#f3f2ee] relative z-10 pt-3 border-t border-[#f3f2ee]/10"
            style={{ transform: 'translateZ(18px)' }}
          >
            <span className="text-[#9395a0]">ZERO SERVER LOGS</span>
            <span className="flex items-center gap-1 group-hover:text-[#7dd3fc] transition-colors">
              {TOOLS.length} TOOLS <ArrowUpRight className="w-3.5 h-3.5" />
            </span>
          </div>
        </Link>

        {/* SLATE 3: Smoked-Glass Offline Security Vault */}
        <Link
          href="/tools/lock-pdf"
          onMouseEnter={() => setActiveSlate(3)}
          onMouseLeave={() => setActiveSlate(null)}
          className="group relative rounded-3xl p-6 bg-gradient-to-b from-[#0d0e14]/92 to-[#07080c]/96 border border-[#f3f2ee]/12 hover:border-[#a5b4fc]/40 backdrop-blur-xl cursor-pointer overflow-hidden flex flex-col justify-between h-80"
          style={{
            transform:
              activeSlate === 3
                ? 'translateZ(42px) rotateY(2deg) scale(1.03)'
                : 'translateZ(14px) rotateY(-5deg) scale(0.985)',
            transformStyle: 'preserve-3d',
            boxShadow:
              activeSlate === 3
                ? '0 32px 64px -18px rgba(0, 0, 0, 0.92), 0 0 28px -10px rgba(165, 180, 252, 0.26), inset 0 1px 0 0 rgba(243, 242, 238, 0.18)'
                : '0 22px 46px -16px rgba(0, 0, 0, 0.85), inset 0 1px 0 0 rgba(243, 242, 238, 0.08)',
            transition:
              'transform 0.55s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.45s ease, border-color 0.3s ease',
          }}
        >
          <CrosshairCorners />
          <div
            className="flex items-center justify-between relative z-10"
            style={{ transform: 'translateZ(18px)' }}
          >
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[100px] bg-indigo-500/10 border border-[#a5b4fc]/25 text-[#a5b4fc] text-[10px] font-mono-studio tracking-wider uppercase">
              <Shield className="w-3 h-3" />
              03 // Vault
            </span>
            <div className="w-8 h-8 rounded-full bg-[#f3f2ee]/[0.05] border border-[#f3f2ee]/12 flex items-center justify-center text-[#a5b4fc]">
              <Lock className="w-4 h-4" />
            </div>
          </div>

          <div
            className="relative my-auto p-4 rounded-2xl bg-[#060609]/65 border border-[#f3f2ee]/10 flex flex-col items-center justify-center text-center space-y-2.5 group-hover:border-[#a5b4fc]/30 transition-colors overflow-hidden"
            style={{ transform: 'translateZ(26px)' }}
          >
            <div className="relative w-12 h-12 flex items-center justify-center">
              <div
                aria-hidden="true"
                className="absolute inset-0 rounded-full border border-dashed border-[#a5b4fc]/45 animate-orbit-slow"
              />
              <div className="w-10 h-10 rounded-full bg-indigo-500/15 border border-[#a5b4fc]/30 flex items-center justify-center text-[#a5b4fc]">
                <Lock className="w-4 h-4" />
              </div>
            </div>
            <div>
              <p className="font-display text-sm font-bold text-[#f3f2ee]">AES-256 Offline Vault</p>
              <p className="text-[11px] text-[#9395a0] mt-0.5">Encrypted in device RAM • Zero cloud traces</p>
            </div>
          </div>

          <div
            className="flex items-center justify-between text-[11px] font-mono-studio text-[#a5b4fc] relative z-10 pt-3 border-t border-[#f3f2ee]/10"
            style={{ transform: 'translateZ(14px)' }}
          >
            <span className="text-[#9395a0]">WEBCRYPTO API</span>
            <span className="flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
              PROTECT <ArrowUpRight className="w-3.5 h-3.5" />
            </span>
          </div>
        </Link>
      </div>
    </div>
  );
};
