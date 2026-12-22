'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { getToolBySlug } from '@/lib/tools-registry';
import type { ToolCategory } from '@/types/tools';
import { GlobalSpatialCanvasClient } from './GlobalSpatialCanvasClient';
import {
  SPATIAL_ACTIVITY_EVENT,
  SpatialActivityDetail,
  SpatialModule,
  SpatialWorldState,
} from './spatial-world-types';

gsap.registerPlugin(ScrollTrigger);

interface StudioContextValue {
  scrollTo: (target: string | number | HTMLElement, offset?: number) => void;
  setActiveModule: (mod: SpatialModule) => void;
  setHoveredModule: (mod: ToolCategory | null) => void;
  notifyDragState: (dragging: boolean) => void;
  notifyProcessingState: (processing: boolean) => void;
  triggerPulse: (amount?: number) => void;
}

const StudioContext = createContext<StudioContextValue>({
  scrollTo: (target) => {
    if (typeof target === 'string') {
      const el = document.querySelector(target);
      el?.scrollIntoView({ behavior: 'smooth' });
    } else if (typeof target === 'number') {
      window.scrollTo({ top: target, behavior: 'smooth' });
    }
  },
  setActiveModule: () => {},
  setHoveredModule: () => {},
  notifyDragState: () => {},
  notifyProcessingState: () => {},
  triggerPulse: () => {},
});

export const useStudio = () => useContext(StudioContext);

