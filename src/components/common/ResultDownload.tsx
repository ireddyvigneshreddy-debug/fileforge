'use client';

import React, { useEffect } from 'react';
import confetti from 'canvas-confetti';
import { Download, CheckCircle2, RotateCcw, ArrowRight, Eye, Mail, Lock, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { ProcessedResult } from '@/types/tools';
import { CrosshairCorners } from '@/components/studio/EditorialPrimitives';

interface ResultDownloadProps {
  result: ProcessedResult;
  onReset: () => void;
}

export const ResultDownload: React.FC<ResultDownloadProps> = ({ result, onReset }) => {
  useEffect(() => {
    confetti({
      particleCount: 45,
      spread: 55,
      origin: { y: 0.7 },
      colors: ['#f3f2ee', '#7dd3fc', '#a5b4fc', '#6ee7b7'],
    });
  }, []);

  const formatSize = (bytes: number) => {
    if (bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const hasSavings = result.originalSize > 0 && result.newSize < result.originalSize;
  const savingsPercent = hasSavings
    ? Math.round(((result.originalSize - result.newSize) / result.originalSize) * 100)
    : 0;

  const isEncryptedVault =
    result.fileName.endsWith('.fileforge') ||
    result.fileName.endsWith('.enc');

  const hasMultipleExtracted =
    !result.fileName.endsWith('.zip') &&
    Boolean(result.additionalFiles && result.additionalFiles.length > 1);

  const handleDownloadAllIndividual = () => {
    if (!result.additionalFiles) return;
    result.additionalFiles.forEach((f, idx) => {
      setTimeout(() => {
        const a = document.createElement('a');
        a.href = f.url;
        a.download = f.name.split('/').pop() || f.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }, idx * 140);
    });
  };

  return (
    <div className="relative p-6 sm:p-9 rounded-3xl studio-glass-strong border border-emerald-400/30 text-center space-y-6">
      <CrosshairCorners tone="bright" />

      <div className="w-16 h-16 rounded-full bg-emerald-400/12 border border-emerald-400/30 text-emerald-300 mx-auto flex items-center justify-center">
        <CheckCircle2 className="w-8 h-8" />
      </div>

      <div className="space-y-1.5">
        <h3 className="font-display text-2xl font-bold text-[#f3f2ee]">Your File Is Ready</h3>
        <p className="text-xs sm:text-sm text-[#9395a0]">Processed directly in browser RAM with zero server uploads.</p>
      </div>

      {isEncryptedVault && (
        <div className="p-4 rounded-2xl bg-[#060609]/70 border border-[#7dd3fc]/25 text-left space-y-2 max-w-xl mx-auto">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#7dd3fc]">
            <Lock className="w-4 h-4 shrink-0" />
            <span>AES-256-GCM Encrypted Vault (.fileforge)</span>
          </div>
          <p className="text-[11px] text-[#d8d7d0] leading-relaxed">
            Your file is sealed in an AES-256-GCM vault. To decrypt and restore the PDF, use FileForge&apos;s{' '}
            <Link href="/tools/unlock-pdf" className="text-[#7dd3fc] underline font-semibold hover:text-[#f3f2ee]">
              Unlock PDF
            </Link>{' '}
            tool with your password.
          </p>
          <div className="flex items-center gap-1.5 text-[10px] font-mono-studio text-emerald-400 pt-1">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>100% CLIENT-SIDE ENCRYPTION • ZERO SERVER EXPOSURE</span>
          </div>
        </div>
      )}

      {result.originalSize > 0 && (
        <div className="inline-flex flex-wrap items-center justify-center gap-3 px-4 py-2.5 rounded-[100px] bg-[#060609]/70 border border-[#f3f2ee]/12 text-xs font-mono-studio">
          <div className="text-[#9395a0]">
            <span>ORIGINAL </span>
            <span className="font-semibold text-[#f3f2ee]">{formatSize(result.originalSize)}</span>
          </div>

          <ArrowRight className="w-3.5 h-3.5 text-[#9395a0]" />

          <div className="text-emerald-300 font-medium">
            <span>OUTPUT </span>
            <span className="font-bold">{formatSize(result.newSize)}</span>
          </div>

          {hasSavings && (
            <span className="px-2.5 py-0.5 rounded-[100px] bg-emerald-400/12 border border-emerald-400/25 text-emerald-300 font-semibold text-[11px]">
              -{savingsPercent}%
            </span>
          )}
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
        {hasMultipleExtracted ? (
          <button
            type="button"
            onClick={handleDownloadAllIndividual}
            className="w-full sm:w-auto px-7 py-3 rounded-[100px] bg-[#f3f2ee] hover:bg-[#6ee7b7] text-[#060609] font-bold text-sm flex items-center justify-center gap-2 transition-colors duration-250 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download All ({result.additionalFiles!.length} Files)</span>
          </button>
        ) : (
          <a
            href={result.downloadUrl}
            download={result.fileName}
            className="w-full sm:w-auto px-7 py-3 rounded-[100px] bg-[#f3f2ee] hover:bg-[#6ee7b7] text-[#060609] font-bold text-sm flex items-center justify-center gap-2 transition-colors duration-250"
          >
            <Download className="w-4 h-4" />
            <span>
              {result.additionalFiles && result.additionalFiles.length > 1
                ? `Download All (${result.fileName.endsWith('.zip') ? 'ZIP' : 'Bundle'})`
                : `Download ${result.fileName}`}
            </span>
          </a>
        )}

        {result.previewUrl && !isEncryptedVault && (
          <a
            href={result.previewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full sm:w-auto px-5 py-3 rounded-[100px] bg-[#f3f2ee]/[0.07] hover:bg-[#f3f2ee] text-[#f3f2ee] hover:text-[#060609] border border-[#f3f2ee]/15 text-sm font-medium flex items-center justify-center gap-2 transition-colors duration-250"
          >
            <Eye className="w-4 h-4" />
            <span>Preview</span>
          </a>
        )}

        <button
          type="button"
          onClick={onReset}
          className="w-full sm:w-auto px-5 py-3 rounded-[100px] bg-[#f3f2ee]/[0.06] hover:bg-[#f3f2ee]/[0.14] text-[#d8d7d0] hover:text-[#f3f2ee] border border-[#f3f2ee]/12 text-sm font-medium flex items-center justify-center gap-2 transition cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Process Another</span>
        </button>
      </div>

      <div className="pt-2 text-center">
        <a
          href={`mailto:ireddyvigneshreddy@gmail.com?subject=${encodeURIComponent(
            `[FileForge Result Feedback] Report on ${result.fileName}`
          )}&body=${encodeURIComponent(
            `Hello Vignesh,\n\nI processed "${result.fileName}" on FileForge Pro.\n- Original Size: ${formatSize(result.originalSize)}\n- Result Size: ${formatSize(result.newSize)}\n\nIssue / Feedback:\n`
          )}`}
          className="inline-flex items-center gap-1.5 text-[11px] text-[#9395a0] hover:text-[#7dd3fc] transition"
        >
          <Mail className="w-3.5 h-3.5 text-[#7dd3fc]" />
          <span>Something off? Report directly to developer (ireddyvigneshreddy@gmail.com)</span>
          <ArrowRight className="w-3 h-3" />
        </a>
      </div>

      {result.additionalFiles && result.additionalFiles.length > 0 && (
        <div className="pt-4 border-t border-[#f3f2ee]/10 text-left space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-[#f3f2ee]">
              Individual Files ({result.additionalFiles.length}):
            </p>
            <span className="text-[11px] text-[#9395a0]">Download individually or use bundle button</span>
          </div>
          <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1" data-lenis-prevent>
            {result.additionalFiles.map((f, i) => (
              <div
                key={i}
                className="flex items-center justify-between p-2.5 rounded-2xl bg-[#060609]/70 border border-[#f3f2ee]/10 hover:border-[#f3f2ee]/22 text-xs text-[#d8d7d0] transition"
              >
                <div className="flex items-center gap-2 truncate max-w-[70%]">
                  <span className="w-5 h-5 rounded-full bg-[#f3f2ee]/10 text-[#7dd3fc] text-[10px] font-mono-studio font-bold flex items-center justify-center shrink-0">
                    {i + 1}
                  </span>
                  <span className="truncate">{f.name}</span>
                  {f.blob && (
                    <span className="font-mono-studio text-[10px] text-[#9395a0] shrink-0">
                      ({formatSize(f.blob.size)})
                    </span>
                  )}
                </div>
                <a
                  href={f.url}
                  download={f.name.split('/').pop() || f.name}
                  className="px-3 py-1 rounded-[100px] bg-[#f3f2ee]/10 hover:bg-[#f3f2ee] text-[#f3f2ee] hover:text-[#060609] text-[11px] font-semibold transition"
                >
                  Download
                </a>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
