'use client';

import { openPdfDocument, destroyPdfDocument, yieldToMain, notifyProcessingActivity } from './pdfjs-client';

export interface OCRResult {
  text: string;
  confidence: number;
  wordCount: number;
  lineCount: number;
  pageCount: number;
  fileName: string;
}

export interface OCROptions {
  language?: string; // default 'eng'
  preferEmbeddedPdfText?: boolean; // default true
  onProgress?: (percent: number, status: string) => void;
  signal?: AbortSignal;
}

// Managed singleton Tesseract worker with concurrency mutex & idle auto-termination
// so repeated OCR runs are instant, never spawn overlapping 200MB workers, and release RAM when idle.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let sharedWorker: any = null;
let sharedWorkerLang: string | null = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let sharedWorkerInitPromise: Promise<any> | null = null;
let activeProgressCb: ((percent: number, status: string) => void) | null = null;
let activeLangForLogger = 'eng';
let idleTerminateTimer: ReturnType<typeof setTimeout> | null = null;
let ocrJobQueue: Promise<void> = Promise.resolve();

export async function terminateOcrWorker(): Promise<void> {
  if (idleTerminateTimer) {
    clearTimeout(idleTerminateTimer);
    idleTerminateTimer = null;
  }
  const pending = sharedWorkerInitPromise;
  sharedWorkerInitPromise = null;
  const w = sharedWorker;
  sharedWorker = null;
  sharedWorkerLang = null;

  if (w) {
    try {
      await w.terminate();
    } catch {
      // ignore
    }
  } else if (pending) {
    try {
      const resolved = await pending;
      await resolved?.terminate?.();
    } catch {
      // ignore
    }
  }
}

function scheduleIdleTerminate() {
  if (idleTerminateTimer) {
    clearTimeout(idleTerminateTimer);
  }
  idleTerminateTimer = setTimeout(() => {
    void terminateOcrWorker();
  }, 60_000);
}

