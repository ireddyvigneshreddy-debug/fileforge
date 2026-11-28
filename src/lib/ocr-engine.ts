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

export async function runClientSideOCR(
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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let tesseractWorker: any = null;

  const ensureTesseractWorker = async () => {
    if (tesseractWorker) return tesseractWorker;
    options.onProgress?.(12, `Loading Tesseract WASM engine (${lang})...`);
    const { createWorker } = await import('tesseract.js');
    tesseractWorker = await createWorker(lang, 1, {
      logger: (m) => {
        if (m.status === 'loading tesseract core') {
          options.onProgress?.(16, 'Loading Tesseract WASM core...');
        } else if (m.status === 'loading language traineddata') {
          options.onProgress?.(22, `Loading ${lang} character dictionary...`);
        }
      },
    });
    return tesseractWorker;
  };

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

      const canvas = document.createElement('canvas');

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
  } finally {
    notifyProcessingActivity(false);
    if (tesseractWorker) {
      try {
        await tesseractWorker.terminate();
      } catch {
        // ignore
      }
    }
    if (pdfDoc) {
      await destroyPdfDocument(pdfDoc);
    }
  }
}
