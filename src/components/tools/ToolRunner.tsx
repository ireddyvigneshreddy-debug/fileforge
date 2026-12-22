'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ToolDefinition, ProcessedResult } from '@/types/tools';
import { DropZone } from '@/components/common/DropZone';
import { ProcessingState } from '@/components/common/ProcessingState';
import { ResultDownload } from '@/components/common/ResultDownload';

// Engines
import * as PDFEngine from '@/lib/pdf-engine';
import * as ImageEngine from '@/lib/image-engine';
import * as DocEngine from '@/lib/document-engine';
import * as ArchiveEngine from '@/lib/archive-engine';
import * as CryptoEngine from '@/lib/crypto-engine';
import { consumePendingFiles } from '@/lib/pending-file-store';
import { ClientSideOCRScanner } from '@/components/ocr/ClientSideOCRScanner';
import { BatchPipelineStudio } from '@/components/pipeline/BatchPipelineStudio';
import { FraudDetectorWorkspace } from '@/components/tools/FraudDetectorWorkspace';
import { FeedbackReportBlock } from '@/components/common/FeedbackReportBlock';
import { PDFPageReorderGrid } from '@/components/tools/PDFPageReorderGrid';
import { CrosshairCorners } from '@/components/studio/EditorialPrimitives';

import {
  Sparkles,
  AlertCircle,
  Copy,
  Check,
  Zap,
  Sliders,
  Info,
} from 'lucide-react';

interface ToolRunnerProps {
  tool: ToolDefinition;
}

interface DiffLine {
  type: 'same' | 'add' | 'del';
  text: string;
}

function computeLineDiff(textA: string, textB: string): DiffLine[] {
  const a = textA.split(/\r?\n/);
  const b = textB.split(/\r?\n/);
  const n = a.length;
  const m = b.length;

  // Guard huge inputs against O(N*M) memory blowup
  if (n * m > 250000) {
    const out: DiffLine[] = [];
    const maxLen = Math.max(n, m);
    for (let i = 0; i < maxLen; i++) {
      if (i < n && i < m && a[i] === b[i]) out.push({ type: 'same', text: a[i] });
      else {
        if (i < n) out.push({ type: 'del', text: a[i] });
        if (i < m) out.push({ type: 'add', text: b[i] });
      }
    }
    return out;
  }

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const res: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      res.push({ type: 'same', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      res.push({ type: 'del', text: a[i] });
      i++;
    } else {
      res.push({ type: 'add', text: b[j] });
      j++;
    }
  }
  while (i < n) res.push({ type: 'del', text: a[i++] });
  while (j < m) res.push({ type: 'add', text: b[j++] });
  return res;
}

