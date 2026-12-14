'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { setPendingFiles } from '@/lib/pending-file-store';
import {
  UploadCloud,
  FileText,
  ArrowRight,
  Sparkles,
  Zap,
  CheckCircle2,
  Trash2,
} from 'lucide-react';

interface RecommendedTool {
  name: string;
  slug: string;
  desc: string;
  icon: string;
  badge?: string;
  color: string;
}

export const HeroLiveDropzoneCard: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const glareRef = useRef<HTMLDivElement>(null);

  // Smooth rAF spring interpolation for realistic physical glass tilt
  const targetRef = useRef({ rx: 0, ry: 0, gx: 50, gy: 35, active: false });
  const currentRef = useRef({ rx: 0, ry: 0, gx: 50, gy: 35 });

  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const t = targetRef.current;
      const c = currentRef.current;
      c.rx += (t.rx - c.rx) * 0.08;
      c.ry += (t.ry - c.ry) * 0.08;
      c.gx += (t.gx - c.gx) * 0.1;
      c.gy += (t.gy - c.gy) * 0.1;

      if (cardRef.current) {
        cardRef.current.style.transform = `rotateX(${c.rx.toFixed(2)}deg) rotateY(${c.ry.toFixed(2)}deg)`;
      }
      if (glareRef.current) {
        glareRef.current.style.opacity = t.active ? '1' : '0';
        glareRef.current.style.background = `radial-gradient(420px circle at ${c.gx.toFixed(1)}% ${c.gy.toFixed(1)}%, rgba(255, 255, 255, 0.07) 0%, transparent 65%)`;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const nx = (x - rect.width / 2) / (rect.width / 2);
    const ny = (y - rect.height / 2) / (rect.height / 2);
    targetRef.current = {
      rx: -ny * 3.5,
      ry: nx * 3.5,
      gx: (x / rect.width) * 100,
      gy: (y / rect.height) * 100,
      active: true,
    };
  };

  const handleMouseLeave = () => {
    targetRef.current = { rx: 0, ry: 0, gx: 50, gy: 35, active: false };
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const droppedFile = e.dataTransfer.files?.[0];
    if (droppedFile) setFile(droppedFile);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) setFile(selectedFile);
  };

  const formatSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const recommendations: RecommendedTool[] = React.useMemo(() => {
    if (!file) return [];
    const name = file.name.toLowerCase();

    if (name.endsWith('.pdf') || file.type === 'application/pdf') {
      return [
        {
          name: 'Compress PDF',
          slug: 'compress-pdf',
          desc: 'High-clarity calibration to hit exact target size',
          icon: 'Minimize2',
          badge: 'Calibrated',
          color: 'from-blue-500 to-cyan-400',
        },
        {
          name: 'Reorder / Organize PDF',
          slug: 'reorder-pdf',
          desc: 'Visual drag & drop editor: reorder, insert PDFs/Docs/Photos & edit',
          icon: 'LayoutGrid',
          badge: 'Interactive',
          color: 'from-cyan-400 to-blue-600',
        },
        {
          name: 'Split PDF',
          slug: 'split-pdf',
          desc: 'Extract specific page ranges or extract all',
          icon: 'Scissors',
          color: 'from-purple-500 to-indigo-500',
        },
        {
          name: 'Lock with Password',
          slug: 'lock-pdf',
          desc: 'Encrypt PDF with client-side password protection',
          icon: 'Lock',
          color: 'from-emerald-500 to-teal-500',
        },
      ];
    }

    if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)$/i.test(name)) {
      return [
        {
          name: 'Compress Image',
          slug: 'compress-image',
          desc: 'Smart perceptual quantization for WebP/JPEG',
          icon: 'Minimize2',
          badge: 'Popular',
          color: 'from-emerald-500 to-teal-500',
        },
        {
          name: 'OCR Text Extractor',
          slug: 'ocr-extract-text',
          desc: 'Extract selectable text from photos via Tesseract',
          icon: 'Scan',
          badge: 'WASM OCR',
          color: 'from-cyan-400 to-blue-600',
        },
        {
          name: 'Images to PDF',
          slug: 'images-to-pdf',
          desc: 'Compile photo collection into multi-page PDF',
          icon: 'FileText',
          color: 'from-blue-500 to-indigo-500',
        },
        {
          name: 'Resize & Crop',
          slug: 'resize-image',
          desc: 'Scale dimensions or crop to exact aspect ratio',
          icon: 'Minimize2',
          color: 'from-amber-500 to-rose-500',
        },
      ];
    }

    if (/\.(xlsx?|csv)$/i.test(name)) {
      const isCsv = name.endsWith('.csv');
      return [
        {
          name: 'Excel to PDF',
          slug: 'excel-to-pdf',
          desc: 'Render spreadsheet tables into paginated PDF',
          icon: 'FileText',
          badge: 'Formatted',
          color: 'from-cyan-400 to-blue-600',
        },
        isCsv
          ? {
              name: 'CSV to Excel',
              slug: 'csv-to-excel',
              desc: 'Convert CSV into formatted XLSX workbook',
              icon: 'FileSpreadsheet',
              color: 'from-amber-500 to-emerald-500',
            }
          : {
              name: 'Excel to CSV',
              slug: 'excel-to-csv',
              desc: 'Convert workbook sheets to clean comma-separated CSV',
              icon: 'FileSpreadsheet',
              color: 'from-amber-500 to-emerald-500',
            },
        {
          name: 'JSON ⇄ CSV Converter',
          slug: 'json-to-csv',
          desc: 'Transform structured rows between JSON and CSV',
          icon: 'FileSpreadsheet',
          color: 'from-emerald-500 to-teal-500',
        },
        {
          name: 'File Inspector',
          slug: 'file-inspector',
          desc: 'Inspect file bytes, headers & checksums offline',
          icon: 'FileText',
          color: 'from-indigo-500 to-purple-500',
        },
      ];
    }

    if (/\.pptx?$/i.test(name)) {
      return [
        {
          name: 'PowerPoint to PDF',
          slug: 'ppt-to-pdf',
          desc: 'Render presentation slides into high-fidelity PDF',
          icon: 'FileText',
          badge: 'Slides',
          color: 'from-cyan-400 to-blue-600',
        },
        {
          name: 'File Inspector',
          slug: 'file-inspector',
          desc: 'Inspect deck structure & binary signatures offline',
          icon: 'FileText',
          color: 'from-indigo-500 to-purple-500',
        },
      ];
    }

    if (/\.(docx?|txt|md|markdown|json)$/i.test(name)) {
      return [
        {
          name: 'Word to PDF',
          slug: 'word-to-pdf',
          desc: 'Compile document formatting, tables & images into PDF',
          icon: 'FileText',
          badge: 'Structured',
          color: 'from-blue-500 to-indigo-500',
        },
        {
          name: 'Markdown to PDF',
          slug: 'markdown-to-pdf',
          desc: 'Render Markdown headings, code & tables into PDF',
          icon: 'FileText',
          color: 'from-purple-500 to-pink-500',
        },
        {
          name: 'JSON ⇄ CSV Converter',
          slug: 'json-to-csv',
          desc: 'Convert structured JSON arrays to CSV or back',
          icon: 'FileSpreadsheet',
          color: 'from-amber-500 to-emerald-500',
        },
        {
          name: 'Text Diff Checker',
          slug: 'text-diff',
          desc: 'Compare text against another revision line-by-line',
          icon: 'FileText',
          color: 'from-cyan-400 to-blue-600',
        },
      ];
    }

    return [
      {
        name: 'Compress Files',
        slug: 'compress-files',
        desc: 'Pack and compress into high-efficiency ZIP',
        icon: 'Minimize2',
        color: 'from-blue-500 to-cyan-500',
      },
      {
        name: 'File Inspector',
        slug: 'file-inspector',
        desc: 'Deep inspection of binary headers & MIME bytes',
        icon: 'FileText',
        color: 'from-indigo-500 to-purple-500',
      },
      {
        name: 'File Hash (SHA-256)',
        slug: 'file-hash',
        desc: 'Compute cryptographic checksums in browser',
        icon: 'Lock',
        color: 'from-emerald-500 to-teal-500',
      },
    ];
  }, [file]);

  return (
    <div className="max-w-3xl mx-auto px-4" style={{ perspective: '1400px' }}>
      {!file ? (
        <div
          ref={cardRef}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          onClick={() => fileInputRef.current?.click()}
          className={`relative p-6 sm:p-8 rounded-3xl border border-dashed transition-colors duration-300 cursor-pointer text-center overflow-hidden hud-glass-3d will-change-transform ${
            isDragOver
              ? 'border-blue-400/70 bg-blue-500/10 shadow-[0_24px_60px_-15px_rgba(37,99,235,0.35)]'
              : 'border-white/15 hover:border-white/25'
          }`}
          style={{ transformStyle: 'preserve-3d' }}
        >
          {/* Subtle glass reflection */}
          <div
            ref={glareRef}
            className="pointer-events-none absolute -inset-px rounded-3xl transition-opacity duration-300"
            style={{ opacity: 0 }}
          />
          <div className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/15 to-transparent pointer-events-none" />

          <input
            ref={fileInputRef}
            type="file"
            onChange={handleFileChange}
            className="hidden"
          />

          <div
            className="relative z-10 flex flex-col items-center space-y-3"
            style={{ transformStyle: 'preserve-3d' }}
          >
            <div
              className="w-14 h-14 rounded-2xl bg-gradient-to-b from-slate-800 to-slate-900 border border-white/15 text-blue-400 flex items-center justify-center shadow-lg"
              style={{ transform: 'translateZ(20px)' }}
            >
              <UploadCloud className="w-7 h-7" />
            </div>

            <div style={{ transform: 'translateZ(14px)' }}>
              <h3 className="text-base sm:text-lg font-bold text-slate-100 tracking-tight">
                Drop any file for Instant Live Preview &amp; Smart Tools
              </h3>
              <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                Drag a PDF, image, document, or spreadsheet here — FileForge instantly detects the file and matches the best tools.
              </p>
            </div>

            <div
              className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px] font-mono text-slate-400"
              style={{ transform: 'translateZ(10px)' }}
            >
              <span className="px-2.5 py-0.5 rounded-full bg-white/[0.04] border border-white/10 text-rose-300/90">
                .PDF
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-white/[0.04] border border-white/10 text-emerald-300/90">
                .PNG / .JPG
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-white/[0.04] border border-white/10 text-blue-300/90">
                .DOCX
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-white/[0.04] border border-white/10 text-amber-300/90">
                .XLSX / .CSV
              </span>
            </div>

            <div className="pt-1 flex items-center gap-1.5 text-[11px] text-emerald-400/90 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>100% Client-Side WASM • Zero bytes leave your browser</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-5 sm:p-6 rounded-3xl hud-glass-3d border border-white/15 space-y-5 animate-in fade-in zoom-in-95 duration-200">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/10">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-b from-slate-800 to-slate-900 border border-white/15 text-blue-400 flex items-center justify-center shrink-0 shadow-lg">
                <FileText className="w-6 h-6" />
              </div>
              <div className="min-w-0 text-left">
                <div className="flex items-center gap-2">
                  <h4 className="text-sm sm:text-base font-bold text-white truncate max-w-xs sm:max-w-md">
                    {file.name}
                  </h4>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/12 text-slate-300 font-bold uppercase shrink-0">
                    {file.name.split('.').pop() || 'FILE'}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 text-xs text-slate-400 mt-0.5">
                  <span className="font-semibold text-slate-300">{formatSize(file.size)}</span>
                  <span>•</span>
                  <span className="text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Loaded in RAM
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setFile(null)}
              className="p-2 rounded-xl bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 transition cursor-pointer shrink-0"
              title="Remove file"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-blue-400" />
                Recommended Tools For This File:
              </span>
              <span className="text-[11px] text-slate-400">Click to launch immediately</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {recommendations.map((rec) => (
                <Link
                  key={rec.slug}
                  href={`/tools/${rec.slug}`}
                  onClick={() => {
                    if (file) setPendingFiles([file]);
                  }}
                  className="spatial-card-lift p-3.5 rounded-2xl bg-slate-950/75 hover:bg-slate-900/90 border border-white/10 hover:border-white/20 transition group flex items-center justify-between cursor-pointer"
                >
                  <div className="flex items-center gap-3 truncate text-left">
                    <div className="w-8 h-8 rounded-xl bg-white/5 flex items-center justify-center text-blue-400 group-hover:scale-105 transition shrink-0">
                      <Zap className="w-4 h-4" />
                    </div>
                    <div className="truncate">
                      <div className="flex items-center gap-2">
                        <span className="text-xs sm:text-sm font-bold text-white group-hover:text-blue-300 transition truncate">
                          {rec.name}
                        </span>
                        {rec.badge && (
                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-white/10 text-slate-200 uppercase shrink-0">
                            {rec.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 truncate">{rec.desc}</p>
                    </div>
                  </div>

                  <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-slate-200 group-hover:translate-x-1 transition shrink-0 ml-2" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
