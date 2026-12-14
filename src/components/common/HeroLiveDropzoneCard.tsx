'use client';

import React, { useState, useRef } from 'react';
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
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50 });
  const [isHovered, setIsHovered] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const nx = (x - rect.width / 2) / (rect.width / 2);
    const ny = (y - rect.height / 2) / (rect.height / 2);
    setTilt({
      rx: -ny * 6.5,
      ry: nx * 6.5,
      gx: (x / rect.width) * 100,
      gy: (y / rect.height) * 100,
    });
  };

  const handleMouseLeave = () => {
    setIsHovered(false);
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 50 });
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

  // Compute smart recommended tools based on file extension & MIME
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
    <div className="max-w-3xl mx-auto px-4 perspective-1200" style={{ perspective: '1200px' }}>
      {/* 1. INITIAL EMPTY 3D PORTAL DROPZONE STATE */}
      {!file ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
          onMouseMove={handleMouseMove}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={handleMouseLeave}
          onClick={() => fileInputRef.current?.click()}
          className={`relative p-6 sm:p-8 rounded-3xl border-2 border-dashed transition-all duration-300 cursor-pointer text-center overflow-hidden hud-glass-3d holo-border ${
            isDragOver
              ? 'border-cyan-400 bg-cyan-500/15 scale-[1.02] shadow-[0_0_55px_rgba(6,182,212,0.45)]'
              : 'border-cyan-500/25 hover:border-cyan-400/60'
          }`}
          style={{
            transform: isDragOver
              ? 'rotateX(0deg) rotateY(0deg) translateZ(24px) scale(1.02)'
              : isHovered
              ? `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg) translateZ(14px)`
              : 'rotateX(0deg) rotateY(0deg) translateZ(0px)',
            transformStyle: 'preserve-3d',
            transition: isHovered
              ? 'transform 0.1s ease-out, box-shadow 0.25s ease, border-color 0.25s ease'
              : 'transform 0.45s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.35s ease, border-color 0.25s ease',
          }}
        >
          {/* Dynamic Holographic Glare */}
          <div
            className="pointer-events-none absolute -inset-px rounded-3xl transition-opacity duration-300"
            style={{
              opacity: isHovered || isDragOver ? 0.75 : 0,
              background: `radial-gradient(420px circle at ${tilt.gx}% ${tilt.gy}%, rgba(56, 189, 248, 0.22) 0%, rgba(139, 92, 246, 0.08) 45%, transparent 78%)`,
            }}
          />

          {/* HUD Corner Brackets */}
          <div className="pointer-events-none absolute top-3 left-3 w-4 h-4 border-t-2 border-l-2 border-cyan-400/50 rounded-tl-md" />
          <div className="pointer-events-none absolute top-3 right-3 w-4 h-4 border-t-2 border-r-2 border-cyan-400/50 rounded-tr-md" />
          <div className="pointer-events-none absolute bottom-3 left-3 w-4 h-4 border-b-2 border-l-2 border-cyan-400/50 rounded-bl-md" />
          <div className="pointer-events-none absolute bottom-3 right-3 w-4 h-4 border-b-2 border-r-2 border-cyan-400/50 rounded-br-md" />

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
            {/* 3D Rotating Energy Portal Icon */}
            <div
              className="relative w-20 h-20 flex items-center justify-center"
              style={{ transform: 'translateZ(36px)' }}
            >
              <div
                className={`absolute inset-0 rounded-full border border-dashed border-cyan-400/50 ${
                  isDragOver ? 'animate-spin' : 'portal-ring-spin'
                }`}
              />
              <div
                className={`absolute inset-1.5 rounded-full border border-purple-400/40 ${
                  isDragOver ? 'animate-ping' : 'portal-ring-spin-reverse'
                }`}
              />
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-cyan-400 text-white flex items-center justify-center shadow-[0_0_28px_rgba(56,189,248,0.45)]">
                <UploadCloud className="w-7 h-7" />
              </div>
              <span className="absolute top-1 right-1 flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-3 w-3 bg-cyan-400" />
              </span>
            </div>

            <div style={{ transform: 'translateZ(24px)' }}>
              <h3 className="text-base sm:text-lg font-bold text-white tracking-tight">
                {isDragOver
                  ? 'Release to Enter the 3D File Portal'
                  : 'Drop any file for Instant Live Preview & Smart Tools'}
              </h3>
              <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                Drag a PDF, image, document, or spreadsheet here — FileForge instantly detects the file and matches the best tools.
              </p>
            </div>

            {/* 3D Floating Format Chips */}
            <div
              className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px] font-mono text-slate-400"
              style={{ transform: 'translateZ(20px)' }}
            >
              <span className="px-2.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-300 badge-3d">
                .PDF
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 badge-3d">
                .PNG / .JPG
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-blue-500/15 border border-blue-500/30 text-blue-300 badge-3d">
                .DOCX
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 badge-3d">
                .XLSX / .CSV
              </span>
            </div>

            <div
              className="pt-1 flex items-center gap-1.5 text-[11px] text-emerald-400 font-medium"
              style={{ transform: 'translateZ(14px)' }}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>100% Client-Side WASM • Zero bytes leave your browser</span>
            </div>
          </div>
        </div>
      ) : (
        /* 2. LIVE INTERACTIVE 3D FILE PREVIEW CARD */
        <div className="p-5 sm:p-6 rounded-3xl hud-glass-3d holo-border border border-cyan-500/35 shadow-[0_0_50px_-10px_rgba(6,182,212,0.3)] space-y-5 animate-in fade-in zoom-in-95 duration-200">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/10">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-cyan-500 to-blue-600 text-white flex items-center justify-center shrink-0 shadow-lg shadow-cyan-500/25">
                <FileText className="w-6 h-6" />
              </div>
              <div className="min-w-0 text-left">
                <div className="flex items-center gap-2">
                  <h4 className="text-sm sm:text-base font-bold text-white truncate max-w-xs sm:max-w-md">
                    {file.name}
                  </h4>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 font-bold uppercase shrink-0">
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
                <Sparkles className="w-4 h-4 text-cyan-400" />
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
                  className="spatial-card-lift p-3.5 rounded-2xl bg-slate-950/75 hover:bg-blue-600/20 border border-white/10 hover:border-cyan-400/50 transition group flex items-center justify-between cursor-pointer"
                >
                  <div className="flex items-center gap-3 truncate text-left">
                    <div className="w-8 h-8 rounded-xl bg-white/5 flex items-center justify-center text-cyan-400 group-hover:scale-110 transition shrink-0">
                      <Zap className="w-4 h-4" />
                    </div>
                    <div className="truncate">
                      <div className="flex items-center gap-2">
                        <span className="text-xs sm:text-sm font-bold text-white group-hover:text-cyan-400 transition truncate">
                          {rec.name}
                        </span>
                        {rec.badge && (
                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-cyan-500/20 text-cyan-300 uppercase shrink-0">
                            {rec.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 truncate">{rec.desc}</p>
                    </div>
                  </div>

                  <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-cyan-400 group-hover:translate-x-1 transition shrink-0 ml-2" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
