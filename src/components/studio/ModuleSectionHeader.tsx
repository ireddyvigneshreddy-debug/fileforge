'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, FileText, Image as ImageIcon, FileSpreadsheet, ShieldCheck } from 'lucide-react';
import type { ToolCategory } from '@/types/tools';
import { useStudio } from '@/components/studio/StudioShell';
import { CrosshairCorners } from '@/components/studio/EditorialPrimitives';

interface ModuleMeta {
  index: string;
  title: string;
  subtitle: string;
  accentText: string;
  accentBorder: string;
  accentBg: string;
  glowColor: string;
  ringColor: string;
}

const MODULE_META: Record<ToolCategory, ModuleMeta> = {
  ai: {
    index: '01',
    title: 'AI & OCR',
    subtitle: 'Tesseract WASM neural extraction & multi-stage batch pipelines.',
    accentText: 'text-[#7dd3fc]',
    accentBorder: 'border-[#7dd3fc]/35',
    accentBg: 'from-sky-400/25 via-cyan-500/10 to-transparent',
    glowColor: 'rgba(56, 189, 248, 0.34)',
    ringColor: 'border-sky-300/40',
  },
  pdf: {
    index: '02',
    title: 'PDF Studio',
    subtitle: 'Merge, split, compress, reorder, redact & protect PDF documents.',
    accentText: 'text-rose-300',
    accentBorder: 'border-rose-400/35',
    accentBg: 'from-rose-400/25 via-rose-500/10 to-transparent',
    glowColor: 'rgba(251, 113, 133, 0.32)',
    ringColor: 'border-rose-300/40',
  },
  image: {
    index: '03',
    title: 'Image Lab',
    subtitle: 'Optical quantization, format conversion, filters, palettes & SVG rasterization.',
    accentText: 'text-emerald-300',
    accentBorder: 'border-emerald-400/35',
    accentBg: 'from-emerald-400/25 via-teal-500/10 to-transparent',
    glowColor: 'rgba(52, 211, 153, 0.32)',
    ringColor: 'border-emerald-300/40',
  },
  document: {
    index: '04',
    title: 'Office',
    subtitle: 'Client-side PowerPoint, Word, Excel, CSV, JSON & Markdown compilers.',
    accentText: 'text-amber-200',
    accentBorder: 'border-amber-300/35',
    accentBg: 'from-amber-400/25 via-amber-500/10 to-transparent',
    glowColor: 'rgba(251, 191, 36, 0.3)',
    ringColor: 'border-amber-200/40',
  },
  utility: {
    index: '05',
    title: 'Security',
    subtitle: 'Forensic tamper detection, WebCrypto hashes, archives & QR generation.',
    accentText: 'text-[#a5b4fc]',
    accentBorder: 'border-[#a5b4fc]/35',
    accentBg: 'from-indigo-400/25 via-indigo-500/10 to-transparent',
    glowColor: 'rgba(129, 140, 248, 0.34)',
    ringColor: 'border-indigo-300/40',
  },
};

function renderModuleIcon(category: ToolCategory, className: string) {
  switch (category) {
    case 'ai':
      return <Sparkles className={className} />;
    case 'pdf':
      return <FileText className={className} />;
    case 'image':
      return <ImageIcon className={className} />;
    case 'document':
      return <FileSpreadsheet className={className} />;
    case 'utility':
      return <ShieldCheck className={className} />;
  }
}

interface ModuleSectionHeaderProps {
  category: ToolCategory;
  toolCount: number;
}

