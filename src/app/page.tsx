'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import Link from 'next/link';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { QuickFindModal } from '@/components/common/QuickFindModal';
import { InteractiveToolCard } from '@/components/common/InteractiveToolCard';
import { Hero3DStage } from '@/components/common/Hero3DStage';
import { HeroLiveDropzoneCard } from '@/components/common/HeroLiveDropzoneCard';
import { ScrollReveal3D } from '@/components/common/ScrollReveal3D';
import { FeedbackReportBlock } from '@/components/common/FeedbackReportBlock';
import { GlobalDropDetector } from '@/components/common/GlobalDropDetector';
import { IconRenderer } from '@/components/common/IconRenderer';
import { ModuleSectionHeader } from '@/components/studio/ModuleSectionHeader';
import { MagneticPill } from '@/components/studio/MagneticPill';
import type { SpatialModule } from '@/components/studio/spatial-world-types';
import {
  MaskedHeading,
  CrosshairDivider,
  CrosshairCorners,
} from '@/components/studio/EditorialPrimitives';
import { useStudio } from '@/components/studio/StudioShell';
import { TOOLS, CATEGORIES, ToolCategory, ToolDefinition } from '@/lib/tools-registry';
import {
  Search,
  ShieldCheck,
  ShieldAlert,
  Zap,
  Sparkles,
  Flame,
  Star,
  X,
  Layers,
  ArrowUpRight,
  ArrowDown,
  History,
  FileCode,
  Type,
  Activity,
} from 'lucide-react';

const MODULE_ORDER: ToolCategory[] = ['ai', 'pdf', 'image', 'document', 'utility'];

const MODULE_LABELS: Record<ToolCategory, string> = {
  ai: 'AI & OCR',
  pdf: 'PDF Studio',
  image: 'Image Lab',
  document: 'Office',
  utility: 'Security',
};

