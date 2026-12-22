'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { setPendingFiles } from '@/lib/pending-file-store';
import { CrosshairCorners } from '@/components/studio/EditorialPrimitives';
import { emitSpatialActivity } from '@/components/studio/spatial-world-types';
import {
  UploadCloud,
  FileText,
  ArrowUpRight,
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

interface HeroLiveDropzoneCardProps {
  variant?: 'standalone' | 'dock';
}

export const HeroLiveDropzoneCard: React.FC<HeroLiveDropzoneCardProps> = ({
  variant = 'standalone',
}) => {
  const isDock = variant === 'dock';
  const [file, setFile] = useState<File | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const glareRef = useRef<HTMLDivElement>(null);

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
        glareRef.current.style.background = `radial-gradient(420px circle at ${c.gx.toFixed(1)}% ${c.gy.toFixed(1)}%, rgba(243, 242, 238, 0.08) 0%, transparent 65%)`;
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
    emitSpatialActivity({ dragging: false, pulse: 0.7 });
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
    <div
      className={isDock ? 'w-full' : 'max-w-3xl mx-auto px-4'}
      style={{ perspective: '1400px' }}
    >
      {!file ? (
        <div
          ref={cardRef}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isDragOver) {
              setIsDragOver(true);
              emitSpatialActivity({ dragging: true });
            }
          }}
          onDragLeave={() => {
            setIsDragOver(false);
            emitSpatialActivity({ dragging: false });
          }}
          onDrop={handleDrop}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          onClick={() => fileInputRef.current?.click()}
          className={`relative ${
            isDock ? 'p-5 sm:p-6 bento-cell' : 'p-6 sm:p-8 studio-glass'
          } rounded-3xl border border-dashed transition-colors duration-300 cursor-pointer text-center overflow-hidden will-change-transform ${
            isDragOver
              ? 'border-[#7dd3fc] bg-[#7dd3fc]/10 shadow-[0_24px_60px_-15px_rgba(125,211,252,0.3)]'
              : 'border-[#f3f2ee]/18 hover:border-[#f3f2ee]/40'
          }`}
          style={{ transformStyle: 'preserve-3d' }}
        >
          <CrosshairCorners />
          {/* Ambient Live Shimmer Beam */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-[#7dd3fc]/[0.07] to-transparent animate-shimmer-sweep"
          />
          <div
            ref={glareRef}
            className="pointer-events-none absolute -inset-px rounded-3xl transition-opacity duration-300"
            style={{ opacity: 0 }}
          />

          <input
            ref={fileInputRef}
            type="file"
            onChange={handleFileChange}
            className="hidden"
          />

          {isDock && (
            <div className="relative z-10 flex items-center justify-between text-[10px] font-mono-studio uppercase tracking-[0.16em] text-[#9395a0] pb-4 mb-3 border-b border-[#f3f2ee]/10">
              <span className="flex items-center gap-2 text-[#f3f2ee]">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                Live Drop Dock
              </span>
              <span className="text-emerald-300">0 KB Uploaded</span>
            </div>
          )}

          <div
            className="relative z-10 flex flex-col items-center space-y-3.5"
            style={{ transformStyle: 'preserve-3d' }}
          >
            <div
              className="relative w-16 h-16 flex items-center justify-center animate-float"
              style={{ transform: 'translateZ(24px)' }}
            >
              {/* Orbiting kinetic halo */}
              <div
                aria-hidden="true"
                className="absolute -inset-2 rounded-full border border-dashed border-[#7dd3fc]/35 animate-orbit-slow pointer-events-none"
              />
              <div
                aria-hidden="true"
                className="absolute -inset-0.5 rounded-2xl bg-[#7dd3fc]/10 blur-md animate-pulse-subtle pointer-events-none"
              />
              <div className="relative w-14 h-14 rounded-2xl bg-[#f3f2ee]/[0.08] border border-[#f3f2ee]/20 text-[#7dd3fc] flex items-center justify-center shadow-[inset_0_1px_0_rgba(243,242,238,0.25)]">
                <UploadCloud className="w-7 h-7" />
              </div>
            </div>

            <div style={{ transform: 'translateZ(14px)' }}>
              <h3 className="font-display text-base sm:text-lg font-bold text-[#f3f2ee] tracking-tight">
                Drop any file for Instant Smart Routing
              </h3>
              <p className="text-xs text-[#9395a0] mt-1 max-w-md mx-auto">
                PDF, photo, Word, Excel, PowerPoint, or archive — routed directly into a local-first workspace.
              </p>
            </div>

            <div
              className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[10px] font-mono-studio text-[#d8d7d0]"
              style={{ transform: 'translateZ(10px)' }}
            >
              <span className="px-3 py-0.5 rounded-[100px] bg-[#f3f2ee]/[0.05] border border-[#f3f2ee]/12 text-rose-300">.PDF</span>
              <span className="px-3 py-0.5 rounded-[100px] bg-[#f3f2ee]/[0.05] border border-[#f3f2ee]/12 text-emerald-300">.PNG / .JPG</span>
              <span className="px-3 py-0.5 rounded-[100px] bg-[#f3f2ee]/[0.05] border border-[#f3f2ee]/12 text-[#7dd3fc]">.DOCX / .PPTX</span>
              <span className="px-3 py-0.5 rounded-[100px] bg-[#f3f2ee]/[0.05] border border-[#f3f2ee]/12 text-amber-200">.XLSX / .CSV</span>
            </div>

            <div className="pt-1 flex items-center gap-2 text-[10px] font-mono-studio text-emerald-300 tracking-wider uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>100% Client-Side WASM • Zero Cloud Uploads</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="relative p-5 sm:p-6 rounded-3xl studio-glass-strong space-y-5 animate-in fade-in zoom-in-95 duration-200">
          <CrosshairCorners />
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#f3f2ee]/10">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-[#f3f2ee]/[0.06] border border-[#f3f2ee]/15 text-[#7dd3fc] flex items-center justify-center shrink-0">
                <FileText className="w-6 h-6" />
              </div>
              <div className="min-w-0 text-left">
                <div className="flex items-center gap-2">
                  <h4 className="font-display text-sm sm:text-base font-bold text-[#f3f2ee] truncate max-w-xs sm:max-w-md">
                    {file.name}
                  </h4>
                  <span className="text-[10px] font-mono-studio px-2.5 py-0.5 rounded-[100px] bg-[#f3f2ee]/[0.07] border border-[#f3f2ee]/14 text-[#f3f2ee] uppercase shrink-0">
                    {file.name.split('.').pop() || 'FILE'}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 text-xs text-[#9395a0] mt-0.5 font-mono-studio">
                  <span className="text-[#f3f2ee]">{formatSize(file.size)}</span>
                  <span>•</span>
                  <span className="text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    LOADED IN RAM
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setFile(null)}
              className="p-2 rounded-full bg-[#f3f2ee]/[0.06] hover:bg-rose-500/20 text-[#9395a0] hover:text-rose-300 transition cursor-pointer shrink-0"
              title="Remove file"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#f3f2ee] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#7dd3fc]" />
                Recommended Workspaces
              </span>
              <span className="font-mono-studio text-[10px] text-[#9395a0] uppercase tracking-wider">Click to launch</span>
            </div>

            <div className={`grid grid-cols-1 ${isDock ? '' : 'sm:grid-cols-2'} gap-2.5`}>
              {recommendations.map((rec, idx) => (
                <Link
                  key={rec.slug}
                  href={`/tools/${rec.slug}`}
                  onClick={() => {
                    if (file) setPendingFiles([file]);
                  }}
                  style={{ animationDelay: `${idx * 65}ms` }}
                  className="animate-card-enter spatial-card-lift p-3.5 rounded-2xl bg-[#060609]/75 hover:bg-[#11131b] border border-[#f3f2ee]/10 hover:border-[#f3f2ee]/28 transition group flex items-center justify-between cursor-pointer"
                >
                  <div className="flex items-center gap-3 truncate text-left">
                    <div className="w-9 h-9 rounded-xl bg-[#f3f2ee]/[0.06] border border-[#f3f2ee]/12 flex items-center justify-center text-[#7dd3fc] group-hover:scale-105 transition shrink-0">
                      <Zap className="w-4 h-4" />
                    </div>
                    <div className="truncate">
                      <div className="flex items-center gap-2">
                        <span className="text-xs sm:text-sm font-bold text-[#f3f2ee] group-hover:text-[#7dd3fc] transition truncate">
                          {rec.name}
                        </span>
                        {rec.badge && (
                          <span className="text-[9px] font-mono-studio px-2 py-0.2 rounded-[100px] bg-[#f3f2ee]/10 text-[#f3f2ee] uppercase shrink-0">
                            {rec.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#9395a0] truncate">{rec.desc}</p>
                    </div>
                  </div>

                  <ArrowUpRight className="w-4 h-4 text-[#9395a0] group-hover:text-[#f3f2ee] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition shrink-0 ml-2" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
