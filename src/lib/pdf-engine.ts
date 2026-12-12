import { PDFDocument, PDFName, PDFNumber, PDFRawStream, rgb, degrees, StandardFonts } from 'pdf-lib';
import JSZip from 'jszip';
import { sanitizeForPdf } from './document-engine';
import { CompressionWorkerBridge, EncodeTaskResult } from './compression-worker';
import { openPdfDocument, destroyPdfDocument, yieldToMain, notifyProcessingActivity } from './pdfjs-client';
import { encryptPdfStandard, isPdfEncryptedBytes } from './pdf-security';

// Helper to convert File to ArrayBuffer
export async function fileToArrayBuffer(file: File): Promise<ArrayBuffer> {
  return await file.arrayBuffer();
}

/**
 * Parse JPEG APP1 EXIF Orientation tag (1..8) without external dependencies.
 */
function readJpegExifOrientation(bytes: Uint8Array): number {
  if (bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segLen < 2 || offset + 2 + segLen > bytes.length) break;

    if (marker === 0xe1 && segLen >= 16) {
      // Check "Exif\0\0"
      if (
        bytes[offset + 4] === 0x45 &&
        bytes[offset + 5] === 0x78 &&
        bytes[offset + 6] === 0x69 &&
        bytes[offset + 7] === 0x66 &&
        bytes[offset + 8] === 0x00 &&
        bytes[offset + 9] === 0x00
      ) {
        const tiff = offset + 10;
        const littleEndian = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49;
        const readU16 = (p: number) =>
          littleEndian ? bytes[p] | (bytes[p + 1] << 8) : (bytes[p] << 8) | bytes[p + 1];
        const readU32 = (p: number) =>
          littleEndian
            ? (bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24)) >>> 0
            : ((bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3]) >>> 0;

        if (tiff + 8 <= bytes.length) {
          const ifdOffset = readU32(tiff + 4);
          const ifdPos = tiff + ifdOffset;
          if (ifdPos + 2 <= bytes.length) {
            const count = readU16(ifdPos);
            for (let i = 0; i < count; i++) {
              const entry = ifdPos + 2 + i * 12;
              if (entry + 12 > bytes.length) break;
              const tag = readU16(entry);
              if (tag === 0x0112) {
                return readU16(entry + 8);
              }
            }
          }
        }
      }
    }
    offset += 2 + segLen;
  }
  return 1;
}

function detectImageSignature(bytes: Uint8Array): 'png' | 'jpeg' | 'other' {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  return 'other';
}

// Helper to convert any image format (JPG, PNG, WebP, EXIF-rotated phone photos) to PDF-compatible upright bytes
async function prepareImageBytesForPdf(
  file: File,
  options: { enhanceScan?: boolean } = {}
): Promise<{ bytes: Uint8Array; isPng: boolean }> {
  const rawBytes = new Uint8Array(await file.arrayBuffer());
  const sig = detectImageSignature(rawBytes);
  const exifOrient = sig === 'jpeg' ? readJpegExifOrientation(rawBytes) : 1;

  // Fast path: upright JPEG or PNG when no scan enhancement is requested
  if (!options.enhanceScan && (sig === 'png' || (sig === 'jpeg' && exifOrient === 1))) {
    return { bytes: rawBytes, isPng: sig === 'png' };
  }

  // Normalize WebP/GIF/EXIF-rotated phone photos or apply crisp scan enhancement via Canvas
  if (typeof window !== 'undefined' && 'createImageBitmap' in window) {
    let bmp: ImageBitmap | null = null;
    try {
      bmp = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bmp.width;
      canvas.height = bmp.height;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        if (options.enhanceScan) {
          ctx.filter = 'contrast(1.22) brightness(1.06) saturate(0.85)';
        }
        ctx.drawImage(bmp, 0, 0);
        const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.94));
        if (blob) {
          return { bytes: new Uint8Array(await blob.arrayBuffer()), isPng: false };
        }
      }
    } catch (e) {
      console.warn('Image rasterization fallback:', e);
    } finally {
      if (bmp && typeof bmp.close === 'function') bmp.close();
    }
  }

  return { bytes: rawBytes, isPng: sig === 'png' };
}

// 1. MERGE PDFs
export async function mergePDFs(
  files: File[],
  options: { onProgress?: (percent: number, message: string) => void; signal?: AbortSignal } = {}
): Promise<{ blob: Blob; pageCount: number }> {
  options.signal?.throwIfAborted();
  const mergedPdf = await PDFDocument.create();
  let totalPages = 0;

  for (let i = 0; i < files.length; i++) {
    options.signal?.throwIfAborted();
    const file = files[i];
    options.onProgress?.(
      Math.round(10 + (i / files.length) * 80),
      `Merging ${i + 1} of ${files.length}: ${file.name}...`
    );

    const arrayBuffer = await fileToArrayBuffer(file);
    const bytes = new Uint8Array(arrayBuffer);
    if (isPdfEncryptedBytes(bytes)) {
      // Check if it truly requires a password
      try {
        const testLoad = await PDFDocument.load(arrayBuffer, { ignoreEncryption: false });
        void testLoad;
      } catch {
        throw new Error(`"${file.name}" is password-protected. Please unlock it first using Unlock PDF.`);
      }
    }

    const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
    const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
    copiedPages.forEach((page) => mergedPdf.addPage(page));
    totalPages += copiedPages.length;
    await yieldToMain();
  }

  options.onProgress?.(95, 'Writing merged PDF container...');
  const pdfBytes = await mergedPdf.save({ useObjectStreams: true });
  return {
    blob: new Blob([new Uint8Array(pdfBytes) as unknown as BlobPart], { type: 'application/pdf' }),
    pageCount: totalPages,
  };
}

// Helper to parse page range strings like "1-3, 5, 8-10"
export function parsePageRanges(rangeStr: string, maxPages: number): number[] {
  const pages = new Set<number>();
  const parts = rangeStr.split(',').map((p) => p.trim()).filter(Boolean);

  for (const part of parts) {
    if (part.includes('-')) {
      const [startStr, endStr] = part.split('-');
      const start = parseInt(startStr, 10);
      const end = parseInt(endStr, 10);
      if (!isNaN(start) && !isNaN(end)) {
        const lo = Math.min(start, end);
        const hi = Math.max(start, end);
        if (hi < 1 || lo > maxPages) continue;
        const from = Math.max(1, lo);
        const to = Math.min(maxPages, hi);
        for (let i = from; i <= to; i++) {
          pages.add(i - 1); // 0-indexed
        }
      }
    } else {
      const p = parseInt(part, 10);
      if (!isNaN(p) && p >= 1 && p <= maxPages) {
        pages.add(p - 1); // 0-indexed
      }
    }
  }

  return Array.from(pages).sort((a, b) => a - b);
}

// 2. SPLIT PDF (Extract pages or split into ZIP)
export async function splitPDF(
  file: File,
  mode: 'range' | 'each_page',
  rangeStr: string = '1',
  options: { onProgress?: (percent: number, message: string) => void; signal?: AbortSignal } = {}
): Promise<{ blob: Blob; fileName: string; isZip: boolean }> {
  options.signal?.throwIfAborted();
  const arrayBuffer = await fileToArrayBuffer(file);
  const srcPdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const totalPages = srcPdf.getPageCount();

  if (mode === 'each_page') {
    const zip = new JSZip();
    const baseName = file.name.replace(/\.[^/.]+$/, '');

    for (let i = 0; i < totalPages; i++) {
      options.signal?.throwIfAborted();
      options.onProgress?.(
        Math.round(15 + ((i + 1) / totalPages) * 75),
        `Extracting page ${i + 1} of ${totalPages}...`
      );
      const singlePdf = await PDFDocument.create();
      const [page] = await singlePdf.copyPages(srcPdf, [i]);
      singlePdf.addPage(page);
      const pdfBytes = await singlePdf.save({ useObjectStreams: true });
      zip.file(`${baseName}-page-${i + 1}.pdf`, pdfBytes, { compression: 'STORE' });
      if (i % 5 === 4) await yieldToMain();
    }

    options.onProgress?.(95, 'Packaging split pages into ZIP...');
    const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
    return {
      blob: zipBlob,
      fileName: `${baseName}-split-pages.zip`,
      isZip: true,
    };
  }

  // Range extraction
  const indices = parsePageRanges(rangeStr, totalPages);
  if (indices.length === 0) {
    throw new Error(`Invalid page range "${rangeStr}". This document has ${totalPages} page${totalPages === 1 ? '' : 's'}.`);
  }

  options.onProgress?.(60, `Extracting ${indices.length} page${indices.length === 1 ? '' : 's'}...`);
  const newPdf = await PDFDocument.create();
  const copiedPages = await newPdf.copyPages(srcPdf, indices);
  copiedPages.forEach((p) => newPdf.addPage(p));

  const pdfBytes = await newPdf.save({ useObjectStreams: true });
  return {
    blob: new Blob([new Uint8Array(pdfBytes) as unknown as BlobPart], { type: 'application/pdf' }),
    fileName: `split-${file.name}`,
    isZip: false,
  };
}

