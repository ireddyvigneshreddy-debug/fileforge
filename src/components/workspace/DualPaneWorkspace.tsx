'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  PanelLeftClose,
  PanelLeftOpen,
  Layers,
  Scan,
  ShieldCheck,
  Search,
  FileText,
  Wrench,
} from 'lucide-react';
import { clearPendingFiles } from '@/lib/pending-file-store';
import { TOOLS, ToolDefinition, ToolCategory } from '@/lib/tools-registry';
import { BatchPipelineStudio } from '@/components/pipeline/BatchPipelineStudio';
import { ClientSideOCRScanner } from '@/components/ocr/ClientSideOCRScanner';
import { AutoPurgeSecurityModal } from '@/components/security/AutoPurgeSecurityModal';
import { MobileBottomNav } from '@/components/layout/MobileBottomNav';
import { useStudio } from '@/components/studio/StudioShell';

interface DualPaneWorkspaceProps {
  children?: React.ReactNode;
  activeTool?: ToolDefinition;
}

export const DualPaneWorkspace: React.FC<DualPaneWorkspaceProps> = ({
  children,
  activeTool,
}) => {
  const pathname = usePathname();
  const { setActiveModule } = useStudio();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [sidebarFilter, setSidebarFilter] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ToolCategory | 'all'>('all');
  const [activeTab, setActiveTab] = useState<'tools' | 'pipeline' | 'ocr'>('tools');
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);
  const [purgeTimerMinutes, setPurgeTimerMinutes] = useState(60);

  useEffect(() => {
    if (pathname.includes('batch-pipeline')) {
      setActiveTab('pipeline');
    } else if (pathname.includes('ocr-extract-text')) {
      setActiveTab('ocr');
    } else {
      setActiveTab('tools');
    }
  }, [pathname]);

  useEffect(() => {
    if (activeTab === 'pipeline' || activeTab === 'ocr') {
      setActiveModule('ai');
    } else if (activeTool) {
      setActiveModule(activeTool.category);
    }
  }, [activeTab, activeTool, setActiveModule]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const savedPurge = localStorage.getItem('fileforge_purge_interval');
        if (savedPurge) setPurgeTimerMinutes(parseInt(savedPurge, 10));
      } catch (e) {
        console.warn('Workspace storage error:', e);
      }
    }
  }, []);

  const filteredSidebarTools = useMemo(() => {
    return TOOLS.filter((tool) => {
      const matchesCategory = selectedCategory === 'all' || tool.category === selectedCategory;
      const q = sidebarFilter.toLowerCase().trim();
      const matchesSearch =
        !q ||
        tool.name.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
        tool.keywords.some((kw) => kw.toLowerCase().includes(q));
      return matchesCategory && matchesSearch;
    });
  }, [selectedCategory, sidebarFilter]);

  const counts = useMemo(() => {
    return {
      all: TOOLS.length,
      pdf: TOOLS.filter((t) => t.category === 'pdf').length,
      image: TOOLS.filter((t) => t.category === 'image').length,
      document: TOOLS.filter((t) => t.category === 'document').length,
      ai: TOOLS.filter((t) => t.category === 'ai').length,
      utility: TOOLS.filter((t) => t.category === 'utility').length,
    };
  }, []);

  const handleWipeNow = () => {
    if (typeof window !== 'undefined') {
      sessionStorage.clear();
      clearPendingFiles();
      window.dispatchEvent(new CustomEvent('fileforge:wipe-memory'));
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onIntervalChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ mins?: number }>).detail;
      if (typeof detail?.mins === 'number') {
        setPurgeTimerMinutes(detail.mins);
      }
    };
    window.addEventListener('fileforge:purge-interval-changed', onIntervalChanged);
    return () => window.removeEventListener('fileforge:purge-interval-changed', onIntervalChanged);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || purgeTimerMinutes <= 0) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const resetTimer = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        sessionStorage.clear();
        clearPendingFiles();
        window.dispatchEvent(new CustomEvent('fileforge:wipe-memory'));
      }, purgeTimerMinutes * 60 * 1000);
    };
    resetTimer();
    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'drop', 'change'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    return () => {
      if (timer) clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [purgeTimerMinutes]);

  return (
    <div className="flex-1 flex flex-col md:flex-row min-h-[calc(100vh-140px)] w-full relative">
      {/* Soft center chamber scrim behind sidebar & workspace so titles, sliders & previews stay ultra-legible */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 hidden dark:block"
        style={{
          background:
            'radial-gradient(ellipse 68% 72% at 58% 48%, rgba(6, 6, 9, 0.72) 0%, rgba(6, 6, 9, 0.32) 60%, transparent 100%)',
        }}
      />

      {/* 1. COLLAPSIBLE OBSIDIAN STUDIO SIDEBAR */}
      <aside
        className={`hidden md:flex flex-col border-r border-[#f3f2ee]/10 studio-glass transition-all duration-300 z-20 shrink-0 ${
          isSidebarCollapsed ? 'w-18' : 'w-72 lg:w-80'
        }`}
      >
        <div className="p-3.5 border-b border-[#f3f2ee]/10 flex items-center justify-between">
          {!isSidebarCollapsed && (
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="font-mono-studio text-[11px] font-semibold text-[#f3f2ee] uppercase tracking-wider">
                Directory ({TOOLS.length})
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setIsSidebarCollapsed((prev) => !prev)}
            className="p-1.5 rounded-full bg-[#f3f2ee]/[0.06] hover:bg-[#f3f2ee]/[0.14] text-[#9395a0] hover:text-[#f3f2ee] transition mx-auto cursor-pointer"
            title={isSidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
          >
            {isSidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        {!isSidebarCollapsed && (
          <div className="p-3.5 space-y-3 border-b border-[#f3f2ee]/10">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9395a0]" />
              <input
                type="text"
                placeholder={`Filter ${TOOLS.length} tools...`}
                value={sidebarFilter}
                onChange={(e) => setSidebarFilter(e.target.value)}
                className="w-full bg-[#060609]/80 pl-9 pr-3 py-1.5 rounded-[100px] border border-[#f3f2ee]/12 text-xs text-[#f3f2ee] placeholder-[#9395a0] focus:outline-none focus:border-[#7dd3fc]/60"
              />
            </div>

            <div className="flex flex-wrap gap-1 text-[10px] font-mono-studio">
              {[
                { id: 'all', label: 'All', count: counts.all },
                { id: 'ai', label: 'AI', count: counts.ai },
                { id: 'pdf', label: 'PDF', count: counts.pdf },
                { id: 'image', label: 'IMG', count: counts.image },
                { id: 'document', label: 'DOCS', count: counts.document },
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id as ToolCategory | 'all')}
                  className={`px-2.5 py-1 rounded-[100px] font-medium transition cursor-pointer ${
                    selectedCategory === cat.id
                      ? 'bg-[#f3f2ee] text-[#060609]'
                      : 'bg-[#f3f2ee]/[0.05] text-[#9395a0] hover:text-[#f3f2ee]'
                  }`}
                >
                  {cat.label} ({cat.count})
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Scrollable Tool Items List (isolated from Lenis wheel hijacking) */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1 max-h-[calc(100vh-220px)]" data-lenis-prevent>
          {filteredSidebarTools.map((tool) => {
            const isActive = activeTool?.slug === tool.slug || pathname.includes(tool.slug);

            if (isSidebarCollapsed) {
              return (
                <Link
                  key={tool.slug}
                  href={`/tools/${tool.slug}`}
                  className={`w-10 h-10 mx-auto rounded-full flex items-center justify-center transition ${
                    isActive
                      ? 'bg-[#f3f2ee] text-[#060609]'
                      : 'text-[#9395a0] hover:bg-[#f3f2ee]/10 hover:text-[#f3f2ee]'
                  }`}
                  title={`${tool.name} (${tool.category})`}
                >
                  <FileText className="w-4 h-4" />
                </Link>
              );
            }

            return (
              <Link
                key={tool.slug}
                href={`/tools/${tool.slug}`}
                className={`relative p-2.5 rounded-2xl flex items-center justify-between text-xs transition group ${
                  isActive
                    ? 'studio-pill-active bg-[#f3f2ee] text-[#060609] font-semibold shadow-[0_8px_24px_-10px_rgba(125,211,252,0.5)]'
                    : 'text-[#d8d7d0] hover:bg-[#f3f2ee]/[0.06] hover:text-[#f3f2ee]'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-1 top-2 bottom-2 w-[3px] rounded-full bg-[#7dd3fc]"
                  />
                )}
                <div className={`flex items-center gap-2.5 truncate ${isActive ? 'pl-1.5' : ''}`}>
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      isActive
                        ? 'bg-[#060609]'
                        : tool.category === 'ai'
                        ? 'bg-[#7dd3fc]'
                        : tool.category === 'pdf'
                        ? 'bg-rose-400'
                        : tool.category === 'image'
                        ? 'bg-emerald-400'
                        : 'bg-amber-300'
                    }`}
                  />
                  <span className="truncate">{tool.name}</span>
                </div>
                {tool.badge && (
                  <span
                    className={`font-mono-studio text-[9px] px-2 py-0.2 rounded-[100px] shrink-0 ml-1 ${
                      isActive
                        ? 'bg-[#060609]/12 text-[#060609]'
                        : 'bg-[#f3f2ee]/[0.07] text-[#9395a0] group-hover:text-[#f3f2ee]'
                    }`}
                  >
                    {tool.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </div>

        {!isSidebarCollapsed && (
          <div className="p-3 border-t border-[#f3f2ee]/10 bg-[#060609]/80 flex items-center justify-between text-[11px] text-[#9395a0]">
            <button
              onClick={() => setIsSecurityModalOpen(true)}
              className="flex items-center gap-1.5 hover:text-emerald-300 transition cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Auto-Purge ({purgeTimerMinutes}m)</span>
            </button>
            <span className="text-[9px] font-mono-studio text-[#9395a0]">WASM RAM</span>
          </div>
        )}
      </aside>

      {/* 2. DISTRACTION-FREE WORKSPACE STAGE */}
      <main className="flex-1 flex flex-col p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto w-full space-y-6 pb-20 md:pb-10 relative z-10">
        {/* Privacy & Telemetry Pill Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-2xl bento-cell text-xs text-[#d8d7d0]">
          <div className="flex items-center gap-2.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="font-semibold text-[#f3f2ee]">100% Client-Side WASM Engine</span>
            <span className="text-[#9395a0] hidden sm:inline">•</span>
            <span className="text-[#9395a0] hidden sm:inline">Zero server uploads • Runs strictly in device RAM</span>
          </div>

          <button
            type="button"
            onClick={() => setIsSecurityModalOpen(true)}
            className="self-start sm:self-auto px-3.5 py-1.5 rounded-[100px] bg-emerald-500/10 border border-emerald-400/25 text-emerald-300 text-[11px] font-mono-studio flex items-center gap-1.5 hover:bg-emerald-500/20 transition cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>SECURITY &amp; PURGE</span>
          </button>
        </div>

        {/* Pill Mode Switcher */}
        <div className="flex items-center gap-1.5 overflow-x-auto p-1.5 rounded-[100px] bento-cell text-xs scrollbar-none">
          <button
            type="button"
            onClick={() => setActiveTab('tools')}
            className={`px-4 py-2 rounded-[100px] font-semibold transition flex items-center gap-2 shrink-0 cursor-pointer ${
              activeTab === 'tools'
                ? 'studio-pill-active bg-[#f3f2ee] text-[#060609]'
                : 'text-[#9395a0] hover:text-[#f3f2ee] hover:bg-[#f3f2ee]/[0.06]'
            }`}
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>Active Workspace</span>
            {activeTool && <span className="text-[10px] opacity-75 hidden sm:inline">({activeTool.name})</span>}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('pipeline')}
            className={`px-4 py-2 rounded-[100px] font-semibold transition flex items-center gap-2 shrink-0 cursor-pointer ${
              activeTab === 'pipeline'
                ? 'studio-pill-active bg-[#f3f2ee] text-[#060609]'
                : 'text-[#9395a0] hover:text-[#f3f2ee] hover:bg-[#f3f2ee]/[0.06]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Batch Pipeline Studio</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('ocr')}
            className={`px-4 py-2 rounded-[100px] font-semibold transition flex items-center gap-2 shrink-0 cursor-pointer ${
              activeTab === 'ocr'
                ? 'studio-pill-active bg-[#f3f2ee] text-[#060609]'
                : 'text-[#9395a0] hover:text-[#f3f2ee] hover:bg-[#f3f2ee]/[0.06]'
            }`}
          >
            <Scan className="w-3.5 h-3.5" />
            <span>Client-Side OCR</span>
          </button>
        </div>

        {/* WORKSPACE CONTENT PANELS */}
        <div className="flex-1 w-full">
          {activeTab === 'tools' && (
            <div className="w-full transition-opacity duration-200">{children}</div>
          )}

          {activeTab === 'pipeline' && (
            <div className="w-full transition-opacity duration-200">
              <BatchPipelineStudio />
            </div>
          )}

          {activeTab === 'ocr' && (
            <div className="w-full transition-opacity duration-200">
              <ClientSideOCRScanner />
            </div>
          )}
        </div>
      </main>

      <MobileBottomNav
        activeTab={activeTab}
        onTabChange={(t) => setActiveTab(t)}
        onOpenSecurity={() => setIsSecurityModalOpen(true)}
      />

      <AutoPurgeSecurityModal
        isOpen={isSecurityModalOpen}
        onClose={() => setIsSecurityModalOpen(false)}
        onWipeNow={handleWipeNow}
      />
    </div>
  );
};
