'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  Scan,
  Copy,
  Check,
  Download,
  ShieldCheck,
  RotateCcw,
  Search,
  AlertCircle,
  X,
} from 'lucide-react';
import { runClientSideOCR, OCRResult } from '@/lib/ocr-engine';
import { consumePendingFiles } from '@/lib/pending-file-store';
import { emitSpatialActivity } from '@/components/studio/spatial-world-types';

const OCR_LANGUAGES = [
  { code: 'eng', label: 'English (eng)' },
  { code: 'spa', label: 'Spanish (spa)' },
  { code: 'fra', label: 'French (fra)' },
  { code: 'deu', label: 'German (deu)' },
  { code: 'ita', label: 'Italian (ita)' },
  { code: 'por', label: 'Portuguese (por)' },
  { code: 'hin', label: 'Hindi (hin)' },
];

export const ClientSideOCRScanner: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [language, setLanguage] = useState<string>('eng');
  const [preferEmbedded, setPreferEmbedded] = useState<boolean>(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<OCRResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [searchFilter, setSearchFilter] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    emitSpatialActivity({ processing: isProcessing });
    return () => {
      if (isProcessing) emitSpatialActivity({ processing: false });
    };
  }, [isProcessing]);

  const handleFilesSelect = React.useCallback(async (selectedFiles: File[], langOverride?: string, embeddedOverride?: boolean) => {
    if (!selectedFiles || selectedFiles.length === 0) return;
    const batch = selectedFiles.slice(0, 10);
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setFile(batch[0]);
    setResult(null);
    setErrorMsg(null);
    setIsProcessing(true);
    setProgress(8);
    setStatusMsg('Initializing Tesseract OCR Neural Worker...');

    try {
      if (batch.length === 1) {
        const ocrRes = await runClientSideOCR(batch[0], {
          language: langOverride ?? language,
          preferEmbeddedPdfText: embeddedOverride ?? preferEmbedded,
          signal: controller.signal,
          onProgress: (pct, msg) => {
            setProgress(pct);
            setStatusMsg(msg);
          },
        });
        setResult(ocrRes);
      } else {
        const texts: string[] = [];
        let totalWords = 0;
        let totalLines = 0;
        let totalPages = 0;
        let confSum = 0;

        for (let i = 0; i < batch.length; i++) {
          controller.signal.throwIfAborted();
          const f = batch[i];
          const res = await runClientSideOCR(f, {
            language: langOverride ?? language,
            preferEmbeddedPdfText: embeddedOverride ?? preferEmbedded,
            signal: controller.signal,
            onProgress: (pct, msg) => {
              const overall = Math.round(((i + pct / 100) / batch.length) * 100);
              setProgress(overall);
              setStatusMsg(`[${i + 1}/${batch.length} ${f.name}] ${msg}`);
            },
          });
          texts.push(`=== ${f.name} ===\n${res.text}`);
          totalWords += res.wordCount;
          totalLines += res.lineCount;
          totalPages += res.pageCount;
          confSum += res.confidence;
        }

        setResult({
          text: texts.join('\n\n'),
          confidence: Math.round(confSum / batch.length),
          wordCount: totalWords,
          lineCount: totalLines,
          pageCount: totalPages,
          fileName: `${batch.length}-files-ocr-batch`,
        });
      }
    } catch (err: unknown) {
      if ((err instanceof DOMException && err.name === 'AbortError') || controller.signal.aborted) {
        return;
      }
      const e = err as Error;
      setErrorMsg(e.message || 'OCR extraction failed. Ensure the file is a valid image or PDF.');
    } finally {
      setIsProcessing(false);
      abortRef.current = null;
    }
  }, [language, preferEmbedded]);

  const handleFilesSelectRef = useRef(handleFilesSelect);
  useEffect(() => {
    handleFilesSelectRef.current = handleFilesSelect;
  }, [handleFilesSelect]);

  useEffect(() => {
    const pending = consumePendingFiles(10);
    if (pending.length > 0) {
      void handleFilesSelectRef.current(pending);
    }
    const onWipe = () => {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      setFile(null);
      setResult(null);
      setErrorMsg(null);
      setIsProcessing(false);
      setProgress(0);
      setStatusMsg('');
    };
    window.addEventListener('fileforge:wipe-memory', onWipe);
    return () => {
      window.removeEventListener('fileforge:wipe-memory', onWipe);
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  const handleCancel = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsProcessing(false);
    setProgress(0);
    setStatusMsg('');
  };

  const copyText = () => {
    if (!result) return;
    navigator.clipboard?.writeText(result.text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const downloadTxt = () => {
    if (!result) return;
    const blob = new Blob([result.text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ocr-extracted-${result.fileName.replace(/\.[^/.]+$/, '')}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="text-center space-y-2">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 text-xs font-semibold">
          <Scan className="w-3.5 h-3.5" />
          <span>WASM Neural OCR • Multi-Page PDFs &amp; Images</span>
        </div>
        <h2 className="text-2xl sm:text-3xl font-black text-white">Client-Side Optical Character Recognition</h2>
        <p className="text-xs sm:text-sm text-slate-400 max-w-lg mx-auto">
          Extract selectable text from multi-page scanned PDFs, receipts, and photos directly in your browser.
        </p>
      </div>

      {/* Inline Error Banner */}
      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-3">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
          <div className="flex-1">
            <div className="font-bold text-rose-200">OCR Extraction Error</div>
            <div className="mt-0.5">{errorMsg}</div>
          </div>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-300 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* OCR Options Bar */}
      {!isProcessing && !result && (
        <div className="p-4 rounded-2xl bg-slate-900/70 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <label className="text-slate-300 font-semibold">OCR Language:</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="bg-slate-950 px-3 py-1.5 rounded-xl border border-white/15 text-xs text-white"
            >
              {OCR_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={preferEmbedded}
              onChange={(e) => setPreferEmbedded(e.target.checked)}
              className="rounded text-cyan-500"
            />
            <span>Fast-extract embedded PDF text when available</span>
          </label>
        </div>
      )}

      {/* Upload Dropzone */}
      {!result && !isProcessing && (
        <div
          onClick={() => fileInputRef.current?.click()}
          className="border-2 border-dashed border-white/15 hover:border-cyan-500/50 rounded-3xl p-8 sm:p-12 text-center bg-slate-900/60 hover:bg-slate-900/80 transition cursor-pointer space-y-4 shadow-xl"
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,.pdf,application/pdf"
            onChange={(e) => {
              const selected = Array.from(e.target.files || []);
              if (selected.length > 0) void handleFilesSelect(selected);
              e.target.value = '';
            }}
            className="hidden"
          />

          <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-cyan-500 to-blue-600 text-white flex items-center justify-center mx-auto shadow-lg shadow-cyan-500/20">
            <Scan className="w-8 h-8" />
          </div>

          <div>
            <h3 className="text-base font-bold text-white">Drop scanned PDF, receipt, or photo here</h3>
            <p className="text-xs text-slate-400 mt-1">Supports Multi-Page PDFs, PNG, JPG, WebP, and Camera Photos</p>
          </div>

          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[11px] font-medium">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Tesseract WebAssembly Engine • 100% In-Browser Privacy</span>
          </div>
        </div>
      )}

      {/* Processing State */}
      {isProcessing && (
        <div className="p-8 sm:p-12 rounded-3xl bg-slate-900/80 border border-white/10 text-center space-y-4 shadow-xl">
          <div className="w-14 h-14 rounded-2xl bg-cyan-500/20 text-cyan-400 flex items-center justify-center mx-auto animate-pulse border border-cyan-500/30">
            <Scan className="w-7 h-7 animate-spin" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white">{statusMsg}</h3>
            <p className="text-xs text-slate-400 mt-1">
              {file?.name} • Processing entirely in your browser RAM...
            </p>
          </div>

          <div className="max-w-md mx-auto space-y-2 pt-2">
            <div className="flex justify-between text-xs text-slate-400 font-medium">
              <span>OCR Progress</span>
              <span>{progress}%</span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-blue-500 transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={handleCancel}
            className="px-4 py-1.5 rounded-xl bg-white/5 hover:bg-rose-500/15 border border-white/10 text-xs text-slate-300 hover:text-rose-300 transition cursor-pointer"
          >
            Cancel Scan
          </button>
        </div>
      )}

      {/* OCR Result View */}
      {result && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-slate-900/80 border border-white/10 flex flex-wrap items-center justify-between gap-3 shadow-lg">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-xs border border-emerald-500/30">
                <Check className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white truncate max-w-xs sm:max-w-md">{result.fileName}</h3>
                <div className="flex items-center gap-3 text-[11px] text-slate-400 mt-0.5">
                  <span className="text-emerald-400 font-semibold">{result.confidence}% Confidence</span>
                  <span>• {result.pageCount} page{result.pageCount === 1 ? '' : 's'}</span>
                  <span>• {result.wordCount.toLocaleString()} words</span>
                  <span>• {result.lineCount} lines</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={copyText}
                className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied!' : 'Copy Text'}</span>
              </button>

              <button
                type="button"
                onClick={downloadTxt}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-xs font-bold flex items-center gap-1.5 transition shadow-lg shadow-cyan-500/20 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export .TXT</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setFile(null);
                  setErrorMsg(null);
                }}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white transition cursor-pointer"
                title="Scan another document"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="rounded-3xl bg-slate-900/90 border border-white/10 p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-semibold text-white">Extracted Plain Text:</span>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  placeholder="Filter text..."
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  className="bg-slate-950 pl-8 pr-3 py-1 rounded-lg border border-white/10 text-[11px] text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>

            <textarea
              readOnly
              value={
                searchFilter
                  ? result.text
                      .split('\n')
                      .filter((l) => l.toLowerCase().includes(searchFilter.toLowerCase()))
                      .join('\n')
                  : result.text || '(No readable text detected on this page/image)'
              }
              rows={14}
              className="w-full bg-slate-950 p-4 rounded-2xl border border-white/10 font-mono text-xs text-slate-200 leading-relaxed focus:outline-none scrollbar-thin select-all"
            />
          </div>
        </div>
      )}
    </div>
  );
};