export interface CompressPDFOptions {
  mode?: 'smart' | 'target' | 'balanced' | 'aggressive' | 'extreme' | 'lossless' | 'quality';
  targetSizeBytes?: number;
  quality?: number; // 0.1 to 1.0
  onProgress?: (percent: number, message: string) => void;
  signal?: AbortSignal;
  exactPadding?: boolean;
}

function alignPdfBytesToTarget(bytes: Uint8Array, targetBytes: number): Uint8Array {
  if (bytes.length >= targetBytes) return bytes;
  const diff = targetBytes - bytes.length;
  if (diff <= 0) return bytes;

  let padString = '';
  if (diff >= 16) {
    const prefix = '\n% FF-Align: ';
    const padLen = diff - prefix.length - 1;
    if (padLen >= 0) {
      padString = prefix + '0'.repeat(padLen) + '\n';
    }
  } else if (diff >= 4) {
    const prefix = '\n% ';
    const padLen = diff - prefix.length - 1;
    padString = prefix + '0'.repeat(padLen) + '\n';
  } else {
    padString = ' '.repeat(diff);
  }

  const padBytes = new TextEncoder().encode(padString);
  const aligned = new Uint8Array(targetBytes);
  aligned.set(bytes, 0);
  if (padBytes.length === diff) {
    aligned.set(padBytes, bytes.length);
  } else {
    const adjusted = new Uint8Array(diff);
    adjusted.fill(0x20);
    adjusted.set(padBytes.subarray(0, Math.min(diff, padBytes.length)));
    aligned.set(adjusted, bytes.length);
  }
  return aligned;
}

/**
 * Inflate a zlib-wrapped PDF FlateDecode stream in browser using DecompressionStream.
 */
