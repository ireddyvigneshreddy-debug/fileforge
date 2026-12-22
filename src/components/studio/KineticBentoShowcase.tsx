'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Camera,
  CheckCircle2,
  FileText,
  Layers,
  Lock,
  Minimize2,
  MoveHorizontal,
  Scan,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { CrosshairCorners } from '@/components/studio/EditorialPrimitives';

type ForensicMode = 'original' | 'ela' | 'eof';

const PIPELINE_STAGES = [
  {
    id: 'ingest',
    label: 'Drop Mixed',
    meta: 'PDF • DOCX • PNG',
    desc: 'Drag PDFs, photos, and Office files into a single local queue without uploading a byte.',
    accent: 'text-[#7dd3fc] border-[#7dd3fc]/35 bg-[#7dd3fc]/10',
  },
  {
    id: 'compile',
    label: 'PDF Compile',
    meta: 'WASM Layout',
    desc: 'Normalize slides, spreadsheets, and images into paginated high-DPI PDF sheets.',
    accent: 'text-rose-300 border-rose-400/35 bg-rose-500/10',
  },
  {
    id: 'stamp',
    label: 'Watermark',
    meta: 'Vector Stamp',
    desc: 'Stamp diagonal confidentiality watermarks, page numbers, and metadata hygiene.',
    accent: 'text-amber-200 border-amber-300/35 bg-amber-400/10',
  },
  {
    id: 'seal',
    label: 'AES-256 Lock',
    meta: 'WebCrypto RAM',
    desc: 'Seal output in client-side AES-256-GCM encryption or export a clean compressed bundle.',
    accent: 'text-emerald-300 border-emerald-400/35 bg-emerald-500/10',
  },
];