export const StudioShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const lenisRef = useRef<Lenis | null>(null);
  const pathname = usePathname();

  const worldRef = useRef<SpatialWorldState>({
    mode: 'home',
    activeModule: 'hero',
    hoveredModule: null,
    scrollProgress: 0,
    scrollVelocity: 0,
    ndcX: 0,
    ndcY: 0,
    velX: 0,
    velY: 0,
    impulse: 0,
    isDragging: false,
    isProcessing: false,
    pulse: 0,
    isDark: true,
  });

  // Sync route mode & tool category into persistent 3D world
  useEffect(() => {
    const w = worldRef.current;
    w.hoveredModule = null;
    w.isDragging = false;
    w.isProcessing = false;

    if (pathname.startsWith('/tools/')) {
      const slug = pathname.replace('/tools/', '').split('/')[0];
      const tool = getToolBySlug(slug);
      w.mode = 'tool';
      w.activeModule = tool ? tool.category : 'pdf';
    } else {
      w.mode = 'home';
      w.activeModule = 'hero';
    }
  }, [pathname]);

  // Lenis + ScrollTrigger + full-page scroll choreography
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const updateScrollState = (scrollYVal?: number, velocityVal?: number) => {
      const y = scrollYVal ?? window.scrollY ?? 0;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      worldRef.current.scrollProgress = Math.min(1, Math.max(0, y / maxScroll));
      if (typeof velocityVal === 'number') {
        worldRef.current.scrollVelocity = Math.max(-2, Math.min(2, velocityVal * 0.04));
      }
    };

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      updateScrollState();
      const onNativeScroll = () => updateScrollState();
      window.addEventListener('scroll', onNativeScroll, { passive: true });
      return () => window.removeEventListener('scroll', onNativeScroll);
    }

    const lenis = new Lenis({
      lerp: 0.085,
      smoothWheel: true,
      wheelMultiplier: 0.95,
      touchMultiplier: 1.4,
    });
    lenisRef.current = lenis;

    lenis.on('scroll', (e: { scroll?: number; velocity?: number }) => {
      ScrollTrigger.update();
      updateScrollState(e.scroll, e.velocity);
    });

    const onTick = (time: number) => {
      lenis.raf(time * 1000);
    };

    gsap.ticker.add(onTick);
    gsap.ticker.lagSmoothing(0);
    updateScrollState();

    return () => {
      gsap.ticker.remove(onTick);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, []);

  // Refresh ScrollTrigger & Lenis dimensions on route change
  useEffect(() => {
    if (lenisRef.current) {
      lenisRef.current.resize();
    }
    const raf = requestAnimationFrame(() => {
      ScrollTrigger.refresh();
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      worldRef.current.scrollProgress = Math.min(1, Math.max(0, (window.scrollY || 0) / maxScroll));
    });
    return () => cancelAnimationFrame(raf);
  }, [pathname]);

  // Pointer, Theme, Global File-Drag, and 3D Activity Event Listeners
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const syncTheme = () => {
      worldRef.current.isDark = document.documentElement.classList.contains('dark');
    };
    syncTheme();

    const themeObserver = new MutationObserver(syncTheme);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    const onPointerMove = (e: PointerEvent) => {
      const nextX = (e.clientX / window.innerWidth) * 2 - 1;
      const nextY = -((e.clientY / window.innerHeight) * 2 - 1);
      worldRef.current.velX = Math.max(-2, Math.min(2, (nextX - worldRef.current.ndcX) * 14));
      worldRef.current.velY = Math.max(-2, Math.min(2, (nextY - worldRef.current.ndcY) * 14));
      worldRef.current.ndcX = nextX;
      worldRef.current.ndcY = nextY;
    };

    const onPointerDown = () => {
      worldRef.current.impulse = Math.min(1.5, worldRef.current.impulse + 0.85);
    };

    let dragCounter = 0;
    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
        dragCounter++;
        worldRef.current.isDragging = true;
      }
    };
    const onDragLeave = () => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) {
        worldRef.current.isDragging = false;
      }
    };
    const onDrop = () => {
      dragCounter = 0;
      worldRef.current.isDragging = false;
      worldRef.current.pulse = Math.min(1, worldRef.current.pulse + 0.7);
    };

    const onSpatialActivity = (e: Event) => {
      const detail = (e as CustomEvent<SpatialActivityDetail>).detail;
      if (!detail) return;
      if (typeof detail.dragging === 'boolean') {
        worldRef.current.isDragging = detail.dragging;
      }
      if (typeof detail.processing === 'boolean') {
        const wasProcessing = worldRef.current.isProcessing;
        worldRef.current.isProcessing = detail.processing;
        if (wasProcessing && !detail.processing) {
          worldRef.current.pulse = Math.min(1, worldRef.current.pulse + 0.65);
        }
      }
      if (typeof detail.pulse === 'number') {
        worldRef.current.pulse = Math.min(1, worldRef.current.pulse + detail.pulse);
      }
      if (detail.module) {
        worldRef.current.activeModule = detail.module;
      }
    };

    const onLegacyProcessing = (e: Event) => {
      const active = Boolean((e as CustomEvent<{ active?: boolean }>).detail?.active);
      const was = worldRef.current.isProcessing;
      worldRef.current.isProcessing = active;
      if (was && !active) {
        worldRef.current.pulse = Math.min(1, worldRef.current.pulse + 0.5);
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('dragenter', onDragEnter, { passive: true });
    window.addEventListener('dragleave', onDragLeave, { passive: true });
    window.addEventListener('drop', onDrop, { passive: true });
    window.addEventListener(SPATIAL_ACTIVITY_EVENT, onSpatialActivity);
    window.addEventListener('fileforge:processing', onLegacyProcessing);

    return () => {
      themeObserver.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener(SPATIAL_ACTIVITY_EVENT, onSpatialActivity);
      window.removeEventListener('fileforge:processing', onLegacyProcessing);
    };
  }, []);

  const scrollTo = useCallback((target: string | number | HTMLElement, offset = -76) => {
    const lenis = lenisRef.current;
    if (lenis) {
      lenis.scrollTo(target, { offset, duration: 1.05 });
      return;
    }
    if (typeof target === 'string') {
      const el = document.querySelector(target);
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (typeof target === 'number') {
      window.scrollTo({ top: target, behavior: 'smooth' });
    } else {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const setActiveModule = useCallback((mod: SpatialModule) => {
    worldRef.current.activeModule = mod;
  }, []);

  const setHoveredModule = useCallback((mod: ToolCategory | null) => {
    worldRef.current.hoveredModule = mod;
  }, []);

  const notifyDragState = useCallback((dragging: boolean) => {
    worldRef.current.isDragging = dragging;
  }, []);

  const notifyProcessingState = useCallback((processing: boolean) => {
    const was = worldRef.current.isProcessing;
    worldRef.current.isProcessing = processing;
    if (was && !processing) {
      worldRef.current.pulse = Math.min(1, worldRef.current.pulse + 0.65);
    }
  }, []);

  const triggerPulse = useCallback((amount = 0.75) => {
    worldRef.current.pulse = Math.min(1, worldRef.current.pulse + amount);
  }, []);

  return (
    <StudioContext.Provider
      value={{
        scrollTo,
        setActiveModule,
        setHoveredModule,
        notifyDragState,
        notifyProcessingState,
        triggerPulse,
      }}
    >
      {/* SINGLE PERSISTENT FULL-VIEWPORT 3D SPATIAL WORLD */}
      <GlobalSpatialCanvasClient worldRef={worldRef} />

      {/* Subtle Film Grain Atmosphere */}
      <div aria-hidden="true" className="fixed inset-0 pointer-events-none z-[1] studio-grain" />

      <div className="relative z-10 flex-1 flex flex-col">{children}</div>
    </StudioContext.Provider>
  );
};