async function inflateFlateBytes(compressed: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const ds = new DecompressionStream('deflate');
    const writer = ds.writable.getWriter();
    const writePromise = writer.write(new Uint8Array(compressed)).then(() => writer.close());
    const resp = new Response(ds.readable);
    const buf = await resp.arrayBuffer();
    await writePromise;
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

/**
 * In-place embedded image XObject optimization inside pdf-lib.
 * Preserves 100% of vector text, links, bookmarks, and selectable fonts while shrinking heavy photos.
 */
async function optimizeEmbeddedImagesInPdf(
  srcPdf: PDFDocument,
  workerBridge: CompressionWorkerBridge,
  options: { quality: number; maxImageDim: number; signal?: AbortSignal }
): Promise<boolean> {
  if (typeof window === 'undefined' || typeof createImageBitmap === 'undefined') {
    return false;
  }

  let modified = false;
  const objects = srcPdf.context.enumerateIndirectObjects();

  for (let i = 0; i < objects.length; i++) {
    options.signal?.throwIfAborted();
    const [ref, obj] = objects[i];
    if (!(obj instanceof PDFRawStream)) continue;

    const dict = obj.dict;
    if (dict.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;

    // Skip masked, indexed, CMYK, or non-standard decode images to avoid corrupting transparency/colors
    if (dict.has(PDFName.of('SMask')) || dict.has(PDFName.of('Mask')) || dict.has(PDFName.of('Decode'))) {
      continue;
    }
    const imgMask = dict.get(PDFName.of('ImageMask'));
    if (imgMask && imgMask.toString() === 'true') continue;

    const bpcObj = dict.get(PDFName.of('BitsPerComponent'));
    const bpc = bpcObj instanceof PDFNumber ? bpcObj.asNumber() : 8;
    if (bpc !== 8) continue;

    const filter = dict.get(PDFName.of('Filter'));
    const colorSpace = dict.get(PDFName.of('ColorSpace'));
    const widthObj = dict.get(PDFName.of('Width'));
    const heightObj = dict.get(PDFName.of('Height'));
    if (!(widthObj instanceof PDFNumber) || !(heightObj instanceof PDFNumber)) continue;

    const origW = widthObj.asNumber();
    const origH = heightObj.asNumber();
    if (origW < 48 || origH < 48) continue;

    const isDct = filter === PDFName.of('DCTDecode');
    const isFlate = filter === PDFName.of('FlateDecode');
    const isRgb = colorSpace === PDFName.of('DeviceRGB');
    const isGray = colorSpace === PDFName.of('DeviceGray');

    if (!isRgb && !isGray) continue;

    let bmp: ImageBitmap | null = null;
    try {
      if (isDct) {
        // Skip small JPEGs that won't yield meaningful savings
        if (obj.contents.length < 18 * 1024 && origW <= options.maxImageDim && origH <= options.maxImageDim) {
          continue;
        }
        const blob = new Blob([new Uint8Array(obj.contents)], { type: 'image/jpeg' });
        bmp = await createImageBitmap(blob);
      } else if (isFlate && !dict.has(PDFName.of('DecodeParms'))) {
        if (obj.contents.length < 24 * 1024) continue;
        const rawPixels = await inflateFlateBytes(obj.contents);
        if (!rawPixels) continue;
        const channels = isRgb ? 3 : 1;
        const expectedLen = origW * origH * channels;
        if (rawPixels.length < expectedLen) continue;

        const rgba = new Uint8ClampedArray(origW * origH * 4);
        if (channels === 3) {
          for (let p = 0, q = 0; p < expectedLen; p += 3, q += 4) {
            rgba[q] = rawPixels[p];
            rgba[q + 1] = rawPixels[p + 1];
            rgba[q + 2] = rawPixels[p + 2];
            rgba[q + 3] = 255;
          }
        } else {
          for (let p = 0, q = 0; p < expectedLen; p += 1, q += 4) {
            const v = rawPixels[p];
            rgba[q] = v;
            rgba[q + 1] = v;
            rgba[q + 2] = v;
            rgba[q + 3] = 255;
          }
        }
        const imgData = new ImageData(rgba, origW, origH);
        bmp = await createImageBitmap(imgData);
      } else {
        continue;
      }

      const maxDim = Math.max(bmp.width, bmp.height);
      const scale = maxDim > options.maxImageDim ? options.maxImageDim / maxDim : 1;
      const targetW = Math.max(1, Math.round(bmp.width * scale));
      const targetH = Math.max(1, Math.round(bmp.height * scale));

      const encoded = await workerBridge.encodeImageBitmap(bmp, {
        width: targetW,
        height: targetH,
        quality: options.quality,
        mimeType: 'image/jpeg',
        grayscale: isGray,
        signal: options.signal,
      });
      bmp = null; // Closed by workerBridge

      // Replace only if genuinely smaller
      if (encoded.size < obj.contents.length * 0.90) {
        const newBytes = new Uint8Array(encoded.buffer);
        dict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
        dict.set(PDFName.of('ColorSpace'), isGray ? PDFName.of('DeviceGray') : PDFName.of('DeviceRGB'));
        dict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
        dict.set(PDFName.of('Width'), PDFNumber.of(targetW));
        dict.set(PDFName.of('Height'), PDFNumber.of(targetH));
        dict.set(PDFName.of('Length'), PDFNumber.of(newBytes.length));
        dict.delete(PDFName.of('DecodeParms'));

        const replacement = PDFRawStream.of(dict, newBytes);
        srcPdf.context.assign(ref, replacement);
        modified = true;
      }
    } catch {
      if (bmp && typeof bmp.close === 'function') bmp.close();
    }

    if (i % 15 === 14) await yieldToMain();
  }

  return modified;
}

// 3. COMPRESS PDF (Vector-preserving XObject compaction + empirical multi-pass calibrated rasterization)
export async function compressPDF(
  file: File,
  options: CompressPDFOptions = { mode: 'target', targetSizeBytes: 1000 * 1024 }
): Promise<{ blob: Blob; originalSize: number; newSize: number; savingsPercent: number }> {
  options.signal?.throwIfAborted();
  const originalSize = file.size;
  const arrayBuffer = await fileToArrayBuffer(file);
  options.signal?.throwIfAborted();

  notifyProcessingActivity(true);

  const workerBridge = new CompressionWorkerBridge();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pdfDoc: any = null;

  try {
    const mode = options.mode || (options.targetSizeBytes ? 'target' : 'smart');
    const targetBytes = options.targetSizeBytes || (mode === 'extreme' ? 500 * 1024 : 1000 * 1024);
    const isTargetMode =
      mode === 'target' ||
      mode === 'aggressive' ||
      mode === 'extreme' ||
      (mode !== 'quality' && mode !== 'lossless' && mode !== 'smart' && !!options.targetSizeBytes);

    // STAGE 1: Vector-preserving lossless compaction + in-place embedded image optimization
    options.onProgress?.(10, 'Inspecting PDF vector structure & embedded media...');
    let bestVectorBytes: Uint8Array | null = null;

    const shouldTryVectorFirst =
      mode === 'lossless' ||
      mode === 'quality' ||
      mode === 'smart' ||
      isTargetMode;

    if (shouldTryVectorFirst) {
      try {
        const srcPdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
        options.signal?.throwIfAborted();

        if (mode !== 'lossless') {
          const vectorImgQuality =
            mode === 'quality'
              ? Math.max(0.30, Math.min(0.92, options.quality ?? 0.78))
              : isTargetMode
              ? Math.max(0.35, Math.min(0.82, targetBytes / Math.max(1, originalSize)))
              : 0.76;
          const maxImgDim =
            mode === 'quality'
              ? Math.round(900 + (options.quality ?? 0.78) * 1100)
              : isTargetMode && targetBytes < originalSize * 0.35
              ? 1200
              : 1600;

          await optimizeEmbeddedImagesInPdf(srcPdf, workerBridge, {
            quality: vectorImgQuality,
            maxImageDim: maxImgDim,
            signal: options.signal,
          });
        }

        options.onProgress?.(25, 'Compacting PDF object streams...');
        const savedVector = await srcPdf.save({
          useObjectStreams: true,
          addDefaultPage: false,
        });
        options.signal?.throwIfAborted();

        // Keep original bytes if pdf-lib re-save wasn't smaller (prevents bloat!)
        bestVectorBytes =
          savedVector.length < originalSize
            ? new Uint8Array(savedVector)
            : new Uint8Array(arrayBuffer);

        // Return immediately if:
        // - Lossless or Quality % mode (never degrade crisp vector text into JPEGs when Quality % was chosen!)
        // - Smart mode and saved >= 10%
        // - Target mode and vector-preserving optimization ALREADY fits <= targetBytes!
        if (
          mode === 'lossless' ||
          mode === 'quality' ||
          (mode === 'smart' && bestVectorBytes.length <= originalSize * 0.90) ||
          (isTargetMode && bestVectorBytes.length <= targetBytes)
        ) {
          let finalOut: Uint8Array = bestVectorBytes;
          if (options.exactPadding && isTargetMode && finalOut.length < targetBytes && originalSize > targetBytes) {
            finalOut = alignPdfBytesToTarget(finalOut, targetBytes);
          }
          options.onProgress?.(100, 'Optimization complete (100% crisp vector text preserved)!');
          const newSize = finalOut.length;
          return {
            blob: new Blob([new Uint8Array(finalOut) as unknown as BlobPart], { type: 'application/pdf' }),
            originalSize,
            newSize,
            savingsPercent: Math.max(0, Math.round(((originalSize - newSize) / originalSize) * 100)),
          };
        }
      } catch (vecErr) {
        if (options.signal?.aborted) throw vecErr;
        console.warn('Vector stream pass skipped, continuing with raster calibration:', vecErr);
      }
    }

    // STAGE 2: Empirical Adaptive Calibration & Pipelined Raster Compression
    const targetKbDisplay = Math.round(targetBytes / 1024);
    options.onProgress?.(
      32,
      isTargetMode
        ? `Calibrating optimal DPI to hit ${targetKbDisplay} KB...`
        : 'Optimizing page resolutions...'
    );

    const opened = await openPdfDocument(arrayBuffer);
    pdfDoc = opened.doc;
    options.signal?.throwIfAborted();
    const numPages: number = pdfDoc.numPages;

    const estimatedPdfOverhead = Math.floor(numPages * 380 + 1600);
    const effectiveTargetBytes = isTargetMode
      ? Math.max(18 * 1024, targetBytes)
      : Math.max(40 * 1024, Math.floor(originalSize * 0.55));
    // Target 95% of remaining byte budget so output stays strictly <= targetBytes while maximizing clarity
    const targetImageBudget = Math.max(10 * 1024, Math.floor((effectiveTargetBytes - estimatedPdfOverhead) * 0.95));
    const targetBytesPerPage = Math.max(1500, Math.floor(targetImageBudget / numPages));

    // Helper: render a single PDF page to ImageBitmap at given scale, returning bitmap + orig point dimensions
    let reusableDomCanvas: HTMLCanvasElement | null = null;
    const renderPageBitmap = async (pageNum: number, scale: number): Promise<{
      bitmap: ImageBitmap;
      origW: number;
      origH: number;
      renderW: number;
      renderH: number;
    }> => {
      const page = await pdfDoc.getPage(pageNum);
      try {
        const origVp = page.getViewport({ scale: 1.0 });
        const maxOrigDim = Math.max(origVp.width, origVp.height);
        const MAX_PAGE_PIXEL_DIM = 2000;
        const safeScale = Math.max(0.22, Math.min(scale, MAX_PAGE_PIXEL_DIM / Math.max(1, maxOrigDim)));
        const renderVp = page.getViewport({ scale: safeScale });
        const renderW = Math.max(1, Math.floor(renderVp.width));
        const renderH = Math.max(1, Math.floor(renderVp.height));

        let bitmap: ImageBitmap;
        if (typeof OffscreenCanvas !== 'undefined') {
          const offscreen = new OffscreenCanvas(renderW, renderH);
          const ctx = offscreen.getContext('2d', { alpha: false });
          if (!ctx) throw new Error('OffscreenCanvas 2D context unavailable');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, renderW, renderH);
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await page.render({ canvas: null, canvasContext: ctx, viewport: renderVp, intent: 'display', background: '#ffffff' } as any).promise;
          bitmap = offscreen.transferToImageBitmap();
        } else {
          if (!reusableDomCanvas) reusableDomCanvas = document.createElement('canvas');
          reusableDomCanvas.width = renderW;
          reusableDomCanvas.height = renderH;
          const ctx = reusableDomCanvas.getContext('2d', { alpha: false });
          if (!ctx) throw new Error('Canvas 2D context unavailable');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, renderW, renderH);
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await page.render({ canvas: reusableDomCanvas, canvasContext: ctx, viewport: renderVp, intent: 'display', background: '#ffffff' } as any).promise;
          bitmap = await createImageBitmap(reusableDomCanvas);
        }

        return {
          bitmap,
          origW: origVp.width,
          origH: origVp.height,
          renderW,
          renderH,
        };
      } finally {
        page.cleanup();
      }
    };

    // Empirical Probe on Page 1 (measures true compression ratio of THIS specific PDF!)
    const firstPage = await pdfDoc.getPage(1);
    const firstVp = firstPage.getViewport({ scale: 1.0 });
    const pageArea = Math.max(1, firstVp.width * firstVp.height);
    firstPage.cleanup();

    const analyticalScale = Math.max(0.25, Math.min(2.1, Math.sqrt((targetBytesPerPage * 9.0) / pageArea)));
    const probeScale = Math.max(0.45, Math.min(1.6, analyticalScale));
    const probeQuality = Math.max(0.32, Math.min(0.84, 0.44 + 0.36 * (probeScale / 1.6)));

    const probeRendered = await renderPageBitmap(1, probeScale);
    const probeResult = await workerBridge.encodeImageBitmap(probeRendered.bitmap, {
      width: probeRendered.renderW,
      height: probeRendered.renderH,
      quality: probeQuality,
      mimeType: 'image/jpeg',
      signal: options.signal,
    });

    const probeBytesPerPixel = probeResult.size / Math.max(1, probeRendered.renderW * probeRendered.renderH);
    const desiredPixels = targetBytesPerPage / Math.max(0.02, probeBytesPerPixel);
    const calibratedScale = Math.max(0.24, Math.min(2.2, Math.sqrt(desiredPixels / pageArea)));
    const ratioFromProbe = targetBytesPerPage / Math.max(1, probeResult.size);
    const calibratedQuality = Math.max(
      0.24,
      Math.min(0.90, probeQuality * Math.pow(ratioFromProbe, 0.28))
    );

    const runRasterPass = async (
      initialScale: number,
      initialQuality: number,
      progressBase: number,
      progressSpan: number,
      fixedCalibration: boolean = false
    ): Promise<Uint8Array> => {
      const newPdfDoc = await PDFDocument.create();
      let activeScale = initialScale;
      let activeQuality = initialQuality;
      let accumulatedBytes = 0;
      let completedPages = 0;

      interface InFlightPage {
        origW: number;
        origH: number;
        encodePromise: Promise<EncodeTaskResult>;
      }
      const inFlight: InFlightPage[] = [];
      const CONCURRENCY = 2;

      const drainOne = async () => {
        const item = inFlight.shift();
        if (!item) return;
        const { buffer, size } = await item.encodePromise;
        accumulatedBytes += size;
        completedPages++;
        const embeddedImg = await newPdfDoc.embedJpg(new Uint8Array(buffer));
        const newPage = newPdfDoc.addPage([item.origW, item.origH]);
        newPage.drawImage(embeddedImg, {
          x: 0,
          y: 0,
          width: item.origW,
          height: item.origH,
        });
      };

      for (let i = 1; i <= numPages; i++) {
        options.signal?.throwIfAborted();
        const pct = Math.round(progressBase + (i / numPages) * progressSpan);
        options.onProgress?.(
          pct,
          `Compressing page ${i} of ${numPages}${isTargetMode ? ` (Target: ${targetKbDisplay} KB)` : ''}...`
        );

        // Closed-loop feedback ONLY after at least 1 page has actually finished encoding
        if (isTargetMode && !fixedCalibration && completedPages > 0) {
          const pagesLeft = Math.max(1, numPages - completedPages);
          const remainingBudget = Math.max(1200 * pagesLeft, targetImageBudget - accumulatedBytes);
          const targetForThisPage = Math.max(1200, Math.floor(remainingBudget / pagesLeft));
          const avgActualPerPage = accumulatedBytes / completedPages;
          const rawRatio = targetForThisPage / Math.max(1, avgActualPerPage);
          const boundedRatio = Math.max(0.28, Math.min(1.5, rawRatio));
          activeScale = Math.max(0.22, Math.min(2.2, activeScale * Math.pow(boundedRatio, 0.42)));
          activeQuality = Math.max(0.20, Math.min(0.92, activeQuality * Math.pow(boundedRatio, 0.28)));
        }

        const rendered = await renderPageBitmap(i, activeScale);
        const encodePromise = workerBridge.encodeImageBitmap(rendered.bitmap, {
          width: rendered.renderW,
          height: rendered.renderH,
          quality: activeQuality,
          mimeType: 'image/jpeg',
          signal: options.signal,
        });

        inFlight.push({
          origW: rendered.origW,
          origH: rendered.origH,
          encodePromise,
        });

        if (inFlight.length >= CONCURRENCY) {
          await drainOne();
          await yieldToMain();
        }
      }

      while (inFlight.length > 0) {
        await drainOne();
      }

      options.signal?.throwIfAborted();
      const saved = await newPdfDoc.save({ useObjectStreams: true });
      return new Uint8Array(saved);
    };

    let bestBytes = await runRasterPass(calibratedScale, calibratedQuality, 38, 46, false);

    // STAGE 3: Precision Target Verification & Correction Passes (eliminates overshoot AND maximizes sharpness on undershoot!)
    if (isTargetMode) {
      let curScale = calibratedScale;
      let curQuality = calibratedQuality;

      for (let attempt = 0; attempt < 3; attempt++) {
        options.signal?.throwIfAborted();
        const overshot = bestBytes.length > targetBytes;
        const significantUndershoot =
          numPages <= 6 &&
          bestBytes.length < targetBytes * 0.72 &&
          (curQuality < 0.86 || curScale < 1.9);

        if (!overshot && (!significantUndershoot || attempt >= 2)) break;

        const targetGoal = targetBytes * 0.92;
        const adjustRatio = targetGoal / Math.max(1, bestBytes.length);

        if (overshot) {
          options.onProgress?.(
            87 + attempt * 4,
            `Fine-tuning compression to strictly fit under ${targetKbDisplay} KB...`
          );
          const minScale = attempt >= 1 ? 0.14 : 0.22;
          const minQuality = attempt >= 1 ? 0.14 : 0.20;
          curScale = Math.max(minScale, curScale * Math.pow(adjustRatio, 0.50));
          curQuality = Math.max(minQuality, curQuality * Math.pow(adjustRatio, 0.42));
        } else {
          options.onProgress?.(
            87 + attempt * 4,
            `Boosting sharpness to utilize full ${targetKbDisplay} KB budget...`
          );
          curScale = Math.min(2.2, curScale * Math.pow(adjustRatio, 0.42));
          curQuality = Math.min(0.90, curQuality * Math.pow(adjustRatio, 0.35));
        }

        const candidate = await runRasterPass(curScale, curQuality, 88 + attempt * 3, 3, true);
        if (overshot) {
          // Keep candidate if it's smaller or fits target
          if (candidate.length < bestBytes.length) {
            bestBytes = candidate;
          }
        } else if (candidate.length <= targetBytes && candidate.length > bestBytes.length) {
          bestBytes = candidate;
        }
      }
    }

    // Never return a file larger than original/Stage-1 in non-target smart mode,
    // and in target mode pick Stage-1 vector output if it is smaller than unreachable raster output
    if (bestVectorBytes && bestVectorBytes.length < bestBytes.length) {
      if (!isTargetMode || bestBytes.length > targetBytes) {
        bestBytes = bestVectorBytes;
      }
    }

    let finalBytes: Uint8Array = bestBytes;
    if (options.exactPadding && isTargetMode && targetBytes && finalBytes.length < targetBytes && originalSize > targetBytes) {
      finalBytes = alignPdfBytesToTarget(finalBytes, targetBytes);
    }

    options.onProgress?.(100, 'Optimization complete!');
    const newSize = finalBytes.length;
    const savingsPercent = Math.max(0, Math.round(((originalSize - newSize) / originalSize) * 100));

    return {
      blob: new Blob([new Uint8Array(finalBytes) as unknown as BlobPart], { type: 'application/pdf' }),
      originalSize,
      newSize,
      savingsPercent,
    };
  } catch (err: unknown) {
    if (options.signal?.aborted) {
      throw new DOMException('Operation aborted', 'AbortError');
    }
    console.error('PDF compression error:', err);
    const errMsg = err instanceof Error ? err.message : String(err);
    throw new Error(`PDF compression failed: ${errMsg}`);
  } finally {
    notifyProcessingActivity(false);
    workerBridge.terminate();
    if (pdfDoc) {
      await destroyPdfDocument(pdfDoc);
    }
  }
}