export const KineticBentoShowcase: React.FC = () => {
  const [splitPos, setSplitPos] = useState(56);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [forensicMode, setForensicMode] = useState<ForensicMode>('ela');
  const [activeStage, setActiveStage] = useState(1);
  const comparatorRef = useRef<HTMLDivElement>(null);

  const clampSplit = (val: number) => Math.max(4, Math.min(96, Math.round(val)));

  const updateSplitFromClientX = (clientX: number) => {
    const el = comparatorRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPos(clampSplit(pct));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingSplit(true);
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingSplit) return;
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDraggingSplit(false);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* ================================================================ */}
        {/* CELL 1 (7 COLS): INTERACTIVE COMPRESSION COMPARATOR              */}
        {/* ================================================================ */}
        <article className="lg:col-span-7 relative rounded-3xl bento-cell p-5 sm:p-7 flex flex-col justify-between gap-5 overflow-hidden">
          <CrosshairCorners />

          <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-[100px] bg-[#7dd3fc]/10 border border-[#7dd3fc]/25 text-[#7dd3fc] text-[10px] font-mono-studio uppercase tracking-wider">
                <Minimize2 className="w-3 h-3" />
                <span>Target-KB Calibrator</span>
              </div>
              <h3 className="font-display text-lg sm:text-2xl font-bold text-[#f3f2ee] tracking-tight">
                Perceptual Compression Without Blur
              </h3>
            </div>

            <Link
              href="/tools/compress-pdf"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[100px] bg-[#f3f2ee] hover:bg-[#7dd3fc] text-[#060609] text-xs font-semibold transition-colors shrink-0"
            >
              <span>Open Compress Studio</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {/* Interactive Drag Split Surface */}
          <div
            ref={comparatorRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="bento-dark-canvas relative z-10 h-56 sm:h-64 rounded-2xl border border-[#f3f2ee]/14 bg-[#050609] overflow-hidden select-none cursor-ew-resize touch-none"
          >
            {/* Right Layer: Forged Output */}
            <div className="absolute inset-0 p-5 sm:p-6 flex flex-col justify-between bg-gradient-to-br from-[#08131a] via-[#070b12] to-[#060609]">
              <div className="flex items-center justify-end">
                <span className="px-2.5 py-1 rounded-[100px] bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[10px] font-mono-studio uppercase">
                  FORGED • 612 KB (-87%)
                </span>
              </div>

              <div className="my-auto max-w-md ml-auto text-right space-y-2.5">
                <div className="inline-flex items-center gap-2 text-xs font-mono-studio text-[#7dd3fc]">
                  <span>VECTOR GLYPHS PRESERVED</span>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                </div>
                <div className="space-y-1.5">
                  <div className="h-2.5 rounded-full bg-[#7dd3fc]/35 w-56 ml-auto" />
                  <div className="h-2 rounded-full bg-[#f3f2ee]/20 w-44 ml-auto" />
                  <div className="h-2 rounded-full bg-emerald-400/25 w-52 ml-auto" />
                </div>
                <p className="text-[11px] font-mono-studio text-[#9395a0]">
                  SUBSET FONTS • 144 DPI • READY FOR UPLOAD
                </p>
              </div>

              <div className="flex items-center justify-end text-[10px] font-mono-studio text-emerald-300">
                <span>SHARPNESS INDEX: 98.4%</span>
              </div>
            </div>

            {/* Left Layer: Raw Uncompressed PDF (Clipped by splitPos) */}
            <div
              className="absolute inset-0 p-5 sm:p-6 flex flex-col justify-between bg-gradient-to-br from-[#17121b] via-[#0e0d14] to-[#07070c]"
              style={{ clipPath: `inset(0 ${100 - splitPos}% 0 0)` }}
            >
              <div className="flex items-center justify-start">
                <span className="px-2.5 py-1 rounded-[100px] bg-rose-500/15 border border-rose-400/30 text-rose-300 text-[10px] font-mono-studio uppercase">
                  RAW PDF • 4.82 MB
                </span>
              </div>

              <div className="my-auto max-w-md space-y-2.5">
                <div className="inline-flex items-center gap-2 text-xs font-mono-studio text-rose-300">
                  <FileText className="w-3.5 h-3.5" />
                  <span>UNOPTIMIZED EMBEDDED BITMAPS</span>
                </div>
                <div className="space-y-1.5">
                  <div className="h-2.5 rounded-full bg-rose-400/35 w-60" />
                  <div className="h-2 rounded-full bg-[#f3f2ee]/20 w-48" />
                  <div className="h-2 rounded-full bg-[#f3f2ee]/12 w-52" />
                </div>
                <p className="text-[11px] font-mono-studio text-[#9395a0]">
                  RAW STREAMS • 300 DPI • BLOATED METADATA
                </p>
              </div>

              <div className="flex items-center justify-start text-[10px] font-mono-studio text-rose-300">
                <span>EXCEEDS 2 MB PORTAL LIMIT</span>
              </div>
            </div>

            {/* Draggable Vertical Divider & Handle */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 w-[2px] bg-gradient-to-b from-[#7dd3fc] via-[#f3f2ee] to-[#6ee7b7] shadow-[0_0_16px_rgba(125,211,252,0.85)]"
              style={{ left: `${splitPos}%` }}
            >
              <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#f3f2ee] text-[#060609] border border-white/60 shadow-[0_6px_24px_rgba(0,0,0,0.8)] flex items-center justify-center">
                <MoveHorizontal className="w-4 h-4" />
              </div>
            </div>
          </div>

          {/* Accessible Keyboard Range Control + Live Readout */}
          <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <label className="flex items-center gap-3 flex-1 text-[11px] font-mono-studio text-[#9395a0]">
              <span className="uppercase tracking-wider shrink-0">Drag Split</span>
              <input
                type="range"
                aria-label="Compression comparison slider"
                min={4}
                max={96}
                value={splitPos}
                onChange={(e) => setSplitPos(clampSplit(Number(e.target.value)))}
                className="w-full accent-[#7dd3fc] cursor-pointer"
              />
              <span className="text-[#f3f2ee] w-10 text-right shrink-0">{splitPos}%</span>
            </label>
            <span className="font-mono-studio text-[10px] uppercase tracking-wider text-emerald-300">
              4.82 MB → 612 KB • ZERO QUALITY CLIFF
            </span>
          </div>
        </article>

        {/* ================================================================ */}
        {/* CELL 2 (5 COLS): INTERACTIVE FORENSIC ELA LAB                    */}
        {/* ================================================================ */}
        <article className="lg:col-span-5 relative rounded-3xl bento-cell p-5 sm:p-7 flex flex-col justify-between gap-5 overflow-hidden">
          <CrosshairCorners tone="bright" />

          <div className="relative z-10 flex items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-[100px] bg-rose-500/10 border border-rose-400/25 text-rose-300 text-[10px] font-mono-studio uppercase tracking-wider">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                <ShieldAlert className="w-3 h-3" />
                <span>Forensic Tamper Lab</span>
              </div>
              <h3 className="font-display text-lg sm:text-xl font-bold text-[#f3f2ee] tracking-tight">
                Inspect Edited PDFs &amp; Splices
              </h3>
            </div>
          </div>

          {/* 3-Mode Interactive Switcher */}
          <div className="relative z-10 grid grid-cols-3 gap-1.5 p-1 rounded-[100px] bg-[#060609]/85 border border-[#f3f2ee]/12 text-[11px] font-mono-studio">
            {(
              [
                { id: 'original', label: 'Original' },
                { id: 'ela', label: 'ELA Heatmap' },
                { id: 'eof', label: '%%EOF Trail' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                aria-pressed={forensicMode === mode.id}
                onClick={() => setForensicMode(mode.id)}
                className={`py-1.5 px-2.5 rounded-[100px] transition-all cursor-pointer ${
                  forensicMode === mode.id
                    ? 'studio-pill-active bg-[#f3f2ee] text-[#060609] font-semibold'
                    : 'text-[#9395a0] hover:text-[#f3f2ee]'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          {/* Live Inspection Viewport */}
          <div className="relative z-10 min-h-44 rounded-2xl border border-[#f3f2ee]/12 bg-[#050609] p-4 overflow-hidden flex flex-col justify-between gap-3">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-2 right-2 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#7dd3fc] to-transparent shadow-[0_0_12px_rgba(125,211,252,0.9)] animate-scan-beam"
            />

            {forensicMode === 'original' && (
              <div className="space-y-2.5 animate-in fade-in duration-200">
                <div className="flex items-center justify-between text-[10px] font-mono-studio text-[#9395a0]">
                  <span>STATEMENT_MAR.PDF</span>
                  <span className="text-[#f3f2ee]">PAGE 1 / 1</span>
                </div>
                <div className="p-3 rounded-xl bg-[#f3f2ee]/[0.03] border border-[#f3f2ee]/10 space-y-2">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#9395a0]">Closing Balance</span>
                    <span className="font-mono-studio text-[#f3f2ee] font-semibold">$18,450.00</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#f3f2ee]/10 w-3/4" />
                  <div className="h-1.5 rounded-full bg-[#f3f2ee]/10 w-1/2" />
                </div>
                <p className="text-[10px] font-mono-studio text-[#9395a0]">
                  VISUAL SURFACE APPEARS NORMAL — RUN ELA OR %%EOF TO VERIFY
                </p>
              </div>
            )}

            {forensicMode === 'ela' && (
              <div className="space-y-2.5 animate-in fade-in duration-200">
                <div className="flex items-center justify-between text-[10px] font-mono-studio">
                  <span className="text-rose-300">ELA SPLICE ANOMALY DETECTED</span>
                  <span className="text-amber-200">CONFIDENCE 94%</span>
                </div>
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-400/30 space-y-2 relative">
                  <div className="flex justify-between text-xs items-center">
                    <span className="text-[#d8d7d0]">Closing Balance</span>
                    <span className="font-mono-studio px-2 py-0.5 rounded bg-rose-500/25 border border-rose-400/50 text-rose-200 font-bold animate-pulse">
                      $18,450.00
                    </span>
                  </div>
                  <div className="grid grid-cols-6 gap-1 pt-1">
                    {Array.from({ length: 12 }).map((_, i) => (
                      <div
                        key={i}
                        className={`h-2 rounded-sm ${
                          i === 4 || i === 5 || i === 10
                            ? 'bg-rose-400/70'
                            : 'bg-emerald-400/15'
                        }`}
                      />
                    ))}
                  </div>
                </div>
                <p className="text-[10px] font-mono-studio text-rose-300">
                  HIGH-ENERGY QUANTIZATION DELTA AROUND NUMERIC REGION
                </p>
              </div>
            )}

            {forensicMode === 'eof' && (
              <div className="space-y-2 font-mono-studio text-[10px] animate-in fade-in duration-200">
                <div className="flex items-center justify-between text-[#7dd3fc]">
                  <span>BINARY REVISION AUDIT</span>
                  <span>2 %%EOF MARKERS</span>
                </div>
                <div className="space-y-1.5 text-[#d8d7d0]">
                  <div className="flex justify-between px-2.5 py-1.5 rounded-lg bg-[#f3f2ee]/[0.04] border border-[#f3f2ee]/10">
                    <span>REV 1 • Producer: BankCore PDF</span>
                    <span className="text-emerald-300">ORIGINAL</span>
                  </div>
                  <div className="flex justify-between px-2.5 py-1.5 rounded-lg bg-amber-400/10 border border-amber-300/30">
                    <span>REV 2 • Incremental Save + Whiteout</span>
                    <span className="text-amber-200">FLAGGED</span>
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-[#f3f2ee]/10 text-[10px] font-mono-studio text-emerald-300">
              <span>0 KB SENT TO SERVER</span>
              <Link href="/tools/fraud-detector" className="text-[#f3f2ee] hover:text-[#7dd3fc] inline-flex items-center gap-1">
                LAUNCH LAB <ArrowUpRight className="w-3 h-3" />
              </Link>
            </div>
          </div>
        </article>

        {/* ================================================================ */}
        {/* CELL 3 (5 COLS): LIVE BATCH PIPELINE FLOW                        */}
        {/* ================================================================ */}
        <article className="lg:col-span-5 relative rounded-3xl bento-cell p-5 sm:p-7 flex flex-col justify-between gap-5 overflow-hidden">
          <CrosshairCorners />

          <div className="relative z-10 flex items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-[100px] bg-[#a5b4fc]/10 border border-[#a5b4fc]/25 text-[#a5b4fc] text-[10px] font-mono-studio uppercase tracking-wider">
                <Layers className="w-3 h-3" />
                <span>Batch Pipeline Studio</span>
              </div>
              <h3 className="font-display text-lg sm:text-xl font-bold text-[#f3f2ee] tracking-tight">
                Chain Multi-Step Automations
              </h3>
            </div>

            <Link
              href="/tools/batch-pipeline"
              className="p-2.5 rounded-full bg-[#f3f2ee]/[0.07] hover:bg-[#f3f2ee] text-[#f3f2ee] hover:text-[#060609] border border-[#f3f2ee]/15 transition-colors"
              aria-label="Open Batch Pipeline Studio"
            >
              <ArrowUpRight className="w-4 h-4" />
            </Link>
          </div>

          {/* Interactive Connected Pipeline Nodes */}
          <div className="relative z-10 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-center">
              {PIPELINE_STAGES.map((stage, idx) => {
                const isSelected = activeStage === idx;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => setActiveStage(idx)}
                    className={`relative p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                      isSelected
                        ? `${stage.accent} scale-[1.02]`
                        : 'bg-[#060609]/70 border-[#f3f2ee]/12 text-[#d8d7d0] hover:border-[#f3f2ee]/30'
                    }`}
                  >
                    <div className="font-mono-studio text-[9px] opacity-75">0{idx + 1}</div>
                    <div className="font-display text-xs font-bold mt-0.5 truncate">{stage.label}</div>
                    <div className="font-mono-studio text-[9px] opacity-75 truncate">{stage.meta}</div>
                  </button>
                );
              })}
            </div>

            {/* Animated Signal Bus */}
            <div className="relative h-1 rounded-full bg-[#f3f2ee]/10 overflow-hidden">
              <div className="absolute inset-y-0 w-1/3 rounded-full bg-gradient-to-r from-transparent via-[#7dd3fc] to-transparent animate-signal-flow" />
            </div>

            <div className="p-3.5 rounded-2xl bg-[#060609]/75 border border-[#f3f2ee]/10 flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="font-mono-studio text-[10px] uppercase tracking-wider text-[#7dd3fc]">
                  {`STAGE 0${activeStage + 1} // ${PIPELINE_STAGES[activeStage].label}`}
                </div>
                <p className="text-xs text-[#9395a0] leading-relaxed">
                  {PIPELINE_STAGES[activeStage].desc}
                </p>
              </div>
              <Lock className="w-4 h-4 text-[#a5b4fc] shrink-0" />
            </div>
          </div>
        </article>

        {/* ================================================================ */}
        {/* CELL 4 (7 COLS): WASM OCR & CAMERA SCANNER PREVIEW               */}
        {/* ================================================================ */}
        <article className="lg:col-span-7 relative rounded-3xl bento-cell p-5 sm:p-7 flex flex-col justify-between gap-5 overflow-hidden">
          <CrosshairCorners />

          <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-[100px] bg-emerald-500/10 border border-emerald-400/25 text-emerald-300 text-[10px] font-mono-studio uppercase tracking-wider">
                <Sparkles className="w-3 h-3" />
                <span>Tesseract WASM + Camera</span>
              </div>
              <h3 className="font-display text-lg sm:text-2xl font-bold text-[#f3f2ee] tracking-tight">
                Live Neural OCR &amp; Document Capture
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/tools/scan-to-pdf"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[100px] bg-[#f3f2ee]/[0.07] hover:bg-[#f3f2ee] text-[#f3f2ee] hover:text-[#060609] border border-[#f3f2ee]/15 text-xs font-semibold transition-colors"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Camera Scan</span>
              </Link>
              <Link
                href="/tools/ocr-extract-text"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[100px] bg-[#f3f2ee] hover:bg-[#6ee7b7] text-[#060609] text-xs font-semibold transition-colors"
              >
                <Scan className="w-3.5 h-3.5" />
                <span>OCR Extractor</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Left: Scanned Document Bounding Box Frame */}
            <div className="relative rounded-2xl bg-[#050609] border border-[#f3f2ee]/12 p-4 overflow-hidden space-y-2.5">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-2 right-2 top-0 h-[2px] bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_12px_rgba(52,211,153,0.9)] animate-scan-beam"
              />
              <div className="flex items-center justify-between text-[10px] font-mono-studio text-[#9395a0]">
                <span className="text-emerald-300">WASM BOUNDING SCAN</span>
                <span>ENG • 99.1%</span>
              </div>
              <div className="space-y-2 pt-1">
                <div className="px-2.5 py-1.5 rounded-lg border border-emerald-400/40 bg-emerald-400/10 text-[11px] font-mono-studio text-emerald-200">
                  INV-2026-8841
                </div>
                <div className="px-2.5 py-1.5 rounded-lg border border-[#7dd3fc]/35 bg-[#7dd3fc]/10 text-[11px] font-mono-studio text-[#7dd3fc]">
                  AMOUNT DUE: $1,420.00
                </div>
              </div>
            </div>

            {/* Right: Extracted Structured Output */}
            <div className="rounded-2xl bg-[#060609]/85 border border-[#f3f2ee]/12 p-4 flex flex-col justify-between font-mono-studio text-[11px]">
              <div className="flex items-center justify-between text-[10px] text-[#9395a0] pb-2 border-b border-[#f3f2ee]/10">
                <span>EXTRACTED TEXT STREAM</span>
                <span className="text-emerald-300">READY TO COPY</span>
              </div>
              <div className="py-2 space-y-1 text-[#d8d7d0] leading-relaxed">
                <div><span className="text-[#9395a0]">doc_id:</span> &quot;INV-2026-8841&quot;</div>
                <div><span className="text-[#9395a0]">total:</span> &quot;$1,420.00&quot;</div>
                <div><span className="text-[#9395a0]">status:</span> <span className="text-emerald-300">&quot;VERIFIED&quot;</span></div>
              </div>
              <div className="text-[10px] text-[#9395a0] pt-1 border-t border-[#f3f2ee]/10">
                RUNS OFFLINE IN BROWSER WORKER
              </div>
            </div>
          </div>
        </article>
      </div>
    </div>
  );
};
