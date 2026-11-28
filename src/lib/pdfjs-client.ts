'use client';

let pdfjsPromise: Promise<typeof import('pdfjs-dist/build/pdf.mjs')> | null = null;

/**
 * Loads and configures pdfjs-dist once with local worker, CMaps, Standard Fonts, and WASM decoders.
 * Works 100% offline with zero external CDN latency.
 */
export async function getPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist/build/pdf.mjs').then((pdfjs) => {
      if (typeof window !== 'undefined') {
        const origin = window.location.origin;
        pdfjs.GlobalWorkerOptions.workerSrc = `${origin}/pdf.worker.min.mjs`;
      }
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

export interface OpenPdfOptions {
  password?: string;
}

/**
 * Opens a PDF document safely with a defensive byte copy (so worker transfer never detaches caller buffers)
 * and local CMap / standard font / WASM assets.
 */
export async function openPdfDocument(
  data: ArrayBuffer | Uint8Array,
  options: OpenPdfOptions = {}
) {
  const pdfjs = await getPdfJs();
  const safeCopy =
    data instanceof ArrayBuffer
      ? new Uint8Array(data.slice(0))
      : new Uint8Array(data);

  const isBrowser = typeof window !== 'undefined';
  const origin = isBrowser ? window.location.origin : '';

  const loadingTask = pdfjs.getDocument({
    data: safeCopy,
    password: options.password,
    cMapUrl: isBrowser ? `${origin}/pdfjs/cmaps/` : undefined,
    cMapPacked: true,
    standardFontDataUrl: isBrowser ? `${origin}/pdfjs/standard_fonts/` : undefined,
    wasmUrl: isBrowser ? `${origin}/pdfjs/wasm/` : undefined,
    verbosity: 0,
  });

  const doc = await loadingTask.promise;
  return { pdfjs, doc, loadingTask };
}

/**
 * Safely cleans up and destroys a PDF.js document + underlying worker transport across v5/v6 APIs.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function destroyPdfDocument(doc: any): Promise<void> {
  if (!doc) return;
  try {
    if (typeof doc.cleanup === 'function') {
      await doc.cleanup();
    }
  } catch {
    // ignore cleanup errors
  }
  try {
    if (doc.loadingTask && typeof doc.loadingTask.destroy === 'function') {
      await doc.loadingTask.destroy();
    } else if (typeof doc.destroy === 'function') {
      await doc.destroy();
    }
  } catch {
    // ignore destroy errors
  }
}

/**
 * Yields back to the browser event loop so UI progress updates, cancel clicks, and animations remain responsive.
 */
export function yieldToMain(): Promise<void> {
  if (typeof globalThis !== 'undefined') {
    const nav = globalThis as unknown as { scheduler?: { yield?: () => Promise<void> } };
    if (nav.scheduler && typeof nav.scheduler.yield === 'function') {
      return nav.scheduler.yield();
    }
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Broadcasts heavy processing activity so ambient background animations can pause and dedicate 100% CPU/GPU to the tool.
 */
export function notifyProcessingActivity(active: boolean) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('fileforge:processing', { detail: { active } }));
  }
}