export const ModuleSectionHeader: React.FC<ModuleSectionHeaderProps> = ({
  category,
  toolCount,
}) => {
  const { setHoveredModule } = useStudio();
  const containerRef = useRef<HTMLDivElement>(null);
  const emblemRef = useRef<HTMLDivElement>(null);
  const [isHovered, setIsHovered] = useState(false);

  const hoverTarget = useRef({ rx: 0, ry: 0 });
  const currentRot = useRef({ rx: 0, ry: 0, scrollAngle: 0 });

  const meta = MODULE_META[category];

  // Scroll-synced + hover-damped 3D sculptural emblem motion (zero React re-renders)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let rafId = 0;
    const tick = (now: number) => {
      const container = containerRef.current;
      const emblem = emblemRef.current;
      if (container && emblem) {
        const rect = container.getBoundingClientRect();
        const vh = window.innerHeight || 800;
        // Normalized viewport progress (-1..1) as header scrolls past center
        const norm = Math.max(-1.2, Math.min(1.2, (rect.top + rect.height * 0.5 - vh * 0.5) / vh));
        const targetScrollRy = -norm * 18;
        const targetScrollRx = norm * 10;

        // Gentle continuous breathing orbit even at rest
        const idleRx = isHovered ? 0 : Math.sin(now * 0.0014) * 5.5;
        const idleRy = isHovered ? 0 : Math.cos(now * 0.0011) * 7.5;

        const c = currentRot.current;
        const ht = hoverTarget.current;
        c.rx += (ht.rx + targetScrollRx + idleRx - c.rx) * 0.085;
        c.ry += (ht.ry + targetScrollRy + idleRy - c.ry) * 0.085;
        c.scrollAngle += ((norm * 24) - c.scrollAngle) * 0.075;

        const liftZ = isHovered ? 12 : 0;
        emblem.style.transform = `rotateX(${c.rx.toFixed(2)}deg) rotateY(${c.ry.toFixed(2)}deg) translateZ(${liftZ}px)`;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isHovered]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    hoverTarget.current = {
      rx: -ny * 22,
      ry: nx * 26,
    };
  };

  const handleMouseEnter = () => {
    setIsHovered(true);
    setHoveredModule(category);
  };

  const handleMouseLeave = () => {
    setIsHovered(false);
    hoverTarget.current = { rx: 0, ry: 0 };
    setHoveredModule(null);
  };

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="group relative rounded-3xl studio-glass-strong p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5 overflow-hidden transition-colors duration-300 hover:border-[#f3f2ee]/28"
    >
      <CrosshairCorners tone={isHovered ? 'bright' : 'subtle'} />

      {/* Subtle ambient module glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-12 -top-12 w-56 h-56 rounded-full blur-3xl opacity-45 group-hover:opacity-75 transition-opacity duration-500"
        style={{ background: meta.glowColor }}
      />

      <div className="relative z-10 flex items-center gap-5 sm:gap-6">
        {/* FLOATING 3D SCULPTURAL EMBLEM */}
        <div
          className="relative w-20 h-20 sm:w-22 sm:h-22 shrink-0 flex items-center justify-center"
          style={{ perspective: '900px' }}
        >
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute -inset-1 rounded-full border border-dashed ${meta.ringColor} opacity-45 animate-orbit-slow`}
          />
          <div
            ref={emblemRef}
            className="relative w-full h-full flex items-center justify-center will-change-transform"
            style={{ transformStyle: 'preserve-3d' }}
          >
            {/* Deep recessed backdrop ring (Z = -18px) */}
            <div
              aria-hidden="true"
              className={`absolute inset-1 rounded-2xl border ${meta.ringColor} bg-[#060609]/80 transition-transform duration-500`}
              style={{
                transform: isHovered
                  ? 'translateZ(-18px) rotateZ(-14deg) scale(1.06)'
                  : 'translateZ(-14px) rotateZ(-8deg)',
                boxShadow: `0 18px 34px -10px rgba(0, 0, 0, 0.9), 0 0 24px -8px ${meta.glowColor}`,
              }}
            />

            {/* Module-specific geometric mid-plane sculpture (Z = 4px) */}
            {category === 'pdf' && (
              <>
                <div
                  aria-hidden="true"
                  className="absolute inset-2.5 rounded-xl bg-rose-500/12 border border-rose-300/30 backdrop-blur-md transition-transform duration-500"
                  style={{
                    transform: isHovered
                      ? 'translateZ(2px) rotateZ(12deg) translateX(4px)'
                      : 'translateZ(0px) rotateZ(6deg)',
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-2.5 rounded-xl bg-[#f3f2ee]/[0.06] border border-[#f3f2ee]/20 backdrop-blur-md transition-transform duration-500"
                  style={{
                    transform: isHovered
                      ? 'translateZ(10px) rotateZ(-6deg) translateX(-3px)'
                      : 'translateZ(6px) rotateZ(-3deg)',
                  }}
                />
              </>
            )}

            {category === 'image' && (
              <>
                <div
                  aria-hidden="true"
                  className="absolute inset-1.5 rounded-full border-2 border-emerald-300/35 transition-transform duration-500"
                  style={{
                    transform: isHovered
                      ? 'translateZ(4px) rotateX(48deg) scale(1.1)'
                      : 'translateZ(2px) rotateX(36deg)',
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-3 rounded-full bg-emerald-400/12 border border-emerald-200/35 backdrop-blur-md transition-transform duration-500"
                  style={{
                    transform: isHovered ? 'translateZ(14px) scale(1.05)' : 'translateZ(8px)',
                  }}
                />
              </>
            )}

            {category === 'ai' && (
              <>
                <div
                  aria-hidden="true"
                  className="absolute inset-1 rounded-full border border-[#7dd3fc]/40 transition-transform duration-500"
                  style={{
                    transform: isHovered
                      ? 'translateZ(6px) rotateY(40deg) rotateX(30deg)'
                      : 'translateZ(2px) rotateY(25deg) rotateX(20deg)',
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-2 rounded-full border border-cyan-300/30 transition-transform duration-500"
                  style={{
                    transform: isHovered
                      ? 'translateZ(12px) rotateY(-40deg) rotateX(-25deg)'
                      : 'translateZ(6px) rotateY(-25deg) rotateX(-15deg)',
                  }}
                />
              </>
            )}

            {category === 'document' && (
              <>
                <div
                  aria-hidden="true"
                  className="absolute inset-2.5 rounded-lg border border-amber-300/35 bg-amber-400/10 transition-transform duration-500"
                  style={{
                    transform: isHovered
                      ? 'translateZ(4px) rotateZ(45deg) scale(1.04)'
                      : 'translateZ(2px) rotateZ(45deg)',
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-3 rounded-lg border border-[#f3f2ee]/20 bg-[#0b0c10]/70 transition-transform duration-500"
                  style={{
                    transform: isHovered ? 'translateZ(12px) rotateZ(12deg)' : 'translateZ(8px) rotateZ(0deg)',
                  }}
                />
              </>
            )}

            {category === 'utility' && (
              <>
                <div
                  aria-hidden="true"
                  className="absolute inset-1 rounded-full border border-[#a5b4fc]/40 border-dashed transition-transform duration-500"
                  style={{
                    transform: isHovered
                      ? 'translateZ(4px) rotateZ(45deg) scale(1.08)'
                      : 'translateZ(2px) rotateZ(0deg)',
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-2.5 rounded-2xl border border-indigo-300/30 bg-indigo-500/12 rotate-45 transition-transform duration-500"
                  style={{
                    transform: isHovered
                      ? 'translateZ(12px) rotateZ(60deg)'
                      : 'translateZ(6px) rotateZ(45deg)',
                  }}
                />
              </>
            )}

            {/* Elevated 3D Icon Crest (Z = 28px) */}
            <div
              className={`relative w-12 h-12 rounded-2xl border ${meta.accentBorder} bg-gradient-to-br ${meta.accentBg} bg-[#0b0c10]/85 backdrop-blur-xl flex items-center justify-center ${meta.accentText} shadow-[0_14px_26px_-8px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.28)] transition-transform duration-300`}
              style={{
                transform: isHovered ? 'translateZ(30px) scale(1.08)' : 'translateZ(18px)',
              }}
            >
              {renderModuleIcon(category, 'w-5 h-5')}
            </div>
          </div>
        </div>

        {/* Editorial Title & Subtitle */}
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className={`font-mono-studio text-[11px] font-semibold tracking-[0.2em] ${meta.accentText}`}>
              {`${meta.index} //`}
            </span>
            <h3 className="font-display text-xl sm:text-2xl font-bold text-[#f3f2ee] tracking-tight">
              {meta.title}
            </h3>
            <span className="font-mono-studio text-[10px] px-2.5 py-0.5 rounded-[100px] bg-[#f3f2ee]/[0.07] border border-[#f3f2ee]/14 text-[#d8d7d0] uppercase tracking-wider">
              {toolCount} {toolCount === 1 ? 'tool' : 'tools'}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-[#9395a0] leading-relaxed max-w-2xl">
            {meta.subtitle}
          </p>
        </div>
      </div>
    </div>
  );
};
