import type { ToolCategory } from '@/types/tools';

export type SpatialModule = 'hero' | ToolCategory;
export type SpatialMode = 'home' | 'tool';

export interface SpatialWorldState {
  mode: SpatialMode;
  activeModule: SpatialModule;
  hoveredModule: ToolCategory | null;
  scrollProgress: number; // 0..1 across full document height
  scrollVelocity: number;
  ndcX: number;
  ndcY: number;
  velX: number;
  velY: number;
  impulse: number;
  isDragging: boolean;
  isProcessing: boolean;
  pulse: number; // 0..1 transient pulse on drop/complete
  isDark: boolean;
}

export interface ModulePalette {
  primary: string;
  secondary: string;
  midDark: string;
  midLight: string;
  fogDark: string;
  fogLight: string;
  waveSpeed: number;
  waveAmp: number;
  label: string;
}

export const MODULE_PALETTES: Record<SpatialModule, ModulePalette> = {
  hero: {
    primary: '#7dd3fc',
    secondary: '#a5b4fc',
    midDark: '#101526',
    midLight: '#d8e0ec',
    fogDark: '#060609',
    fogLight: '#eceae3',
    waveSpeed: 0.42,
    waveAmp: 1.0,
    label: 'FileForge Studio',
  },
  ai: {
    primary: '#38bdf8',
    secondary: '#22d3ee',
    midDark: '#0c1c2c',
    midLight: '#d2e5f0',
    fogDark: '#05080d',
    fogLight: '#e6eef3',
    waveSpeed: 0.52,
    waveAmp: 1.08,
    label: 'AI & OCR',
  },
  pdf: {
    primary: '#fb7185',
    secondary: '#c084fc',
    midDark: '#1f101b',
    midLight: '#ebd9df',
    fogDark: '#090609',
    fogLight: '#f1eaec',
    waveSpeed: 0.38,
    waveAmp: 0.96,
    label: 'PDF Studio',
  },
  image: {
    primary: '#34d399',
    secondary: '#6ee7b7',
    midDark: '#0c1e1a',
    midLight: '#d3e7df',
    fogDark: '#050908',
    fogLight: '#e6f0ec',
    waveSpeed: 0.46,
    waveAmp: 1.04,
    label: 'Image Lab',
  },
  document: {
    primary: '#fbbf24',
    secondary: '#fb923c',
    midDark: '#1e170d',
    midLight: '#ece3d0',
    fogDark: '#090806',
    fogLight: '#f2eee4',
    waveSpeed: 0.35,
    waveAmp: 0.92,
    label: 'Office',
  },
  utility: {
    primary: '#818cf8',
    secondary: '#7dd3fc',
    midDark: '#121328',
    midLight: '#dadcf0',
    fogDark: '#06060b',
    fogLight: '#eaeaf2',
    waveSpeed: 0.4,
    waveAmp: 0.98,
    label: 'Security',
  },
};

export const SPATIAL_ACTIVITY_EVENT = 'fileforge:3d-activity';

export interface SpatialActivityDetail {
  dragging?: boolean;
  processing?: boolean;
  pulse?: number;
  module?: SpatialModule;
}

export function emitSpatialActivity(detail: SpatialActivityDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<SpatialActivityDetail>(SPATIAL_ACTIVITY_EVENT, { detail }));
}