export default function HomePage() {
  const { scrollTo, setActiveModule } = useStudio();
  const [selectedCategory, setSelectedCategory] = useState<ToolCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [isQuickFindOpen, setIsQuickFindOpen] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Load pinned favorites from localStorage on mount & sync URL hash category filters
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem('fileforge_favorites');
      if (saved) {
        setFavorites(JSON.parse(saved));
      }
    } catch (e) {
      console.warn('Failed to parse favorites:', e);
    }

    const applyCategoryFromHash = (rawHash?: string) => {
      const hash = (rawHash ?? window.location.hash).replace(/^#/, '').toLowerCase();
      const validCategories: ToolCategory[] = ['ai', 'pdf', 'image', 'document', 'utility'];
      if (hash === 'all') {
        setSelectedCategory('all');
        setSearchQuery('');
      } else if (validCategories.includes(hash as ToolCategory)) {
        setSelectedCategory(hash as ToolCategory);
        setSearchQuery('');
        setTimeout(() => {
          scrollTo('#catalog', -82);
        }, 60);
      } else if (hash === 'catalog') {
        setTimeout(() => {
          scrollTo('#catalog', -82);
        }, 60);
      }
    };

    applyCategoryFromHash();
    const onHashChange = () => applyCategoryFromHash();
    const onCategoryEvent = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail) applyCategoryFromHash(detail);
    };

    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('fileforge:category', onCategoryEvent);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('fileforge:category', onCategoryEvent);
    };
  }, [scrollTo]);

  const toggleFavorite = (slug: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    setFavorites((prev) => {
      const next = prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug];
      if (typeof window !== 'undefined') {
        localStorage.setItem('fileforge_favorites', JSON.stringify(next));
      }
      return next;
    });
  };

  // Keyboard shortcut '/' or 'Cmd+K' to focus search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        (e.key === 'k' && (e.metaKey || e.ctrlKey)) ||
        (e.key === '/' && document.activeElement !== searchInputRef.current)
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const filteredTools = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (q) {
      const words = q.split(/\s+/).filter(Boolean);
      return TOOLS.filter((t) => {
        const haystack = `${t.name} ${t.description} ${t.category} ${t.keywords.join(' ')} ${t.slug}`.toLowerCase();
        return words.every((w) => haystack.includes(w));
      });
    }

    if (selectedCategory === 'all') {
      return TOOLS;
    }
    return TOOLS.filter((t) => t.category === selectedCategory);
  }, [selectedCategory, searchQuery]);

  const categoryCounts = useMemo(() => {
    return {
      all: TOOLS.length,
      ai: TOOLS.filter((t) => t.category === 'ai').length,
      pdf: TOOLS.filter((t) => t.category === 'pdf').length,
      image: TOOLS.filter((t) => t.category === 'image').length,
      document: TOOLS.filter((t) => t.category === 'document').length,
      utility: TOOLS.filter((t) => t.category === 'utility').length,
    };
  }, []);

  const favoriteTools = useMemo(() => {
    return favorites
      .map((slug) => TOOLS.find((t) => t.slug === slug))
      .filter((t): t is ToolDefinition => Boolean(t));
  }, [favorites]);

  const popularTools = useMemo(() => {
    const popularSlugs = [
      'fraud-detector',
      'reorder-pdf',
      'batch-pipeline',
      'ocr-extract-text',
      'scan-to-pdf',
      'compress-pdf',
      'word-to-pdf',
      'merge-pdf',
    ];
    return popularSlugs
      .map((slug) => TOOLS.find((t) => t.slug === slug))
      .filter((t): t is ToolDefinition => Boolean(t));
  }, []);

  // Sync 3D world module with selected category or scroll position across module sections
  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (searchQuery.trim()) {
      setActiveModule('hero');
      return;
    }

    if (selectedCategory !== 'all') {
      setActiveModule(selectedCategory);
      return;
    }

    const updateActiveModuleFromScroll = () => {
      const sections = Array.from(
        document.querySelectorAll<HTMLElement>('[data-spatial-section]')
      );
      if (sections.length === 0) return;

      const focalY = window.innerHeight * 0.42;
      let bestSection: SpatialModule = 'hero';
      let bestScore = Infinity;

      for (const sec of sections) {
        const rect = sec.getBoundingClientRect();
        const mod = sec.dataset.spatialSection as SpatialModule | undefined;
        if (!mod) continue;

        if (rect.top <= focalY && rect.bottom >= focalY) {
          bestSection = mod;
          bestScore = -1;
          break;
        }
        const dist = Math.min(Math.abs(rect.top - focalY), Math.abs(rect.bottom - focalY));
        if (dist < bestScore) {
          bestScore = dist;
          bestSection = mod;
        }
      }

      setActiveModule(bestSection);
    };

    updateActiveModuleFromScroll();
    window.addEventListener('scroll', updateActiveModuleFromScroll, { passive: true });
    window.addEventListener('resize', updateActiveModuleFromScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateActiveModuleFromScroll);
      window.removeEventListener('resize', updateActiveModuleFromScroll);
    };
  }, [selectedCategory, searchQuery, setActiveModule]);

  const groupedModuleTools = useMemo(() => {
    return MODULE_ORDER.map((cat) => ({
      category: cat,
      label: MODULE_LABELS[cat],
      tools: TOOLS.filter((t) => t.category === cat),
    }));
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-transparent text-[#f3f2ee] relative overflow-x-clip">
      <GlobalDropDetector />

      <Navbar onSearchClick={() => setIsQuickFindOpen(true)} />

      <QuickFindModal isOpen={isQuickFindOpen} onClose={() => setIsQuickFindOpen(false)} />

      {/* ================================================================= */}
      {/* FULL-VIEWPORT INTERACTIVE 3D HERO STAGE (UNIFIED ROOT WEBGL)      */}
      {/* ================================================================= */}
      <section
        data-spatial-section="hero"
        className="relative min-h-[calc(100vh-4rem)] flex flex-col items-center justify-between pt-10 sm:pt-14 pb-0 overflow-hidden border-b border-[#f3f2ee]/10 bg-transparent text-[#f3f2ee]"
      >
        {/* Subtle Editorial Scrim over Root Persistent 3D World */}
        <div
          aria-hidden="true"
          className="absolute inset-0 z-0 pointer-events-none bg-gradient-to-b from-[#060609]/15 via-transparent to-[#060609]/45"
        />

        {/* Living Breathing Prism Aura + Orbital Rings behind Hero */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[44%] w-[min(90vw,680px)] h-[min(90vw,680px)] -translate-x-1/2 -translate-y-1/2 z-0"
        >
          <div className="absolute left-1/2 top-1/2 w-full h-full rounded-full bg-[radial-gradient(circle,rgba(125,211,252,0.16)_0%,rgba(165,180,252,0.08)_42%,transparent_72%)] blur-2xl animate-aura-breathe" />
          <div className="absolute inset-10 rounded-full border border-[#7dd3fc]/10 border-dashed animate-orbit-slow" />
          <div className="absolute inset-24 rounded-full border border-[#a5b4fc]/10 animate-orbit-reverse" />
        </div>

        <div aria-hidden="true" className="h-2" />

        {/* Center Editorial Typography & Command Search */}
        <div className="relative z-10 max-w-5xl mx-auto w-full px-4 sm:px-6 lg:px-8 text-center space-y-7 my-auto pb-8">
          {/* Live Studio Telemetry Pill */}
          <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-[100px] studio-glass text-[11px] font-mono-studio uppercase tracking-[0.18em] text-[#d8d7d0]">
            <span className="flex items-end gap-[2.5px] h-3" aria-hidden="true">
              <span className="w-[2px] h-full rounded-full bg-[#7dd3fc] animate-eq-bar" style={{ animationDelay: '0ms' }} />
              <span className="w-[2px] h-full rounded-full bg-emerald-400 animate-eq-bar" style={{ animationDelay: '180ms' }} />
              <span className="w-[2px] h-full rounded-full bg-[#a5b4fc] animate-eq-bar" style={{ animationDelay: '360ms' }} />
              <span className="w-[2px] h-full rounded-full bg-[#7dd3fc] animate-eq-bar" style={{ animationDelay: '520ms' }} />
            </span>
            <span>{TOOLS.length} WASM Engines Online</span>
            <span className="text-[#9395a0]">•</span>
            <span className="text-emerald-300">Zero Uploads</span>
          </div>

          <MaskedHeading
            as="h1"
            trigger="mount"
            className="font-bold text-[#f3f2ee] leading-[0.95]"
            lineClassName="text-[clamp(2.65rem,6.9vw,6.25rem)] tracking-[-0.04em]"
            lines={[
              <span key="l1">Sculpting Every File.</span>,
              <span key="l2" className="gradient-text">
                Instantly In-Browser.
              </span>,
            ]}
          />

          <p className="text-sm sm:text-base text-[#d8d7d0]/85 max-w-xl mx-auto leading-relaxed">
            A tactile, zero-upload creative studio for PDF engineering, forensic verification,
            camera scanning, WASM OCR, and lossless media transformations.
          </p>

          {/* Editorial Magnetic Pill CTAs */}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <MagneticPill
              variant="alabaster"
              onClick={() => scrollTo('#catalog', -82)}
              className="px-7 py-3"
            >
              <span>Explore {TOOLS.length} Tools</span>
              <ArrowDown className="w-4 h-4" />
            </MagneticPill>

            <MagneticPill
              variant="glass"
              href="/tools/fraud-detector"
              className="px-6 py-3"
            >
              <ShieldAlert className="w-4 h-4 text-[#7dd3fc]" />
              <span>Forensic Tamper Lab</span>
              <ArrowUpRight className="w-4 h-4" />
            </MagneticPill>
          </div>

          {/* Interactive Command Search Bar */}
          <div className="max-w-xl mx-auto relative pt-2">
            <div className="flex items-center studio-glass-strong hover:border-[#f3f2ee]/35 focus-within:border-[#7dd3fc]/70 rounded-[100px] px-5 py-3.5 transition-all duration-300">
              <Search className="w-4 h-4 text-[#7dd3fc] mr-3 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onFocus={() => setIsSearchFocused(true)}
                onBlur={() => setTimeout(() => setIsSearchFocused(false), 200)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setIsSearchFocused(true);
                }}
                placeholder={`Search ${TOOLS.length} tools (compress pdf, ocr, reorder, qr)...`}
                className="w-full bg-transparent text-sm text-[#f3f2ee] placeholder-[#9395a0] focus:outline-none"
              />

              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setIsSearchFocused(false);
                  }}
                  className="p-1 rounded-full text-[#9395a0] hover:text-[#f3f2ee] hover:bg-[#f3f2ee]/10 transition cursor-pointer"
                  title="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : (
                <div className="flex items-center gap-1.5 shrink-0">
                  <kbd className="font-mono-studio text-[10px] bg-[#f3f2ee]/[0.07] text-[#d8d7d0] px-2 py-0.5 rounded-[100px] border border-[#f3f2ee]/15">
                    ⌘K
                  </kbd>
                  <kbd className="font-mono-studio text-[10px] bg-[#f3f2ee]/[0.07] text-[#d8d7d0] px-2 py-0.5 rounded-[100px] border border-[#f3f2ee]/15">
                    /
                  </kbd>
                </div>
              )}
            </div>

            {/* Instant Live Search Auto-complete Flyout */}
            {isSearchFocused && searchQuery.trim() && (
              <div className="absolute left-0 right-0 top-full mt-2 studio-glass-strong rounded-3xl p-2 z-40 max-h-80 overflow-y-auto divide-y divide-[#f3f2ee]/10 text-left">
                <div className="px-3.5 py-2 text-[10px] font-mono-studio uppercase tracking-wider text-[#9395a0] flex items-center justify-between">
                  <span>Quick Matches ({filteredTools.length})</span>
                  <span className="text-emerald-400 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    Offline Ready
                  </span>
                </div>
                {filteredTools.slice(0, 6).map((tool) => (
                  <Link
                    key={tool.slug}
                    href={`/tools/${tool.slug}`}
                    className="flex items-center justify-between p-2.5 rounded-2xl hover:bg-[#f3f2ee]/[0.07] transition group cursor-pointer"
                  >
                    <div className="flex items-center gap-3 overflow-hidden">
                      <div className="w-8 h-8 rounded-xl bg-[#f3f2ee]/[0.06] border border-[#f3f2ee]/12 flex items-center justify-center text-[#7dd3fc] shrink-0">
                        <IconRenderer name={tool.icon} className="w-4 h-4" />
                      </div>
                      <div className="truncate">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[#f3f2ee] group-hover:text-[#7dd3fc] transition truncate">
                            {tool.name}
                          </span>
                          <span className="font-mono-studio text-[9px] px-2 py-0.2 rounded-[100px] bg-[#f3f2ee]/[0.06] text-[#9395a0] uppercase">
                            {tool.category}
                          </span>
                        </div>
                        <p className="text-xs text-[#9395a0] truncate">{tool.description}</p>
                      </div>
                    </div>
                    <ArrowUpRight className="w-4 h-4 text-[#9395a0] group-hover:text-[#f3f2ee] transition shrink-0 ml-2" />
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Live Kinetic Capability Marquee Ribbon */}
        <div className="relative z-10 w-full border-t border-[#f3f2ee]/10 bg-[#060609]/65 backdrop-blur-md py-3 overflow-hidden">
          <div className="animate-marquee items-center gap-8 text-[11px] font-mono-studio uppercase tracking-[0.2em] text-[#9395a0]">
            {[0, 1].map((dup) => (
              <div key={dup} className="flex items-center gap-8 shrink-0 pr-8" aria-hidden={dup === 1}>
                {[
                  { label: 'PDF.JS & PDF-LIB ENGINE', dot: 'bg-rose-400' },
                  { label: 'TESSERACT WASM OCR', dot: 'bg-[#7dd3fc]' },
                  { label: 'WEBCRYPTO AES-256 VAULT', dot: 'bg-[#a5b4fc]' },
                  { label: 'ELA FORENSIC TAMPER LAB', dot: 'bg-emerald-400' },
                  { label: 'TARGET-KB IMAGE QUANTIZER', dot: 'bg-amber-300' },
                  { label: 'OFFICE TO PDF COMPILER', dot: 'bg-[#7dd3fc]' },
                  { label: '100% LOCAL DEVICE RAM', dot: 'bg-emerald-400' },
                ].map((item) => (
                  <span key={`${dup}-${item.label}`} className="inline-flex items-center gap-2.5 text-[#d8d7d0]">
                    <span className={`w-1.5 h-1.5 rounded-full ${item.dot} animate-pulse`} />
                    <span>{item.label}</span>
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>

      <main className="flex-1 w-full space-y-16 py-14 relative z-10">
        {/* INSTANT SMART FILE DROP ROUTER */}
        <section id="drop-router" className="w-full">
          <HeroLiveDropzoneCard />
        </section>
        {/* DEDICATED LIVE SEARCH RESULTS */}
        {searchQuery.trim() ? (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 animate-in fade-in duration-200">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#f3f2ee]/15 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full studio-glass text-[#7dd3fc] flex items-center justify-center">
                  <Search className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-[#f3f2ee] tracking-tight flex items-center gap-2.5">
                    <span>Results for &ldquo;{searchQuery}&rdquo;</span>
                    <span className="font-mono-studio text-[10px] px-3 py-0.5 rounded-[100px] bg-[#f3f2ee]/10 border border-[#f3f2ee]/15 text-[#7dd3fc] uppercase">
                      {filteredTools.length} {filteredTools.length === 1 ? 'tool' : 'tools'}
                    </span>
                  </h2>
                  <p className="text-xs text-[#9395a0]">
                    Instant local-first results running offline in RAM
                  </p>
                </div>
              </div>

              <MagneticPill
                variant="glass"
                onClick={() => setSearchQuery('')}
                className="self-start sm:self-auto px-4 py-2 text-xs"
              >
                <X className="w-3.5 h-3.5" />
                <span>Clear Search</span>
              </MagneticPill>
            </div>

            {filteredTools.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {filteredTools.map((tool, idx) => (
                  <InteractiveToolCard
                    key={tool.slug}
                    tool={tool}
                    index={idx}
                    isFavorite={favorites.includes(tool.slug)}
                    onToggleFavorite={toggleFavorite}
                  />
                ))}
              </div>
            ) : (
              <div className="p-12 text-center rounded-3xl studio-glass space-y-4 max-w-lg mx-auto">
                <div className="w-12 h-12 rounded-2xl bg-[#f3f2ee]/[0.06] flex items-center justify-center text-[#9395a0] mx-auto">
                  <Layers className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-[#f3f2ee]">
                    No tools found matching &quot;{searchQuery}&quot;
                  </h3>
                  <p className="text-xs text-[#9395a0] mt-1">
                    Try terms like &quot;pdf&quot;, &quot;image&quot;, &quot;scan&quot;, &quot;word&quot;, &quot;compress&quot;, or &quot;lock&quot;.
                  </p>
                </div>
                <MagneticPill variant="alabaster" onClick={() => setSearchQuery('')}>
                  Show All {TOOLS.length} Tools
                </MagneticPill>
              </div>
            )}
          </section>
        ) : (
          <>
            {/* 01 // 3D INTERACTIVE SHOWCASE STAGE */}
            <section className="space-y-6">
              <CrosshairDivider
                index="01 //"
                label="Spatial Studio Modules"
                meta="DAMPED PARALLAX • DIRECT WASM"
              />
              <ScrollReveal3D className="hidden md:block">
                <Hero3DStage />
              </ScrollReveal3D>
            </section>

            {/* 02 // FEATURED FORENSIC SPOTLIGHT */}
            <section className="space-y-6">
              <CrosshairDivider
                index="02 //"
                label="Forensic Verification Lab"
                meta="REVISION TRAIL • METADATA • ELA HEATMAP"
              />
              <ScrollReveal3D>
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 perspective-1200">
                  <div className="relative overflow-hidden rounded-3xl studio-glass-strong spatial-card-lift p-6 sm:p-10 group">
                    <CrosshairCorners tone="bright" />

                    <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-8">
                      <div className="space-y-4 max-w-2xl">
                        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-[100px] bg-[#f3f2ee]/[0.06] border border-[#f3f2ee]/15 text-[#7dd3fc] text-[10px] font-mono-studio uppercase tracking-widest">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Client-Side Forensic Scanner</span>
                        </div>

                        <MaskedHeading
                          as="h2"
                          className="font-bold text-[#f3f2ee] leading-[1.02]"
                          lineClassName="text-[clamp(1.65rem,3.4vw,2.75rem)] tracking-[-0.03em]"
                          lines={[
                            <span key="f1">Detect Edited PDFs &amp;</span>,
                            <span key="f2" className="gradient-text">
                              Tampered Documents Instantly.
                            </span>,
                          ]}
                        />

                        <p className="text-sm sm:text-base text-[#9395a0] leading-relaxed">
                          Inspect bank statements, certificates, invoices, or ID photos for silent revisions,
                          editor signatures, whiteout overlays, and pixel splicing — with 0 KB leaving your device.
                        </p>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                          {[
                            { icon: History, title: 'PDF Revision Trail', sub: 'multi-save %%EOF check', color: 'text-[#7dd3fc]' },
                            { icon: FileCode, title: 'Metadata Audit', sub: 'Photoshop / Canva mismatch', color: 'text-rose-300' },
                            { icon: Type, title: 'Font & Whiteout', sub: 'hidden overlay detection', color: 'text-amber-200' },
                            { icon: Activity, title: 'ELA Pixel Heatmap', sub: 'visual splice detector', color: 'text-emerald-300' },
                          ].map((cap) => {
                            const Icon = cap.icon;
                            return (
                              <div
                                key={cap.title}
                                className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[#060609]/65 border border-[#f3f2ee]/10 text-xs"
                              >
                                <Icon className={`w-4 h-4 ${cap.color} shrink-0`} />
                                <div>
                                  <span className="font-semibold text-[#f3f2ee]">{cap.title}</span>
                                  <span className="text-[11px] text-[#9395a0] block sm:inline sm:ml-1.5">
                                    ({cap.sub})
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex flex-col items-stretch lg:items-end justify-center gap-4 shrink-0 w-full lg:w-72">
                        {/* Live Forensic Scanner HUD Mini-Simulation */}
                        <div className="relative rounded-2xl bg-[#060609]/85 border border-[#f3f2ee]/12 p-4 overflow-hidden w-full">
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute left-2 right-2 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#7dd3fc] to-transparent shadow-[0_0_12px_rgba(125,211,252,0.85)] animate-scan-beam"
                          />
                          <div className="flex items-center justify-between text-[10px] font-mono-studio text-[#9395a0] mb-3">
                            <span className="flex items-center gap-1.5 text-[#7dd3fc]">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#7dd3fc] animate-pulse" />
                              LIVE ELA TRACE
                            </span>
                            <span>0.00% SPLICE</span>
                          </div>
                          <div className="space-y-2">
                            <div className="h-2 rounded-full bg-[#f3f2ee]/10 w-5/6" />
                            <div className="h-2 rounded-full bg-[#f3f2ee]/10 w-full" />
                            <div className="h-2 rounded-full bg-emerald-400/20 border border-emerald-400/30 w-2/3" />
                          </div>
                          <div className="mt-3 pt-2.5 border-t border-[#f3f2ee]/10 flex items-center justify-between font-mono-studio text-[9px] text-[#d8d7d0]">
                            <span className="text-emerald-300">%%EOF: VERIFIED</span>
                            <span className="text-[#9395a0]">0 KB UPLOADED</span>
                          </div>
                        </div>

                        <MagneticPill
                          variant="alabaster"
                          href="/tools/fraud-detector"
                          className="px-7 py-3.5 w-full justify-center"
                        >
                          <ShieldAlert className="w-4 h-4" />
                          <span>Launch Forensic Lab</span>
                          <ArrowUpRight className="w-4 h-4" />
                        </MagneticPill>

                        <div className="inline-flex items-center justify-center lg:justify-end gap-2 px-3.5 py-1.5 rounded-[100px] bg-emerald-500/10 border border-emerald-400/20 text-emerald-300 text-[11px] font-mono-studio">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          <span>ZERO CLOUD UPLOADS</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </ScrollReveal3D>
            </section>

            {/* PINNED / FAVORITES SECTION */}
            {favoriteTools.length > 0 && (
              <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4 animate-in fade-in duration-300">
                <div className="flex items-center justify-between border-b border-[#f3f2ee]/12 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-amber-400/10 border border-amber-300/25 text-amber-300 flex items-center justify-center">
                      <Star className="w-4 h-4 fill-amber-300" />
                    </div>
                    <div>
                      <h2 className="font-display text-base sm:text-lg font-bold text-[#f3f2ee] tracking-tight flex items-center gap-2">
                        <span>Pinned Tools</span>
                        <span className="font-mono-studio text-[10px] px-2.5 py-0.5 rounded-[100px] bg-[#f3f2ee]/[0.06] border border-[#f3f2ee]/12 text-amber-200 uppercase">
                          {favoriteTools.length}
                        </span>
                      </h2>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setFavorites([]);
                      localStorage.removeItem('fileforge_favorites');
                    }}
                    className="font-mono-studio text-[11px] text-[#9395a0] hover:text-rose-300 transition cursor-pointer"
                  >
                    CLEAR ALL
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {favoriteTools.map((tool) => (
                    <InteractiveToolCard
                      key={tool.slug}
                      tool={tool}
                      isFavorite={true}
                      onToggleFavorite={toggleFavorite}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* 03 // POPULAR WORKSPACES */}
            <section className="space-y-6">
              <CrosshairDivider
                index="03 //"
                label="Signature Workspaces"
                meta="MOST USED • ZERO LATENCY"
              />
              <ScrollReveal3D>
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Flame className="w-4 h-4 text-amber-300" />
                      <h2 className="font-display text-xl sm:text-2xl font-bold text-[#f3f2ee]">
                        Popular Tools
                      </h2>
                    </div>
                    <span className="hidden sm:inline-flex items-center gap-2 font-mono-studio text-[10px] uppercase tracking-widest text-[#9395a0]">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      Instant In-Browser
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {popularTools.map((tool, idx) => (
                      <InteractiveToolCard
                        key={tool.slug}
                        tool={tool}
                        index={idx}
                        isFavorite={favorites.includes(tool.slug)}
                        onToggleFavorite={toggleFavorite}
                      />
                    ))}
                  </div>
                </div>
              </ScrollReveal3D>
            </section>

            {/* 04 // SPATIAL TOOL DIRECTORY */}
            <section id="catalog" className="space-y-6 pt-2">
              <CrosshairDivider
                index="04 //"
                label={`Complete Directory (${TOOLS.length} Tools)`}
                meta="PDF • IMAGE • OFFICE • OCR • SECURITY"
              />

              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-7">
                <div className="sticky top-20 z-30 studio-glass-strong py-3 px-4 sm:px-5 rounded-[100px] flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <div className="flex items-center gap-2.5 pl-1">
                    <h2 className="font-display text-base sm:text-lg font-bold text-[#f3f2ee] tracking-tight flex items-center gap-2">
                      <span>Tool Directory</span>
                      <span className="font-mono-studio text-xs text-[#9395a0] font-normal">
                        ({filteredTools.length})
                      </span>
                    </h2>
                  </div>

                  {/* Pill Category Filter Bar */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
                    <button
                      type="button"
                      onClick={() => setSelectedCategory('all')}
                      className={`px-4 py-1.5 rounded-[100px] text-xs font-semibold transition-all duration-250 shrink-0 cursor-pointer ${
                        selectedCategory === 'all'
                          ? 'bg-[#f3f2ee] text-[#060609]'
                          : 'bg-[#f3f2ee]/[0.05] border border-[#f3f2ee]/10 text-[#d8d7d0] hover:text-[#f3f2ee] hover:border-[#f3f2ee]/30'
                      }`}
                    >
                      All ({categoryCounts.all})
                    </button>

                    {MODULE_ORDER.map((catId) => {
                      const cat = CATEGORIES.find((c) => c.id === catId);
                      if (!cat) return null;
                      return (
                        <button
                          type="button"
                          key={cat.id}
                          onClick={() => setSelectedCategory(cat.id)}
                          className={`px-4 py-1.5 rounded-[100px] text-xs font-semibold transition-all duration-250 shrink-0 flex items-center gap-1.5 cursor-pointer ${
                            selectedCategory === cat.id
                              ? 'bg-[#f3f2ee] text-[#060609]'
                              : 'bg-[#f3f2ee]/[0.05] border border-[#f3f2ee]/10 text-[#d8d7d0] hover:text-[#f3f2ee] hover:border-[#f3f2ee]/30'
                          }`}
                        >
                          <IconRenderer name={cat.icon} className="w-3.5 h-3.5" />
                          <span>{MODULE_LABELS[cat.id]}</span>
                          <span className="font-mono-studio text-[10px] opacity-70">
                            {categoryCounts[cat.id]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3D Spatial Module Sections & Cards Grid */}
                {selectedCategory === 'all' ? (
                  <div className="space-y-16">
                    {groupedModuleTools.map((group) => (
                      <section
                        key={group.category}
                        id={`module-${group.category}`}
                        data-spatial-section={group.category}
                        className="space-y-6 scroll-mt-36"
                      >
                        <ScrollReveal3D>
                          <ModuleSectionHeader
                            category={group.category}
                            toolCount={group.tools.length}
                          />
                        </ScrollReveal3D>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                          {group.tools.map((tool, idx) => (
                            <InteractiveToolCard
                              key={tool.slug}
                              tool={tool}
                              index={idx}
                              isFavorite={favorites.includes(tool.slug)}
                              onToggleFavorite={toggleFavorite}
                            />
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>
                ) : (
                  <section
                    key={selectedCategory}
                    id={`module-${selectedCategory}`}
                    data-spatial-section={selectedCategory}
                    className="space-y-6"
                  >
                    <ModuleSectionHeader
                      category={selectedCategory}
                      toolCount={filteredTools.length}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                      {filteredTools.map((tool, idx) => (
                        <InteractiveToolCard
                          key={tool.slug}
                          tool={tool}
                          index={idx}
                          isFavorite={favorites.includes(tool.slug)}
                          onToggleFavorite={toggleFavorite}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </section>
          </>
        )}

        {/* STUDIO PRIVACY TELEMETRY STRIP */}
        <ScrollReveal3D>
          <section className="max-w-4xl mx-auto px-4 pt-4">
            <div className="relative studio-glass rounded-[100px] px-6 py-4 flex flex-wrap items-center justify-around gap-4 text-center text-xs text-[#d8d7d0] overflow-hidden">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-[#7dd3fc]/[0.07] to-transparent animate-shimmer-sweep"
              />
              <div className="relative z-10 flex items-center gap-2">
                <Zap className="w-4 h-4 text-[#7dd3fc] animate-pulse" />
                <span className="font-medium">{TOOLS.length} Client-Side Engines</span>
              </div>
              <div className="relative z-10 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span className="font-medium">0 KB Uploaded to Cloud</span>
              </div>
              <div className="relative z-10 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#a5b4fc]" />
                <span className="font-medium">100% Offline Ready PWA</span>
              </div>
            </div>
          </section>
        </ScrollReveal3D>

        <ScrollReveal3D delayMs={60}>
          <section className="max-w-4xl mx-auto px-4 pt-2">
            <FeedbackReportBlock />
          </section>
        </ScrollReveal3D>
      </main>

      <Footer />
    </div>
  );
}
