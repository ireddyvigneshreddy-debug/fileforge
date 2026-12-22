'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  Search,
  Sparkles,
  Layers,
  FileText,
  Image as ImageIcon,
  FileSpreadsheet,
  Menu,
  X,
  Sun,
  Moon,
  Bug,
} from 'lucide-react';
import { CATEGORIES, TOOLS } from '@/lib/tools-registry';
import { PWAInstallButton } from '@/components/common/PWARegistration';
import { QuickFindModal } from '@/components/common/QuickFindModal';
import { FeedbackModal } from '@/components/common/FeedbackModal';
import { BrandLogo } from '@/components/common/BrandLogo';

interface NavbarProps {
  onSearchClick?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ onSearchClick }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [internalSearchOpen, setInternalSearchOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [isDark, setIsDark] = useState(true);
  const scrollBarRef = useRef<HTMLDivElement>(null);

  const handleOpenSearch = useCallback(() => {
    if (onSearchClick) {
      onSearchClick();
    } else {
      setInternalSearchOpen(true);
    }
  }, [onSearchClick]);

  // Global keyboard shortcut ('/' or 'Cmd+K' / 'Ctrl+K') on every page
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA'
      ) {
        return;
      }
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || e.key === '/') {
        e.preventDefault();
        handleOpenSearch();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleOpenSearch]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      setIsDark(document.documentElement.classList.contains('dark'));
    }
  }, []);

  // Direct DOM scroll-progress hairline (zero React re-renders)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId = 0;
    const updateBar = () => {
      rafId = 0;
      if (!scrollBarRef.current) return;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, window.scrollY / maxScroll));
      scrollBarRef.current.style.transform = `scaleX(${progress.toFixed(4)})`;
    };
    const onScroll = () => {
      if (!rafId) rafId = requestAnimationFrame(updateBar);
    };
    updateBar();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  const toggleTheme = () => {
    if (typeof document === 'undefined') return;
    if (isDark) {
      document.documentElement.classList.remove('dark');
      setIsDark(false);
    } else {
      document.documentElement.classList.add('dark');
      setIsDark(true);
    }
  };

  const navItems = [
    { id: 'ai', label: 'AI & OCR', icon: Sparkles, accent: 'text-[#7dd3fc]' },
    { id: 'pdf', label: 'PDF Studio', icon: FileText, accent: 'text-rose-300' },
    { id: 'image', label: 'Image Lab', icon: ImageIcon, accent: 'text-emerald-300' },
    { id: 'document', label: 'Office', icon: FileSpreadsheet, accent: 'text-amber-300' },
    { id: 'utility', label: 'Security', icon: Layers, accent: 'text-[#a5b4fc]' },
  ];

  return (
    <>
      <header className="sticky top-0 z-50 studio-glass border-b border-[#f3f2ee]/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          {/* Brand Logo + Live Studio Pulse */}
          <div className="flex items-center gap-3 shrink-0">
            <Link href="/" className="flex items-center gap-3 group shrink-0">
              <BrandLogo size={36} />
              <span className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#f3f2ee] flex items-center">
                File<span className="gradient-text font-bold">Forge</span>
              </span>
            </Link>

            <span className="hidden xl:inline-flex items-center gap-2 px-2.5 py-1 rounded-[100px] bg-emerald-500/10 border border-emerald-400/25 text-emerald-300 text-[10px] font-mono-studio uppercase tracking-wider">
              <span className="flex items-end gap-[2px] h-2.5" aria-hidden="true">
                <span className="w-[2px] h-full rounded-full bg-emerald-400 animate-eq-bar" style={{ animationDelay: '0ms' }} />
                <span className="w-[2px] h-full rounded-full bg-[#7dd3fc] animate-eq-bar" style={{ animationDelay: '240ms' }} />
                <span className="w-[2px] h-full rounded-full bg-emerald-400 animate-eq-bar" style={{ animationDelay: '480ms' }} />
              </span>
              <span>Live RAM</span>
            </span>
          </div>

          {/* Desktop Navigation — Lusion Pill Links */}
          <nav className="hidden lg:flex items-center gap-1 p-1 rounded-[100px] bg-[#0b0c10]/70 border border-[#f3f2ee]/10">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.id}
                  href={`/#${item.id}`}
                  onClick={() => window.dispatchEvent(new CustomEvent('fileforge:category', { detail: item.id }))}
                  className="group relative overflow-hidden px-3.5 py-1.5 rounded-[100px] text-xs font-medium text-[#d8d7d0] hover:text-[#060609] transition-colors duration-300 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 rounded-[100px] bg-[#f3f2ee] scale-x-0 group-hover:scale-x-100 origin-left transition-transform duration-300 ease-out"
                  />
                  <Icon className={`relative z-10 w-3.5 h-3.5 ${item.accent} group-hover:text-[#060609] transition-colors shrink-0`} />
                  <span className="relative z-10 whitespace-nowrap">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Right Action Cluster */}
          <div className="flex items-center gap-2">
            <PWAInstallButton />

            {/* Universal Search Pill */}
            <button
              type="button"
              onClick={handleOpenSearch}
              className="group relative overflow-hidden p-2 sm:px-3.5 sm:py-1.5 rounded-[100px] bg-[#0b0c10]/80 hover:bg-[#f3f2ee] text-[#d8d7d0] hover:text-[#060609] border border-[#f3f2ee]/15 text-xs flex items-center gap-2 transition-all duration-300 cursor-pointer whitespace-nowrap shrink-0"
              title="Search tools (Press / or ⌘K)"
              aria-label="Search all tools"
            >
              <Search className="w-3.5 h-3.5 text-[#7dd3fc] group-hover:text-[#060609] transition-colors shrink-0" />
              <span className="hidden sm:inline font-medium whitespace-nowrap">Search {TOOLS.length}</span>
              <kbd className="hidden md:inline font-mono-studio text-[10px] bg-[#f3f2ee]/10 group-hover:bg-[#060609]/10 text-[#9395a0] group-hover:text-[#060609] px-1.5 py-0.2 rounded-[100px]">
                /
              </kbd>
            </button>

            {/* Feedback Pill */}
            <button
              type="button"
              onClick={() => setFeedbackOpen(true)}
              className="hidden sm:flex items-center gap-1.5 px-3.5 py-1.5 rounded-[100px] bg-[#f3f2ee]/[0.06] hover:bg-[#f3f2ee] text-[#f3f2ee] hover:text-[#060609] border border-[#f3f2ee]/15 text-xs font-medium transition-all duration-300 cursor-pointer whitespace-nowrap shrink-0"
              title="Report an error or request a fix"
            >
              <Bug className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline whitespace-nowrap">Report</span>
            </button>

            {/* Theme Toggle Pill */}
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-[100px] bg-[#f3f2ee]/[0.06] hover:bg-[#f3f2ee] text-[#d8d7d0] hover:text-[#060609] border border-[#f3f2ee]/12 transition-all duration-300 cursor-pointer"
              title={isDark ? 'Switch to Alabaster Light Mode' : 'Switch to Obsidian Dark Mode'}
              aria-label="Toggle color theme"
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-indigo-500" />}
            </button>

            {/* Mobile Hamburger */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-2 rounded-[100px] border border-[#f3f2ee]/12 text-[#d8d7d0] hover:text-[#f3f2ee] cursor-pointer"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Menu Dropdown */}
        {mobileMenuOpen && (
          <div className="lg:hidden studio-glass-strong border-b border-[#f3f2ee]/10 px-4 pt-3 pb-5 space-y-3">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                handleOpenSearch();
              }}
              className="w-full flex items-center gap-3 px-4 py-2.5 rounded-[100px] bg-[#f3f2ee] text-[#060609] font-semibold text-sm transition cursor-pointer"
            >
              <Search className="w-4 h-4" />
              <span>Search all {TOOLS.length} tools...</span>
              <span className="ml-auto font-mono-studio text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-[100px] bg-[#060609]/10">
                Offline
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setFeedbackOpen(true);
              }}
              className="w-full flex items-center gap-2.5 px-4 py-2.5 rounded-[100px] bg-[#f3f2ee]/[0.06] border border-[#f3f2ee]/15 text-[#f3f2ee] font-medium text-sm transition cursor-pointer"
            >
              <Bug className="w-4 h-4 text-[#7dd3fc]" />
              <span>Report an Issue or Request Fix</span>
            </button>

            <div className="grid grid-cols-2 gap-1.5 pt-1">
              {CATEGORIES.map((cat) => (
                <Link
                  key={cat.id}
                  href={`/#${cat.id}`}
                  onClick={() => {
                    setMobileMenuOpen(false);
                    window.dispatchEvent(new CustomEvent('fileforge:category', { detail: cat.id }));
                  }}
                  className="px-3.5 py-2 rounded-[100px] bg-[#f3f2ee]/[0.04] border border-[#f3f2ee]/10 text-xs text-[#d8d7d0] hover:text-[#f3f2ee] text-center"
                >
                  {cat.label}
                </Link>
              ))}
            </div>

            <div className="pt-2 border-t border-[#f3f2ee]/10 flex items-center gap-2 text-xs text-emerald-400">
              <ShieldCheck className="w-4 h-4" />
              <span>100% In-Browser • Zero Cloud Uploads</span>
            </div>
          </div>
        )}
        {/* Live Scroll Progress Prism Hairline */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-0 right-0 bottom-0 h-[2px] overflow-hidden"
        >
          <div
            ref={scrollBarRef}
            className="h-full w-full origin-left bg-gradient-to-r from-[#7dd3fc] via-[#a5b4fc] to-[#6ee7b7] transition-transform duration-75 ease-out"
            style={{ transform: 'scaleX(0)' }}
          />
        </div>
      </header>

      {!onSearchClick && (
        <QuickFindModal
          isOpen={internalSearchOpen}
          onClose={() => setInternalSearchOpen(false)}
        />
      )}

      <FeedbackModal
        isOpen={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
      />
    </>
  );
};