// 4. ROTATE PDF
export async function rotatePDF(
  file: File,
  rotationAngle: number = 90,
  pageSelection: 'all' | 'odd' | 'even' = 'all'
): Promise<Blob> {
  const arrayBuffer = await fileToArrayBuffer(file);
  const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const count = pdf.getPageCount();

  for (let i = 0; i < count; i++) {
    const isOdd = (i + 1) % 2 !== 0;
    if (pageSelection === 'all' || (pageSelection === 'odd' && isOdd) || (pageSelection === 'even' && !isOdd)) {
      const page = pdf.getPage(i);
      const currentRotation = page.getRotation().angle;
      const nextRot = (((currentRotation + rotationAngle) % 360) + 360) % 360;
      page.setRotation(degrees(nextRot));
    }
  }

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([new Uint8Array(pdfBytes) as unknown as BlobPart], { type: 'application/pdf' });
}

export interface ReorderPagePlanItem {
  type: 'original' | 'pdf' | 'image' | 'blank';
  originalIndex?: number;
  sourceFile?: File; // For 'pdf' items sourced from extra added/converted PDF files
  imageFile?: File;
  rotation?: number;
  blankWidth?: number;
  blankHeight?: number;
}

// 5. REORDER / ORGANIZE PDF (Supports reordering, rotating, blank pages, replacing/inserting images and ANY PDF/Document files)
export async function reorderPDF(
  file: File | null,
  pageOrder: (number | ReorderPagePlanItem)[],
  pageRotations?: number[] | Record<number, number>
): Promise<Blob> {
  const pdfDocCache = new Map<File, PDFDocument>();
  let primaryPdf: PDFDocument | null = null;
  if (file) {
    const arrayBuffer = await fileToArrayBuffer(file);
    primaryPdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
    pdfDocCache.set(file, primaryPdf);
  }

  const getCachedPdf = async (pdfFile: File): Promise<PDFDocument> => {
    const cached = pdfDocCache.get(pdfFile);
    if (cached) return cached;
    const buf = await fileToArrayBuffer(pdfFile);
    const loaded = await PDFDocument.load(buf, { ignoreEncryption: true });
    pdfDocCache.set(pdfFile, loaded);
    return loaded;
  };

  const newPdf = await PDFDocument.create();

  const planItems: ReorderPagePlanItem[] = [];
  pageOrder.forEach((item, i) => {
    if (typeof item === 'number') {
      let rot = 0;
      if (Array.isArray(pageRotations)) rot = pageRotations[i] || 0;
      else if (pageRotations && typeof pageRotations === 'object') rot = pageRotations[item] || 0;
      planItems.push({ type: 'original', originalIndex: item, rotation: rot });
    } else if (item && typeof item === 'object') {
      let rot = item.rotation || 0;
      if (rot === 0) {
        if (Array.isArray(pageRotations)) rot = pageRotations[i] || 0;
        else if (item.originalIndex !== undefined && pageRotations && typeof pageRotations === 'object') {
          rot = pageRotations[item.originalIndex] || 0;
        }
      }
      planItems.push({ ...item, rotation: rot });
    }
  });

  // Preload any referenced secondary PDF files once cleanly
  for (const it of planItems) {
    if ((it.type === 'pdf' || it.type === 'original') && it.sourceFile) {
      await getCachedPdf(it.sourceFile);
    }
  }

  const validItems = planItems.filter((it) => {
    if (it.type === 'blank') return true;
    if (it.type === 'image') return !!it.imageFile;
    if (it.type === 'original' || it.type === 'pdf') {
      const targetDoc = it.sourceFile ? pdfDocCache.get(it.sourceFile) : primaryPdf;
      return (
        !!targetDoc &&
        it.originalIndex !== undefined &&
        it.originalIndex >= 0 &&
        it.originalIndex < targetDoc.getPageCount()
      );
    }
    return false;
  });

  if (validItems.length === 0) {
    throw new Error('At least one page must be kept.');
  }

  // Determine default page size from primary PDF or first available loaded PDF page (fallback A4)
  let defaultPageW = 595.28;
  let defaultPageH = 841.89;
  const firstRefDoc = primaryPdf || Array.from(pdfDocCache.values())[0];
  const firstSrcPage = firstRefDoc?.getPages()[0];
  if (firstSrcPage) {
    defaultPageW = firstSrcPage.getWidth();
    defaultPageH = firstSrcPage.getHeight();
  }

  for (const item of validItems) {
    if ((item.type === 'original' || item.type === 'pdf') && item.originalIndex !== undefined) {
      const targetDoc = item.sourceFile ? pdfDocCache.get(item.sourceFile) : primaryPdf;
      if (!targetDoc) continue;
      const [copiedPage] = await newPdf.copyPages(targetDoc, [item.originalIndex]);
      const extraRot = item.rotation || 0;
      if (extraRot) {
        const currentRot = copiedPage.getRotation().angle;
        const nextRot = (((currentRot + extraRot) % 360) + 360) % 360;
        copiedPage.setRotation(degrees(nextRot));
      }
      newPdf.addPage(copiedPage);
    } else if (item.type === 'blank') {
      const bw = item.blankWidth || defaultPageW;
      const bh = item.blankHeight || defaultPageH;
      const blankPage = newPdf.addPage([bw, bh]);
      const rot = (((item.rotation || 0) % 360) + 360) % 360;
      if (rot !== 0) {
        blankPage.setRotation(degrees(rot));
      }
    } else if (item.type === 'image' && item.imageFile) {
      const { bytes, isPng } = await prepareImageBytesForPdf(item.imageFile);
      const embedded = isPng ? await newPdf.embedPng(bytes) : await newPdf.embedJpg(bytes);

      const imgW = embedded.width;
      const imgH = embedded.height;
      const pageW = defaultPageW;
      const pageH = defaultPageH;
      const scale = Math.min(pageW / imgW, pageH / imgH);
      const drawW = imgW * scale;
      const drawH = imgH * scale;

      const newPage = newPdf.addPage([pageW, pageH]);
      newPage.drawImage(embedded, {
        x: (pageW - drawW) / 2,
        y: (pageH - drawH) / 2,
        width: drawW,
        height: drawH,
      });

      // Apply page-level clockwise rotation cleanly so image never swings off-page!
      const rot = (((item.rotation || 0) % 360) + 360) % 360;
      if (rot !== 0) {
        newPage.setRotation(degrees(rot));
      }
    }
  }

  const pdfBytes = await newPdf.save({ useObjectStreams: true });
  return new Blob([new Uint8Array(pdfBytes) as unknown as BlobPart], { type: 'application/pdf' });
}

