'use client';

import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

interface MaskedHeadingProps {
  lines: React.ReactNode[];
  as?: 'h1' | 'h2' | 'h3';
  className?: string;
  lineClassName?: string;
  trigger?: 'mount' | 'scroll';
  delay?: number;
}

export const MaskedHeading: React.FC<MaskedHeadingProps> = ({
  lines,
  as: Tag = 'h1',
  className = '',
  lineClassName = '',
  trigger = 'scroll',
  delay = 0,
}) => {
  const rootRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const innerLines = el.querySelectorAll<HTMLElement>('[data-masked-line]');
    if (!innerLines.length) return;

    if (prefersReduced) {
      gsap.set(innerLines, { yPercent: 0, opacity: 1 });
      return;
    }

    const ctx = gsap.context(() => {
      if (trigger === 'mount') {
        gsap.fromTo(
          innerLines,
          { yPercent: 110, opacity: 0 },
          {
            yPercent: 0,
            opacity: 1,
            duration: 0.95,
            stagger: 0.09,
            delay,
            ease: 'power4.out',
          }
        );
      } else {
        gsap.fromTo(
          innerLines,
          { yPercent: 110, opacity: 0 },
          {
            yPercent: 0,
            opacity: 1,
            duration: 0.9,
            stagger: 0.08,
            ease: 'power4.out',
            scrollTrigger: {
              trigger: el,
              start: 'top 88%',
              once: true,
            },
          }
        );
      }
    }, el);

    return () => ctx.revert();
  }, [trigger, delay, lines.length]);

  return (
    <Tag ref={rootRef} className={`font-display ${className}`}>
      {lines.map((line, i) => (
        <span key={i} className="block overflow-hidden pb-[0.06em]">
          <span data-masked-line className={`block will-change-transform ${lineClassName}`}>
            {line}
          </span>
        </span>
      ))}
    </Tag>
  );
};

interface CrosshairDividerProps {
  index?: string;
  label: string;
  meta?: string;
  className?: string;
}

export const CrosshairDivider: React.FC<CrosshairDividerProps> = ({
  index,
  label,
  meta,
  className = '',
}) => {
  return (
    <div className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${className}`}>
      <div className="relative border-t border-[#f3f2ee]/12 pt-3 flex items-center justify-between text-[10px] sm:text-[11px] font-mono-studio uppercase tracking-[0.2em] text-[#9395a0]">
        {/* Left + Crosshair Tick */}
        <span
          aria-hidden="true"
          className="absolute -top-[9px] -left-[4px] text-[#f3f2ee]/45 text-xs leading-none select-none font-mono-studio"
        >
          +
        </span>
        {/* Right + Crosshair Tick */}
        <span
          aria-hidden="true"
          className="absolute -top-[9px] -right-[4px] text-[#f3f2ee]/45 text-xs leading-none select-none font-mono-studio"
        >
          +
        </span>

        <div className="flex items-center gap-2.5">
          {index && <span className="text-[#f3f2ee]/75 font-semibold">{index}</span>}
          <span>{label}</span>
        </div>

        {meta && (
          <span className="hidden sm:inline-block text-[#9395a0]/80">{meta}</span>
        )}
      </div>
    </div>
  );
};

export const CrosshairCorners: React.FC<{ className?: string; tone?: 'subtle' | 'bright' }> = ({
  className = '',
  tone = 'subtle',
}) => {
  const color = tone === 'bright' ? 'text-[#f3f2ee]/55' : 'text-[#f3f2ee]/30';
  return (
    <div aria-hidden="true" className={`pointer-events-none select-none absolute inset-0 ${className}`}>
      <span className={`absolute top-2.5 left-3 font-mono-studio text-[11px] leading-none ${color}`}>+</span>
      <span className={`absolute top-2.5 right-3 font-mono-studio text-[11px] leading-none ${color}`}>+</span>
      <span className={`absolute bottom-2.5 left-3 font-mono-studio text-[11px] leading-none ${color}`}>+</span>
      <span className={`absolute bottom-2.5 right-3 font-mono-studio text-[11px] leading-none ${color}`}>+</span>
    </div>
  );
};
