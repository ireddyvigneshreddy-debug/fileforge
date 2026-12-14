'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { ArrowRight, Star } from 'lucide-react';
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
}

export const InteractiveToolCard: React.FC<InteractiveToolCardProps> = ({
  tool,
  isFavorite = false,
  onToggleFavorite,
  showBadge = true,
}) => {
  const [tilt, setTilt] = useState({ rotateX: 0, rotateY: 0, glareX: 50, glareY: 50 });
  const [isHovered, setIsHovered] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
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

  const handleMouseMove = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isDesktop) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clientX = e.clientX;
    const clientY = e.clientY;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const centerX = rect.width / 2;
      const centerY = rect.height / 2;
      // Restrained, realistic physical tilt
      const rotateX = -((y - centerY) / centerY) * 5.2;
      const rotateY = ((x - centerX) / centerX) * 5.2;
      const glareX = (x / rect.width) * 100;
      const glareY = (y / rect.height) * 100;
      setTilt({ rotateX, rotateY, glareX, glareY });
    });
  };

  const handleMouseEnter = () => {
    if (isDesktop) setIsHovered(true);
  };

  const handleMouseLeave = () => {
    if (isDesktop) {
      setIsHovered(false);
      setTilt({ rotateX: 0, rotateY: 0, glareX: 50, glareY: 50 });
    }
  };

  const getCategoryTheme = (cat: ToolCategory) => {
    switch (cat) {
      case 'pdf':
        return {
          color: 'text-rose-400',
          bg: 'bg-rose-500/10',
          border: 'border-rose-500/20',
          accent: 'rgba(244, 63, 94, 0.14)',
        };
      case 'image':
        return {
          color: 'text-emerald-400',
          bg: 'bg-emerald-500/10',
          border: 'border-emerald-500/20',
          accent: 'rgba(16, 185, 129, 0.14)',
        };
      case 'document':
        return {
          color: 'text-amber-400',
          bg: 'bg-amber-500/10',
          border: 'border-amber-500/20',
          accent: 'rgba(245, 158, 11, 0.14)',
        };
      case 'utility':
        return {
          color: 'text-indigo-400',
          bg: 'bg-indigo-500/10',
          border: 'border-indigo-500/20',
          accent: 'rgba(129, 140, 248, 0.14)',
        };
      case 'ai':
        return {
          color: 'text-sky-400',
          bg: 'bg-sky-500/10',
          border: 'border-sky-500/20',
          accent: 'rgba(56, 189, 248, 0.14)',
        };
      default:
        return {
          color: 'text-blue-400',
          bg: 'bg-blue-500/10',
          border: 'border-blue-500/20',
          accent: 'rgba(59, 130, 246, 0.14)',
        };
    }
  };

  const theme = getCategoryTheme(tool.category);

  if (!isDesktop) {
    return (
      <Link
        href={`/tools/${tool.slug}`}
        className="group relative p-4 rounded-2xl bg-[#0a0f1c]/90 border border-white/[0.08] active:border-white/20 flex flex-col justify-between overflow-hidden shadow-sm active:scale-[0.99] transition-transform"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center border ${theme.bg} ${theme.border} ${theme.color}`}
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
                  className={`p-1.5 rounded-lg ${
                    isFavorite
                      ? 'text-amber-400 bg-amber-400/10'
                      : 'text-slate-500 hover:text-amber-400'
                  }`}
                  aria-label="Toggle favorite"
                >
                  <Star className={`w-4 h-4 ${isFavorite ? 'fill-amber-400' : ''}`} />
                </button>
              )}

              {showBadge && tool.badge && (
                <span className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-slate-300 font-semibold text-[10px] uppercase tracking-wider">
                  {tool.badge}
                </span>
              )}

              <span className="px-2 py-0.5 rounded-full bg-white/[0.04] text-slate-400 border border-white/[0.08] text-[10px] font-medium capitalize">
                {tool.category}
              </span>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold text-slate-100 flex items-center justify-between">
              <span>{tool.name}</span>
              <ArrowRight className="w-4 h-4 text-slate-500" />
            </h3>
            <p className="text-xs text-slate-400 mt-1 line-clamp-2 leading-relaxed">
              {tool.description}
            </p>
          </div>
        </div>

        <div className="pt-2.5 mt-2.5 border-t border-white/[0.05] flex items-center justify-between text-[11px] text-slate-400">
          <span className="text-slate-500 font-medium">100% In-Browser</span>
          <span className="text-blue-400 font-semibold flex items-center gap-1">
            Open <ArrowRight className="w-3 h-3 inline" />
          </span>
        </div>
      </Link>
    );
  }

  return (
    <div className="w-full" style={{ perspective: '1200px' }}>
      <Link
        href={`/tools/${tool.slug}`}
        onMouseMove={handleMouseMove}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className="group relative p-4 sm:p-5 rounded-2xl bg-gradient-to-b from-[#0c1220]/90 to-[#070b14]/95 backdrop-blur-xl border border-white/[0.08] hover:border-white/20 flex flex-col justify-between overflow-hidden"
        style={{
          transform: isHovered
            ? `rotateX(${tilt.rotateX.toFixed(2)}deg) rotateY(${tilt.rotateY.toFixed(2)}deg) translateZ(10px)`
            : 'rotateX(0deg) rotateY(0deg) translateZ(0px)',
          transformStyle: 'preserve-3d',
          transition: isHovered
            ? 'transform 0.14s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.3s ease, border-color 0.25s ease'
            : 'transform 0.55s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.5s ease, border-color 0.3s ease',
          boxShadow: isHovered
            ? `0 24px 48px -16px rgba(0, 0, 0, 0.92), 0 8px 24px -10px ${theme.accent}, inset 0 1px 0 0 rgba(255, 255, 255, 0.16)`
            : '0 8px 20px -8px rgba(0, 0, 0, 0.72), inset 0 1px 0 0 rgba(255, 255, 255, 0.06)',
        }}
      >
        {/* Subtle studio light reflection on smoked glass */}
        {isHovered && (
          <div
            className="pointer-events-none absolute -inset-px rounded-2xl z-30"
            style={{
              background: `radial-gradient(280px circle at ${tilt.glareX}% ${tilt.glareY}%, rgba(255, 255, 255, 0.09) 0%, transparent 72%)`,
            }}
          />
        )}

        <div className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/15 to-transparent pointer-events-none" />

        <div className="space-y-3 relative z-10" style={{ transformStyle: 'preserve-3d' }}>
          <div className="flex items-center justify-between" style={{ transformStyle: 'preserve-3d' }}>
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center border ${theme.bg} ${theme.border} ${theme.color} transition-transform duration-300`}
              style={{
                transform: isHovered ? 'translateZ(18px)' : 'translateZ(0px)',
              }}
            >
              <IconRenderer name={tool.icon} className="w-5 h-5" />
            </div>

            <div
              className="flex items-center gap-1.5"
              style={{
                transform: isHovered ? 'translateZ(14px)' : 'translateZ(0px)',
                transition: 'transform 0.25s ease-out',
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
                  className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                    isFavorite
                      ? 'text-amber-400 bg-amber-400/10'
                      : 'text-slate-500 hover:text-amber-400 hover:bg-white/5 opacity-0 group-hover:opacity-100'
                  }`}
                  title={isFavorite ? 'Remove from Pinned Favorites' : 'Pin to Favorites'}
                  aria-label="Toggle favorite"
                >
                  <Star
                    className={`w-4 h-4 ${
                      isFavorite ? 'fill-amber-400 animate-star-pop' : ''
                    }`}
                  />
                </button>
              )}

              {showBadge && tool.badge && (
                <span className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-slate-300 font-semibold text-[10px] uppercase tracking-wider">
                  {tool.badge}
                </span>
              )}

              <span className="px-2 py-0.5 rounded-full bg-white/[0.04] text-slate-400 border border-white/[0.08] text-[10px] font-medium capitalize">
                {tool.category}
              </span>
            </div>
          </div>

          <div
            style={{
              transform: isHovered ? 'translateZ(12px)' : 'translateZ(0px)',
              transition: 'transform 0.25s ease-out',
            }}
          >
            <h3 className="text-sm sm:text-base font-bold text-slate-100 group-hover:text-white transition-colors flex items-center justify-between">
              <span>{tool.name}</span>
              <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-slate-200 group-hover:translate-x-1 transition-all" />
            </h3>
            <p className="text-xs text-slate-400 mt-1 line-clamp-2 leading-relaxed">
              {tool.description}
            </p>
          </div>
        </div>

        <div
          className="pt-3 mt-3 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-slate-400 relative z-10"
          style={{
            transform: isHovered ? 'translateZ(8px)' : 'translateZ(0px)',
            transition: 'transform 0.25s ease-out',
          }}
        >
          <span className="text-slate-500 font-medium">100% In-Browser</span>
          <span className="text-blue-400 font-semibold group-hover:text-blue-300 transition-colors flex items-center gap-1">
            Open Tool <ArrowRight className="w-3 h-3 inline" />
          </span>
        </div>
      </Link>
    </div>
  );
};