// 6. WATERMARK PDF (Mathematically centered rotated placement + optional tiled watermark)
export async function watermarkPDF(
  file: File,
  text: string,
  options: {
    fontSize?: number;
    opacity?: number;
    rotation?: number;
    color?: string;
    tiled?: boolean;
  } = {}
): Promise<Blob> {
  const arrayBuffer = await fileToArrayBuffer(file);
  const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);

  const requestedFontSize = options.fontSize || 48;
  const opacity = options.opacity !== undefined ? options.opacity : 0.25;
  const rot = options.rotation !== undefined ? options.rotation : 45;

  let r = 0.5, g = 0.5, b = 0.5;
  if (options.color && options.color.startsWith('#') && options.color.length === 7) {
    r = parseInt(options.color.slice(1, 3), 16) / 255;
    g = parseInt(options.color.slice(3, 5), 16) / 255;
    b = parseInt(options.color.slice(5, 7), 16) / 255;
  }

  const safeText = sanitizeForPdf(text || 'CONFIDENTIAL');
  const pages = pdf.getPages();

  for (const page of pages) {
    const box = page.getCropBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    if (options.tiled) {
      const tileFontSize = Math.min(requestedFontSize, 26);
      const tw = font.widthOfTextAtSize(safeText, tileFontSize);
      const th = font.heightAtSize(tileFontSize);
      const stepX = Math.max(tw + 60, box.width / 3);
      const stepY = Math.max(th + 80, box.height / 4);
      const rad = (rot * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);

      for (let gx = box.x + stepX * 0.45; gx < box.x + box.width; gx += stepX) {
        for (let gy = box.y + stepY * 0.45; gy < box.y + box.height; gy += stepY) {
          const dx = (tw / 2) * cos - (th / 2) * sin;
          const dy = (tw / 2) * sin + (th / 2) * cos;
          page.drawText(safeText, {
            x: gx - dx,
            y: gy - dy,
            size: tileFontSize,
            font,
            color: rgb(r, g, b),
            opacity,
            rotate: degrees(rot),
          });
        }
      }
    } else {
      // Auto-fit fontSize if text is wider than page diagonal
      const maxSpan = Math.hypot(box.width, box.height) * 0.72;
      let fontSize = requestedFontSize;
      let textWidth = font.widthOfTextAtSize(safeText, fontSize);
      if (textWidth > maxSpan && textWidth > 0) {
        fontSize = Math.max(12, Math.floor(fontSize * (maxSpan / textWidth)));
        textWidth = font.widthOfTextAtSize(safeText, fontSize);
      }
      const textHeight = font.heightAtSize(fontSize);

      // Center text precisely around (cx, cy) accounting for rotation pivot at baseline start
      const rad = (rot * Math.PI) / 180;
      const dx = (textWidth / 2) * Math.cos(rad) - (textHeight / 2) * Math.sin(rad);
      const dy = (textWidth / 2) * Math.sin(rad) + (textHeight / 2) * Math.cos(rad);

      page.drawText(safeText, {
        x: cx - dx,
        y: cy - dy,
        size: fontSize,
        font,
        color: rgb(r, g, b),
        opacity,
        rotate: degrees(rot),
      });
    }
  }

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([new Uint8Array(pdfBytes) as unknown as BlobPart], { type: 'application/pdf' });
}

