'use client';

import React, { useEffect } from 'react';
import { Loader2, Sparkles, X } from 'lucide-react';
import { CrosshairCorners } from '@/components/studio/EditorialPrimitives';
import { emitSpatialActivity } from '@/components/studio/spatial-world-types';

interface ProcessingStateProps {
  progress: number;
  message: string;
  onCancel?: () => void;
}

export const ProcessingState: React.FC<ProcessingStateProps> = ({ progress, message, onCancel }) => {
  useEffect(() => {
    emitSpatialActivity({ processing: true });
    return () => {
      emitSpatialActivity({ processing: false });
    };
  }, []);

  return (
    <div className="relative p-8 sm:p-10 rounded-3xl studio-glass text-center space-y-6">
      <CrosshairCorners tone="bright" />

      <div className="relative w-20 h-20 mx-auto flex items-center justify-center">
        <div className="absolute inset-0 rounded-full border border-dashed border-[#7dd3fc]/45 animate-orbit-slow" />
        <div className="absolute inset-1.5 rounded-full border border-[#a5b4fc]/35 animate-orbit-reverse" />
        <div className="absolute inset-2 rounded-full border border-[#7dd3fc]/35 animate-ping" />
        <div className="relative w-12 h-12 rounded-full bg-[#f3f2ee] text-[#060609] flex items-center justify-center shadow-[0_0_28px_rgba(125,211,252,0.55)]">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      </div>

      <div className="space-y-1.5">
        <h4 className="font-display text-base font-bold text-[#f3f2ee] flex items-center justify-center gap-2">
          <Sparkles className="w-4 h-4 text-[#7dd3fc]" />
          <span>Processing in Local RAM...</span>
        </h4>
        <p className="font-mono-studio text-xs text-[#9395a0]">
          {message || 'Executing client-side WebAssembly engine'}
        </p>
      </div>

      {/* Progress bar */}
      <div className="w-full max-w-md mx-auto bg-[#f3f2ee]/10 rounded-[100px] h-2 overflow-hidden">
        <div
          className="bg-gradient-to-r from-[#f3f2ee] via-[#7dd3fc] to-[#a5b4fc] h-full rounded-[100px] transition-all duration-300 animate-progress-flow"
          style={{ width: `${Math.max(10, Math.min(100, progress))}%` }}
        />
      </div>

      <div className="flex flex-col items-center gap-3">
        <p className="font-mono-studio text-[10px] uppercase tracking-widest text-[#9395a0]">
          Zero data leaves your device • 100% private
        </p>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-5 py-2 rounded-[100px] bg-[#f3f2ee]/[0.06] hover:bg-rose-500/15 text-[#d8d7d0] hover:text-rose-300 border border-[#f3f2ee]/15 hover:border-rose-400/35 text-xs font-medium transition flex items-center gap-1.5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Cancel Operation</span>
          </button>
        )}
      </div>
    </div>
  );
};