const StandardToolRunner: React.FC<ToolRunnerProps> = ({ tool }) => {
  const [files, setFiles] = useState<File[]>([]);
  const [status, setStatus] = useState<'idle' | 'processing' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessedResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [paletteColors, setPaletteColors] = useState<ImageEngine.PaletteColor[]>([]);
  const [hashes, setHashes] = useState<{ sha256: string; sha512: string; sha1: string; size: number } | null>(null);
  const [inspection, setInspection] = useState<CryptoEngine.FileInspectionResult | null>(null);
  const [diffResult, setDiffResult] = useState<DiffLine[] | null>(null);
  const [convertedDataOutput, setConvertedDataOutput] = useState<string>('');

  // PDF/Image/Sheet Live Info
  const [pdfPageCount, setPdfPageCount] = useState<number | null>(null);
  const [excelSheets, setExcelSheets] = useState<string[]>([]);
  const [excelSheetChoice, setExcelSheetChoice] = useState<number | 'all'>(0);
  const [imageOrigDims, setImageOrigDims] = useState<{ width: number; height: number } | null>(null);

  const activeObjectUrlsRef = useRef<Set<string>>(new Set());
  const abortControllerRef = useRef<AbortController | null>(null);

  const registerObjectUrl = useCallback((url: string) => {
    activeObjectUrlsRef.current.add(url);
    return url;
  }, []);

  const revokeAllObjectUrls = useCallback(() => {
    for (const url of activeObjectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    activeObjectUrlsRef.current.clear();
  }, []);

  // Tool Specific States
  const [splitMode, setSplitMode] = useState<'range' | 'each_page'>('range');
  const [splitRange, setSplitRange] = useState('1-3');
  const [rotateDeg, setRotateDeg] = useState(90);
  const [rotatePageSel, setRotatePageSel] = useState<'all' | 'odd' | 'even'>('all');
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL');
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.25);
  const [watermarkColor, setWatermarkColor] = useState('#888888');
  const [watermarkRotation, setWatermarkRotation] = useState(45);
  const [watermarkFontSize, setWatermarkFontSize] = useState(48);
  const [watermarkTiled, setWatermarkTiled] = useState(false);

  const [pageNumberPos, setPageNumberPos] = useState<
    'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-right' | 'top-center' | 'top-left'
  >('bottom-center');
  const [pageNumberFormat, setPageNumberFormat] = useState<'Page X of Y' | 'X / Y' | 'X'>('Page X of Y');
  const [pageNumberStart, setPageNumberStart] = useState<number>(1);
  const [pageNumberSize, setPageNumberSize] = useState<number>(10);

  const [pagesToRemoveStr, setPagesToRemoveStr] = useState('2, 4');
  const [metaTitle, setMetaTitle] = useState('');
  const [metaAuthor, setMetaAuthor] = useState('');
  const [metaSubject, setMetaSubject] = useState('');
  const [metaKeywords, setMetaKeywords] = useState('');
  const [metaWipeAll, setMetaWipeAll] = useState(false);

  const [imgPdfSize, setImgPdfSize] = useState<'fit' | 'a4' | 'letter'>('fit');
  const [imgPdfMargin, setImgPdfMargin] = useState<number>(0);
  const [imgPdfOrientation, setImgPdfOrientation] = useState<'portrait' | 'landscape' | 'auto'>('auto');
  const [scanEnhance, setScanEnhance] = useState<boolean>(false);

  const [pdfPassword, setPdfPassword] = useState('');
  const [pdfPasswordConfirm, setPdfPasswordConfirm] = useState('');
  const [lockMode, setLockMode] = useState<'standard-pdf' | 'vault'>('standard-pdf');
  const [reorderOrderStr, setReorderOrderStr] = useState('1, 2, 3');
  const [reorderRotations, setReorderRotations] = useState<number[]>([]);
  const [reorderPagePlans, setReorderPagePlans] = useState<PDFEngine.ReorderPagePlanItem[]>([]);

  const handleReorderChange = useCallback(
    (evt: { orderString: string; rotations: number[]; pagePlans?: PDFEngine.ReorderPagePlanItem[] }) => {
      setReorderOrderStr(evt.orderString);
      setReorderRotations(evt.rotations);
      if (evt.pagePlans) {
        setReorderPagePlans(evt.pagePlans);
      }
    },
    []
  );

  const [pdfToImgFormat, setPdfToImgFormat] = useState<'image/png' | 'image/jpeg'>('image/png');
  const [pdfToImgDpi, setPdfToImgDpi] = useState<number>(2);
  const [pdfToImgTransparent, setPdfToImgTransparent] = useState<boolean>(false);

  const [cropAspect, setCropAspect] = useState<'free' | '1:1' | '16:9' | '4:3' | '9:16'>('1:1');
  const [fileCompressionFormat, setFileCompressionFormat] = useState<'zip' | 'gzip' | 'smart'>('zip');
  const [fileCompressionLevel, setFileCompressionLevel] = useState<number>(9);

  // Target Compression Controls
  const [compressMode, setCompressMode] = useState<'target' | 'quality'>('target');
  const [targetKb, setTargetKb] = useState<number>(900);
  const [targetKbInput, setTargetKbInput] = useState<string>('900');
  type TargetPreset = '950kb' | '900kb' | '800kb' | '600kb' | '500kb' | '300kb' | '150kb' | 'custom';
  const [targetPreset, setTargetPreset] = useState<TargetPreset>('900kb');
  const [compressImgFormat, setCompressImgFormat] = useState<'auto' | 'image/webp' | 'image/jpeg' | 'image/png'>('auto');

  const applyTargetKb = (kb: number, preset: TargetPreset = 'custom') => {
    const clamped = Math.max(30, Math.min(50000, Math.round(kb || 30)));
    setTargetKb(clamped);
    setTargetKbInput(String(clamped));
    setTargetPreset(preset);
  };

  const getTargetSizeBytes = (): number | undefined => {
    if (compressMode === 'quality') return undefined;
    const parsed = parseInt(targetKbInput, 10);
    const effective = Number.isFinite(parsed) && parsed > 0 ? Math.max(30, parsed) : targetKb;
    return Math.max(30, effective) * 1024;
  };

  // Image
  const [imgQuality, setImgQuality] = useState(80);
  const [targetFormat, setTargetFormat] = useState<'image/jpeg' | 'image/png' | 'image/webp'>('image/webp');
  const [resizeMode, setResizeMode] = useState<'percent' | 'exact'>('percent');
  const [scalePercent, setScalePercent] = useState(50);
  const [resizeWidth, setResizeWidth] = useState(1200);
  const [resizeHeight, setResizeHeight] = useState(800);
  const [maintainAspect, setMaintainAspect] = useState(true);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [filterType, setFilterType] = useState<'grayscale' | 'sepia' | 'invert' | 'noir'>('grayscale');
  const [blurMode, setBlurMode] = useState<'blur' | 'pixelate'>('blur');
  const [blurIntensity, setBlurIntensity] = useState(12);
  const [svgScale, setSvgScale] = useState<number>(2);
  const [base64Output, setBase64Output] = useState('');

  // Documents
  const [textFontFamily, setTextFontFamily] = useState<'Helvetica' | 'Courier' | 'TimesRoman'>('Helvetica');
  const [textFontSize, setTextFontSize] = useState<number>(10);
  const [textLineNumbers, setTextLineNumbers] = useState<boolean>(false);
  const [plainTextInput, setPlainTextInput] = useState('Type or paste text here...');
  const [markdownInput, setMarkdownInput] = useState(
    '# Project Notes\n\nThis is a **clean** markdown document generated with FileForge.\n\n- Zero uploads\n- 100% private\n- Export to PDF\n\n```ts\nconst privacy = "100% local";\n```'
  );
  const [jsonCsvDirection, setJsonCsvDirection] = useState<'json-to-csv' | 'csv-to-json'>('json-to-csv');
  const [jsonInput, setJsonInput] = useState(
    JSON.stringify(
      [
        { id: 1, name: 'Alice Smith', role: 'Engineer', department: 'R&D' },
        { id: 2, name: 'Bob Jones', role: 'Designer', department: 'Product' },
        { id: 3, name: 'Charlie Kim', role: 'Lead Architect', department: 'Cloud' },
      ],
      null,
      2
    )
  );

  // Security / Utilities
  const [qrText, setQrText] = useState('https://fileforge.pro');
  const [qrDark, setQrDark] = useState('#000000');
  const [qrLight, setQrLight] = useState('#ffffff');
  const [qrPreview, setQrPreview] = useState<{ png: string; svg: string } | null>(null);
  const [passLength, setPassLength] = useState(20);
  const [passUpper, setPassUpper] = useState(true);
  const [passLower, setPassLower] = useState(true);
  const [passNumbers, setPassNumbers] = useState(true);
  const [passSymbols, setPassSymbols] = useState(true);
  const [generatedPass, setGeneratedPass] = useState('');
  const [diffTextA, setDiffTextA] = useState('Hello world\nThis is version 1\nFileForge is fast.');
  const [diffTextB, setDiffTextB] = useState('Hello world!\nThis is version 2 with enhancements\nFileForge is fast and local.');

  const handleReset = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    revokeAllObjectUrls();
    setStatus('idle');
    setResult(null);
    setError(null);
    setProgress(0);
    setFiles([]);
    setPaletteColors([]);
    setHashes(null);
    setInspection(null);
    setDiffResult(null);
    setConvertedDataOutput('');
    setBase64Output('');
    setPdfPageCount(null);
    setExcelSheets([]);
    setImageOrigDims(null);
    setReorderPagePlans([]);
    setReorderRotations([]);
  }, [revokeAllObjectUrls]);

  const handleCancel = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setStatus('idle');
    setProgress(0);
    setMessage('');
  }, []);

  // Auto-inspect newly loaded files to populate metadata, page counts, text inputs, sheets, and dimensions
  const inspectSelectedFiles = useCallback(
    async (selected: File[]) => {
      if (selected.length === 0) {
        setPdfPageCount(null);
        setExcelSheets([]);
        setImageOrigDims(null);
        return;
      }

      const first = selected[0];
      if (tool.id === 'pdf-metadata' || tool.id === 'split-pdf' || tool.id === 'remove-pages-pdf') {
        try {
          const info = await PDFEngine.getPDFInfo(first);
          setPdfPageCount(info.pageCount || null);
          if (tool.id === 'pdf-metadata') {
            setMetaTitle(info.title);
            setMetaAuthor(info.author);
            setMetaSubject(info.subject);
            setMetaKeywords(info.keywords);
          } else if (tool.id === 'split-pdf' && info.pageCount > 0) {
            setSplitRange(info.pageCount >= 3 ? '1-3' : `1-${info.pageCount}`);
          }
        } catch {
          setPdfPageCount(null);
        }
      } else if (tool.id === 'text-to-pdf') {
        try {
          const text = await first.text();
          setPlainTextInput(text);
        } catch {
          // ignore unreadable binary
        }
      } else if (tool.id === 'markdown-to-pdf') {
        try {
          const text = await first.text();
          setMarkdownInput(text);
        } catch {
          // ignore
        }
      } else if (tool.id === 'json-to-csv') {
        try {
          const text = await first.text();
          setJsonInput(text);
          if (first.name.toLowerCase().endsWith('.csv') || first.type.includes('csv')) {
            setJsonCsvDirection('csv-to-json');
          } else {
            setJsonCsvDirection('json-to-csv');
          }
        } catch {
          // ignore
        }
      } else if (tool.id === 'text-diff') {
        try {
          if (selected[0]) setDiffTextA(await selected[0].text());
          if (selected[1]) setDiffTextB(await selected[1].text());
        } catch {
          // ignore
        }
      } else if (tool.id === 'excel-to-csv') {
        try {
          const sheets = await DocEngine.getExcelSheetNames(first);
          setExcelSheets(sheets);
          setExcelSheetChoice(0);
        } catch {
          setExcelSheets([]);
        }
      } else if (tool.id === 'resize-image') {
        try {
          const src = await ImageEngine.loadImageSource(first);
          const w = 'naturalWidth' in src ? src.naturalWidth : src.width;
          const h = 'naturalHeight' in src ? src.naturalHeight : src.height;
          if ('close' in src && typeof src.close === 'function') src.close();
          if (w > 0 && h > 0) {
            setImageOrigDims({ width: w, height: h });
            setResizeWidth(w);
            setResizeHeight(h);
          }
        } catch {
          setImageOrigDims(null);
        }
      }
    },
    [tool.id]
  );

  const handleFilesChange = useCallback(
    (newFiles: File[]) => {
      setFiles(newFiles);
      if (status === 'error' || status === 'done') {
        setError(null);
        setResult(null);
        setStatus('idle');
        revokeAllObjectUrls();
      }
      void inspectSelectedFiles(newFiles);
    },
    [status, revokeAllObjectUrls, inspectSelectedFiles]
  );

  useEffect(() => {
    const onWipe = () => handleReset();
    window.addEventListener('fileforge:wipe-memory', onWipe);
    return () => {
      window.removeEventListener('fileforge:wipe-memory', onWipe);
      revokeAllObjectUrls();
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [handleReset, revokeAllObjectUrls]);

  // Reset state when switching tools and consume any dropped pending files (StrictMode-safe)
  const consumedForToolRef = useRef<string | null>(null);
  useEffect(() => {
    const isSameToolRemount = consumedForToolRef.current === tool.id;
    consumedForToolRef.current = tool.id;
    if (!isSameToolRemount) {
      handleReset();
    }
    if (tool.maxFiles > 0) {
      const pending = consumePendingFiles(tool.maxFiles);
      if (pending.length > 0) {
        setFiles(pending);
        void inspectSelectedFiles(pending);
      }
    }
    if (tool.id === 'lock-pdf' && typeof window !== 'undefined') {
      const defaultPass = sessionStorage.getItem('fileforge_default_password');
      if (defaultPass) {
        setPdfPassword(defaultPass);
        setPdfPasswordConfirm(defaultPass);
      }
    }
  }, [tool.id, tool.maxFiles, handleReset, inspectSelectedFiles]);

  // Auto-generate QR preview (debounced, race-safe, error-safe)
  useEffect(() => {
    if (tool.id !== 'qr-code-studio') return;
    let active = true;
    const timer = setTimeout(() => {
      CryptoEngine.generateQrCode(qrText || 'https://fileforge.pro', {
        darkColor: qrDark,
        lightColor: qrLight,
      })
        .then((res) => {
          if (active) setQrPreview({ png: res.pngDataUrl, svg: res.svgString });
        })
        .catch(() => {
          if (active) setQrPreview(null);
        });
    }, 100);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [tool.id, qrText, qrDark, qrLight]);

  // Auto-generate Password
  useEffect(() => {
    if (tool.id === 'password-generator') {
      const timer = setTimeout(() => {
        const pass = CryptoEngine.generatePassword(passLength, {
          upper: passUpper,
          lower: passLower,
          numbers: passNumbers,
          symbols: passSymbols,
        });
        setGeneratedPass(pass);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [tool.id, passLength, passUpper, passLower, passNumbers, passSymbols]);

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const copyToClipboard = (text: string, key: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleProcess = async () => {
    try {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const signal = controller.signal;

      revokeAllObjectUrls();
      setError(null);
      setDiffResult(null);
      setConvertedDataOutput('');
      setStatus('processing');
      setProgress(20);
      setMessage('Initializing local processing engine...');

      let outBlob: Blob | null = null;
      let outFileName = 'result.bin';
      let originalSize = files[0]?.size || 0;
      let additionalFiles: { name: string; blob: Blob; url: string }[] | undefined = undefined;

      // ----------------- PDF TOOLS -----------------
      if (tool.id === 'merge-pdf') {
        if (files.length < 2) throw new Error('Please select at least 2 PDF files to merge.');
        const mergeRes = await PDFEngine.mergePDFs(files, {
          signal,
          onProgress: (p, m) => {
            setProgress(p);
            setMessage(m);
          },
        });
        outBlob = mergeRes.blob;
        outFileName = 'merged-document.pdf';
        originalSize = files.reduce((acc, f) => acc + f.size, 0);
      } else if (tool.id === 'split-pdf') {
        if (!files[0]) throw new Error('Please select a PDF file to split.');
        const splitRes = await PDFEngine.splitPDF(files[0], splitMode, splitRange, {
          signal,
          onProgress: (p, m) => {
            setProgress(p);
            setMessage(m);
          },
        });
        outBlob = splitRes.blob;
        outFileName = splitRes.fileName;
      } else if (tool.id === 'compress-pdf') {
        if (files.length === 0) throw new Error('Please select at least one PDF file.');
        const targetBytes = getTargetSizeBytes();
        if (files.length === 1) {
          const compRes = await PDFEngine.compressPDF(files[0], {
            mode: compressMode === 'quality' ? 'quality' : 'target',
            targetSizeBytes: targetBytes,
            quality: compressMode === 'quality' ? imgQuality / 100 : undefined,
            signal,
            onProgress: (pct, msg) => {
              setProgress(pct);
              setMessage(msg);
            },
          });
          outBlob = compRes.blob;
          outFileName = `compressed-${files[0].name}`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            const compRes = await PDFEngine.compressPDF(f, {
              mode: compressMode === 'quality' ? 'quality' : 'target',
              targetSizeBytes: targetBytes,
              quality: compressMode === 'quality' ? imgQuality / 100 : undefined,
              signal,
              onProgress: (filePct, fileMsg) => {
                const basePct = Math.round((i / files.length) * 90);
                const fileChunk = (1 / files.length) * 90;
                setProgress(Math.round(basePct + (filePct / 100) * fileChunk));
                setMessage(`[${i + 1}/${files.length}] ${f.name}: ${fileMsg}`);
              },
            });
            const outName = `compressed-${f.name}`;
            const url = registerObjectUrl(URL.createObjectURL(compRes.blob));
            processed.push({ name: outName, blob: compRes.blob, url, size: compRes.blob.size });
          }
          setMessage('Packaging compressed PDFs into ZIP archive...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `compressed-pdfs-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'rotate-pdf') {
        if (files.length === 0) throw new Error('Please select at least one PDF file.');
        if (files.length === 1) {
          setMessage('Applying lossless page rotations...');
          setProgress(60);
          outBlob = await PDFEngine.rotatePDF(files[0], rotateDeg, rotatePageSel);
          outFileName = `rotated-${files[0].name}`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Rotating PDF ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const b = await PDFEngine.rotatePDF(f, rotateDeg, rotatePageSel);
            const outName = `rotated-${f.name}`;
            processed.push({ name: outName, blob: b, url: registerObjectUrl(URL.createObjectURL(b)), size: b.size });
          }
          setMessage('Packaging rotated PDFs into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `rotated-pdfs-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'watermark-pdf') {
        if (files.length === 0) throw new Error('Please select at least one PDF file.');
        if (files.length === 1) {
          setMessage('Stamping centered vector watermark overlay...');
          setProgress(60);
          outBlob = await PDFEngine.watermarkPDF(files[0], watermarkText, {
            opacity: watermarkOpacity,
            color: watermarkColor,
            rotation: watermarkRotation,
            fontSize: watermarkFontSize,
            tiled: watermarkTiled,
          });
          outFileName = `watermarked-${files[0].name}`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Watermarking PDF ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const b = await PDFEngine.watermarkPDF(f, watermarkText, {
              opacity: watermarkOpacity,
              color: watermarkColor,
              rotation: watermarkRotation,
              fontSize: watermarkFontSize,
              tiled: watermarkTiled,
            });
            const outName = `watermarked-${f.name}`;
            processed.push({ name: outName, blob: b, url: registerObjectUrl(URL.createObjectURL(b)), size: b.size });
          }
          setMessage('Packaging watermarked PDFs into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `watermarked-pdfs-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'page-numbers-pdf') {
        if (files.length === 0) throw new Error('Please select at least one PDF file.');
        if (files.length === 1) {
          setMessage('Calculating crop-box coordinates and stamping page numbers...');
          setProgress(60);
          outBlob = await PDFEngine.addPageNumbersPDF(files[0], {
            position: pageNumberPos,
            format: pageNumberFormat,
            startPage: pageNumberStart,
            fontSize: pageNumberSize,
          });
          outFileName = `numbered-${files[0].name}`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Stamping page numbers ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const b = await PDFEngine.addPageNumbersPDF(f, {
              position: pageNumberPos,
              format: pageNumberFormat,
              startPage: pageNumberStart,
              fontSize: pageNumberSize,
            });
            const outName = `numbered-${f.name}`;
            processed.push({ name: outName, blob: b, url: registerObjectUrl(URL.createObjectURL(b)), size: b.size });
          }
          setMessage('Packaging numbered PDFs into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `numbered-pdfs-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'remove-pages-pdf') {
        if (!files[0]) throw new Error('Please select a PDF file.');
        if (!pagesToRemoveStr.trim()) throw new Error('Enter page numbers or ranges to delete (e.g. 2, 4-6).');
        setMessage('Removing selected pages...');
        setProgress(60);
        outBlob = await PDFEngine.removePagesPDF(files[0], pagesToRemoveStr);
        outFileName = `cleaned-${files[0].name}`;
      } else if (tool.id === 'pdf-metadata') {
        if (!files[0]) throw new Error('Please select a PDF file.');
        setMessage(metaWipeAll ? 'Wiping all document metadata tags...' : 'Updating document catalog metadata...');
        setProgress(60);
        outBlob = await PDFEngine.editPDFMetadata(files[0], {
          title: metaTitle,
          author: metaAuthor,
          subject: metaSubject,
          keywords: metaKeywords,
          wipeAll: metaWipeAll,
        });
        outFileName = `metadata-${files[0].name}`;
      } else if (tool.id === 'images-to-pdf' || tool.id === 'scan-to-pdf') {
        if (files.length === 0) throw new Error('Please snap or select one or more photos.');
        setMessage(`Compiling ${files.length} photo${files.length > 1 ? 's' : ''} into PDF document...`);
        setProgress(60);
        outBlob = await PDFEngine.imagesToPDF(files, {
          pageSize: imgPdfSize,
          orientation: imgPdfOrientation,
          margin: imgPdfMargin,
          enhanceScan: tool.id === 'scan-to-pdf' && scanEnhance,
        });
        outFileName = tool.id === 'scan-to-pdf' ? `scanned-document-${Date.now()}.pdf` : 'images-collection.pdf';
        originalSize = files.reduce((acc, f) => acc + f.size, 0);
      } else if (tool.id === 'text-to-pdf') {
        setMessage('Paginating and rendering typography...');
        setProgress(60);
        outBlob = await PDFEngine.textToPDF(plainTextInput, {
          title: files[0]?.name.replace(/\.[^/.]+$/, '') || 'FileForge Document',
          fontFamily: textFontFamily,
          fontSize: textFontSize,
          lineNumbers: textLineNumbers,
        });
        outFileName = files[0] ? `${files[0].name.replace(/\.[^/.]+$/, '')}.pdf` : 'document.pdf';
        originalSize = new Blob([plainTextInput]).size;
      } else if (tool.id === 'lock-pdf') {
        if (files.length === 0) throw new Error('Please select at least one PDF file to protect.');
        if (!pdfPassword) throw new Error('Please enter a password.');
        if (pdfPassword !== pdfPasswordConfirm) throw new Error('Passwords do not match.');

        const encryptOne = (f: File) =>
          lockMode === 'standard-pdf'
            ? PDFEngine.lockPDFStandard(f, pdfPassword)
            : PDFEngine.lockFileWithPassword(f, pdfPassword);

        const nameFor = (f: File) =>
          lockMode === 'standard-pdf'
            ? `protected-${f.name.replace(/\.fileforge$/i, '')}`
            : `protected-${f.name.replace(/\.fileforge$/i, '')}.fileforge`;

        if (files.length === 1) {
          setMessage(
            lockMode === 'standard-pdf'
              ? 'Encrypting PDF with standard password security...'
              : 'Encrypting file with AES-256-GCM vault...'
          );
          setProgress(60);
          outBlob = await encryptOne(files[0]);
          outFileName = nameFor(files[0]);
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Protecting PDF ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const b = await encryptOne(f);
            const outName = nameFor(f);
            processed.push({ name: outName, blob: b, url: registerObjectUrl(URL.createObjectURL(b)), size: b.size });
          }
          setMessage('Packaging protected PDFs into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `protected-pdfs-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'unlock-pdf') {
        if (files.length === 0) throw new Error('Please select at least one PDF file to unlock.');
        if (files.length === 1) {
          setMessage('Decrypting security permissions and password protection...');
          outBlob = await PDFEngine.unlockPDF(files[0], pdfPassword || undefined, {
            signal,
            onProgress: (p, m) => {
              setProgress(p);
              setMessage(m);
            },
          });
          let cleanName = files[0].name.replace(/^protected-/, 'unlocked-').replace(/\.(fileforge|enc)$/i, '');
          if (!cleanName.toLowerCase().endsWith('.pdf')) cleanName += '.pdf';
          outFileName = cleanName;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Unlocking PDF ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const b = await PDFEngine.unlockPDF(f, pdfPassword || undefined, { signal });
            let cleanName = f.name.replace(/^protected-/, 'unlocked-').replace(/\.(fileforge|enc)$/i, '');
            if (!cleanName.toLowerCase().endsWith('.pdf')) cleanName += '.pdf';
            processed.push({ name: cleanName, blob: b, url: registerObjectUrl(URL.createObjectURL(b)), size: b.size });
          }
          setMessage('Packaging unlocked PDFs into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `unlocked-pdfs-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'reorder-pdf') {
        const order =
          reorderPagePlans.length > 0
            ? reorderPagePlans
            : reorderOrderStr
                .split(',')
                .map((s) => parseInt(s.trim(), 10) - 1)
                .filter((n) => !isNaN(n));
        if (order.length === 0) throw new Error('Please add or keep at least one page before exporting.');
        if (files.length === 0 && reorderPagePlans.length === 0) {
          throw new Error('Please add a PDF, document, or photo file.');
        }
        setMessage('Compiling organized pages, added files, and photos into PDF...');
        setProgress(60);
        outBlob = await PDFEngine.reorderPDF(files[0] || null, order, reorderRotations);
        const primaryName = files[0]?.name || 'organized-document.pdf';
        outFileName = primaryName.toLowerCase().endsWith('.pdf')
          ? `organized-${primaryName}`
          : `organized-${primaryName.replace(/\.[^/.]+$/, '')}.pdf`;
        const uniqueSourceFiles = new Set<File>();
        if (files[0]) uniqueSourceFiles.add(files[0]);
        reorderPagePlans.forEach((plan) => {
          if (plan.sourceFile) uniqueSourceFiles.add(plan.sourceFile);
          if (plan.imageFile) uniqueSourceFiles.add(plan.imageFile);
        });
        originalSize = Array.from(uniqueSourceFiles).reduce((sum, f) => sum + f.size, 0);
      } else if (tool.id === 'pdf-to-images') {
        if (!files[0]) throw new Error('Please select a PDF file to convert.');
        setMessage('Rendering PDF pages onto high-density canvas...');
        setProgress(30);
        const imgRes = await PDFEngine.pdfToImages(
          files[0],
          pdfToImgFormat,
          pdfToImgDpi,
          (pct, msg) => {
            setProgress(pct);
            setMessage(msg);
          },
          signal,
          pdfToImgTransparent
        );
        outBlob = imgRes.zipBlob;
        outFileName = `${files[0].name.replace(/\.[^/.]+$/, '')}-pages.zip`;
        imgRes.images.forEach((img) => registerObjectUrl(img.url));
        additionalFiles = imgRes.images;
      } else if (tool.id === 'grayscale-pdf') {
        if (files.length === 0) throw new Error('Please select at least one PDF file.');
        if (files.length === 1) {
          setMessage('Converting color channels to grayscale monochrome...');
          setProgress(30);
          outBlob = await PDFEngine.grayscalePDF(files[0], {
            onProgress: (pct, msg) => {
              setProgress(pct);
              setMessage(msg);
            },
            signal,
          });
          outFileName = `grayscale-${files[0].name}`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            const b = await PDFEngine.grayscalePDF(f, {
              onProgress: (filePct, fileMsg) => {
                const basePct = Math.round((i / files.length) * 90);
                const fileChunk = (1 / files.length) * 90;
                setProgress(Math.round(basePct + (filePct / 100) * fileChunk));
                setMessage(`[${i + 1}/${files.length}] ${f.name}: ${fileMsg}`);
              },
              signal,
            });
            const outName = `grayscale-${f.name}`;
            processed.push({ name: outName, blob: b, url: registerObjectUrl(URL.createObjectURL(b)), size: b.size });
          }
          setMessage('Packaging grayscale PDFs into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `grayscale-pdfs-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      }

      // ----------------- IMAGE TOOLS -----------------
      else if (tool.id === 'compress-image') {
        if (files.length === 0) throw new Error('Please select image(s) to compress.');
        const targetBytes = getTargetSizeBytes();
        if (files.length === 1) {
          setMessage(
            compressMode === 'target' && targetBytes
              ? `Compressing accurately to fit under ${Math.round(targetBytes / 1024)} KB...`
              : 'Optimizing image quantization tables...'
          );
          setProgress(50);
          const res = await ImageEngine.compressImage(files[0], {
            mode: compressMode === 'quality' ? 'quality' : 'target',
            targetSizeBytes: targetBytes,
            quality: imgQuality / 100,
            format: compressImgFormat,
            signal,
          });
          outBlob = res.blob;
          const ext = ImageEngine.mimeToExtension(res.mimeType);
          outFileName = `compressed-${files[0].name.replace(/\.[^/.]+$/, '')}.${ext}`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Compressing image ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const res = await ImageEngine.compressImage(f, {
              mode: compressMode === 'quality' ? 'quality' : 'target',
              targetSizeBytes: targetBytes,
              quality: imgQuality / 100,
              format: compressImgFormat,
              signal,
            });
            const ext = ImageEngine.mimeToExtension(res.mimeType);
            const outName = `compressed-${f.name.replace(/\.[^/.]+$/, '')}.${ext}`;
            processed.push({ name: outName, blob: res.blob, url: registerObjectUrl(URL.createObjectURL(res.blob)), size: res.blob.size });
          }
          setMessage('Packaging compressed images into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `compressed-images-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'convert-image') {
        if (files.length === 0) throw new Error('Please select image(s) to convert.');
        const ext = ImageEngine.mimeToExtension(targetFormat);
        if (files.length === 1) {
          setMessage(`Converting pixels to ${ext.toUpperCase()}...`);
          setProgress(60);
          outBlob = await ImageEngine.convertImageFormat(files[0], targetFormat, imgQuality / 100);
          outFileName = `${files[0].name.replace(/\.[^/.]+$/, '')}.${ext}`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Converting image ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const b = await ImageEngine.convertImageFormat(f, targetFormat, imgQuality / 100);
            const outName = `${f.name.replace(/\.[^/.]+$/, '')}.${ext}`;
            processed.push({ name: outName, blob: b, url: registerObjectUrl(URL.createObjectURL(b)), size: b.size });
          }
          setMessage('Packaging converted images into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `converted-images-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'resize-image') {
        if (files.length === 0) throw new Error('Please select image(s) to resize.');
        if (files.length === 1) {
          setMessage('Resampling image with high-quality filter...');
          setProgress(60);
          const res = await ImageEngine.resizeImage(files[0], {
            scalePercent: resizeMode === 'percent' ? scalePercent : undefined,
            width: resizeMode === 'exact' ? resizeWidth : undefined,
            height: resizeMode === 'exact' ? resizeHeight : undefined,
            maintainAspect,
          });
          outBlob = res.blob;
          const ext = ImageEngine.mimeToExtension(res.mimeType);
          outFileName = `resized-${files[0].name.replace(/\.[^/.]+$/, '')}.${ext}`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Resizing image ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const res = await ImageEngine.resizeImage(f, {
              scalePercent: resizeMode === 'percent' ? scalePercent : undefined,
              width: resizeMode === 'exact' ? resizeWidth : undefined,
              height: resizeMode === 'exact' ? resizeHeight : undefined,
              maintainAspect,
            });
            const ext = ImageEngine.mimeToExtension(res.mimeType);
            const outName = `resized-${f.name.replace(/\.[^/.]+$/, '')}.${ext}`;
            processed.push({ name: outName, blob: res.blob, url: registerObjectUrl(URL.createObjectURL(res.blob)), size: res.blob.size });
          }
          setMessage('Packaging resized images into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `resized-images-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'crop-image') {
        if (!files[0]) throw new Error('Please select an image to crop.');
        setMessage('Cropping image with precision aspect ratio...');
        setProgress(60);
        const imgEl = await ImageEngine.loadImageFromFile(files[0]);
        let w = imgEl.naturalWidth;
        let h = imgEl.naturalHeight;
        let x = 0;
        let y = 0;
        if (cropAspect === '1:1') {
          const size = Math.min(w, h);
          x = Math.round((w - size) / 2);
          y = Math.round((h - size) / 2);
          w = size;
          h = size;
        } else if (cropAspect === '16:9') {
          if (w / h > 16 / 9) {
            const targetW = Math.round(h * (16 / 9));
            x = Math.round((w - targetW) / 2);
            w = targetW;
          } else {
            const targetH = Math.round(w * (9 / 16));
            y = Math.round((h - targetH) / 2);
            h = targetH;
          }
        } else if (cropAspect === '4:3') {
          if (w / h > 4 / 3) {
            const targetW = Math.round(h * (4 / 3));
            x = Math.round((w - targetW) / 2);
            w = targetW;
          } else {
            const targetH = Math.round(w * (3 / 4));
            y = Math.round((h - targetH) / 2);
            h = targetH;
          }
        } else if (cropAspect === '9:16') {
          if (h / w > 16 / 9) {
            const targetH = Math.round(w * (16 / 9));
            y = Math.round((h - targetH) / 2);
            h = targetH;
          } else {
            const targetW = Math.round(h * (9 / 16));
            x = Math.round((w - targetW) / 2);
            w = targetW;
          }
        }
        const res = await ImageEngine.cropImage(files[0], { x, y, width: w, height: h });
        outBlob = res.blob;
        outFileName = `cropped-${files[0].name.replace(/\.[^/.]+$/, '')}.${ImageEngine.mimeToExtension(res.mimeType)}`;
      } else if (tool.id === 'rotate-image') {
        if (files.length === 0) throw new Error('Please select image(s).');
        if (files.length === 1) {
          setMessage('Transforming image orientation...');
          setProgress(60);
          const res = await ImageEngine.rotateFlipImage(files[0], {
            rotateDegrees: rotateDeg,
            flipH,
            flipV,
          });
          outBlob = res.blob;
          outFileName = `rotated-${files[0].name.replace(/\.[^/.]+$/, '')}.${ImageEngine.mimeToExtension(res.mimeType)}`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Rotating image ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const res = await ImageEngine.rotateFlipImage(f, {
              rotateDegrees: rotateDeg,
              flipH,
              flipV,
            });
            const outName = `rotated-${f.name.replace(/\.[^/.]+$/, '')}.${ImageEngine.mimeToExtension(res.mimeType)}`;
            processed.push({ name: outName, blob: res.blob, url: registerObjectUrl(URL.createObjectURL(res.blob)), size: res.blob.size });
          }
          setMessage('Packaging rotated images into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `rotated-images-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'image-filters') {
        if (files.length === 0) throw new Error('Please select image(s).');
        if (files.length === 1) {
          setMessage('Rendering shader filters...');
          setProgress(60);
          const res = await ImageEngine.applyImageFilter(files[0], filterType);
          outBlob = res.blob;
          outFileName = `filtered-${files[0].name.replace(/\.[^/.]+$/, '')}.${ImageEngine.mimeToExtension(res.mimeType)}`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Applying filter to image ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const res = await ImageEngine.applyImageFilter(f, filterType);
            const outName = `filtered-${f.name.replace(/\.[^/.]+$/, '')}.${ImageEngine.mimeToExtension(res.mimeType)}`;
            processed.push({ name: outName, blob: res.blob, url: registerObjectUrl(URL.createObjectURL(res.blob)), size: res.blob.size });
          }
          setMessage('Packaging filtered images into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `filtered-images-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'blur-image') {
        if (files.length === 0) throw new Error('Please select image(s).');
        if (files.length === 1) {
          setMessage('Applying blur kernel...');
          setProgress(60);
          const res = await ImageEngine.blurPixelateImage(files[0], blurMode, blurIntensity);
          outBlob = res.blob;
          outFileName = `blurred-${files[0].name.replace(/\.[^/.]+$/, '')}.${ImageEngine.mimeToExtension(res.mimeType)}`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Blurring image ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const res = await ImageEngine.blurPixelateImage(f, blurMode, blurIntensity);
            const outName = `blurred-${f.name.replace(/\.[^/.]+$/, '')}.${ImageEngine.mimeToExtension(res.mimeType)}`;
            processed.push({ name: outName, blob: res.blob, url: registerObjectUrl(URL.createObjectURL(res.blob)), size: res.blob.size });
          }
          setMessage('Packaging blurred images into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `blurred-images-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'color-palette') {
        if (!files[0]) throw new Error('Please select an image.');
        setMessage('Quantizing color histogram...');
        setProgress(60);
        const colors = await ImageEngine.extractColorPalette(files[0], 8);
        setPaletteColors(colors);
        outBlob = new Blob([JSON.stringify(colors, null, 2)], { type: 'application/json' });
        outFileName = 'palette.json';
      } else if (tool.id === 'image-to-base64') {
        if (files.length === 0) throw new Error('Please select image(s).');
        if (files.length === 1) {
          setMessage('Encoding raw bytes to base64 Data URI...');
          setProgress(60);
          const b64 = await ImageEngine.fileToBase64(files[0]);
          setBase64Output(b64);
          outBlob = new Blob([b64], { type: 'text/plain' });
          outFileName = `${files[0].name}.base64.txt`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Encoding image ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const b64 = await ImageEngine.fileToBase64(f);
            const b = new Blob([b64], { type: 'text/plain' });
            const outName = `${f.name}.base64.txt`;
            processed.push({ name: outName, blob: b, url: registerObjectUrl(URL.createObjectURL(b)), size: b.size });
          }
          setMessage('Packaging base64 files into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `image-base64-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'svg-to-png') {
        if (files.length === 0) throw new Error('Please select SVG file(s).');
        if (files.length === 1) {
          setMessage(`Rasterizing vector paths at ${svgScale}x Retina scale...`);
          setProgress(60);
          outBlob = await ImageEngine.svgToPng(files[0], svgScale);
          outFileName = `${files[0].name.replace(/\.[^/.]+$/, '')}@${svgScale}x.png`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Rasterizing SVG ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const b = await ImageEngine.svgToPng(f, svgScale);
            const outName = `${f.name.replace(/\.[^/.]+$/, '')}@${svgScale}x.png`;
            processed.push({ name: outName, blob: b, url: registerObjectUrl(URL.createObjectURL(b)), size: b.size });
          }
          setMessage('Packaging rasterized PNGs into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `svg-to-png-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      }

      // ----------------- DOCUMENT TOOLS -----------------
      else if (tool.id === 'ppt-to-pdf') {
        if (files.length === 0) throw new Error('Please select PowerPoint file(s) (.pptx).');
        if (files.length === 1) {
          setMessage('Parsing slide geometry, tables, images & layouts...');
          setProgress(60);
          outBlob = await DocEngine.pptxToPdf(files[0]);
          outFileName = `${files[0].name.replace(/\.[^/.]+$/, '')}.pdf`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Converting PowerPoint ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const b = await DocEngine.pptxToPdf(f);
            const outName = `${f.name.replace(/\.[^/.]+$/, '')}.pdf`;
            processed.push({ name: outName, blob: b, url: registerObjectUrl(URL.createObjectURL(b)), size: b.size });
          }
          setMessage('Packaging converted PDFs into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `ppt-to-pdf-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'word-to-pdf') {
        if (files.length === 0) throw new Error('Please select Word file(s) (.docx).');
        if (files.length === 1) {
          setMessage('Parsing headings, tables, images, and paragraphs...');
          setProgress(60);
          outBlob = await DocEngine.docxToPdf(files[0]);
          outFileName = `${files[0].name.replace(/\.[^/.]+$/, '')}.pdf`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Converting Word doc ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const b = await DocEngine.docxToPdf(f);
            const outName = `${f.name.replace(/\.[^/.]+$/, '')}.pdf`;
            processed.push({ name: outName, blob: b, url: registerObjectUrl(URL.createObjectURL(b)), size: b.size });
          }
          setMessage('Packaging converted PDFs into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `word-to-pdf-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'excel-to-pdf') {
        if (files.length === 0) throw new Error('Please select Excel or CSV file(s).');
        if (files.length === 1) {
          setMessage('Auto-sizing columns and rendering tabular worksheets...');
          setProgress(60);
          outBlob = await DocEngine.excelToPdf(files[0]);
          outFileName = `${files[0].name.replace(/\.[^/.]+$/, '')}.pdf`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Converting spreadsheet ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const b = await DocEngine.excelToPdf(f);
            const outName = `${f.name.replace(/\.[^/.]+$/, '')}.pdf`;
            processed.push({ name: outName, blob: b, url: registerObjectUrl(URL.createObjectURL(b)), size: b.size });
          }
          setMessage('Packaging converted PDFs into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `excel-to-pdf-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'csv-to-excel') {
        if (files.length === 0) throw new Error('Please select CSV file(s).');
        if (files.length === 1) {
          setMessage('Parsing delimiters and building XLSX workbook...');
          setProgress(60);
          outBlob = await DocEngine.csvToExcel(files[0]);
          outFileName = `${files[0].name.replace(/\.[^/.]+$/, '')}.xlsx`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Converting CSV ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const b = await DocEngine.csvToExcel(f);
            const outName = `${f.name.replace(/\.[^/.]+$/, '')}.xlsx`;
            processed.push({ name: outName, blob: b, url: registerObjectUrl(URL.createObjectURL(b)), size: b.size });
          }
          setMessage('Packaging Excel workbooks into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `csv-to-excel-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'excel-to-csv') {
        if (files.length === 0) throw new Error('Please select Excel file(s) (.xlsx, .xls).');
        if (files.length === 1) {
          setMessage('Extracting worksheet into CSV...');
          setProgress(60);
          outBlob = await DocEngine.excelToCsv(files[0], excelSheetChoice);
          const isZipOut = excelSheetChoice === 'all' && excelSheets.length > 1;
          outFileName = `${files[0].name.replace(/\.[^/.]+$/, '')}.${isZipOut ? 'zip' : 'csv'}`;
        } else {
          const processed: { name: string; blob: Blob; url: string; size: number }[] = [];
          for (let i = 0; i < files.length; i++) {
            signal.throwIfAborted();
            const f = files[i];
            setMessage(`Converting Excel ${i + 1} of ${files.length}: ${f.name}...`);
            setProgress(Math.round(((i + 0.5) / files.length) * 100));
            const b = await DocEngine.excelToCsv(f, 0);
            const outName = `${f.name.replace(/\.[^/.]+$/, '')}.csv`;
            processed.push({ name: outName, blob: b, url: registerObjectUrl(URL.createObjectURL(b)), size: b.size });
          }
          setMessage('Packaging CSV files into ZIP...');
          setProgress(95);
          outBlob = await ArchiveEngine.createZipFromBlobs(processed);
          outFileName = `excel-to-csv-batch-${files.length}-files.zip`;
          additionalFiles = processed;
          originalSize = files.reduce((acc, f) => acc + f.size, 0);
        }
      } else if (tool.id === 'json-to-csv') {
        setMessage(jsonCsvDirection === 'json-to-csv' ? 'Flattening JSON keys to CSV...' : 'Parsing CSV rows to JSON...');
        setProgress(60);
        if (jsonCsvDirection === 'json-to-csv') {
          const csvStr = DocEngine.jsonToCsv(jsonInput);
          setConvertedDataOutput(csvStr);
          outBlob = new Blob([csvStr], { type: 'text/csv;charset=utf-8;' });
          outFileName = files[0] ? `${files[0].name.replace(/\.[^/.]+$/, '')}.csv` : 'converted.csv';
        } else {
          const jsonStr = DocEngine.csvToJson(jsonInput);
          setConvertedDataOutput(jsonStr);
          outBlob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
          outFileName = files[0] ? `${files[0].name.replace(/\.[^/.]+$/, '')}.json` : 'converted.json';
        }
        originalSize = new Blob([jsonInput]).size;
      } else if (tool.id === 'markdown-to-pdf') {
        setMessage('Compiling Markdown blocks, tables & code into styled PDF...');
        setProgress(60);
        outBlob = await DocEngine.markdownToPdf(markdownInput, {
          title: files[0]?.name.replace(/\.[^/.]+$/, '') || undefined,
        });
        outFileName = files[0] ? `${files[0].name.replace(/\.[^/.]+$/, '')}.pdf` : 'markdown-document.pdf';
        originalSize = new Blob([markdownInput]).size;
      }

      // ----------------- SECURITY & UTILITIES -----------------
      else if (tool.id === 'compress-files') {
        if (files.length === 0) throw new Error('Please select one or more files to compress.');
        setMessage(`Analyzing and compressing ${files.length} file${files.length > 1 ? 's' : ''}...`);
        setProgress(50);

        const targetBytes = getTargetSizeBytes();

        if (fileCompressionFormat === 'smart' && files.length === 1) {
          const f = files[0];
          if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) {
            const comp = await PDFEngine.compressPDF(f, {
              mode: compressMode === 'quality' ? 'quality' : 'target',
              targetSizeBytes: targetBytes,
              quality: compressMode === 'quality' ? imgQuality / 100 : undefined,
              signal,
              onProgress: (p, msg) => {
                setProgress(p);
                setMessage(msg);
              },
            });
            outBlob = comp.blob;
            outFileName = `compressed-${f.name}`;
          } else if (f.type.startsWith('image/')) {
            const comp = await ImageEngine.compressImage(f, {
              mode: compressMode === 'quality' ? 'quality' : 'target',
              targetSizeBytes: targetBytes,
              quality: imgQuality / 100,
              signal,
            });
            outBlob = comp.blob;
            outFileName = `compressed-${f.name.replace(/\.[^/.]+$/, '')}.${ImageEngine.mimeToExtension(comp.mimeType)}`;
          } else {
            const comp = await ArchiveEngine.compressGenericFiles([f], 'gzip', 9);
            outBlob = comp.blob;
            outFileName = comp.fileName;
          }
        } else {
          const comp = await ArchiveEngine.compressGenericFiles(
            files,
            fileCompressionFormat === 'gzip' ? 'gzip' : 'zip',
            fileCompressionLevel
          );
          outBlob = comp.blob;
          outFileName = comp.fileName;
        }

        originalSize = files.reduce((acc, f) => acc + f.size, 0);
      } else if (tool.id === 'zip-files') {
        if (files.length === 0) throw new Error('Please select files to zip.');
        setMessage(`Compressing ${files.length} files into ZIP archive...`);
        setProgress(60);
        const zipRes = await ArchiveEngine.createZipArchive(files);
        outBlob = zipRes.blob;
        outFileName = 'archive.zip';
        originalSize = files.reduce((acc, f) => acc + f.size, 0);
      } else if (tool.id === 'unzip-files') {
        if (!files[0]) throw new Error('Please select a ZIP file to extract.');
        setMessage('Unpacking archive entries in memory...');
        setProgress(60);
        const extracted = await ArchiveEngine.extractAllFromZip(files[0]);
        if (extracted.length === 0) throw new Error('ZIP archive is empty or contains only folders.');
        extracted.forEach((item) => registerObjectUrl(item.url));
        additionalFiles = extracted;
        outBlob = extracted[0].blob;
        outFileName = extracted[0].name.split('/').pop() || extracted[0].name;
      } else if (tool.id === 'qr-code-studio') {
        setMessage('Rendering high-resolution PNG & SVG QR code...');
        setProgress(60);
        const qrRes = await CryptoEngine.generateQrCode(qrText || 'https://fileforge.pro', {
          darkColor: qrDark,
          lightColor: qrLight,
          width: 800,
        });
        const resFetch = await fetch(qrRes.pngDataUrl);
        outBlob = await resFetch.blob();
        outFileName = 'qrcode.png';
        const svgBlob = new Blob([qrRes.svgString], { type: 'image/svg+xml;charset=utf-8' });
        const svgUrl = registerObjectUrl(URL.createObjectURL(svgBlob));
        const pngUrl = registerObjectUrl(URL.createObjectURL(outBlob));
        additionalFiles = [
          { name: 'qrcode.png', blob: outBlob, url: pngUrl },
          { name: 'qrcode.svg', blob: svgBlob, url: svgUrl },
        ];
        originalSize = 0;
      } else if (tool.id === 'file-hash') {
        if (!files[0]) throw new Error('Please select a file to compute hashes.');
        setMessage('Computing SHA-256, SHA-512, and SHA-1 checksums...');
        setProgress(60);
        const h = await CryptoEngine.calculateFileHashes(files[0]);
        setHashes(h);
        outBlob = new Blob([JSON.stringify(h, null, 2)], { type: 'application/json' });
        outFileName = `${files[0].name}.checksums.json`;
      } else if (tool.id === 'file-inspector') {
        if (!files[0]) throw new Error('Please select a file to inspect.');
        setMessage('Analyzing file signature and hex bytes...');
        setProgress(60);
        const ins = await CryptoEngine.inspectFileBytes(files[0], 256);
        setInspection(ins);
        outBlob = new Blob([JSON.stringify(ins, null, 2)], { type: 'application/json' });
        outFileName = `${files[0].name}.analysis.json`;
      } else if (tool.id === 'password-generator') {
        setMessage('Harvesting entropy from crypto.getRandomValues...');
        setProgress(60);
        outBlob = new Blob([generatedPass], { type: 'text/plain' });
        outFileName = 'generated-password.txt';
        originalSize = 0;
      } else if (tool.id === 'text-diff') {
        setMessage('Computing line-by-line LCS diff...');
        setProgress(60);
        const lines = computeLineDiff(diffTextA, diffTextB);
        setDiffResult(lines);
        const patchText = lines
          .map((l) => (l.type === 'add' ? `+ ${l.text}` : l.type === 'del' ? `- ${l.text}` : `  ${l.text}`))
          .join('\n');
        outBlob = new Blob([patchText], { type: 'text/plain;charset=utf-8' });
        outFileName = 'diff-comparison.diff.txt';
        originalSize = new Blob([diffTextA]).size;
      }

      if (!outBlob) {
        throw new Error('Operation produced empty output.');
      }

      setProgress(100);
      setMessage('Done!');

      const downloadUrl = registerObjectUrl(URL.createObjectURL(outBlob));
      const isImage = outBlob.type.startsWith('image/');
      const isPdf = outBlob.type === 'application/pdf';

      setResult({
        blob: outBlob,
        fileName: outFileName,
        mimeType: outBlob.type,
        originalSize,
        newSize: outBlob.size,
        downloadUrl,
        previewUrl: isImage || isPdf ? downloadUrl : undefined,
        additionalFiles,
      });

      setStatus('done');
    } catch (err: unknown) {
      if (
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError') ||
        abortControllerRef.current?.signal.aborted
      ) {
        setStatus('idle');
        setProgress(0);
        setMessage('');
        return;
      }
      console.error(err);
      setStatus('error');
      setError(err instanceof Error ? err.message : 'An error occurred during processing.');
    } finally {
      abortControllerRef.current = null;
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div className="text-center space-y-2.5">
        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-[100px] bg-[#f3f2ee]/[0.06] border border-[#f3f2ee]/14 text-[#7dd3fc] text-[10px] font-mono-studio uppercase tracking-[0.16em]">
          <Zap className="w-3 h-3" />
          <span>{tool.category}</span>
          {tool.badge && (
            <span className="bg-[#f3f2ee] text-[#060609] px-2 py-0.2 rounded-[100px] text-[9px] font-bold ml-0.5">
              {tool.badge}
            </span>
          )}
        </div>

        <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#f3f2ee] tracking-tight">{tool.name}</h1>
        <p className="text-xs sm:text-sm text-[#9395a0] max-w-lg mx-auto">{tool.description}</p>
      </div>

      <div className="studio-glass-strong rounded-3xl p-6 sm:p-10 relative">
        <CrosshairCorners />
        {status === 'processing' && (
          <ProcessingState progress={progress} message={message} onCancel={handleCancel} />
        )}

        {status === 'done' && result && (
          <div className="space-y-6">
            <ResultDownload result={result} onReset={handleReset} />

            {paletteColors.length > 0 && (
              <div className="p-6 rounded-2xl bg-slate-900/80 border border-white/10 space-y-4">
                <h4 className="text-sm font-semibold text-white">Extracted Color Palette (Click to copy):</h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {paletteColors.map((col, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => copyToClipboard(col.hex, `hex-${idx}`)}
                      className="p-3 rounded-xl bg-slate-950/60 border border-white/10 hover:border-blue-500/50 transition flex flex-col items-center gap-2 group text-left w-full cursor-pointer"
                    >
                      <div
                        className="w-full h-12 rounded-lg shadow-inner border border-white/10"
                        style={{ backgroundColor: col.hex }}
                      />
                      <div className="w-full flex items-center justify-between text-xs">
                        <span className="font-mono font-bold text-white">{col.hex}</span>
                        {copiedKey === `hex-${idx}` ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-300" />
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400 self-start">
                        {col.rgb} • {col.percentage}%
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {hashes && (
              <div className="p-6 rounded-2xl bg-slate-900/80 border border-white/10 space-y-4 text-left">
                <h4 className="text-sm font-semibold text-white">Cryptographic Checksums:</h4>
                <div className="space-y-3">
                  {[
                    { label: 'SHA-256', val: hashes.sha256 },
                    { label: 'SHA-512', val: hashes.sha512 },
                    { label: 'SHA-1', val: hashes.sha1 },
                  ].map((h, i) => (
                    <div key={i} className="space-y-1">
                      <span className="text-xs font-semibold text-slate-400">{h.label}</span>
                      <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950/80 border border-white/10 font-mono text-xs text-blue-300 break-all">
                        <span className="flex-1 select-all">{h.val}</span>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(h.val, `hash-${i}`)}
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 transition shrink-0"
                          title="Copy hash"
                        >
                          {copiedKey === `hash-${i}` ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {inspection && (
              <div className="p-6 rounded-2xl bg-slate-900/80 border border-white/10 space-y-4 text-left">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
                  <div>
                    <h4 className="text-sm font-semibold text-white">File Inspection Summary:</h4>
                    <p className="text-xs text-slate-400">Signature: {inspection.signatureMatch}</p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 text-xs font-mono">
                    {inspection.detectedMime}
                  </span>
                </div>

                <div className="font-mono text-[11px] bg-slate-950 p-4 rounded-xl border border-white/10 overflow-x-auto space-y-1 text-slate-300">
                  <div className="text-slate-500 pb-1 border-b border-white/10">
                    OFFSET    00 01 02 03 04 05 06 07  08 09 0A 0B 0C 0D 0E 0F  ASCII
                  </div>
                  {inspection.hexLines.map((line, idx) => (
                    <div key={idx} className="flex gap-4">
                      <span className="text-purple-400">{line.offset}</span>
                      <span className="text-cyan-300">{line.hex}</span>
                      <span className="text-amber-300 font-bold">{line.ascii}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {base64Output && (
              <div className="p-6 rounded-2xl bg-slate-900/80 border border-white/10 space-y-4 text-left">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-white">Base64 Data URI:</h4>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(base64Output, 'b64')}
                    className="px-3 py-1 rounded-lg bg-blue-600 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedKey === 'b64' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'b64' ? 'Copied!' : 'Copy Data URI'}</span>
                  </button>
                </div>
                <textarea
                  readOnly
                  value={base64Output}
                  rows={4}
                  className="w-full bg-slate-950 p-3 rounded-xl border border-white/10 font-mono text-xs text-slate-300"
                />
              </div>
            )}

            {convertedDataOutput && (
              <div className="p-6 rounded-2xl bg-slate-900/80 border border-white/10 space-y-4 text-left">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-white">
                    Converted {jsonCsvDirection === 'json-to-csv' ? 'CSV' : 'JSON'} Output:
                  </h4>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(convertedDataOutput, 'conv-data')}
                    className="px-3 py-1 rounded-lg bg-blue-600 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedKey === 'conv-data' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'conv-data' ? 'Copied!' : 'Copy Output'}</span>
                  </button>
                </div>
                <textarea
                  readOnly
                  value={convertedDataOutput}
                  rows={6}
                  className="w-full bg-slate-950 p-3 rounded-xl border border-white/10 font-mono text-xs text-slate-300"
                />
              </div>
            )}

            {diffResult && (
              <div className="p-6 rounded-2xl bg-slate-900/80 border border-white/10 space-y-3 text-left">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-white">Line-by-Line Diff Preview:</h4>
                  <div className="flex items-center gap-3 text-xs font-mono">
                    <span className="text-emerald-400">
                      +{diffResult.filter((l) => l.type === 'add').length} added
                    </span>
                    <span className="text-rose-400">
                      -{diffResult.filter((l) => l.type === 'del').length} removed
                    </span>
                  </div>
                </div>
                <div className="max-h-72 overflow-y-auto rounded-xl bg-slate-950 border border-white/10 p-3 font-mono text-xs space-y-0.5">
                  {diffResult.map((line, idx) => (
                    <div
                      key={idx}
                      className={`px-2 py-0.5 rounded whitespace-pre-wrap break-all ${
                        line.type === 'add'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : line.type === 'del'
                          ? 'bg-rose-500/15 text-rose-300'
                          : 'text-slate-400'
                      }`}
                    >
                      <span className="select-none mr-2 opacity-60">
                        {line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' '}
                      </span>
                      {line.text || ' '}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {status !== 'processing' && status !== 'done' && (
          <div className="space-y-8">
            {error && (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs sm:text-sm flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 shrink-0 text-rose-400 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold text-rose-300">Processing Error Occurred</p>
                    <p className="text-xs text-rose-400/90 leading-relaxed">{error}</p>
                  </div>
                </div>

                <FeedbackReportBlock
                  toolName={tool.name}
                  toolSlug={tool.slug}
                  initialError={error}
                  compact
                />
              </div>
            )}

            {tool.maxFiles > 0 && (
              <DropZone
                files={files}
                onFilesChange={handleFilesChange}
                accept={tool.accept}
                maxFiles={tool.maxFiles}
                label={`Upload ${tool.name} file${tool.maxFiles > 1 ? 's' : ''}`}
              />
            )}

            <div className="p-5 sm:p-6 rounded-2xl bg-slate-900/60 border border-white/10 space-y-5 text-left">
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-blue-400" />
                  <h3 className="text-sm font-semibold text-white">Tool Options & Settings</h3>
                </div>
                {pdfPageCount !== null && (
                  <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-blue-500/10 border border-blue-500/25 text-blue-300">
                    {pdfPageCount} page{pdfPageCount === 1 ? '' : 's'} detected
                  </span>
                )}
              </div>

              {/* 1. Split PDF Options */}
              {tool.id === 'split-pdf' && (
                <div className="space-y-4">
                  <div className="flex gap-4">
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="radio"
                        checked={splitMode === 'range'}
                        onChange={() => setSplitMode('range')}
                        className="text-blue-600"
                      />
                      <span>Extract Page Range</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="radio"
                        checked={splitMode === 'each_page'}
                        onChange={() => setSplitMode('each_page')}
                        className="text-blue-600"
                      />
                      <span>Extract Every Page to ZIP</span>
                    </label>
                  </div>
                  {splitMode === 'range' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">
                        Page Range (e.g. 1-3, 5, 8-12){pdfPageCount ? ` — Max ${pdfPageCount}` : ''}:
                      </label>
                      <input
                        type="text"
                        value={splitRange}
                        onChange={(e) => setSplitRange(e.target.value)}
                        className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                        placeholder="1-3, 5"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* 2. Rotate PDF / Image */}
              {(tool.id === 'rotate-pdf' || tool.id === 'rotate-image') && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-2">Rotation Angle:</label>
                    <div className="grid grid-cols-3 gap-2">
                      {[90, 180, 270].map((deg) => (
                        <button
                          key={deg}
                          type="button"
                          onClick={() => setRotateDeg(deg)}
                          className={`py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                            rotateDeg === deg
                              ? 'bg-blue-600 border-blue-500 text-white'
                              : 'bg-slate-950 border-white/10 text-slate-400 hover:text-white'
                          }`}
                        >
                          {deg}° Clockwise
                        </button>
                      ))}
                    </div>
                  </div>

                  {tool.id === 'rotate-pdf' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-2">Apply to:</label>
                      <div className="flex gap-4 text-xs text-slate-300">
                        {['all', 'odd', 'even'].map((p) => (
                          <label key={p} className="flex items-center gap-1.5 cursor-pointer capitalize">
                            <input
                              type="radio"
                              name="rotSel"
                              checked={rotatePageSel === p}
                              onChange={() => setRotatePageSel(p as 'all' | 'odd' | 'even')}
                            />
                            <span>{p} pages</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  {tool.id === 'rotate-image' && (
                    <div className="flex gap-4 pt-2">
                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={flipH}
                          onChange={(e) => setFlipH(e.target.checked)}
                          className="rounded text-blue-600"
                        />
                        <span>Flip Horizontal (Mirror)</span>
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={flipV}
                          onChange={(e) => setFlipV(e.target.checked)}
                          className="rounded text-blue-600"
                        />
                        <span>Flip Vertical</span>
                      </label>
                    </div>
                  )}
                </div>
              )}

              {/* 3. Watermark PDF */}
              {tool.id === 'watermark-pdf' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Watermark Text:</label>
                    <input
                      type="text"
                      value={watermarkText}
                      onChange={(e) => setWatermarkText(e.target.value)}
                      className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                      placeholder="CONFIDENTIAL"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Watermark Color:</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={watermarkColor}
                        onChange={(e) => setWatermarkColor(e.target.value)}
                        className="w-10 h-9 rounded-lg bg-transparent border-0 cursor-pointer"
                      />
                      <span className="text-xs font-mono text-slate-300">{watermarkColor}</span>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Opacity: {Math.round(watermarkOpacity * 100)}%
                    </label>
                    <input
                      type="range"
                      min="0.05"
                      max="0.9"
                      step="0.05"
                      value={watermarkOpacity}
                      onChange={(e) => setWatermarkOpacity(parseFloat(e.target.value))}
                      className="w-full accent-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Angle: {watermarkRotation}° • Font Size: {watermarkFontSize}pt
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="range"
                        min="0"
                        max="90"
                        step="15"
                        value={watermarkRotation}
                        onChange={(e) => setWatermarkRotation(parseInt(e.target.value, 10))}
                        className="w-full accent-blue-500"
                      />
                      <input
                        type="range"
                        min="16"
                        max="96"
                        step="4"
                        value={watermarkFontSize}
                        onChange={(e) => setWatermarkFontSize(parseInt(e.target.value, 10))}
                        className="w-full accent-cyan-500"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={watermarkTiled}
                      onChange={(e) => setWatermarkTiled(e.target.checked)}
                      className="rounded text-blue-600"
                    />
                    <span>Tile watermark in a repeating pattern across the full page</span>
                  </label>
                </div>
              )}

              {/* 4. Page Numbers PDF */}
              {tool.id === 'page-numbers-pdf' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Position:</label>
                    <select
                      value={pageNumberPos}
                      onChange={(e) =>
                        setPageNumberPos(
                          e.target.value as
                            | 'bottom-center'
                            | 'bottom-right'
                            | 'bottom-left'
                            | 'top-right'
                            | 'top-center'
                            | 'top-left'
                        )
                      }
                      className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                    >
                      <option value="bottom-center">Bottom Center</option>
                      <option value="bottom-right">Bottom Right</option>
                      <option value="bottom-left">Bottom Left</option>
                      <option value="top-center">Top Center</option>
                      <option value="top-right">Top Right</option>
                      <option value="top-left">Top Left</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Format:</label>
                    <select
                      value={pageNumberFormat}
                      onChange={(e) => setPageNumberFormat(e.target.value as 'Page X of Y' | 'X / Y' | 'X')}
                      className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                    >
                      <option value="Page X of Y">Page X of Y</option>
                      <option value="X / Y">X / Y</option>
                      <option value="X">Simple Number (X)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Starting Number:</label>
                    <input
                      type="number"
                      min="1"
                      value={pageNumberStart}
                      onChange={(e) => setPageNumberStart(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Font Size: {pageNumberSize}pt</label>
                    <input
                      type="range"
                      min="8"
                      max="18"
                      step="1"
                      value={pageNumberSize}
                      onChange={(e) => setPageNumberSize(parseInt(e.target.value, 10))}
                      className="w-full accent-blue-500 mt-2"
                    />
                  </div>
                </div>
              )}

              {/* 5. Remove Pages */}
              {tool.id === 'remove-pages-pdf' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Pages or ranges to delete (e.g. 2, 4-6, 9){pdfPageCount ? ` — Total ${pdfPageCount} pages` : ''}:
                  </label>
                  <input
                    type="text"
                    value={pagesToRemoveStr}
                    onChange={(e) => setPagesToRemoveStr(e.target.value)}
                    className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                    placeholder="2, 4-6"
                  />
                </div>
              )}

              {/* 6. Metadata Editor */}
              {tool.id === 'pdf-metadata' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Document Title:</label>
                      <input
                        type="text"
                        disabled={metaWipeAll}
                        value={metaTitle}
                        onChange={(e) => setMetaTitle(e.target.value)}
                        className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white disabled:opacity-40"
                        placeholder="My Document"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Author Name:</label>
                      <input
                        type="text"
                        disabled={metaWipeAll}
                        value={metaAuthor}
                        onChange={(e) => setMetaAuthor(e.target.value)}
                        className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white disabled:opacity-40"
                        placeholder="Jane Doe"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Subject:</label>
                      <input
                        type="text"
                        disabled={metaWipeAll}
                        value={metaSubject}
                        onChange={(e) => setMetaSubject(e.target.value)}
                        className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white disabled:opacity-40"
                        placeholder="Document subject"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Keywords (comma separated):</label>
                      <input
                        type="text"
                        disabled={metaWipeAll}
                        value={metaKeywords}
                        onChange={(e) => setMetaKeywords(e.target.value)}
                        className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white disabled:opacity-40"
                        placeholder="invoice, 2026, finance"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-rose-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={metaWipeAll}
                      onChange={(e) => setMetaWipeAll(e.target.checked)}
                      className="rounded text-rose-500"
                    />
                    <span>Wipe ALL metadata tags (Title, Author, Subject, Keywords, Creator, Producer)</span>
                  </label>
                </div>
              )}

              {/* 7. Images to PDF / Camera Scan to PDF */}
              {(tool.id === 'images-to-pdf' || tool.id === 'scan-to-pdf') && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Page / Paper Size:</label>
                      <select
                        value={imgPdfSize}
                        onChange={(e) => setImgPdfSize(e.target.value as 'fit' | 'a4' | 'letter')}
                        className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                      >
                        <option value="fit">Fit to Image (Borderless)</option>
                        <option value="a4">A4 Standard</option>
                        <option value="letter">US Letter</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Margins:</label>
                      <select
                        value={imgPdfMargin}
                        onChange={(e) => setImgPdfMargin(parseInt(e.target.value, 10))}
                        className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                      >
                        <option value="0">No Margins (Borderless)</option>
                        <option value="10">Small Margin (10 pt)</option>
                        <option value="20">Standard Margin (20 pt)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Orientation:</label>
                      <select
                        value={imgPdfOrientation}
                        disabled={imgPdfSize === 'fit'}
                        onChange={(e) =>
                          setImgPdfOrientation(e.target.value as 'portrait' | 'landscape' | 'auto')
                        }
                        className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white disabled:opacity-40"
                      >
                        <option value="auto">Auto-detect per image</option>
                        <option value="portrait">Portrait</option>
                        <option value="landscape">Landscape</option>
                      </select>
                    </div>
                  </div>
                  {tool.id === 'scan-to-pdf' && (
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={scanEnhance}
                        onChange={(e) => setScanEnhance(e.target.checked)}
                        className="rounded text-emerald-500"
                      />
                      <span>Document Clarity Boost (Auto-contrast &amp; clean paper brightness)</span>
                    </label>
                  )}
                </div>
              )}

              {/* Lock PDF */}
              {tool.id === 'lock-pdf' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setLockMode('standard-pdf')}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        lockMode === 'standard-pdf'
                          ? 'bg-blue-600/20 border-blue-500 text-white'
                          : 'bg-slate-950 border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-bold">Standard Password PDF (.pdf)</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Opens natively in Chrome, Safari, Preview &amp; Adobe Reader with password prompt
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLockMode('vault')}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        lockMode === 'vault'
                          ? 'bg-purple-600/20 border-purple-500 text-white'
                          : 'bg-slate-950 border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-bold">AES-256-GCM Vault (.fileforge)</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Military-grade sealed container unlocked via FileForge Unlock PDF
                      </div>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Set Password:</label>
                      <input
                        type="password"
                        value={pdfPassword}
                        onChange={(e) => setPdfPassword(e.target.value)}
                        className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                        placeholder="Enter strong password"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Confirm Password:</label>
                      <input
                        type="password"
                        value={pdfPasswordConfirm}
                        onChange={(e) => setPdfPasswordConfirm(e.target.value)}
                        className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                        placeholder="Repeat password"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Unlock PDF */}
              {tool.id === 'unlock-pdf' && (
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-300">
                    Password (required for open-locked PDFs &amp; .fileforge vaults; leave blank for owner/print-restricted PDFs):
                  </label>
                  <input
                    type="password"
                    value={pdfPassword}
                    onChange={(e) => setPdfPassword(e.target.value)}
                    className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                    placeholder="Enter document password (if required)"
                  />
                  <p className="text-[11px] text-slate-400">
                    Decrypts password-protected PDFs and removes print/copy locks 100% locally.
                  </p>
                </div>
              )}

              {/* Reorder / Organize PDF */}
              {tool.id === 'reorder-pdf' && (
                <div className="space-y-3">
                  <PDFPageReorderGrid
                    files={files}
                    initialOrderStr={reorderOrderStr}
                    onOrderChange={handleReorderChange}
                  />
                </div>
              )}

              {/* PDF to Images */}
              {tool.id === 'pdf-to-images' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Image Format:</label>
                      <select
                        value={pdfToImgFormat}
                        onChange={(e) => setPdfToImgFormat(e.target.value as 'image/png' | 'image/jpeg')}
                        className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                      >
                        <option value="image/png">PNG (Lossless, Sharp Text)</option>
                        <option value="image/jpeg">JPG (Compact File Size)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Resolution Scale:</label>
                      <select
                        value={pdfToImgDpi}
                        onChange={(e) => setPdfToImgDpi(parseInt(e.target.value, 10))}
                        className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                      >
                        <option value="1">1x Standard (72 DPI)</option>
                        <option value="2">2x Crisp Retina (144 DPI)</option>
                        <option value="3">3x Ultra HD (216 DPI)</option>
                      </select>
                    </div>
                  </div>
                  {pdfToImgFormat === 'image/png' && (
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pdfToImgTransparent}
                        onChange={(e) => setPdfToImgTransparent(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      <span>Preserve transparent background (uncheck for clean white paper background)</span>
                    </label>
                  )}
                </div>
              )}

              {/* Crop Image */}
              {tool.id === 'crop-image' && (
                <div className="space-y-3">
                  <label className="block text-xs font-medium text-slate-300">Aspect Ratio Preset:</label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {[
                      { id: '1:1', label: '1:1 Square' },
                      { id: '16:9', label: '16:9 Wide' },
                      { id: '4:3', label: '4:3 Standard' },
                      { id: '9:16', label: '9:16 Story/Reel' },
                      { id: 'free', label: 'Original / Full' },
                    ].map((asp) => (
                      <button
                        key={asp.id}
                        type="button"
                        onClick={() => setCropAspect(asp.id as 'free' | '1:1' | '16:9' | '4:3' | '9:16')}
                        className={`py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                          cropAspect === asp.id
                            ? 'bg-blue-600 border-blue-500 text-white'
                            : 'bg-slate-950 border-white/10 text-slate-400 hover:text-white'
                        }`}
                      >
                        {asp.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Grayscale PDF */}
              {tool.id === 'grayscale-pdf' && (
                <div className="p-4 rounded-xl bg-slate-950/60 border border-white/10 space-y-1">
                  <h4 className="text-xs font-semibold text-white">Monochrome Black & White Optimization</h4>
                  <p className="text-[11px] text-slate-400">
                    Converts colored artwork, headers, diagrams, and text into clean grayscale off-thread using Web Workers.
                  </p>
                </div>
              )}

              {/* Compress PDF & Compress Image Options */}
              {(tool.id === 'compress-pdf' || tool.id === 'compress-image') && (
                <div className="space-y-3.5 p-4 rounded-2xl bg-slate-950/70 border border-white/10">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                      Compression Mode
                    </span>
                    <div className="flex bg-slate-900 p-0.5 rounded-lg border border-white/10 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setCompressMode('target')}
                        className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                          compressMode === 'target'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Target Size
                      </button>
                      <button
                        type="button"
                        onClick={() => setCompressMode('quality')}
                        className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                          compressMode === 'quality'
                            ? 'bg-blue-600/30 text-blue-300 border border-blue-500/30'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {tool.id === 'compress-pdf' ? 'Vector Preserving' : 'Quality %'}
                      </button>
                    </div>
                  </div>

                  {tool.id === 'compress-image' && (
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <label className="text-slate-300 font-medium">Output Format:</label>
                      <select
                        value={compressImgFormat}
                        onChange={(e) =>
                          setCompressImgFormat(e.target.value as 'auto' | 'image/webp' | 'image/jpeg' | 'image/png')
                        }
                        className="bg-slate-900 px-3 py-1.5 rounded-lg border border-white/15 text-xs text-white"
                      >
                        <option value="auto">Auto (Optimal per file)</option>
                        <option value="image/webp">WebP (Smallest size)</option>
                        <option value="image/jpeg">JPEG (Universal compatibility)</option>
                        <option value="image/png">PNG (Lossless transparency)</option>
                      </select>
                    </div>
                  )}

                  {compressMode === 'target' ? (
                    <div className="space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900/80 p-3 rounded-xl border border-white/10">
                        <div>
                          <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                            <span>Target Limit:</span>
                            <span className="text-emerald-400 font-mono text-sm font-bold">{targetKb} KB</span>
                            <span className="text-[10px] text-slate-400">({(targetKb / 1024).toFixed(2)} MB)</span>
                          </div>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            Preserves crisp vector text first when possible, then auto-calibrates DPI to fit strictly under {targetKb} KB.
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <label className="text-[11px] text-slate-400">Set KB:</label>
                          <input
                            type="number"
                            min="30"
                            max="50000"
                            step="10"
                            value={targetKbInput}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setTargetKbInput(raw);
                              const parsed = parseInt(raw, 10);
                              if (!Number.isNaN(parsed) && parsed >= 30) {
                                setTargetKb(Math.min(50000, parsed));
                              }
                              setTargetPreset('custom');
                            }}
                            onBlur={() => {
                              const parsed = parseInt(targetKbInput, 10);
                              applyTargetKb(Number.isNaN(parsed) ? 30 : parsed, 'custom');
                            }}
                            className="w-24 bg-slate-950 px-2.5 py-1.5 rounded-lg border border-white/20 text-xs text-white font-mono font-bold focus:border-emerald-500 focus:outline-none"
                          />
                          <span className="text-xs font-bold text-slate-400">KB</span>
                        </div>
                      </div>

                      <div className="space-y-1.5 px-1">
                        <div className="flex justify-between text-[11px] text-slate-400">
                          <span>50 KB (High Shrink)</span>
                          <span className="text-emerald-400 font-mono font-medium">{targetKb} KB</span>
                          <span>2,000 KB (2 MB)</span>
                        </div>
                        <input
                          type="range"
                          min="50"
                          max="2000"
                          step="5"
                          value={Math.min(targetKb, 2000)}
                          onChange={(e) => {
                            applyTargetKb(parseInt(e.target.value, 10), 'custom');
                          }}
                          className="w-full accent-emerald-500 cursor-pointer"
                        />
                      </div>

                      <div>
                        <span className="text-[10px] font-semibold tracking-wider uppercase text-slate-400 block mb-1.5">
                          Quick Presets
                        </span>
                        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-1.5">
                          {[
                            { id: '950kb', kb: 950, label: '950 KB', desc: '< 1 MB' },
                            { id: '900kb', kb: 900, label: '900 KB', desc: 'Exact' },
                            { id: '800kb', kb: 800, label: '800 KB', desc: 'Crisp' },
                            { id: '600kb', kb: 600, label: '600 KB', desc: 'Standard' },
                            { id: '500kb', kb: 500, label: '500 KB', desc: 'Forms' },
                            { id: '300kb', kb: 300, label: '300 KB', desc: 'Compact' },
                            { id: '150kb', kb: 150, label: '150 KB', desc: 'Govt Portal' },
                          ].map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => applyTargetKb(preset.kb, preset.id as TargetPreset)}
                              className={`p-2 rounded-xl border text-center transition flex flex-col items-center justify-center cursor-pointer ${
                                targetPreset === preset.id || targetKb === preset.kb
                                  ? 'bg-emerald-500/20 border-emerald-500 text-white shadow-lg shadow-emerald-500/10'
                                  : 'bg-slate-900/60 border-white/10 text-slate-400 hover:text-white hover:border-white/20'
                              }`}
                            >
                              <span className="text-xs font-bold text-white">{preset.label}</span>
                              <span className="text-[10px] text-slate-400">{preset.desc}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-white/5">
                        <span className="text-slate-400">
                          {files[0]
                            ? `Original: ${(files[0].size / 1024).toFixed(0)} KB (${(files[0].size / (1024 * 1024)).toFixed(2)} MB)`
                            : 'Multi-pass verification:'}
                        </span>
                        <span className="text-emerald-400 font-medium flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" />
                          Strictly capped under {targetKb} KB
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="flex justify-between text-xs text-slate-300 mb-1.5">
                        <span>Quality: {imgQuality}%</span>
                        <span className="text-emerald-400">
                          {imgQuality < 50 ? 'Maximum Shrink' : imgQuality < 80 ? 'Balanced' : 'High Quality'}
                        </span>
                      </div>
                      <input
                        type="range"
                        min="10"
                        max="95"
                        step="5"
                        value={imgQuality}
                        onChange={(e) => setImgQuality(parseInt(e.target.value, 10))}
                        className="w-full accent-emerald-500"
                      />
                      {tool.id === 'compress-pdf' && (
                        <p className="text-[10px] text-slate-400 mt-1.5 flex items-center gap-1">
                          <Info className="w-3 h-3 text-blue-400" />
                          Optimizes embedded images &amp; stream objects while keeping 100% selectable vector text.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 9. Convert Image */}
              {tool.id === 'convert-image' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Target Format:</label>
                    <select
                      value={targetFormat}
                      onChange={(e) =>
                        setTargetFormat(e.target.value as 'image/jpeg' | 'image/png' | 'image/webp')
                      }
                      className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                    >
                      <option value="image/webp">WebP (Modern, Lightest)</option>
                      <option value="image/png">PNG (Lossless, Transparent)</option>
                      <option value="image/jpeg">JPG / JPEG (Standard)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Quality: {imgQuality}%</label>
                    <input
                      type="range"
                      min="20"
                      max="100"
                      step="5"
                      value={imgQuality}
                      onChange={(e) => setImgQuality(parseInt(e.target.value, 10))}
                      className="w-full accent-blue-500"
                    />
                  </div>
                </div>
              )}

              {/* 10. Resize Image */}
              {tool.id === 'resize-image' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex gap-4">
                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="radio"
                          checked={resizeMode === 'percent'}
                          onChange={() => setResizeMode('percent')}
                          className="text-blue-600"
                        />
                        <span>Percentage Scale</span>
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="radio"
                          checked={resizeMode === 'exact'}
                          onChange={() => setResizeMode('exact')}
                          className="text-blue-600"
                        />
                        <span>Exact Pixels (W x H)</span>
                      </label>
                    </div>
                    {imageOrigDims && (
                      <span className="text-[11px] font-mono text-slate-400">
                        Original: {imageOrigDims.width} × {imageOrigDims.height}px
                      </span>
                    )}
                  </div>

                  {resizeMode === 'percent' ? (
                    <div>
                      <div className="flex justify-between text-xs text-slate-300 mb-1">
                        <span>Scale: {scalePercent}%</span>
                      </div>
                      <input
                        type="range"
                        min="10"
                        max="200"
                        step="5"
                        value={scalePercent}
                        onChange={(e) => setScalePercent(parseInt(e.target.value, 10))}
                        className="w-full accent-blue-500"
                      />
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-300 mb-1">Width (px):</label>
                          <input
                            type="number"
                            min="1"
                            value={resizeWidth}
                            onChange={(e) => {
                              const nextW = Math.max(1, parseInt(e.target.value, 10) || 1);
                              setResizeWidth(nextW);
                              if (maintainAspect && imageOrigDims) {
                                setResizeHeight(Math.max(1, Math.round((nextW * imageOrigDims.height) / imageOrigDims.width)));
                              }
                            }}
                            className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-300 mb-1">Height (px):</label>
                          <input
                            type="number"
                            min="1"
                            value={resizeHeight}
                            onChange={(e) => {
                              const nextH = Math.max(1, parseInt(e.target.value, 10) || 1);
                              setResizeHeight(nextH);
                              if (maintainAspect && imageOrigDims) {
                                setResizeWidth(Math.max(1, Math.round((nextH * imageOrigDims.width) / imageOrigDims.height)));
                              }
                            }}
                            className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                          />
                        </div>
                      </div>
                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={maintainAspect}
                          onChange={(e) => setMaintainAspect(e.target.checked)}
                          className="rounded text-blue-600"
                        />
                        <span>Lock Aspect Ratio</span>
                      </label>
                    </div>
                  )}
                </div>
              )}

              {/* SVG to PNG Scale Selector */}
              {tool.id === 'svg-to-png' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-2">Retina Output Scale:</label>
                  <div className="grid grid-cols-3 gap-2">
                    {[1, 2, 4].map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => setSvgScale(sc)}
                        className={`py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                          svgScale === sc
                            ? 'bg-blue-600 border-blue-500 text-white'
                            : 'bg-slate-950 border-white/10 text-slate-400 hover:text-white'
                        }`}
                      >
                        {sc}x {sc === 1 ? '(Standard)' : sc === 2 ? '(Retina)' : '(Ultra HD)'}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Excel to CSV Sheet Picker */}
              {tool.id === 'excel-to-csv' && excelSheets.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Select Worksheet ({excelSheets.length} found):
                  </label>
                  <select
                    value={excelSheetChoice === 'all' ? 'all' : String(excelSheetChoice)}
                    onChange={(e) =>
                      setExcelSheetChoice(e.target.value === 'all' ? 'all' : parseInt(e.target.value, 10))
                    }
                    className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                  >
                    {excelSheets.map((name, idx) => (
                      <option key={idx} value={idx}>
                        Sheet {idx + 1}: {name}
                      </option>
                    ))}
                    {excelSheets.length > 1 && <option value="all">All Sheets (Export as ZIP)</option>}
                  </select>
                </div>
              )}

              {/* 11. Image Filters */}
              {tool.id === 'image-filters' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-2">Artistic Preset:</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'grayscale', label: 'Grayscale' },
                      { id: 'sepia', label: 'Warm Sepia' },
                      { id: 'invert', label: 'Dark Invert' },
                      { id: 'noir', label: 'Film Noir' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFilterType(f.id as 'grayscale' | 'sepia' | 'invert' | 'noir')}
                        className={`py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                          filterType === f.id
                            ? 'bg-blue-600 border-blue-500 text-white'
                            : 'bg-slate-950 border-white/10 text-slate-400 hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 12. Blur / Pixelate */}
              {tool.id === 'blur-image' && (
                <div className="space-y-4">
                  <div className="flex gap-4">
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="radio"
                        checked={blurMode === 'blur'}
                        onChange={() => setBlurMode('blur')}
                        className="text-blue-600"
                      />
                      <span>Gaussian Blur</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="radio"
                        checked={blurMode === 'pixelate'}
                        onChange={() => setBlurMode('pixelate')}
                        className="text-blue-600"
                      />
                      <span>Retro Pixelate</span>
                    </label>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Intensity: {blurIntensity}
                    </label>
                    <input
                      type="range"
                      min="3"
                      max="40"
                      step="1"
                      value={blurIntensity}
                      onChange={(e) => setBlurIntensity(parseInt(e.target.value, 10))}
                      className="w-full accent-blue-500"
                    />
                  </div>
                </div>
              )}

              {/* 13. Text to PDF */}
              {tool.id === 'text-to-pdf' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Font Family:</label>
                      <select
                        value={textFontFamily}
                        onChange={(e) =>
                          setTextFontFamily(e.target.value as 'Helvetica' | 'Courier' | 'TimesRoman')
                        }
                        className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                      >
                        <option value="Helvetica">Helvetica (Sans-serif)</option>
                        <option value="Courier">Courier (Monospace)</option>
                        <option value="TimesRoman">Times Roman (Serif)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Font Size: {textFontSize}pt</label>
                      <input
                        type="range"
                        min="8"
                        max="16"
                        value={textFontSize}
                        onChange={(e) => setTextFontSize(parseInt(e.target.value, 10))}
                        className="w-full accent-blue-500 mt-2"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer sm:pt-5">
                      <input
                        type="checkbox"
                        checked={textLineNumbers}
                        onChange={(e) => setTextLineNumbers(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      <span>Include Line Numbers</span>
                    </label>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Text Content:</label>
                    <textarea
                      rows={6}
                      value={plainTextInput}
                      onChange={(e) => setPlainTextInput(e.target.value)}
                      className="w-full bg-slate-950 p-3 rounded-xl border border-white/15 text-xs text-white font-mono"
                    />
                  </div>
                </div>
              )}

              {/* 14. Markdown to PDF */}
              {tool.id === 'markdown-to-pdf' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Markdown Editor:</label>
                  <textarea
                    rows={7}
                    value={markdownInput}
                    onChange={(e) => setMarkdownInput(e.target.value)}
                    className="w-full bg-slate-950 p-3 rounded-xl border border-white/15 text-xs text-white font-mono"
                  />
                </div>
              )}

              {/* 15. JSON & CSV Bi-directional Converter */}
              {tool.id === 'json-to-csv' && (
                <div className="space-y-3">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setJsonCsvDirection('json-to-csv')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        jsonCsvDirection === 'json-to-csv'
                          ? 'bg-blue-600 border-blue-500 text-white'
                          : 'bg-slate-950 border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      JSON → CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => setJsonCsvDirection('csv-to-json')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        jsonCsvDirection === 'csv-to-json'
                          ? 'bg-blue-600 border-blue-500 text-white'
                          : 'bg-slate-950 border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      CSV → JSON
                    </button>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      {jsonCsvDirection === 'json-to-csv' ? 'JSON Array of Objects:' : 'CSV Input Data:'}
                    </label>
                    <textarea
                      rows={6}
                      value={jsonInput}
                      onChange={(e) => setJsonInput(e.target.value)}
                      className="w-full bg-slate-950 p-3 rounded-xl border border-white/15 text-xs text-white font-mono"
                    />
                  </div>
                </div>
              )}

              {/* Compress Any File */}
              {tool.id === 'compress-files' && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-2">Compression Engine & Format:</label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {[
                        { id: 'zip', label: 'Ultra ZIP Archive (.zip)', desc: 'Standard DEFLATE up to Level 9' },
                        { id: 'gzip', label: 'GZIP Stream (.gz)', desc: 'Web standard stream compression' },
                        { id: 'smart', label: 'Smart Auto-Optimizer', desc: 'Detects PDF/Image/Data type' },
                      ].map((fmt) => (
                        <button
                          key={fmt.id}
                          type="button"
                          onClick={() => setFileCompressionFormat(fmt.id as 'zip' | 'gzip' | 'smart')}
                          className={`p-3 rounded-xl text-left border transition cursor-pointer ${
                            fileCompressionFormat === fmt.id
                              ? 'bg-blue-600/20 border-blue-500 text-white'
                              : 'bg-slate-950 border-white/10 text-slate-400 hover:text-white'
                          }`}
                        >
                          <div className="text-xs font-semibold text-white">{fmt.label}</div>
                          <div className="text-[10px] text-slate-400 mt-0.5">{fmt.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {fileCompressionFormat === 'smart' && (
                    <div className="space-y-3.5 p-3.5 rounded-xl bg-slate-900/60 border border-white/10">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                            Target File Size: <span className="text-emerald-400 font-mono font-bold">{targetKb} KB</span>
                          </span>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            PDFs &amp; images adaptively calibrate to reach this target with maximum clarity.
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min="30"
                            max="50000"
                            step="10"
                            value={targetKbInput}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setTargetKbInput(raw);
                              const parsed = parseInt(raw, 10);
                              if (!Number.isNaN(parsed) && parsed >= 30) {
                                setTargetKb(Math.min(50000, parsed));
                              }
                              setTargetPreset('custom');
                            }}
                            onBlur={() => {
                              const parsed = parseInt(targetKbInput, 10);
                              applyTargetKb(Number.isNaN(parsed) ? 30 : parsed, 'custom');
                            }}
                            className="w-20 bg-slate-950 px-2 py-1 rounded-lg border border-white/20 text-xs text-white font-mono font-bold"
                          />
                          <span className="text-xs text-slate-400 font-semibold">KB</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-1.5">
                        {[
                          { id: '950kb', kb: 950, label: '950 KB' },
                          { id: '900kb', kb: 900, label: '900 KB' },
                          { id: '800kb', kb: 800, label: '800 KB' },
                          { id: '600kb', kb: 600, label: '600 KB' },
                          { id: '500kb', kb: 500, label: '500 KB' },
                          { id: '300kb', kb: 300, label: '300 KB' },
                          { id: '150kb', kb: 150, label: '150 KB' },
                        ].map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => applyTargetKb(preset.kb, preset.id as TargetPreset)}
                            className={`py-1.5 rounded-lg border text-center transition text-xs font-semibold cursor-pointer ${
                              targetPreset === preset.id || targetKb === preset.kb
                                ? 'bg-emerald-500/20 border-emerald-500 text-white'
                                : 'bg-slate-950 border-white/10 text-slate-400 hover:text-white'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {fileCompressionFormat !== 'smart' && (
                    <div>
                      <div className="flex justify-between text-xs text-slate-300 mb-1">
                        <span>
                          Compression Strength:{' '}
                          {fileCompressionLevel === 9
                            ? 'Maximum Shrinkage (Level 9)'
                            : fileCompressionLevel >= 6
                            ? 'Balanced (Level 6)'
                            : 'Fast (Level 1)'}
                        </span>
                      </div>
                      <input
                        type="range"
                        min="1"
                        max="9"
                        step="1"
                        value={fileCompressionLevel}
                        onChange={(e) => setFileCompressionLevel(parseInt(e.target.value, 10))}
                        className="w-full accent-blue-500"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* 16. QR Code Studio */}
              {tool.id === 'qr-code-studio' && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">QR Code Content (URL or Text):</label>
                    <input
                      type="text"
                      value={qrText}
                      onChange={(e) => setQrText(e.target.value)}
                      className="w-full bg-slate-950 px-3 py-2 rounded-xl border border-white/15 text-xs text-white"
                      placeholder="https://yourwebsite.com"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Foreground Color:</label>
                      <input
                        type="color"
                        value={qrDark}
                        onChange={(e) => setQrDark(e.target.value)}
                        className="w-full h-9 rounded-lg bg-transparent cursor-pointer"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Background Color:</label>
                      <input
                        type="color"
                        value={qrLight}
                        onChange={(e) => setQrLight(e.target.value)}
                        className="w-full h-9 rounded-lg bg-transparent cursor-pointer"
                      />
                    </div>
                  </div>

                  {qrPreview && (
                    <div className="p-4 rounded-xl bg-slate-950 flex flex-col items-center justify-center gap-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={qrPreview.png}
                        alt="QR Code Preview"
                        className="w-48 h-48 rounded-lg shadow-lg border border-white/10"
                      />
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-400">Live Interactive Preview</span>
                        <button
                          type="button"
                          onClick={() => {
                            const svgBlob = new Blob([qrPreview.svg], { type: 'image/svg+xml;charset=utf-8' });
                            const url = URL.createObjectURL(svgBlob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = 'qrcode.svg';
                            a.click();
                            setTimeout(() => URL.revokeObjectURL(url), 1000);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-cyan-300 transition cursor-pointer"
                        >
                          Download SVG
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 17. Password Generator */}
              {tool.id === 'password-generator' && (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-slate-950 border border-white/10 flex items-center justify-between gap-3">
                    <span className="font-mono text-base sm:text-lg font-bold text-cyan-400 select-all break-all">
                      {generatedPass}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(generatedPass, 'pass')}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 transition shrink-0 cursor-pointer"
                    >
                      {copiedKey === 'pass' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === 'pass' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Length: {passLength} characters
                    </label>
                    <input
                      type="range"
                      min="8"
                      max="48"
                      value={passLength}
                      onChange={(e) => setPassLength(parseInt(e.target.value, 10))}
                      className="w-full accent-blue-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-300">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={passUpper}
                        onChange={(e) => setPassUpper(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      <span>Uppercase (A-Z)</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={passLower}
                        onChange={(e) => setPassLower(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      <span>Lowercase (a-z)</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={passNumbers}
                        onChange={(e) => setPassNumbers(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      <span>Numbers (0-9)</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={passSymbols}
                        onChange={(e) => setPassSymbols(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      <span>Special Symbols (!@#$)</span>
                    </label>
                  </div>
                </div>
              )}

              {/* 18. Text Diff Compare */}
              {tool.id === 'text-diff' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Original Text:</label>
                    <textarea
                      rows={6}
                      value={diffTextA}
                      onChange={(e) => setDiffTextA(e.target.value)}
                      className="w-full bg-slate-950 p-2.5 rounded-xl border border-white/15 text-xs text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Modified Text:</label>
                    <textarea
                      rows={6}
                      value={diffTextB}
                      onChange={(e) => setDiffTextB(e.target.value)}
                      className="w-full bg-slate-950 p-2.5 rounded-xl border border-white/15 text-xs text-white font-mono"
                    />
                  </div>
                </div>
              )}

              {/* Universal Action Execute Button */}
              <div className="pt-4">
                <button
                  type="button"
                  onClick={handleProcess}
                  disabled={
                    tool.maxFiles > 0 &&
                    files.length === 0 &&
                    !(tool.id === 'reorder-pdf' && reorderPagePlans.length > 0) &&
                    !['text-to-pdf', 'markdown-to-pdf', 'json-to-csv', 'text-diff'].includes(tool.id)
                  }
                  className="w-full py-3.5 px-6 rounded-[100px] bg-[#f3f2ee] hover:bg-[#7dd3fc] disabled:opacity-40 disabled:cursor-not-allowed text-[#060609] font-bold text-sm shadow-[0_14px_34px_-12px_rgba(125,211,252,0.45)] flex items-center justify-center gap-2 transition-all duration-250 hover:scale-[1.01] active:scale-[0.99] cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {tool.id === 'reorder-pdf' && reorderPagePlans.length > 0
                      ? `${tool.actionLabel} (${reorderPagePlans.length} Page${reorderPagePlans.length === 1 ? '' : 's'})`
                      : `${tool.actionLabel}${files.length > 1 ? ` (${files.length} Files • Batch)` : ''}`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const ToolRunner: React.FC<ToolRunnerProps> = ({ tool }) => {
  if (tool.id === 'ocr-extract-text') {
    return <ClientSideOCRScanner />;
  }
  if (tool.id === 'batch-pipeline') {
    return <BatchPipelineStudio />;
  }
  if (tool.slug === 'fraud-detector' || tool.id === 'fraud-detector') {
    return <FraudDetectorWorkspace />;
  }
  return <StandardToolRunner tool={tool} />;
};