// 7. ADD PAGE NUMBERS (Respects CropBox origin and supports 6 positions + startPage + fontSize)
export async function addPageNumbersPDF(
  file: File,
  options: {
    position?: 'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-right' | 'top-center' | 'top-left';
    format?: 'Page X of Y' | 'X / Y' | 'X';
    startPage?: number;
    fontSize?: number;
  } = {}
): Promise<Blob> {
  const arrayBuffer = await fileToArrayBuffer(file);
  const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const count = pdf.getPageCount();

  const fontSize = options.fontSize || 10;
  const startNum = options.startPage || 1;
  const pos = options.position || 'bottom-center';
  const format = options.format || 'Page X of Y';

  for (let i = 0; i < count; i++) {
    const page = pdf.getPage(i);
    const box = page.getCropBox();
    const currNum = startNum + i;
    const totalNum = count + startNum - 1;

    let text = `${currNum}`;
    if (format === 'Page X of Y') text = `Page ${currNum} of ${totalNum}`;
    else if (format === 'X / Y') text = `${currNum} / ${totalNum}`;

    const safeText = sanitizeForPdf(text);
    const textWidth = font.widthOfTextAtSize(safeText, fontSize);

    let x = box.x + box.width / 2 - textWidth / 2;
    let y = box.y + 24;

    if (pos.includes('right')) {
      x = box.x + box.width - textWidth - 28;
    } else if (pos.includes('left')) {
      x = box.x + 28;
    }

    if (pos.startsWith('top')) {
      y = box.y + box.height - 28;
    }

    page.drawText(safeText, {
      x,
      y,
      size: fontSize,
      font,
      color: rgb(0.25, 0.25, 0.25),
    });
  }

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([new Uint8Array(pdfBytes) as unknown as BlobPart], { type: 'application/pdf' });
}

// 8. REMOVE PAGES (Supports individual numbers AND ranges like "2-4, 7")
export async function removePagesPDF(file: File, pagesToRemove: number[] | string): Promise<Blob> {
  const arrayBuffer = await fileToArrayBuffer(file);
  const srcPdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const total = srcPdf.getPageCount();

  const removeIndices =
    typeof pagesToRemove === 'string'
      ? parsePageRanges(pagesToRemove, total)
      : pagesToRemove.map((p) => p - 1).filter((i) => i >= 0 && i < total);

  if (removeIndices.length === 0) {
    throw new Error(`No valid page numbers matched (document has ${total} page${total === 1 ? '' : 's'}).`);
  }

  const removeSet = new Set(removeIndices);
  const keepIndices: number[] = [];

  for (let i = 0; i < total; i++) {
    if (!removeSet.has(i)) {
      keepIndices.push(i);
    }
  }

  if (keepIndices.length === 0) {
    throw new Error('Cannot remove all pages from the PDF document.');
  }

  const newPdf = await PDFDocument.create();
  const copiedPages = await newPdf.copyPages(srcPdf, keepIndices);
  copiedPages.forEach((p) => newPdf.addPage(p));

  const pdfBytes = await newPdf.save({ useObjectStreams: true });
  return new Blob([new Uint8Array(pdfBytes) as unknown as BlobPart], { type: 'application/pdf' });
}

// 9. METADATA EDITOR (Edit or Wipe all metadata)
export async function editPDFMetadata(
  file: File,
  meta: {
    title?: string;
    author?: string;
    subject?: string;
    keywords?: string;
    wipeAll?: boolean;
  }
): Promise<Blob> {
  const arrayBuffer = await fileToArrayBuffer(file);
  const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });

  if (meta.wipeAll) {
    pdf.setTitle('');
    pdf.setAuthor('');
    pdf.setSubject('');
    pdf.setKeywords([]);
    pdf.setCreator('');
    pdf.setProducer('');
  } else {
    if (meta.title !== undefined) pdf.setTitle(meta.title);
    if (meta.author !== undefined) pdf.setAuthor(meta.author);
    if (meta.subject !== undefined) pdf.setSubject(meta.subject);
    if (meta.keywords !== undefined) {
      const kws = meta.keywords.split(',').map((k) => k.trim()).filter(Boolean);
      pdf.setKeywords(kws);
    }
  }

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([new Uint8Array(pdfBytes) as unknown as BlobPart], { type: 'application/pdf' });
}

// 10. IMAGES TO PDF (Borderless exact image pages by default + EXIF orientation & scan enhancement)
export async function imagesToPDF(
  imageFiles: File[],
  options: {
    pageSize?: 'a4' | 'letter' | 'fit';
    orientation?: 'portrait' | 'landscape' | 'auto';
    margin?: number;
    enhanceScan?: boolean;
  } = {}
): Promise<Blob> {
  const pdf = await PDFDocument.create();
  const pageSize = options.pageSize || 'fit';
  const margin = options.margin !== undefined ? Math.max(0, options.margin) : 0;

  const SIZES = {
    a4: { width: 595.28, height: 841.89 },
    letter: { width: 612.0, height: 792.0 },
  };

  for (let i = 0; i < imageFiles.length; i++) {
    const imgFile = imageFiles[i];
    const { bytes, isPng } = await prepareImageBytesForPdf(imgFile, { enhanceScan: options.enhanceScan });
    let embeddedImg;

    try {
      embeddedImg = isPng ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
    } catch {
      if (typeof window !== 'undefined') {
        const bmp = await createImageBitmap(imgFile);
        try {
          const canvas = document.createElement('canvas');
          canvas.width = bmp.width;
          canvas.height = bmp.height;
          const ctx = canvas.getContext('2d', { alpha: false });
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(bmp, 0, 0);
            const fallbackBlob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.95));
            if (fallbackBlob) {
              const fallbackBytes = new Uint8Array(await fallbackBlob.arrayBuffer());
              embeddedImg = await pdf.embedJpg(fallbackBytes);
            }
          }
        } finally {
          if (typeof bmp.close === 'function') bmp.close();
        }
      }
      if (!embeddedImg) {
        throw new Error(`Failed to process image: ${imgFile.name}`);
      }
    }

    const { width: imgW, height: imgH } = embeddedImg;

    let pageW: number;
    let pageH: number;
    let drawW: number;
    let drawH: number;
    let x: number;
    let y: number;

    if (pageSize === 'fit') {
      const basePoints = 595.28;
      let naturalW = imgW;
      let naturalH = imgH;

      if (imgW > 1200 || imgH > 1200) {
        if (imgW >= imgH) {
          naturalW = (imgW / imgH) * basePoints;
          naturalH = basePoints;
        } else {
          naturalW = basePoints;
          naturalH = (imgH / imgW) * basePoints;
        }
      }

      if (margin === 0) {
        pageW = naturalW;
        pageH = naturalH;
        drawW = naturalW;
        drawH = naturalH;
        x = 0;
        y = 0;
      } else {
        pageW = naturalW + margin * 2;
        pageH = naturalH + margin * 2;
        drawW = naturalW;
        drawH = naturalH;
        x = margin;
        y = margin;
      }
    } else {
      const base = SIZES[pageSize] || SIZES.a4;
      const isLandscape =
        options.orientation === 'landscape' ||
        (options.orientation === 'auto' && imgW > imgH);

      pageW = isLandscape ? base.height : base.width;
      pageH = isLandscape ? base.width : base.height;

      const maxDrawW = Math.max(1, pageW - margin * 2);
      const maxDrawH = Math.max(1, pageH - margin * 2);

      const scale = Math.min(maxDrawW / imgW, maxDrawH / imgH);
      drawW = imgW * scale;
      drawH = imgH * scale;

      x = (pageW - drawW) / 2;
      y = (pageH - drawH) / 2;
    }

    const page = pdf.addPage([pageW, pageH]);
    page.drawImage(embeddedImg, {
      x,
      y,
      width: drawW,
      height: drawH,
    });

    if (i % 4 === 3) await yieldToMain();
  }

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([new Uint8Array(pdfBytes) as unknown as BlobPart], { type: 'application/pdf' });
}

// Helper to wrap arbitrary long tokens (such as URLs) safely
function wrapTextWords(
  text: string,
  maxWidth: number,
  measureWidth: (str: string) => number
): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let currentLine = '';

  const pushWrappedToken = (token: string) => {
    let chunk = '';
    for (const ch of token) {
      if (measureWidth(chunk + ch) > maxWidth && chunk.length > 0) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    if (chunk) currentLine = chunk;
  };

  for (const word of words) {
    const candidate = currentLine ? `${currentLine} ${word}` : word;
    if (measureWidth(candidate) <= maxWidth) {
      currentLine = candidate;
    } else {
      if (currentLine) {
        lines.push(currentLine);
        currentLine = '';
      }
      if (measureWidth(word) > maxWidth) {
        pushWrappedToken(word);
      } else {
        currentLine = word;
      }
    }
  }

  if (currentLine || lines.length === 0) {
    lines.push(currentLine);
  }
  return lines;
}

