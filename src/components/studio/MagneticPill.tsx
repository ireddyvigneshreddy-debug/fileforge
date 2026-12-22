'use client';

import React, { useRef } from 'react';
import Link from 'next/link';
import gsap from 'gsap';

interface MagneticPillProps {
  children: React.ReactNode;
  href?: string;
  onClick?: (e: React.MouseEvent<HTMLElement>) => void;
  className?: string;
  variant?: 'alabaster' | 'glass' | 'accent';
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
  magneticStrength?: number;
}

export const MagneticPill: React.FC<MagneticPillProps> = ({
  children,
  href,
  onClick,
  className = '',
  variant = 'glass',
  type = 'button',
  disabled = false,
  title,
  ariaLabel,
  magneticStrength = 0.28,
}) => {
  const elRef = useRef<HTMLElement | null>(null);
  const fillRef = useRef<HTMLSpanElement | null>(null);

  const handleMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    const el = elRef.current;
    if (!el || disabled) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const rect = el.getBoundingClientRect();
    const relX = e.clientX - rect.left - rect.width / 2;
    const relY = e.clientY - rect.top - rect.height / 2;

    gsap.to(el, {
      x: relX * magneticStrength,
      y: relY * magneticStrength,
      duration: 0.35,
      ease: 'power3.out',
      overwrite: 'auto',
    });
  };

  const handleMouseEnter = (e: React.MouseEvent<HTMLElement>) => {
    const el = elRef.current;
    const fill = fillRef.current;
    if (!el || !fill || disabled) return;

    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    gsap.set(fill, { left: x, top: y, scale: 0, opacity: 1 });
    gsap.to(fill, {
      scale: 2.8,
      duration: 0.52,
      ease: 'power3.out',
      overwrite: 'auto',
    });
  };

  const handleMouseLeave = (e: React.MouseEvent<HTMLElement>) => {
    const el = elRef.current;
    const fill = fillRef.current;

    if (el) {
      gsap.to(el, {
        x: 0,
        y: 0,
        duration: 0.55,
        ease: 'elastic.out(1, 0.45)',
        overwrite: 'auto',
      });
    }
    if (fill && el) {
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      gsap.to(fill, {
        left: x,
        top: y,
        scale: 0,
        opacity: 0,
        duration: 0.4,
        ease: 'power2.inOut',
        overwrite: 'auto',
      });
    }
  };

  const variantClasses =
    variant === 'alabaster'
      ? 'bg-[#f3f2ee] text-[#060609] border border-[#f3f2ee] hover:text-[#f3f2ee]'
      : variant === 'accent'
      ? 'bg-gradient-to-r from-[#7dd3fc] to-[#a5b4fc] text-[#060609] border border-white/25 hover:text-[#060609]'
      : 'bg-[#0b0c10]/75 text-[#f3f2ee] border border-[#f3f2ee]/15 backdrop-blur-xl hover:border-[#f3f2ee]/40 hover:text-[#060609]';

  const fillColor =
    variant === 'alabaster'
      ? 'bg-[#0b0c10]'
      : variant === 'accent'
      ? 'bg-[#f3f2ee]'
      : 'bg-[#f3f2ee]';

  const baseClass = `group relative inline-flex items-center justify-center gap-2 overflow-hidden rounded-[100px] px-5 py-2.5 text-xs sm:text-sm font-semibold tracking-tight transition-colors duration-300 select-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${variantClasses} ${className}`;

  const inner = (
    <>
      <span
        ref={fillRef}
        aria-hidden="true"
        className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-[150%] aspect-square rounded-full scale-0 opacity-0 ${fillColor}`}
      />
      <span className="relative z-10 inline-flex items-center justify-center gap-2">
        {children}
      </span>
    </>
  );

  if (href) {
    return (
      <Link
        href={href}
        ref={(node) => {
          elRef.current = node;
        }}
        onClick={onClick}
        onMouseMove={handleMouseMove}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className={baseClass}
        title={title}
        aria-label={ariaLabel}
      >
        {inner}
      </Link>
    );
  }

  return (
    <button
      type={type}
      disabled={disabled}
      ref={(node) => {
        elRef.current = node;
      }}
      onClick={onClick}
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={baseClass}
      title={title}
      aria-label={ariaLabel}
    >
      {inner}
    </button>
  );
};
