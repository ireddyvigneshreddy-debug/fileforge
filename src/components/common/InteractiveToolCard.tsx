'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Star } from 'lucide-react';
import { ToolDefinition, ToolCategory } from '@/lib/tools-registry';
import { IconRenderer } from '@/components/common/IconRenderer';

const DESKTOP_QUERY = '(min-width: 768px) and (hover: hover) and (pointer: fine)';
const desktopListeners = new Set<(matches: boolean) => void>();
let sharedMediaQuery: MediaQueryList | null = null;

function subscribeDesktopMedia(cb: (matches: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  if (!sharedMediaQuery) {
    sharedMediaQuery = window.matchMedia(DESKTOP_QUERY);
    const notify = () => {
      const val = sharedMediaQuery?.matches ?? false;
      desktopListeners.forEach((fn) => fn(val));
    };
    sharedMediaQuery.addEventListener('change', notify);
  }
  desktopListeners.add(cb);
  cb(sharedMediaQuery.matches);
  return () => {
    desktopListeners.delete(cb);
  };
}

interface InteractiveToolCardProps {
  tool: ToolDefinition;
  isFavorite?: boolean;
  onToggleFavorite?: (slug: string, e: React.MouseEvent) => void;
  showBadge?: boolean;
  index?: number;
}

export const InteractiveToolCard: React.FC<InteractiveToolCardProps> = ({
  tool,
  isFavorite = false,
  onToggleFavorite,
  showBadge = true,
  index = 0,
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);

  const cardRef = useRef<HTMLAnchorElement | null>(null);
  const rimHighlightRef = useRef<HTMLDivElement | null>(null);
  const glareRef = useRef<HTMLDivElement | null>(null);

  const targetTilt = useRef({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
  const currentTilt = useRef({ rx: 0, ry: 0, gx: 50, gy: 50 });
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const unsub = subscribeDesktopMedia(setIsDesktop);
    return () => {
      unsub();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  const getCategoryTheme = (cat: ToolCategory) => {
    switch (cat) {
      case 'pdf':
        return {
          color: 'text-rose-300',
          bg: 'from-rose-500/25 via-rose-900/15 to-rose-950/30',
          extrude: 'bg-rose-500/25 border-rose-400/20',
          border: 'border-rose-400/30',
          specular: 'rgba(251, 113, 133, 0.36)',
          dot: 'bg-rose-400',
        };
      case 'image':
        return {
          color: 'text-emerald-300',
          bg: 'from-emerald-500/25 via-emerald-900/15 to-emerald-950/30',
          extrude: 'bg-emerald-500/25 border-emerald-400/20',
          border: 'border-emerald-400/30',
          specular: 'rgba(110, 231, 183, 0.36)',
          dot: 'bg-emerald-400',
        };
      case 'document':
        return {
          color: 'text-amber-200',
          bg: 'from-amber-400/25 via-amber-900/15 to-amber-950/30',
          extrude: 'bg-amber-400/25 border-amber-300/20',
          border: 'border-amber-300/30',
          specular: 'rgba(253, 230, 138, 0.34)',
          dot: 'bg-amber-300',
        };
      case 'utility':
        return {
          color: 'text-[#a5b4fc]',
          bg: 'from-indigo-400/25 via-indigo-950/20 to-indigo-950/35',
          extrude: 'bg-indigo-400/25 border-[#a5b4fc]/20',
          border: 'border-[#a5b4fc]/30',
          specular: 'rgba(165, 180, 252, 0.38)',
          dot: 'bg-[#a5b4fc]',
        };
      case 'ai':
        return {
          color: 'text-[#7dd3fc]',
          bg: 'from-sky-400/25 via-cyan-950/20 to-cyan-950/35',
          extrude: 'bg-sky-400/25 border-[#7dd3fc]/20',
          border: 'border-[#7dd3fc]/35',
          specular: 'rgba(125, 211, 252, 0.42)',
          dot: 'bg-[#7dd3fc]',
        };
      default:
        return {
          color: 'text-[#f3f2ee]',
          bg: 'from-white/15 to-white/5',
          extrude: 'bg-white/15 border-white/15',
          border: 'border-white/20',
          specular: 'rgba(243, 242, 238, 0.28)',
          dot: 'bg-[#f3f2ee]',
        };
    }
  };

  const theme = getCategoryTheme(tool.category);

  // Smooth damped rAF loop that only runs while actively hovering or settling back to rest
  const startAnimationLoop = () => {
    if (rafRef.current !== null) return;
    const tick = () => {
      const t = targetTilt.current;
      const c = currentTilt.current;

      c.rx += (t.rx - c.rx) * 0.14;
      c.ry += (t.ry - c.ry) * 0.14;
      c.gx += (t.gx - c.gx) * 0.16;
      c.gy += (t.gy - c.gy) * 0.16;

      if (cardRef.current) {
        const z = t.active ? 14 : 0;
        cardRef.current.style.transform = `rotateX(${c.rx.toFixed(2)}deg) rotateY(${c.ry.toFixed(2)}deg) translateZ(${z}px)`;
      }
      if (rimHighlightRef.current) {
        rimHighlightRef.current.style.background = `radial-gradient(240px circle at ${c.gx.toFixed(1)}% ${c.gy.toFixed(1)}%, rgba(243, 242, 238, 0.65) 0%, ${theme.specular} 38%, transparent 74%)`;
      }
      if (glareRef.current) {
        glareRef.current.style.background = `radial-gradient(300px circle at ${c.gx.toFixed(1)}% ${c.gy.toFixed(1)}%, rgba(243, 242, 238, 0.09) 0%, ${theme.specular.replace(/[\d.]+\)$/, '0.04)')} 40%, transparent 72%)`;
      }

      const settled =
        !t.active &&
        Math.abs(c.rx) < 0.04 &&
        Math.abs(c.ry) < 0.04 &&
        Math.abs(c.gx - 50) < 0.2 &&
        Math.abs(c.gy - 50) < 0.2;

      if (settled) {
        c.rx = 0;
        c.ry = 0;
        c.gx = 50;
        c.gy = 50;
        if (cardRef.current) {
          cardRef.current.style.transform = 'rotateX(0deg) rotateY(0deg) translateZ(0px)';
        }
        rafRef.current = null;
        return;
      }

      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isDesktop) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;
    targetTilt.current = {
      rx: -((y - centerY) / centerY) * 8.0,
      ry: ((x - centerX) / centerX) * 8.0,
      gx: (x / rect.width) * 100,
      gy: (y / rect.height) * 100,
      active: true,
    };
    startAnimationLoop();
  };

  const handleMouseEnter = () => {
    if (!isDesktop) return;
    setIsHovered(true);
    targetTilt.current.active = true;
    startAnimationLoop();
  };

  const handleMouseLeave = () => {
    if (!isDesktop) return;
    setIsHovered(false);
    targetTilt.current = { rx: 0, ry: 0, gx: 50, gy: 50, active: false };
    startAnimationLoop();
  };

  if (!isDesktop) {
    return (
      <Link
        href={`/tools/${tool.slug}`}
        className="group relative p-4 rounded-2xl studio-glass active:scale-[0.99] transition-transform flex flex-col justify-between overflow-hidden"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center border bg-gradient-to-br ${theme.bg} ${theme.border} ${theme.color} shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]`}
            >
              <IconRenderer name={tool.icon} className="w-5 h-5" />
            </div>

            <div className="flex items-center gap-1.5">
              {onToggleFavorite && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onToggleFavorite(tool.slug, e);
                  }}
                  className={`p-1.5 rounded-full ${
                    isFavorite
                      ? 'text-amber-300 bg-amber-400/10'
                      : 'text-[#9395a0] hover:text-amber-300'
                  }`}
                  aria-label="Toggle favorite"
                >
                  <Star className={`w-4 h-4 ${isFavorite ? 'fill-amber-300' : ''}`} />
                </button>
              )}

              {showBadge && tool.badge && (
                <span className="px-2.5 py-0.5 rounded-[100px] bg-[#f3f2ee]/[0.07] border border-[#f3f2ee]/12 text-[#f3f2ee] font-mono-studio text-[9px] uppercase tracking-wider">
                  {tool.badge}
                </span>
              )}

              <span className="px-2.5 py-0.5 rounded-[100px] bg-[#f3f2ee]/[0.04] text-[#9395a0] border border-[#f3f2ee]/10 text-[10px] font-mono-studio uppercase">
                {tool.category}
              </span>
            </div>
          </div>

          <div>
            <h3 className="font-display text-sm font-bold text-[#f3f2ee] flex items-center justify-between">
              <span>{tool.name}</span>
              <ArrowUpRight className="w-4 h-4 text-[#9395a0]" />
            </h3>
            <p className="text-xs text-[#9395a0] mt-1 line-clamp-2 leading-relaxed">
              {tool.description}
            </p>
          </div>
        </div>

        <div className="pt-2.5 mt-3 border-t border-[#f3f2ee]/10 flex items-center justify-between text-[11px] font-mono-studio">
          <span className="text-[#9395a0]">LOCAL WASM</span>
          <span className="text-[#f3f2ee] font-semibold flex items-center gap-1">
            OPEN <ArrowUpRight className="w-3 h-3 inline" />
          </span>
        </div>
      </Link>
    );
  }

  return (
    <div
      className="w-full animate-card-enter"
      style={{
        perspective: '1200px',
        animationDelay: `${Math.min(index, 11) * 40}ms`,
      }}
    >
      <Link
        ref={cardRef}
        href={`/tools/${tool.slug}`}
        onMouseMove={handleMouseMove}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className="group relative p-5 rounded-3xl bg-gradient-to-b from-[#0e1017]/90 to-[#07080c]/95 backdrop-blur-xl border border-[#f3f2ee]/12 hover:border-[#f3f2ee]/30 flex flex-col justify-between min-h-[196px] will-change-transform"
        style={{
          transform: 'rotateX(0deg) rotateY(0deg) translateZ(0px)',
          transformStyle: 'preserve-3d',
          transition: 'box-shadow 0.35s ease, border-color 0.3s ease',
          boxShadow: isHovered
            ? `0 32px 62px -18px rgba(0, 0, 0, 0.95), 0 0 34px -12px ${theme.specular}, inset 0 1px 0 0 rgba(243, 242, 238, 0.22)`
            : '0 12px 28px -14px rgba(0, 0, 0, 0.82), inset 0 1px 0 0 rgba(243, 242, 238, 0.08)',
        }}
      >
        {/* LAYER 0: Recessed Glass Inner Well (Z = -8px) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-2 rounded-2xl bg-[#050609]/65 border border-[#f3f2ee]/[0.06] shadow-[inset_0_2px_12px_rgba(0,0,0,0.85)]"
          style={{ transform: 'translateZ(-8px)' }}
        />

        {/* Dynamic Specular Rim Highlight */}
        <div
          ref={rimHighlightRef}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 rounded-3xl z-20 transition-opacity duration-300 ${
            isHovered ? 'opacity-100' : 'opacity-0'
          }`}
          style={{
            padding: '1.5px',
            WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
            WebkitMaskComposite: 'xor',
            maskComposite: 'exclude',
          }}
        />

        {/* Specular Surface Glare */}
        <div
          ref={glareRef}
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-px rounded-3xl z-20 transition-opacity duration-300 ${
            isHovered ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Lusion + Corner Micro-Ticks */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2.5 left-3 font-mono-studio text-[9px] text-[#f3f2ee]/20 group-hover:text-[#f3f2ee]/65 transition-colors"
          style={{ transform: 'translateZ(4px)' }}
        >
          +
        </span>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2.5 right-3 font-mono-studio text-[9px] text-[#f3f2ee]/20 group-hover:text-[#f3f2ee]/65 transition-colors"
          style={{ transform: 'translateZ(4px)' }}
        >
          +
        </span>

        {/* LAYER 1 & 2: Header Badges & Floating 3D-Extruded Icon */}
        <div className="space-y-3.5 relative z-10" style={{ transformStyle: 'preserve-3d' }}>
          <div className="flex items-center justify-between" style={{ transformStyle: 'preserve-3d' }}>
            {/* 3D-Extruded Icon Badge Assembly */}
            <div
              className="relative w-11 h-11 transition-transform duration-300 ease-out"
              style={{
                transformStyle: 'preserve-3d',
                transform: isHovered ? 'translateZ(34px) scale(1.06)' : 'translateZ(12px)',
              }}
            >
              {/* Extruded Depth Backing Plate */}
              <div
                aria-hidden="true"
                className={`absolute inset-0 rounded-2xl border ${theme.extrude} blur-[0.5px]`}
                style={{ transform: 'translateZ(-10px) translateY(3px)' }}
              />
              {/* Floating Front Glass Prism Badge */}
              <div
                className={`relative w-full h-full rounded-2xl flex items-center justify-center border bg-gradient-to-br ${theme.bg} ${theme.border} ${theme.color} shadow-[0_14px_24px_-8px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.34)]`}
              >
                <IconRenderer name={tool.icon} className="w-5 h-5" />
              </div>
            </div>

            <div
              className="flex items-center gap-1.5 transition-transform duration-300 ease-out"
              style={{
                transform: isHovered ? 'translateZ(20px)' : 'translateZ(6px)',
              }}
            >
              {onToggleFavorite && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onToggleFavorite(tool.slug, e);
                  }}
                  className={`p-1.5 rounded-full transition-all cursor-pointer ${
                    isFavorite
                      ? 'text-amber-300 bg-amber-400/12'
                      : 'text-[#9395a0] hover:text-amber-300 hover:bg-[#f3f2ee]/10 opacity-0 group-hover:opacity-100'
                  }`}
                  title={isFavorite ? 'Remove from Pinned Favorites' : 'Pin to Favorites'}
                  aria-label="Toggle favorite"
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      isFavorite ? 'fill-amber-300 animate-star-pop' : ''
                    }`}
                  />
                </button>
              )}

              {showBadge && tool.badge && (
                <span className="px-2.5 py-0.5 rounded-[100px] bg-[#f3f2ee]/[0.07] border border-[#f3f2ee]/14 text-[#f3f2ee] font-mono-studio text-[9px] uppercase tracking-wider">
                  {tool.badge}
                </span>
              )}

              <span className="px-2.5 py-0.5 rounded-[100px] bg-[#f3f2ee]/[0.03] text-[#9395a0] border border-[#f3f2ee]/10 text-[9px] font-mono-studio uppercase tracking-wider flex items-center gap-1">
                <span className={`w-1.5 h-1.5 rounded-full ${theme.dot} animate-pulse`} />
                {tool.category}
              </span>
            </div>
          </div>

          {/* Elevated Title & Description (Z = 22px on hover) */}
          <div
            className="transition-transform duration-300 ease-out"
            style={{
              transform: isHovered ? 'translateZ(22px)' : 'translateZ(6px)',
            }}
          >
            <h3 className="font-display text-sm sm:text-base font-bold text-[#f3f2ee] transition-colors flex items-center justify-between gap-2">
              <span className="truncate">{tool.name}</span>
              <ArrowUpRight className="w-4 h-4 text-[#9395a0] group-hover:text-[#f3f2ee] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0" />
            </h3>
            <p className="text-xs text-[#9395a0] mt-1.5 line-clamp-2 leading-relaxed">
              {tool.description}
            </p>
          </div>
        </div>

        {/* Footer Plane (Z = 14px on hover) */}
        <div
          className="pt-3 mt-4 border-t border-[#f3f2ee]/10 flex items-center justify-between text-[10px] font-mono-studio relative z-10 transition-transform duration-300 ease-out"
          style={{
            transform: isHovered ? 'translateZ(14px)' : 'translateZ(4px)',
          }}
        >
          <span className="text-[#9395a0] tracking-wider uppercase">Client-Side</span>
          <span className="text-[#f3f2ee]/80 group-hover:text-[#7dd3fc] transition-colors tracking-wider uppercase flex items-center gap-1">
            Launch Workspace
          </span>
        </div>
      </Link>
    </div>
  );
};