// 11. TEXT TO PDF
export async function textToPDF(
  text: string,
  options: {
    title?: string;
    fontSize?: number;
    fontFamily?: 'Helvetica' | 'Courier' | 'TimesRoman';
    lineNumbers?: boolean;
  } = {}
): Promise<Blob> {
  const pdf = await PDFDocument.create();
  const fontName =
    options.fontFamily === 'Courier'
      ? StandardFonts.Courier
      : options.fontFamily === 'TimesRoman'
      ? StandardFonts.TimesRoman
      : StandardFonts.Helvetica;

  const font = await pdf.embedFont(fontName);
  const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold);

  const fontSize = options.fontSize || 10;
  const lineHeight = fontSize * 1.45;
  const margin = 42;
  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const maxContentWidth = pageWidth - margin * 2;

  const rawLines = text.split(/\r?\n/);
  let currentPage = pdf.addPage([pageWidth, pageHeight]);
  let currentY = pageHeight - margin;

  if (options.title) {
    const safeTitle = sanitizeForPdf(options.title);
    currentPage.drawText(safeTitle, {
      x: margin,
      y: currentY - 14,
      size: 16,
      font: boldFont,
      color: rgb(0.1, 0.1, 0.15),
    });
    currentY -= 36;
  }

  let lineCount = 1;

  for (const rawLine of rawLines) {
    const safeLine = sanitizeForPdf(rawLine);
    const prefix = options.lineNumbers ? `${String(lineCount).padStart(3, ' ')} | ` : '';
    const wrapped = wrapTextWords(prefix + safeLine, maxContentWidth, (s) => font.widthOfTextAtSize(s, fontSize));

    for (let wIdx = 0; wIdx < wrapped.length; wIdx++) {
      if (currentY - lineHeight < margin) {
        currentPage = pdf.addPage([pageWidth, pageHeight]);
        currentY = pageHeight - margin;
      }

      const lineText =
        wIdx > 0 && options.lineNumbers ? `    | ${wrapped[wIdx]}` : wrapped[wIdx];

      if (lineText) {
        currentPage.drawText(lineText, {
          x: margin,
          y: currentY,
          size: fontSize,
          font,
          color: rgb(0.15, 0.15, 0.18),
        });
      }
      currentY -= lineHeight;
    }

    lineCount++;
  }

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([new Uint8Array(pdfBytes) as unknown as BlobPart], { type: 'application/pdf' });
}

// 12. GET PDF PAGE COUNT & METADATA INFO
export async function getPDFInfo(file: File): Promise<{
  pageCount: number;
  title: string;
  author: string;
  subject: string;
  keywords: string;
  isEncrypted: boolean;
}> {
  const arrayBuffer = await fileToArrayBuffer(file);
  const bytes = new Uint8Array(arrayBuffer);
  const isEncrypted = isPdfEncryptedBytes(bytes);

  try {
    const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
    return {
      pageCount: pdf.getPageCount(),
      title: pdf.getTitle() || '',
      author: pdf.getAuthor() || '',
      subject: pdf.getSubject() || '',
      keywords: pdf.getKeywords() || '',
      isEncrypted,
    };
  } catch {
    return {
      pageCount: 0,
      title: '',
      author: '',
      subject: '',
      keywords: '',
      isEncrypted,
    };
  }
}

// 13. UNLOCK PDF (Real decryption for standard password-protected PDFs AND .fileforge vaults)
export async function unlockPDF(
  file: File,
  password?: string,
  options: { onProgress?: (percent: number, message: string) => void; signal?: AbortSignal } = {}
): Promise<Blob> {
  options.signal?.throwIfAborted();
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // Case 1: FileForge AES-256-GCM vault
  if (bytes.length >= 32 && bytes[0] === 0x46 && bytes[1] === 0x4f && bytes[2] === 0x52 && bytes[3] === 0x47) {
    if (!password) {
      throw new Error('This .fileforge vault is encrypted. Please enter your password to unlock it.');
    }
    return unlockFileWithPassword(file, password);
  }

  // Case 2: Unencrypted PDF -> strip any stale restrictions cleanly via pdf-lib
  if (!isPdfEncryptedBytes(bytes)) {
    const pdf = await PDFDocument.load(buffer, { ignoreEncryption: true });
    const pdfBytes = await pdf.save({ useObjectStreams: true });
    return new Blob([new Uint8Array(pdfBytes) as unknown as BlobPart], { type: 'application/pdf' });
  }

  // Case 3: Standard Encrypted PDF -> genuinely decrypt using PDF.js with password!
  options.onProgress?.(15, 'Decrypting PDF security streams...');
  notifyProcessingActivity(true);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pdfDoc: any = null;

  try {
    const opened = await openPdfDocument(buffer, { password: password || '' });
    pdfDoc = opened.doc;
    const numPages: number = pdfDoc.numPages;

    const unlockedPdf = await PDFDocument.create();
    const canvas = document.createElement('canvas');

    try {
      for (let i = 1; i <= numPages; i++) {
        options.signal?.throwIfAborted();
        options.onProgress?.(
          Math.round(20 + (i / numPages) * 72),
          `Decrypting & reconstructing page ${i} of ${numPages}...`
        );

        const page = await pdfDoc.getPage(i);
        const origVp = page.getViewport({ scale: 1.0 });
        const maxOrigDim = Math.max(origVp.width, origVp.height);
        const renderScale = Math.min(2.2, Math.max(0.4, 2200 / Math.max(1, maxOrigDim)));
        const renderVp = page.getViewport({ scale: renderScale });

        canvas.width = Math.max(1, Math.floor(renderVp.width));
        canvas.height = Math.max(1, Math.floor(renderVp.height));
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) {
          page.cleanup();
          throw new Error('Canvas 2D context unavailable');
        }

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await page.render({ canvas, canvasContext: ctx, viewport: renderVp, background: '#ffffff' } as any).promise;
        page.cleanup();

        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Failed to export decrypted page'))),
            'image/jpeg',
            0.93
          );
        });

        const imgBytes = new Uint8Array(await blob.arrayBuffer());
        const embedded = await unlockedPdf.embedJpg(imgBytes);
        const newPage = unlockedPdf.addPage([origVp.width, origVp.height]);
        newPage.drawImage(embedded, { x: 0, y: 0, width: origVp.width, height: origVp.height });
        await yieldToMain();
      }
    } finally {
      canvas.width = 1;
      canvas.height = 1;
    }

    options.onProgress?.(96, 'Saving unlocked PDF...');
    const finalBytes = await unlockedPdf.save({ useObjectStreams: true });
    return new Blob([new Uint8Array(finalBytes) as unknown as BlobPart], { type: 'application/pdf' });
  } catch (err: unknown) {
    const errObj = err as { name?: string; code?: number; message?: string };
    if (errObj?.name === 'PasswordException') {
      if (errObj.code === 1) {
        throw new Error('This PDF requires an open password. Please enter the PDF password above and try again.');
      }
      throw new Error('Incorrect PDF password. Could not decrypt the document.');
    }
    throw err;
  } finally {
    notifyProcessingActivity(false);
    if (pdfDoc) {
      await destroyPdfDocument(pdfDoc);
    }
  }
}

