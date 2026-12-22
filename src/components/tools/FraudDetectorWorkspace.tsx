'use client';

/* eslint-disable @next/next/no-img-element */
import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  FileSearch,
  Download,
  Copy,
  Check,
  RotateCcw,
  Sliders,
  FileCode,
  Activity,
  History,
  Layers,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Info,
  X,
} from 'lucide-react';
import {
  runForensicScan,
  ForensicAnalysisReport,
  generateForensicReportPdf,
  exportReportAsJSON,
} from '@/lib/fraud-detector-engine';
import { DropZone } from '@/components/common/DropZone';
import { consumePendingFiles } from '@/lib/pending-file-store';
import { emitSpatialActivity } from '@/components/studio/spatial-world-types';

export const FraudDetectorWorkspace: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressMsg, setProgressMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [report, setReport] = useState<ForensicAnalysisReport | null>(null);
  const [copiedHash, setCopiedHash] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  // ELA Controls
  const [viewMode, setViewMode] = useState<'heatmap' | 'original' | 'split'>('heatmap');
  const [elaAmp, setElaAmp] = useState<number>(20);
  const [isRecomputingEla, setIsRecomputingEla] = useState(false);
  const recomputeElaRef = useRef<((amp: number) => Promise<string>) | null>(null);
  const disposeScanRef = useRef<(() => void) | null>(null);
  const elaDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const elaRequestIdRef = useRef<number>(0);
  const scanRequestIdRef = useRef<number>(0);
  const [activeElaUrl, setActiveElaUrl] = useState<string | null>(null);

  useEffect(() => {
    emitSpatialActivity({ processing: isScanning });
    return () => {
      if (isScanning) emitSpatialActivity({ processing: false });
    };
  }, [isScanning]);

  // Findings Filter
  const [selectedSeverity, setSelectedSeverity] = useState<'all' | 'high' | 'medium' | 'low' | 'info'>('all');
  const [showMetadataTable, setShowMetadataTable] = useState(false);

  const disposePreviousScan = useCallback(() => {
    if (elaDebounceRef.current) {
      clearTimeout(elaDebounceRef.current);
      elaDebounceRef.current = null;
    }
    elaRequestIdRef.current++;
    recomputeElaRef.current = null;
    if (disposeScanRef.current) {
      try {
        disposeScanRef.current();
      } catch {
        // ignore
      }
      disposeScanRef.current = null;
    }
  }, []);

  const handleFileChange = useCallback(async (files: File[]) => {
    if (!files || files.length === 0) return;
    const selected = files[0];
    const reqId = ++scanRequestIdRef.current;
    disposePreviousScan();

    setFile(selected);
    setReport(null);
    setErrorMsg(null);
    setActiveElaUrl(null);
    setIsScanning(true);
    setProgress(5);
    setProgressMsg('Initializing forensic scanner...');

    try {
      const { report: scanReport, recomputeEla, dispose } = await runForensicScan(selected, {
        onProgress: (pct, msg) => {
          if (scanRequestIdRef.current !== reqId) return;
          setProgress(pct);
          setProgressMsg(msg);
        },
        elaAmplification: 20,
      });

      if (scanRequestIdRef.current !== reqId) {
        dispose();
        return;
      }
      setReport(scanReport);
      setActiveElaUrl(scanReport.elaHeatmapUrl || null);
      recomputeElaRef.current = recomputeEla;
      disposeScanRef.current = dispose;
    } catch (err: unknown) {
      if (scanRequestIdRef.current !== reqId) return;
      console.error('Forensic scan failed:', err);
      const e = err as Error;
      setErrorMsg(e.message || 'Forensic analysis failed.');
    } finally {
      if (scanRequestIdRef.current === reqId) {
        setIsScanning(false);
      }
    }
  }, [disposePreviousScan]);

  const handleReset = useCallback(() => {
    scanRequestIdRef.current++;
    disposePreviousScan();
    setFile(null);
    setReport(null);
    setErrorMsg(null);
    setActiveElaUrl(null);
    setProgress(0);
    setProgressMsg('');
    setIsScanning(false);
    setIsRecomputingEla(false);
  }, [disposePreviousScan]);

  useEffect(() => {
    const pending = consumePendingFiles(1);
    if (pending.length > 0) {
      void handleFileChange(pending);
    }
    const onWipe = () => handleReset();
    window.addEventListener('fileforge:wipe-memory', onWipe);
    return () => {
      window.removeEventListener('fileforge:wipe-memory', onWipe);
      disposePreviousScan();
    };
  }, [handleFileChange, handleReset, disposePreviousScan]);

  const handleAmpChange = (newAmp: number) => {
    setElaAmp(newAmp);
    if (!recomputeElaRef.current) return;
    if (elaDebounceRef.current) clearTimeout(elaDebounceRef.current);
    const reqId = ++elaRequestIdRef.current;
    setIsRecomputingEla(true);
    elaDebounceRef.current = setTimeout(async () => {
      if (!recomputeElaRef.current || elaRequestIdRef.current !== reqId) return;
      try {
        const newUrl = await recomputeElaRef.current(newAmp);
        if (elaRequestIdRef.current === reqId) {
          setActiveElaUrl(newUrl);
        }
      } catch (err) {
        console.error('Failed to recompute ELA:', err);
      } finally {
        if (elaRequestIdRef.current === reqId) {
          setIsRecomputingEla(false);
        }
      }
    }, 120);
  };

  const copyHashToClipboard = () => {
    if (!report) return;
    navigator.clipboard?.writeText(report.file.sha256).catch(() => {});
    setCopiedHash(true);
    setTimeout(() => setCopiedHash(false), 2000);
  };

  const handleDownloadPdfReport = async () => {
    if (!report) return;
    setIsExportingPdf(true);
    try {
      const blob = await generateForensicReportPdf(report);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Forensic_Report_${report.file.name.replace(/\.[^/.]+$/, '')}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Failed to generate PDF report:', err);
      setErrorMsg('Failed to export forensic report PDF.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportJson = () => {
    if (!report) return;
    const jsonStr = exportReportAsJSON(report);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Forensic_Report_${report.file.name.replace(/\.[^/.]+$/, '')}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 2000);
  };

  // Filtered findings
  const filteredFindings = report
    ? report.findings.filter((f) => {
        if (selectedSeverity === 'all') return true;
        return f.severity === selectedSeverity;
      })
    : [];

  const counts = report
    ? {
        high: report.findings.filter((f) => f.severity === 'high').length,
        medium: report.findings.filter((f) => f.severity === 'medium').length,
        low: report.findings.filter((f) => f.severity === 'low').length,
        info: report.findings.filter((f) => f.severity === 'info').length,
      }
    : { high: 0, medium: 0, low: 0, info: 0 };

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* 1. TOP HEADER & PRIVACY BANNER */}
      <div className="relative overflow-hidden rounded-3xl glass-panel bg-slate-900/80 border border-cyan-500/25 p-6 sm:p-8 shadow-2xl">
        <div className="absolute -top-24 -right-24 w-80 h-80 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-80 h-80 bg-rose-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              <ShieldAlert className="w-3.5 h-3.5 text-cyan-400" />
              <span>100% IN-BROWSER FORENSIC ENGINE</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              Fraud &amp; Tamper Detector
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl leading-relaxed">
              Forensically inspect bank statements, academic marksheets, certificates, invoices, and IDs for silent revisions, Photoshop edits, font mismatches, whiteout overlays, and pixel tampering.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-start md:items-end gap-3 shrink-0">
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-semibold">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>0 KB Uploaded • Zero Server Logs</span>
            </div>
          </div>
        </div>
      </div>

      {/* Inline Error Alert */}
      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-3">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
          <div className="flex-1">
            <div className="font-bold text-rose-200">Forensic Scan Error</div>
            <div className="mt-0.5">{errorMsg}</div>
          </div>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-300 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 2. UPLOAD DROPZONE (When no report yet and not scanning) */}
      {!report && !isScanning && (
        <div className="glass-panel bg-slate-900/60 border border-white/10 rounded-3xl p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-1">
            <h3 className="text-base font-bold text-white">Select Document or Image to Scan</h3>
            <p className="text-xs text-slate-400">
              Supports PDF documents, bank statements, invoices, JPG, PNG, and WebP images.
            </p>
          </div>

          <DropZone
            files={file ? [file] : []}
            onFilesChange={handleFileChange}
            accept={['.pdf', 'application/pdf', 'image/*', '.jpg', '.jpeg', '.png', '.webp']}
            maxFiles={1}
            label="Drop bank statement, certificate, or image here to scan for tampering"
          />

          {/* Forensic checks overview cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-white/5">
            <div className="p-3.5 rounded-2xl bg-slate-950/40 border border-white/5 space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-cyan-400">
                <History className="w-3.5 h-3.5" />
                <span>%%EOF Revision Trail</span>
              </div>
              <p className="text-[11px] text-slate-400">
                Detects multi-save incremental revisions and hidden trailer payloads.
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-950/40 border border-white/5 space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-rose-400">
                <FileCode className="w-3.5 h-3.5" />
                <span>Software Audit</span>
              </div>
              <p className="text-[11px] text-slate-400">
                Flags Photoshop, Canva, Photopea, Sejda, or GIMP fingerprints in metadata.
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-950/40 border border-white/5 space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-400">
                <Layers className="w-3.5 h-3.5" />
                <span>Typography &amp; Whiteouts</span>
              </div>
              <p className="text-[11px] text-slate-400">
                Finds mixed fonts on same lines, size jumps, and white rectangle cover-ups.
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-950/40 border border-white/5 space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-400">
                <Activity className="w-3.5 h-3.5" />
                <span>ELA Pixel Heatmap</span>
              </div>
              <p className="text-[11px] text-slate-400">
                Error Level Analysis visualizes spliced stamps, signatures, and pasted digits.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 3. ACTIVE SCANNING ANIMATION */}
      {isScanning && (
        <div className="glass-panel bg-slate-900/80 border border-cyan-500/30 rounded-3xl p-10 sm:p-14 text-center space-y-6 shadow-2xl">
          <div className="relative w-20 h-20 mx-auto">
            <div className="absolute inset-0 rounded-full border-4 border-cyan-500/20 animate-ping" />
            <div className="absolute inset-0 rounded-full border-4 border-cyan-400 border-t-transparent animate-spin" />
            <div className="w-full h-full rounded-full bg-slate-950/80 flex items-center justify-center text-cyan-400">
              <ShieldAlert className="w-9 h-9 animate-pulse" />
            </div>
          </div>

          <div className="space-y-2 max-w-md mx-auto">
            <h3 className="text-lg font-bold text-white">Performing Forensic Inspection...</h3>
            <p className="text-xs text-cyan-300 font-mono min-h-5">{progressMsg}</p>
          </div>

          {/* Progress Bar */}
          <div className="max-w-md mx-auto space-y-1.5">
            <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden border border-white/10">
              <div
                className="h-full bg-gradient-to-r from-blue-500 via-cyan-400 to-emerald-400 transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] text-slate-400 font-mono">
              <span>Client-side WebWorker</span>
              <span>{progress}%</span>
            </div>
          </div>
        </div>
      )}

      {/* 4. FORENSIC RESULTS DASHBOARD */}
      {report && (
        <div className="space-y-6 animate-in fade-in duration-300">
          {/* A. EXECUTIVE SCORE CARD */}
          <div
            className={`rounded-3xl p-6 sm:p-8 border shadow-2xl relative overflow-hidden transition-all ${
              report.verdict === 'high'
                ? 'bg-rose-950/40 border-rose-500/40 shadow-rose-950/30'
                : report.verdict === 'medium'
                ? 'bg-amber-950/40 border-amber-500/40 shadow-amber-950/30'
                : 'bg-emerald-950/30 border-emerald-500/30 shadow-emerald-950/20'
            }`}
          >
            {/* Ambient verdict background glow */}
            <div
              className={`absolute top-0 right-0 w-96 h-96 rounded-full blur-3xl pointer-events-none ${
                report.verdict === 'high'
                  ? 'bg-rose-600/15'
                  : report.verdict === 'medium'
                  ? 'bg-amber-600/15'
                  : 'bg-emerald-600/15'
              }`}
            />

            <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              {/* Left: Score Gauge & Status */}
              <div className="flex items-center gap-5">
                <div
                  className={`w-24 h-24 sm:w-28 sm:h-28 rounded-2xl flex flex-col items-center justify-center font-black shrink-0 border shadow-inner ${
                    report.verdict === 'high'
                      ? 'bg-rose-500/20 border-rose-500/50 text-rose-400'
                      : report.verdict === 'medium'
                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-400'
                      : 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400'
                  }`}
                >
                  <span className="text-3xl sm:text-4xl">{report.score}</span>
                  <span className="text-[10px] tracking-widest uppercase font-bold text-slate-300">
                    / 100 Risk
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-xs px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider border ${
                        report.verdict === 'high'
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          : report.verdict === 'medium'
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      }`}
                    >
                      {report.verdict === 'high'
                        ? 'High Tamper Risk'
                        : report.verdict === 'medium'
                        ? 'Review Recommended'
                        : 'Low Risk — Authentic'}
                    </span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-black text-white">{report.verdictLabel}</h2>
                  <p className="text-xs sm:text-sm text-slate-300 max-w-xl leading-relaxed">
                    {report.summary}
                  </p>
                </div>
              </div>

              {/* Right: Reset & Export Action Buttons */}
              <div className="flex flex-wrap lg:flex-col items-center lg:items-end gap-2.5 shrink-0 pt-2 lg:pt-0">
                <button
                  type="button"
                  onClick={handleDownloadPdfReport}
                  disabled={isExportingPdf}
                  className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white font-bold text-xs shadow-lg shadow-cyan-500/20 flex items-center gap-2 cursor-pointer transition disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  <span>{isExportingPdf ? 'Generating PDF...' : 'Download Forensic Report (PDF)'}</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="px-3.5 py-2 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-white/15 text-slate-300 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition"
                  >
                    {copiedJson ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedJson ? 'Saved JSON!' : 'Export JSON'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleReset}
                    className="px-3.5 py-2 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-white/15 text-slate-300 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Scan Another</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* B. FILE & METADATA SUMMARY STRIP */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {/* Revision Count */}
            <div className="p-4 rounded-2xl glass-panel bg-slate-900/70 border border-white/10 space-y-1">
              <span className="text-[11px] text-slate-400 flex items-center gap-1.5 font-medium">
                <History className="w-3.5 h-3.5 text-cyan-400" />
                Revision Saves
              </span>
              <div className="text-lg font-bold text-white flex items-center gap-2">
                <span>{report.metadata.revisionCount || 1}</span>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase ${
                    (report.metadata.revisionCount || 1) > 1
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                      : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                  }`}
                >
                  {(report.metadata.revisionCount || 1) > 1 ? 'Multi-Save' : 'Single Save'}
                </span>
              </div>
            </div>

            {/* Software Audit */}
            <div className="p-4 rounded-2xl glass-panel bg-slate-900/70 border border-white/10 space-y-1">
              <span className="text-[11px] text-slate-400 flex items-center gap-1.5 font-medium">
                <FileCode className="w-3.5 h-3.5 text-rose-400" />
                Detected Software
              </span>
              <div className="text-sm font-bold text-white truncate" title={report.metadata.detectedSoftware.join(', ') || 'Clean Enterprise Generator'}>
                {report.metadata.detectedSoftware.length > 0 ? (
                  <span className="text-rose-400">{report.metadata.detectedSoftware.join(', ')}</span>
                ) : (
                  <span className="text-emerald-400">Clean / Automated Engine</span>
                )}
              </div>
            </div>

            {/* Whiteouts & Overlays */}
            <div className="p-4 rounded-2xl glass-panel bg-slate-900/70 border border-white/10 space-y-1">
              <span className="text-[11px] text-slate-400 flex items-center gap-1.5 font-medium">
                <Layers className="w-3.5 h-3.5 text-amber-400" />
                Whiteouts &amp; Forms
              </span>
              <div className="text-sm font-bold text-white">
                {report.metadata.hasWhiteoutOverlays ? (
                  <span className="text-rose-400">Whiteout Detected!</span>
                ) : report.metadata.hasAcroForms ? (
                  <span className="text-amber-400">Interactive AcroForm</span>
                ) : (
                  <span className="text-emerald-400">None (Flattened)</span>
                )}
              </div>
            </div>

            {/* SHA-256 Fingerprint */}
            <div className="p-4 rounded-2xl glass-panel bg-slate-900/70 border border-white/10 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="flex items-center gap-1.5 font-medium">
                  <FileSearch className="w-3.5 h-3.5 text-blue-400" />
                  SHA-256 Fingerprint
                </span>
                <button
                  type="button"
                  onClick={copyHashToClipboard}
                  className="hover:text-cyan-400 transition cursor-pointer"
                  title="Copy SHA-256"
                >
                  {copiedHash ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                </button>
              </div>
              <div className="text-xs font-mono text-slate-300 truncate" title={report.file.sha256}>
                {report.file.sha256.substring(0, 16)}...
              </div>
            </div>
          </div>

          {/* C. INTERACTIVE VISUAL ERROR LEVEL ANALYSIS (ELA) HEATMAP */}
          {report.elaHeatmapUrl && (
            <div className="glass-panel bg-slate-900/70 border border-white/10 rounded-3xl p-6 sm:p-8 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Activity className="w-5 h-5 text-cyan-400" />
                    <h3 className="text-base sm:text-lg font-bold text-white">
                      Visual Error Level Analysis (ELA) Heatmap
                    </h3>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Detects visual splicing, pasted figures, stamps, and altered text blocks by amplifying pixel re-compression divergence.
                  </p>
                </div>

                {/* View Mode Toggle */}
                <div className="flex items-center gap-1 p-1 bg-slate-950 rounded-xl border border-white/10 text-xs">
                  <button
                    type="button"
                    onClick={() => setViewMode('heatmap')}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                      viewMode === 'heatmap'
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Forensic Heatmap
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('split')}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                      viewMode === 'split'
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Side-by-Side
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('original')}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                      viewMode === 'original'
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Original
                  </button>
                </div>
              </div>

              {/* Amplification Slider & Heatmap Legend */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-950/60 p-4 rounded-2xl border border-white/5">
                <div className="flex items-center gap-3">
                  <Sliders className="w-4 h-4 text-cyan-400 shrink-0" />
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-white">Error Amplification:</span>
                      <span className="text-xs font-mono text-cyan-300 font-bold">{elaAmp}x</span>
                      {isRecomputingEla && (
                        <span className="text-[10px] text-cyan-400 animate-pulse">Recomputing...</span>
                      )}
                    </div>
                    <input
                      type="range"
                      min="10"
                      max="40"
                      step="2"
                      value={elaAmp}
                      onChange={(e) => handleAmpChange(parseInt(e.target.value, 10))}
                      className="w-48 sm:w-64 accent-cyan-400 cursor-pointer"
                    />
                  </div>
                </div>

                {/* Color Legend */}
                <div className="flex items-center gap-3 text-[11px] font-medium text-slate-400 flex-wrap">
                  <span className="text-slate-500">Legend:</span>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-blue-900 border border-blue-600" />
                    <span>Uniform (Original)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-cyan-400" />
                    <span>Natural Contours</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                    <span>Variance</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                    <span className="text-rose-300 font-bold">Tamper / Splice Spike</span>
                  </div>
                </div>
              </div>

              {/* Canvas Display View */}
              <div className="relative rounded-2xl overflow-hidden border border-white/10 bg-slate-950 p-2 flex items-center justify-center min-h-[380px]">
                {viewMode === 'heatmap' && activeElaUrl && (
                  <div className="relative max-h-[600px] overflow-auto flex items-center justify-center w-full">
                    <img
                      src={activeElaUrl}
                      alt="Error Level Analysis Heatmap"
                      className="max-h-[580px] w-auto object-contain rounded-lg shadow-2xl"
                    />
                  </div>
                )}

                {viewMode === 'original' && report.originalPreviewUrl && (
                  <div className="relative max-h-[600px] overflow-auto flex items-center justify-center w-full">
                    <img
                      src={report.originalPreviewUrl}
                      alt="Original Document Page"
                      className="max-h-[580px] w-auto object-contain rounded-lg shadow-2xl"
                    />
                  </div>
                )}

                {viewMode === 'split' && activeElaUrl && report.originalPreviewUrl && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full p-2">
                    <div className="space-y-1.5 text-center">
                      <span className="text-xs font-semibold text-slate-400">Original Document Preview</span>
                      <div className="border border-white/10 rounded-xl overflow-hidden bg-slate-900 flex items-center justify-center p-1">
                        <img
                          src={report.originalPreviewUrl}
                          alt="Original View"
                          className="max-h-[480px] w-auto object-contain"
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5 text-center">
                      <span className="text-xs font-semibold text-cyan-400">Forensic ELA Compression Heatmap</span>
                      <div className="border border-cyan-500/20 rounded-xl overflow-hidden bg-slate-900 flex items-center justify-center p-1">
                        <img
                          src={activeElaUrl}
                          alt="ELA Heatmap"
                          className="max-h-[480px] w-auto object-contain"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* D. ITEMIZED FINDINGS LIST */}
          <div className="glass-panel bg-slate-900/70 border border-white/10 rounded-3xl p-6 sm:p-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <span>Itemized Forensic Findings</span>
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-white/10 text-slate-300 font-bold">
                    {report.findings.length}
                  </span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Detailed inspection report of metadata, incremental saves, typography anomalies, and structure.
                </p>
              </div>

              {/* Severity Filter Tabs */}
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setSelectedSeverity('all')}
                  className={`px-3 py-1.5 rounded-xl font-semibold transition cursor-pointer ${
                    selectedSeverity === 'all'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-950 text-slate-400 hover:text-white border border-white/5'
                  }`}
                >
                  All ({report.findings.length})
                </button>
                {counts.high > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedSeverity('high')}
                    className={`px-3 py-1.5 rounded-xl font-semibold transition cursor-pointer ${
                      selectedSeverity === 'high'
                        ? 'bg-rose-500 text-white'
                        : 'bg-rose-950/40 text-rose-300 hover:text-white border border-rose-500/30'
                    }`}
                  >
                    High ({counts.high})
                  </button>
                )}
                {counts.medium > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedSeverity('medium')}
                    className={`px-3 py-1.5 rounded-xl font-semibold transition cursor-pointer ${
                      selectedSeverity === 'medium'
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-amber-950/40 text-amber-300 hover:text-white border border-amber-500/30'
                    }`}
                  >
                    Medium ({counts.medium})
                  </button>
                )}
                {counts.low > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedSeverity('low')}
                    className={`px-3 py-1.5 rounded-xl font-semibold transition cursor-pointer ${
                      selectedSeverity === 'low'
                        ? 'bg-blue-500 text-white'
                        : 'bg-blue-950/40 text-blue-300 hover:text-white border border-blue-500/30'
                    }`}
                  >
                    Low ({counts.low})
                  </button>
                )}
                {counts.info > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedSeverity('info')}
                    className={`px-3 py-1.5 rounded-xl font-semibold transition cursor-pointer ${
                      selectedSeverity === 'info'
                        ? 'bg-slate-700 text-white'
                        : 'bg-slate-950 text-slate-400 hover:text-white border border-white/5'
                    }`}
                  >
                    Info ({counts.info})
                  </button>
                )}
              </div>
            </div>

            {/* Findings Cards */}
            <div className="space-y-3">
              {filteredFindings.map((finding) => (
                <div
                  key={finding.id}
                  className={`p-4 sm:p-5 rounded-2xl border transition-all ${
                    finding.severity === 'high'
                      ? 'bg-rose-950/20 border-rose-500/30 hover:border-rose-500/50'
                      : finding.severity === 'medium'
                      ? 'bg-amber-950/20 border-amber-500/30 hover:border-amber-500/50'
                      : finding.severity === 'low'
                      ? 'bg-blue-950/20 border-blue-500/30 hover:border-blue-500/50'
                      : 'bg-slate-950/40 border-white/10 hover:border-white/20'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                    <div className="space-y-1.5 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                            finding.severity === 'high'
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                              : finding.severity === 'medium'
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                              : finding.severity === 'low'
                              ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                              : 'bg-slate-800 text-slate-300 border border-white/10'
                          }`}
                        >
                          {finding.severity}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/5 text-slate-400 uppercase font-mono">
                          {finding.category}
                        </span>
                        <h4 className="text-sm font-bold text-white">{finding.title}</h4>
                      </div>

                      {/* Evidence Monospace Box */}
                      <div className="text-xs font-mono bg-slate-950/80 p-2.5 rounded-xl border border-white/5 text-slate-300 break-all">
                        <span className="text-slate-500 select-none">$ </span>
                        {finding.evidence}
                      </div>

                      {/* Plain-English Explanation */}
                      <p className="text-xs text-slate-300 leading-relaxed pt-0.5">
                        {finding.explanation}
                      </p>
                    </div>
                  </div>
                </div>
              ))}

              {filteredFindings.length === 0 && (
                <div className="p-8 text-center rounded-2xl bg-slate-950/40 border border-white/5 text-slate-400 text-xs">
                  No findings in this severity tier.
                </div>
              )}
            </div>
          </div>

          {/* E. EXPANDABLE RAW METADATA ACCORDION */}
          <div className="glass-panel bg-slate-900/60 border border-white/10 rounded-3xl p-5 space-y-3">
            <button
              type="button"
              onClick={() => setShowMetadataTable((prev) => !prev)}
              className="w-full flex items-center justify-between text-xs font-semibold text-slate-300 hover:text-white transition cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <FileSearch className="w-4 h-4 text-cyan-400" />
                <span>Raw Document Metadata &amp; Headers</span>
              </div>
              <div className="flex items-center gap-1.5 text-slate-400">
                <span>{showMetadataTable ? 'Hide Details' : 'View Full Details'}</span>
                {showMetadataTable ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </div>
            </button>

            {showMetadataTable && (
              <div className="pt-3 border-t border-white/5 animate-in fade-in duration-200">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono">
                    <tbody className="divide-y divide-white/5">
                      <tr className="hover:bg-white/5">
                        <td className="py-2 px-3 text-slate-400 font-sans w-1/3">File Name</td>
                        <td className="py-2 px-3 text-white break-all">{report.file.name}</td>
                      </tr>
                      <tr className="hover:bg-white/5">
                        <td className="py-2 px-3 text-slate-400 font-sans">File Size</td>
                        <td className="py-2 px-3 text-white">
                          {(report.file.size / 1024).toFixed(1)} KB ({report.file.size.toLocaleString()} bytes)
                        </td>
                      </tr>
                      <tr className="hover:bg-white/5">
                        <td className="py-2 px-3 text-slate-400 font-sans">MIME / Binary Magic</td>
                        <td className="py-2 px-3 text-white">
                          {report.file.detectedType} (Header verified:{' '}
                          {report.file.magicBytesVerified ? 'YES' : 'NO'})
                        </td>
                      </tr>
                      <tr className="hover:bg-white/5">
                        <td className="py-2 px-3 text-slate-400 font-sans">SHA-256 Hash</td>
                        <td className="py-2 px-3 text-cyan-300 break-all">{report.file.sha256}</td>
                      </tr>
                      {report.metadata.creator && (
                        <tr className="hover:bg-white/5">
                          <td className="py-2 px-3 text-slate-400 font-sans">Creator Tool</td>
                          <td className="py-2 px-3 text-white">{report.metadata.creator}</td>
                        </tr>
                      )}
                      {report.metadata.producer && (
                        <tr className="hover:bg-white/5">
                          <td className="py-2 px-3 text-slate-400 font-sans">Producer Engine</td>
                          <td className="py-2 px-3 text-white">{report.metadata.producer}</td>
                        </tr>
                      )}
                      {report.metadata.creationDate && (
                        <tr className="hover:bg-white/5">
                          <td className="py-2 px-3 text-slate-400 font-sans">Creation Date</td>
                          <td className="py-2 px-3 text-white">{report.metadata.creationDate}</td>
                        </tr>
                      )}
                      {report.metadata.modificationDate && (
                        <tr className="hover:bg-white/5">
                          <td className="py-2 px-3 text-slate-400 font-sans">Modification Date</td>
                          <td className="py-2 px-3 text-white">{report.metadata.modificationDate}</td>
                        </tr>
                      )}
                      {report.metadata.signatureStatus && (
                        <tr className="hover:bg-white/5">
                          <td className="py-2 px-3 text-slate-400 font-sans">Digital Signature</td>
                          <td className="py-2 px-3 text-white">{report.metadata.signatureStatus}</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* F. FORENSIC LEGAL DISCLAIMER */}
          <div className="p-4 rounded-2xl bg-slate-950/60 border border-white/5 text-[11px] text-slate-400 flex items-start gap-3">
            <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <span className="font-semibold text-slate-300">Technical Forensic Disclaimer:</span>
              <p>
                FileForge&apos;s Forensic &amp; Tamper Detector analyzes digital file anomalies, metadata revisions, incremental saves, whiteout overlays, typography shifts, and compression error levels 100% in your local browser without network transmission. These heuristics identify strong technical indicators of tampering, but do not replace official issuer database verification or cryptographic authority validation.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