async function acquireTesseractWorker(
  lang: string,
  onProgress?: (percent: number, status: string) => void,
  signal?: AbortSignal
) {
  signal?.throwIfAborted();
  if (idleTerminateTimer) {
    clearTimeout(idleTerminateTimer);
    idleTerminateTimer = null;
  }

  activeProgressCb = onProgress ?? null;
  activeLangForLogger = lang;

  if (sharedWorker && sharedWorkerLang === lang) {
    return sharedWorker;
  }

  // Language changed or stale init: terminate prior worker first
  if (sharedWorker || sharedWorkerInitPromise) {
    await terminateOcrWorker();
    signal?.throwIfAborted();
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const useLocalEng = lang === 'eng' && Boolean(origin);

  const initPromise = (async () => {
    onProgress?.(12, `Loading Tesseract WASM engine (${lang})...`);
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker(lang, 1, {
      workerPath: origin ? `${origin}/tesseract/worker.min.js` : undefined,
      corePath: origin ? `${origin}/tesseract` : undefined,
      langPath: useLocalEng ? `${origin}/tesseract/lang` : undefined,
      logger: (m) => {
        if (m.status === 'loading tesseract core') {
          activeProgressCb?.(16, 'Loading Tesseract WASM core...');
        } else if (m.status === 'loading language traineddata') {
          activeProgressCb?.(22, `Loading ${activeLangForLogger} character dictionary...`);
        }
      },
    });
    return worker;
  })();

  sharedWorkerInitPromise = initPromise;
  try {
    const worker = await initPromise;
    // If cancelled or replaced during init, clean up instead of leaking
    if (sharedWorkerInitPromise !== initPromise || signal?.aborted) {
      await worker.terminate().catch(() => {});
      signal?.throwIfAborted();
      throw new DOMException('OCR worker initialization superseded', 'AbortError');
    }
    sharedWorker = worker;
    sharedWorkerLang = lang;
    sharedWorkerInitPromise = null;
    return worker;
  } catch (err) {
    if (sharedWorkerInitPromise === initPromise) {
      sharedWorkerInitPromise = null;
    }
    throw err;
  }
}

export async function runClientSideOCR(
  file: File,
  options: OCROptions = {}
): Promise<OCRResult> {
  // Serialize OCR jobs so overlapping/cancelled scans never contend for WASM heap
  const prev = ocrJobQueue;
  let releaseQueue!: () => void;
  ocrJobQueue = new Promise<void>((resolve) => {
    releaseQueue = resolve;
  });

  try {
    await prev;
    return await executeClientSideOCR(file, options);
  } finally {
    releaseQueue();
  }
}

async function executeClientSideOCR(
  file: File,
  options: OCROptions = {}
): Promise<OCRResult> {
  options.signal?.throwIfAborted();
  const lang = options.language || 'eng';
  const preferEmbedded = options.preferEmbeddedPdfText !== false;
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  notifyProcessingActivity(true);
  options.onProgress?.(5, 'Initializing OCR engine...');

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pdfDoc: any = null;
  let canvas: HTMLCanvasElement | null = null;
  let aborted = false;

  const ensureTesseractWorker = () =>
    acquireTesseractWorker(lang, options.onProgress, options.signal);

  try {
    if (isPdf) {
      const buffer = await file.arrayBuffer();
      options.signal?.throwIfAborted();
      const opened = await openPdfDocument(buffer);
      pdfDoc = opened.doc;

      const numPages: number = pdfDoc.numPages;
      const pageTexts: string[] = [];
      let totalConfidence = 0;
      let confidencePages = 0;

      canvas = document.createElement('canvas');

      for (let p = 1; p <= numPages; p++) {
        options.signal?.throwIfAborted();
        const basePct = Math.round(25 + ((p - 1) / numPages) * 70);
        options.onProgress?.(basePct, `Scanning PDF page ${p} of ${numPages}...`);

        const page = await pdfDoc.getPage(p);
        try {
          let extractedPageText = '';

          // Check native embedded text first if enabled (fast path for hybrid/digital PDFs)
          if (preferEmbedded) {
            const tc = await page.getTextContent();
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const items = (tc.items || []) as any[];
            const lines: string[] = [];
            let currentLine = '';
            let lastY: number | null = null;
            for (const item of items) {
              if (!item.str) continue;
              const y = item.transform?.[5];
              if (lastY !== null && y !== undefined && Math.abs(y - lastY) > 4) {
                if (currentLine.trim()) lines.push(currentLine.trim());
                currentLine = item.str;
              } else {
                currentLine += (currentLine && !currentLine.endsWith(' ') && !item.str.startsWith(' ') ? ' ' : '') + item.str;
              }
              if (y !== undefined) lastY = y;
            }
            if (currentLine.trim()) lines.push(currentLine.trim());
            const candidate = lines.join('\n').trim();
            if (candidate.replace(/\s+/g, '').length >= 20) {
              extractedPageText = candidate;
              totalConfidence += 99;
              confidencePages++;
            }
          }

          // Fallback to full Tesseract OCR on scanned / image-based page
          if (!extractedPageText) {
            const worker = await ensureTesseractWorker();
            options.signal?.throwIfAborted();
            options.onProgress?.(basePct, `Running Neural OCR on page ${p} of ${numPages}...`);

            const baseVp = page.getViewport({ scale: 1.0 });
            const maxDim = Math.max(baseVp.width, baseVp.height);
            const scale = Math.min(2.2, 2200 / Math.max(1, maxDim));
            const viewport = page.getViewport({ scale });

            canvas.width = Math.max(1, Math.floor(viewport.width));
            canvas.height = Math.max(1, Math.floor(viewport.height));
            const ctx = canvas.getContext('2d', { alpha: false });
            if (!ctx) throw new Error('Canvas rendering context unavailable');

            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            await page.render({ canvas, canvasContext: ctx, viewport, background: '#ffffff' } as any).promise;

            const result = await worker.recognize(canvas);
            extractedPageText = (result.data?.text || '').trim();
            totalConfidence += Math.round(result.data?.confidence || 85);
            confidencePages++;
          }

          if (numPages > 1) {
            pageTexts.push(`--- Page ${p} ---\n${extractedPageText}`);
          } else {
            pageTexts.push(extractedPageText);
          }
        } finally {
          page.cleanup();
        }

        await yieldToMain();
      }

      const fullText = pageTexts.join('\n\n').trim();
      const confidence = confidencePages > 0 ? Math.round(totalConfidence / confidencePages) : 90;
      const words = fullText ? fullText.split(/\s+/).filter(Boolean) : [];
      const lines = fullText ? fullText.split(/\n+/).filter(Boolean) : [];

      options.onProgress?.(100, 'OCR text extraction complete!');
      return {
        text: fullText,
        confidence,
        wordCount: words.length,
        lineCount: lines.length,
        pageCount: numPages,
        fileName: file.name,
      };
    } else {
      // Single Image OCR
      const worker = await ensureTesseractWorker();
      options.signal?.throwIfAborted();
      const imageUrl = URL.createObjectURL(file);
      try {
        options.onProgress?.(45, 'Processing visual features & glyph segmentation...');
        const result = await worker.recognize(imageUrl);
        const text = (result.data?.text || '').trim();
        const confidence = Math.round(result.data?.confidence || 88);
        const words = text ? text.split(/\s+/).filter(Boolean) : [];
        const lines = text ? text.split(/\n+/).filter(Boolean) : [];

        options.onProgress?.(100, 'OCR text extraction complete!');
        return {
          text,
          confidence,
          wordCount: words.length,
          lineCount: lines.length,
          pageCount: 1,
          fileName: file.name,
        };
      } finally {
        URL.revokeObjectURL(imageUrl);
      }
    }
  } catch (err) {
    if (options.signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      aborted = true;
    }
    throw err;
  } finally {
    notifyProcessingActivity(false);
    activeProgressCb = null;
    if (canvas) {
      canvas.width = 1;
      canvas.height = 1;
      canvas = null;
    }
    if (aborted) {
      await terminateOcrWorker();
    } else if (sharedWorker) {
      scheduleIdleTerminate();
    }
    if (pdfDoc) {
      await destroyPdfDocument(pdfDoc);
    }
  }
}