// 14. GRAYSCALE PDF (True monochrome conversion accelerated by Web Worker)
export async function grayscalePDF(
  file: File,
  options: {
    onProgress?: (percent: number, message: string) => void;
    signal?: AbortSignal;
  } = {}
): Promise<Blob> {
  options.signal?.throwIfAborted();
  const arrayBuffer = await fileToArrayBuffer(file);
  options.signal?.throwIfAborted();

  options.onProgress?.(10, 'Initializing grayscale monochrome rendering engine...');
  notifyProcessingActivity(true);

  const workerBridge = new CompressionWorkerBridge();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pdfDoc: any = null;
  let reusableCanvas: HTMLCanvasElement | null = null;
  let reusableOffscreen: OffscreenCanvas | null = null;

  try {
    const opened = await openPdfDocument(arrayBuffer);
    pdfDoc = opened.doc;
    options.signal?.throwIfAborted();
    const numPages = pdfDoc.numPages;
    const newPdfDoc = await PDFDocument.create();

    for (let i = 1; i <= numPages; i++) {
      options.signal?.throwIfAborted();
      const pct = Math.round(15 + (i / numPages) * 78);
      options.onProgress?.(pct, `Converting page ${i} of ${numPages} to true grayscale...`);

      const page = await pdfDoc.getPage(i);
      const origVp = page.getViewport({ scale: 1.0 });
      const maxDim = Math.max(origVp.width, origVp.height);
      const scale = Math.min(1.85, Math.max(0.4, 2000 / Math.max(1, maxDim)));
      const renderVp = page.getViewport({ scale });

      const w = Math.max(1, Math.floor(renderVp.width));
      const h = Math.max(1, Math.floor(renderVp.height));

      let bitmap: ImageBitmap;
      if (typeof OffscreenCanvas !== 'undefined') {
        if (!reusableOffscreen) reusableOffscreen = new OffscreenCanvas(w, h);
        else {
          if (reusableOffscreen.width !== w) reusableOffscreen.width = w;
          if (reusableOffscreen.height !== h) reusableOffscreen.height = h;
        }
        const ctx = reusableOffscreen.getContext('2d', { alpha: false });
        if (!ctx) {
          page.cleanup();
          throw new Error('OffscreenCanvas 2D context unavailable');
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await page.render({ canvas: null, canvasContext: ctx, viewport: renderVp, intent: 'display', background: '#ffffff' } as any).promise;
        page.cleanup();
        bitmap = reusableOffscreen.transferToImageBitmap();
      } else {
        if (!reusableCanvas) reusableCanvas = document.createElement('canvas');
        reusableCanvas.width = w;
        reusableCanvas.height = h;
        const ctx = reusableCanvas.getContext('2d', { alpha: false });
        if (!ctx) {
          page.cleanup();
          throw new Error('Canvas 2D context unavailable');
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await page.render({ canvas: reusableCanvas, canvasContext: ctx, viewport: renderVp, intent: 'display', background: '#ffffff' } as any).promise;
        page.cleanup();
        bitmap = await createImageBitmap(reusableCanvas);
      }

      const encoded = await workerBridge.encodeImageBitmap(bitmap, {
        width: w,
        height: h,
        quality: 0.91,
        mimeType: 'image/jpeg',
        grayscale: true,
        signal: options.signal,
      });

      const embedded = await newPdfDoc.embedJpg(new Uint8Array(encoded.buffer));
      const newPage = newPdfDoc.addPage([origVp.width, origVp.height]);
      newPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: origVp.width,
        height: origVp.height,
      });

      await yieldToMain();
    }

    options.onProgress?.(96, 'Finalizing grayscale PDF document...');
    const finalBytes = await newPdfDoc.save({ useObjectStreams: true });
    return new Blob([new Uint8Array(finalBytes) as unknown as BlobPart], { type: 'application/pdf' });
  } finally {
    notifyProcessingActivity(false);
    workerBridge.terminate();
    if (reusableCanvas) {
      reusableCanvas.width = 1;
      reusableCanvas.height = 1;
      reusableCanvas = null;
    }
    if (reusableOffscreen) {
      reusableOffscreen.width = 1;
      reusableOffscreen.height = 1;
      reusableOffscreen = null;
    }
    if (pdfDoc) {
      await destroyPdfDocument(pdfDoc);
    }
  }
}

// 15. LOCK PDF WITH STANDARD PDF PASSWORD OR FILEFORGE AES-256-GCM VAULT
export async function lockPDFStandard(
  file: File,
  password: string,
  options: { allowPrint?: boolean; allowCopy?: boolean } = {}
): Promise<Blob> {
  const buffer = await file.arrayBuffer();
  const encrypted = await encryptPdfStandard(buffer, password, options);
  return new Blob([new Uint8Array(encrypted) as unknown as BlobPart], { type: 'application/pdf' });
}

export async function lockFileWithPassword(file: File, password: string): Promise<Blob> {
  const buffer = await file.arrayBuffer();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));

  const enc = new TextEncoder();
  const passKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  const aesKey = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-256',
    },
    passKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );

  const encryptedContent = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    buffer
  );

  const magic = new Uint8Array([0x46, 0x4f, 0x52, 0x47]); // "FORG"
  const totalLength = magic.length + salt.length + iv.length + encryptedContent.byteLength;
  const result = new Uint8Array(totalLength);

  let offset = 0;
  result.set(magic, offset); offset += magic.length;
  result.set(salt, offset); offset += salt.length;
  result.set(iv, offset); offset += iv.length;
  result.set(new Uint8Array(encryptedContent), offset);

  return new Blob([result], { type: 'application/octet-stream' });
}

// 16. UNLOCK FILE WITH PASSWORD
export async function unlockFileWithPassword(file: File, password: string): Promise<Blob> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (bytes.length >= 32 && bytes[0] === 0x46 && bytes[1] === 0x4f && bytes[2] === 0x52 && bytes[3] === 0x47) {
    const salt = bytes.slice(4, 20);
    const iv = bytes.slice(20, 32);
    const ciphertext = bytes.slice(32);

    const enc = new TextEncoder();
    const passKey = await crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      'PBKDF2',
      false,
      ['deriveKey']
    );

    const aesKey = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt,
        iterations: 100000,
        hash: 'SHA-256',
      },
      passKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );

    try {
      const decrypted = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        aesKey,
        ciphertext
      );
      return new Blob([decrypted], { type: 'application/pdf' });
    } catch {
      throw new Error('Incorrect password. Could not decrypt the file.');
    }
  } else {
    return unlockPDF(file, password);
  }
}

// 17. PDF TO IMAGES
export async function pdfToImages(
  file: File,
  format: 'image/png' | 'image/jpeg' = 'image/png',
  scale: number = 2,
  onProgress?: (percent: number, message: string) => void,
  signal?: AbortSignal,
  transparentPng: boolean = false
): Promise<{
  zipBlob: Blob;
  images: { pageNum: number; blob: Blob; url: string; name: string }[];
}> {
  signal?.throwIfAborted();
  const arrayBuffer = await fileToArrayBuffer(file);
  signal?.throwIfAborted();

  onProgress?.(10, 'Loading PDF document for image export...');
  notifyProcessingActivity(true);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pdfDoc: any = null;

  try {
    const opened = await openPdfDocument(arrayBuffer);
    pdfDoc = opened.doc;
    signal?.throwIfAborted();
    const numPages = pdfDoc.numPages;

    const images: { pageNum: number; blob: Blob; url: string; name: string }[] = [];
    const zip = new JSZip();
    const baseName = file.name.replace(/\.[^/.]+$/, '');
    const ext = format === 'image/jpeg' ? 'jpg' : 'png';

    const canvas = document.createElement('canvas');
    const MAX_EXPORT_DIM = 4096;

    try {
      for (let i = 1; i <= numPages; i++) {
        signal?.throwIfAborted();
        const pct = Math.round(15 + (i / numPages) * 75);
        onProgress?.(pct, `Exporting page ${i} of ${numPages} as ${ext.toUpperCase()}...`);

        const page = await pdfDoc.getPage(i);
        const baseVp = page.getViewport({ scale: 1.0 });
        const maxDim = Math.max(baseVp.width, baseVp.height);
        const safeScale = Math.min(scale, MAX_EXPORT_DIM / Math.max(1, maxDim));
        const viewport = page.getViewport({ scale: safeScale });

        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const useAlpha = format === 'image/png' && transparentPng;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          page.cleanup();
          continue;
        }

        if (useAlpha) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        } else {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }

        await page.render({
          canvas,
          canvasContext: ctx,
          viewport,
          background: useAlpha ? 'rgba(0,0,0,0)' : '#ffffff',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any).promise;
        page.cleanup();

        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => {
              if (b) resolve(b);
              else reject(new Error('Canvas export failed'));
            },
            format,
            0.93
          );
        });

        const pageFileName = `${baseName}-page-${i}.${ext}`;
        const url = URL.createObjectURL(blob);
        images.push({ pageNum: i, blob, url, name: pageFileName });

        const imgBuffer = await blob.arrayBuffer();
        zip.file(pageFileName, imgBuffer, { compression: 'STORE' });
        await yieldToMain();
      }

      onProgress?.(95, 'Packaging images into ZIP archive...');
      const zipBlob = await zip.generateAsync({
        type: 'blob',
        compression: 'STORE',
      });
      return { zipBlob, images };
    } catch (err) {
      for (const img of images) {
        try {
          URL.revokeObjectURL(img.url);
        } catch {
          // ignore
        }
      }
      throw err;
    } finally {
      canvas.width = 1;
      canvas.height = 1;
    }
  } finally {
    notifyProcessingActivity(false);
    if (pdfDoc) {
      await destroyPdfDocument(pdfDoc);
    }
  }
}
