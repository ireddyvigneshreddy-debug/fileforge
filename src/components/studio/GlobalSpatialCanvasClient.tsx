'use client';

import React, { Component, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import type { SpatialWorldState } from './spatial-world-types';

const GlobalSpatialCanvas = dynamic(
  () => import('@/components/studio/GlobalSpatialCanvas').then((m) => m.GlobalSpatialCanvas),
  { ssr: false }
);

class SpatialWebGLErrorBoundary extends Component<
  { children: React.ReactNode; fallback: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode; fallback: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

const SpatialAtmosphereFallback: React.FC = () => (
  <div
    aria-hidden="true"
    className="fixed inset-0 pointer-events-none z-0 overflow-hidden bg-[#eceae3] dark:bg-[rgb(6,6,9)] transition-colors duration-300"
  >
    <div
      className="absolute -top-28 left-1/2 -translate-x-1/2 w-[780px] h-[540px] rounded-full opacity-25 dark:opacity-35 blur-[130px]"
      style={{
        background:
          'radial-gradient(circle, rgba(125, 211, 252, 0.28) 0%, rgba(165, 180, 252, 0.16) 44%, transparent 74%)',
      }}
    />
    <div className="absolute inset-0 studio-grain" />
  </div>
);

export const GlobalSpatialCanvasClient: React.FC<{
  worldRef: React.MutableRefObject<SpatialWorldState>;
}> = ({ worldRef }) => {
  const [canRenderWebGL, setCanRenderWebGL] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (gl) setCanRenderWebGL(true);
    } catch {
      setCanRenderWebGL(false);
    }
  }, []);

  if (!canRenderWebGL) {
    return <SpatialAtmosphereFallback />;
  }

  return (
    <SpatialWebGLErrorBoundary fallback={<SpatialAtmosphereFallback />}>
      <GlobalSpatialCanvas worldRef={worldRef} />
    </SpatialWebGLErrorBoundary>
  );
};
