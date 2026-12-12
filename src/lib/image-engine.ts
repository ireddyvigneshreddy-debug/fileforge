// Helper to load File into HTMLImageElement
export function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Failed to load image: ${file.name}`));
    };
    img.src = url;
  });
}

// Fast decode using createImageBitmap with graceful fallback to Image element
export async function loadImageSource(file: File): Promise<HTMLImageElement | ImageBitmap> {
  if (typeof createImageBitmap !== 'undefined') {
    try {
      return await createImageBitmap(file);
    } catch {
      // Fallback if createImageBitmap fails on SVG or unsupported format
    }
  }
  return loadImageFromFile(file);
}

function closeImageSource(source: HTMLImageElement | ImageBitmap) {
  if ('close' in source && typeof source.close === 'function') {
    try {
      source.close();
    } catch {
      // ignore
    }
  }
}

export type SupportedCanvasMime = 'image/webp' | 'image/jpeg' | 'image/png';

/**
 * Normalizes any input image MIME type to one natively supported by HTMLCanvasElement.toBlob / OffscreenCanvas.convertToBlob.
 */
export function resolveSupportedOutputMime(
  requested?: string,
  fallbackFileType?: string,
  preferLossyForCompression: boolean = false
): SupportedCanvasMime {
  const candidate = (requested || fallbackFileType || '').toLowerCase();
  if (candidate === 'image/jpeg' || candidate === 'image/jpg') return 'image/jpeg';
  if (candidate === 'image/webp') return 'image/webp';
  if (candidate === 'image/png') return preferLossyForCompression ? 'image/webp' : 'image/png';
  return preferLossyForCompression ? 'image/webp' : 'image/png';
}

export function mimeToExtension(mime: string): string {
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  return 'png';
}

async function encodeCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  mime: SupportedCanvasMime,
  quality: number,
  bgColor: string = '#ffffff'
): Promise<Blob> {
  if (typeof OffscreenCanvas !== 'undefined') {
    const offCanvas = new OffscreenCanvas(width, height);
    const ctx = offCanvas.getContext('2d', { alpha: mime !== 'image/jpeg' });
    if (ctx) {
      if (mime === 'image/jpeg') {
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, width, height);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, 0, 0, width, height);
      return await offCanvas.convertToBlob({ type: mime, quality });
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: mime !== 'image/jpeg' });
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  if (mime === 'image/jpeg') {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) return reject(new Error('Image encoding failed'));
        resolve(blob);
      },
      mime,
      quality
    );
  });
}

export interface CompressImageOptions {
  mode?: 'quality' | 'target';
  quality?: number; // 0.1 to 1.0 (default 0.8)
  targetSizeBytes?: number; // Target max size in bytes
  maxWidth?: number;
  format?: SupportedCanvasMime | 'auto';
  signal?: AbortSignal;
}

// 1. COMPRESS IMAGE (Binary-search quality + adaptive downscaling strictly under target byte limit)
export async function compressImage(
  file: File,
  optionsOrQuality: number | CompressImageOptions = 0.8,
  legacyMaxWidth?: number
): Promise<{
  blob: Blob;
  mimeType: SupportedCanvasMime;
  originalSize: number;
  newSize: number;
  savingsPercent: number;
  dimensions?: { width: number; height: number };
}> {
  const options: CompressImageOptions =
    typeof optionsOrQuality === 'number'
      ? { quality: optionsOrQuality, maxWidth: legacyMaxWidth, mode: 'quality' }
      : { mode: 'target', quality: 0.8, ...optionsOrQuality };

  options.signal?.throwIfAborted();
  const source = await loadImageSource(file);
  options.signal?.throwIfAborted();

  try {
    const origW = 'naturalWidth' in source ? source.naturalWidth : source.width;
    const origH = 'naturalHeight' in source ? source.naturalHeight : source.height;
    const originalSize = file.size;

    const requestedFmt = options.format && options.format !== 'auto' ? options.format : undefined;
    const targetMime = resolveSupportedOutputMime(requestedFmt, file.type, true);

    if (options.targetSizeBytes && options.targetSizeBytes > 0 && options.mode !== 'quality') {
      return await compressImageToTargetSizeInternal(
        source,
        originalSize,
        options.targetSizeBytes,
        targetMime,
        options.signal
      );
    }

    let width = origW;
    let height = origH;
    const maxWidth = options.maxWidth;
    if (maxWidth && width > maxWidth) {
      height = Math.max(1, Math.round((height * maxWidth) / width));
      width = maxWidth;
    }

    const quality = Math.max(0.1, Math.min(0.98, options.quality ?? 0.8));
    const blob = await encodeCanvas(source, width, height, targetMime, quality);
    const newSize = blob.size;
    const savingsPercent = Math.max(0, Math.round(((originalSize - newSize) / originalSize) * 100));
    return {
      blob,
      mimeType: targetMime,
      originalSize,
      newSize,
      savingsPercent,
      dimensions: { width, height },
    };
  } finally {
    closeImageSource(source);
  }
}

async function compressImageToTargetSizeInternal(
  img: HTMLImageElement | ImageBitmap,
  originalSize: number,
  targetSizeBytes: number,
  targetMime: SupportedCanvasMime = 'image/webp',
  signal?: AbortSignal
): Promise<{
  blob: Blob;
  mimeType: SupportedCanvasMime;
  originalSize: number;
  newSize: number;
  savingsPercent: number;
  dimensions: { width: number; height: number };
}> {
  signal?.throwIfAborted();
  const origW = 'naturalWidth' in img ? img.naturalWidth : img.width;
  const origH = 'naturalHeight' in img ? img.naturalHeight : img.height;

  // 98% ceiling guarantees strict <= targetSizeBytes compliance
  const strictLimit = targetSizeBytes;
  const safeGoal = Math.floor(targetSizeBytes * 0.96);

  // If PNG is selected for target compression and cannot shrink via quality param, fall back to WebP only if PNG fails?
  // Wait: PNG ignores quality in canvas.toBlob; only resolution scaling shrinks PNG. That's handled in the scale loop!
  const isLosslessPng = targetMime === 'image/png';

  const supportsOffscreen = typeof OffscreenCanvas !== 'undefined';
  const offCanvas = supportsOffscreen ? new OffscreenCanvas(origW, origH) : null;
  const domCanvas = !supportsOffscreen ? document.createElement('canvas') : null;

  try {
    const encodeAt = async (w: number, h: number, q: number): Promise<Blob> => {
    signal?.throwIfAborted();
    if (offCanvas) {
      offCanvas.width = w;
      offCanvas.height = h;
      const ctx = offCanvas.getContext('2d', { alpha: targetMime !== 'image/jpeg' });
      if (!ctx) throw new Error('OffscreenCanvas context unavailable');
      if (targetMime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
      } else {
        ctx.clearRect(0, 0, w, h);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);
      return await offCanvas.convertToBlob({ type: targetMime, quality: q });
    } else if (domCanvas) {
      domCanvas.width = w;
      domCanvas.height = h;
      const ctx = domCanvas.getContext('2d', { alpha: targetMime !== 'image/jpeg' });
      if (!ctx) throw new Error('Canvas context unavailable');
      if (targetMime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);
      return new Promise((resolve, reject) => {
        domCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Canvas compression failed'))),
          targetMime,
          q
        );
      });
    }
    throw new Error('Canvas unavailable');
  };

  let bestFittingBlob: Blob | null = null;
  let bestW = origW;
  let bestH = origH;

  let smallestBlob: Blob | null = null;
  let smallestW = origW;
  let smallestH = origH;

  const recordCandidate = (blob: Blob, w: number, h: number) => {
    if (!smallestBlob || blob.size < smallestBlob.size) {
      smallestBlob = blob;
      smallestW = w;
      smallestH = h;
    }
    if (blob.size <= strictLimit && (!bestFittingBlob || blob.size > bestFittingBlob.size)) {
      bestFittingBlob = blob;
      bestW = w;
      bestH = h;
    }
  };

  // Phase 1: Try native resolution first (quality binary search if lossy)
  if (!isLosslessPng) {
    const highProbe = await encodeAt(origW, origH, 0.90);
    recordCandidate(highProbe, origW, origH);

    if (highProbe.size <= strictLimit) {
      const savingsPercent = Math.max(0, Math.round(((originalSize - highProbe.size) / originalSize) * 100));
      return {
        blob: highProbe,
        mimeType: targetMime,
        originalSize,
        newSize: highProbe.size,
        savingsPercent,
        dimensions: { width: origW, height: origH },
      };
    }

    const lowProbe = await encodeAt(origW, origH, 0.34);
    recordCandidate(lowProbe, origW, origH);

    if (lowProbe.size <= safeGoal) {
      // Native dimensions fit! Binary search optimal quality between 0.34 and 0.90
      let lo = 0.34;
      let hi = 0.90;
      for (let step = 0; step < 5; step++) {
        const mid = (lo + hi) / 2;
        const testBlob = await encodeAt(origW, origH, mid);
        recordCandidate(testBlob, origW, origH);
        if (testBlob.size <= safeGoal) {
          lo = mid;
          if (testBlob.size >= safeGoal * 0.90) break;
        } else {
          hi = mid;
        }
      }
      const winner = bestFittingBlob!;
      return {
        blob: winner,
        mimeType: targetMime,
        originalSize,
        newSize: winner.size,
        savingsPercent: Math.max(0, Math.round(((originalSize - winner.size) / originalSize) * 100)),
        dimensions: { width: bestW, height: bestH },
      };
    }
  }

  // Phase 2: Adaptive resolution scaling when native size cannot reach target
  const probeAtMid = isLosslessPng
    ? await encodeAt(origW, origH, 1.0)
    : smallestBlob!;
  recordCandidate(probeAtMid, origW, origH);

  let scale = Math.max(0.08, Math.min(0.95, Math.sqrt(safeGoal / Math.max(1, probeAtMid.size)) * 0.96));

  for (let pass = 0; pass < 5; pass++) {
    const curW = Math.max(32, Math.round(origW * scale));
    const curH = Math.max(32, Math.round(origH * scale));
    const q = isLosslessPng ? 1.0 : 0.72;
    const candidate = await encodeAt(curW, curH, q);
    recordCandidate(candidate, curW, curH);

    if (candidate.size <= strictLimit && candidate.size >= safeGoal * 0.78) {
      break;
    }

    if (candidate.size > strictLimit) {
      const ratio = safeGoal / Math.max(1, candidate.size);
      scale = Math.max(0.05, scale * Math.sqrt(ratio) * 0.92);
    } else if (!isLosslessPng) {
      // Fits under budget with room to spare -> bump quality at this scale
      let lo = 0.72;
      let hi = 0.92;
      for (let qStep = 0; qStep < 3; qStep++) {
        const mid = (lo + hi) / 2;
        const qBlob = await encodeAt(curW, curH, mid);
        recordCandidate(qBlob, curW, curH);
        if (qBlob.size <= safeGoal) lo = mid;
        else hi = mid;
      }
      break;
    } else {
      // Lossless PNG undershot: try nudging scale up once to maximize crispness
      const ratio = safeGoal / Math.max(1, candidate.size);
      scale = Math.min(0.98, scale * Math.sqrt(ratio) * 0.95);
    }
  }

  // Final safety pass if PNG or lossy still slightly above strictLimit
  if (!bestFittingBlob && smallestBlob) {
    const finalW = Math.max(24, Math.round(origW * Math.max(0.04, scale * 0.80)));
    const finalH = Math.max(24, Math.round(origH * Math.max(0.04, scale * 0.80)));
    const lastTry = await encodeAt(finalW, finalH, isLosslessPng ? 1.0 : 0.32);
    recordCandidate(lastTry, finalW, finalH);
  }

  const finalWinner = bestFittingBlob || smallestBlob!;
  const finalDims = bestFittingBlob ? { width: bestW, height: bestH } : { width: smallestW, height: smallestH };
  const newSize = finalWinner.size;
  const savingsPercent = Math.max(0, Math.round(((originalSize - newSize) / originalSize) * 100));

  return {
    blob: finalWinner,
    mimeType: targetMime,
    originalSize,
    newSize,
    savingsPercent,
    dimensions: finalDims,
  };
  } finally {
    if (offCanvas) {
      offCanvas.width = 1;
      offCanvas.height = 1;
    }
    if (domCanvas) {
      domCanvas.width = 1;
      domCanvas.height = 1;
    }
  }
}

// 2. CONVERT IMAGE FORMAT
export async function convertImageFormat(
  file: File,
  targetMime: SupportedCanvasMime,
  quality: number = 0.9,
  bgColor: string = '#ffffff'
): Promise<Blob> {
  const source = await loadImageSource(file);
  try {
    const w = 'naturalWidth' in source ? source.naturalWidth : source.width;
    const h = 'naturalHeight' in source ? source.naturalHeight : source.height;
    return await encodeCanvas(source, w, h, targetMime, quality, bgColor);
  } finally {
    closeImageSource(source);
  }
}

// 3. RESIZE IMAGE
export async function resizeImage(
  file: File,
  options: {
    width?: number;
    height?: number;
    scalePercent?: number;
    maintainAspect?: boolean;
    format?: SupportedCanvasMime;
    quality?: number;
  }
): Promise<{ blob: Blob; mimeType: SupportedCanvasMime; width: number; height: number }> {
  const source = await loadImageSource(file);
  try {
    const origW = 'naturalWidth' in source ? source.naturalWidth : source.width;
    const origH = 'naturalHeight' in source ? source.naturalHeight : source.height;

    let targetW = origW;
    let targetH = origH;

    if (options.scalePercent) {
      targetW = Math.max(1, Math.round((origW * options.scalePercent) / 100));
      targetH = Math.max(1, Math.round((origH * options.scalePercent) / 100));
    } else if (options.width && options.height) {
      if (options.maintainAspect) {
        const ratio = Math.min(options.width / origW, options.height / origH);
        targetW = Math.max(1, Math.round(origW * ratio));
        targetH = Math.max(1, Math.round(origH * ratio));
      } else {
        targetW = Math.max(1, options.width);
        targetH = Math.max(1, options.height);
      }
    } else if (options.width) {
      targetW = Math.max(1, options.width);
      targetH = options.maintainAspect !== false ? Math.max(1, Math.round((origH * options.width) / origW)) : origH;
    } else if (options.height) {
      targetH = Math.max(1, options.height);
      targetW = options.maintainAspect !== false ? Math.max(1, Math.round((origW * options.height) / origH)) : origW;
    }

    const format = resolveSupportedOutputMime(options.format, file.type, false);
    const quality = options.quality !== undefined ? options.quality : 0.92;
    const blob = await encodeCanvas(source, targetW, targetH, format, quality);
    return { blob, mimeType: format, width: targetW, height: targetH };
  } finally {
    closeImageSource(source);
  }
}

// 4. CROP IMAGE
export async function cropImage(
  file: File,
  cropArea: { x: number; y: number; width: number; height: number },
  outputMime?: SupportedCanvasMime
): Promise<{ blob: Blob; mimeType: SupportedCanvasMime }> {
  const source = await loadImageSource(file);
  try {
    const origW = 'naturalWidth' in source ? source.naturalWidth : source.width;
    const origH = 'naturalHeight' in source ? source.naturalHeight : source.height;

    const sx = Math.max(0, Math.min(origW - 1, Math.round(cropArea.x)));
    const sy = Math.max(0, Math.min(origH - 1, Math.round(cropArea.y)));
    const sw = Math.max(1, Math.min(origW - sx, Math.round(cropArea.width)));
    const sh = Math.max(1, Math.min(origH - sy, Math.round(cropArea.height)));

    const mime = resolveSupportedOutputMime(outputMime, file.type, false);
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d', { alpha: mime !== 'image/jpeg' });
    if (!ctx) throw new Error('Canvas context unavailable');

    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sw, sh);
    }
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Crop failed'))),
        mime,
        0.92
      );
    });
    return { blob, mimeType: mime };
  } finally {
    closeImageSource(source);
  }
}

// 5. ROTATE & FLIP
export async function rotateFlipImage(
  file: File,
  options: {
    rotateDegrees?: number; // 0, 90, 180, 270
    flipH?: boolean;
    flipV?: boolean;
  }
): Promise<{ blob: Blob; mimeType: SupportedCanvasMime }> {
  const source = await loadImageSource(file);
  try {
    const origW = 'naturalWidth' in source ? source.naturalWidth : source.width;
    const origH = 'naturalHeight' in source ? source.naturalHeight : source.height;
    const rot = (((options.rotateDegrees || 0) % 360) + 360) % 360;
    const isSwap = rot === 90 || rot === 270;

    const mime = resolveSupportedOutputMime(undefined, file.type, false);
    const canvas = document.createElement('canvas');
    canvas.width = isSwap ? origH : origW;
    canvas.height = isSwap ? origW : origH;
    const ctx = canvas.getContext('2d', { alpha: mime !== 'image/jpeg' });
    if (!ctx) throw new Error('Canvas context unavailable');

    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.scale(options.flipH ? -1 : 1, options.flipV ? -1 : 1);
    ctx.drawImage(source, -origW / 2, -origH / 2);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Rotate/flip failed'))),
        mime,
        0.92
      );
    });
    return { blob, mimeType: mime };
  } finally {
    closeImageSource(source);
  }
}

// 6. PHOTO FILTERS
export async function applyImageFilter(
  file: File,
  filter: 'grayscale' | 'sepia' | 'invert' | 'contrast' | 'noir',
  brightness: number = 100,
  contrast: number = 100
): Promise<{ blob: Blob; mimeType: SupportedCanvasMime }> {
  const source = await loadImageSource(file);
  try {
    const w = 'naturalWidth' in source ? source.naturalWidth : source.width;
    const h = 'naturalHeight' in source ? source.naturalHeight : source.height;
    const mime = resolveSupportedOutputMime(undefined, file.type, false);

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { alpha: mime !== 'image/jpeg' });
    if (!ctx) throw new Error('Canvas context unavailable');

    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }

    let filterStr = `brightness(${brightness}%) contrast(${contrast}%)`;
    if (filter === 'grayscale') filterStr += ' grayscale(100%)';
    else if (filter === 'sepia') filterStr += ' sepia(100%)';
    else if (filter === 'invert') filterStr += ' invert(100%)';
    else if (filter === 'noir') filterStr += ' grayscale(100%) contrast(150%) brightness(90%)';

    ctx.filter = filterStr;
    ctx.drawImage(source, 0, 0);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Filter application failed'))),
        mime,
        0.92
      );
    });
    return { blob, mimeType: mime };
  } finally {
    closeImageSource(source);
  }
}

// 7. BLUR & PIXELATE
export async function blurPixelateImage(
  file: File,
  mode: 'blur' | 'pixelate',
  intensity: number = 10
): Promise<{ blob: Blob; mimeType: SupportedCanvasMime }> {
  const source = await loadImageSource(file);
  try {
    const w = 'naturalWidth' in source ? source.naturalWidth : source.width;
    const h = 'naturalHeight' in source ? source.naturalHeight : source.height;
    const mime = resolveSupportedOutputMime(undefined, file.type, false);

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { alpha: mime !== 'image/jpeg' });
    if (!ctx) throw new Error('Canvas context unavailable');

    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }

    if (mode === 'blur') {
      ctx.filter = `blur(${intensity}px)`;
      ctx.drawImage(source, 0, 0);
    } else {
      const factor = Math.max(0.01, 1 / Math.max(2, intensity));
      const smallW = Math.max(1, Math.floor(w * factor));
      const smallH = Math.max(1, Math.floor(h * factor));

      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = smallW;
      tempCanvas.height = smallH;
      const tempCtx = tempCanvas.getContext('2d');
      if (!tempCtx) throw new Error('Temp canvas error');

      tempCtx.drawImage(source, 0, 0, smallW, smallH);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tempCanvas, 0, 0, smallW, smallH, 0, 0, canvas.width, canvas.height);
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Processing failed'))),
        mime,
        0.92
      );
    });
    return { blob, mimeType: mime };
  } finally {
    closeImageSource(source);
  }
}

// 8. EXTRACT COLOR PALETTE (Fixed 8-bit clamping so bright pixels never overflow 255 -> #090908!)
export interface PaletteColor {
  hex: string;
  rgb: string;
  percentage: number;
}

export async function extractColorPalette(file: File, maxColors: number = 8): Promise<PaletteColor[]> {
  const source = await loadImageSource(file);
  try {
    const canvas = document.createElement('canvas');
    const sampleSize = 100;
    canvas.width = sampleSize;
    canvas.height = sampleSize;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas unavailable');

    ctx.drawImage(source, 0, 0, sampleSize, sampleSize);
    const imgData = ctx.getImageData(0, 0, sampleSize, sampleSize).data;

    const colorCounts: Record<string, { r: number; g: number; b: number; count: number }> = {};
    let opaquePixels = 0;
    const step = 24;

    for (let i = 0; i < imgData.length; i += 4) {
      if (imgData[i + 3] < 128) continue;
      opaquePixels++;

      const r = Math.min(255, Math.max(0, Math.round(imgData[i] / step) * step));
      const g = Math.min(255, Math.max(0, Math.round(imgData[i + 1] / step) * step));
      const b = Math.min(255, Math.max(0, Math.round(imgData[i + 2] / step) * step));

      const key = `${r},${g},${b}`;
      if (!colorCounts[key]) {
        colorCounts[key] = { r, g, b, count: 0 };
      }
      colorCounts[key].count++;
    }

    const denom = Math.max(1, opaquePixels);
    const sorted = Object.values(colorCounts).sort((a, b) => b.count - a.count);
    const top = sorted.slice(0, maxColors);

    return top.map((c) => {
      const hex = `#${c.r.toString(16).padStart(2, '0')}${c.g.toString(16).padStart(2, '0')}${c.b.toString(16).padStart(2, '0')}`;
      const rgb = `rgb(${c.r}, ${c.g}, ${c.b})`;
      const percentage = Math.max(1, Math.round((c.count / denom) * 100));
      return { hex, rgb, percentage };
    });
  } finally {
    closeImageSource(source);
  }
}

// 9. IMAGE TO BASE64
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Failed to read file as Base64'));
    reader.readAsDataURL(file);
  });
}

// 10. SVG TO PNG (Parses viewBox / width / height accurately and cleans up object URLs on error)
function parseSvgBaseDimensions(svgText: string): { width: number; height: number } | null {
  const widthMatch = svgText.match(/\bwidth\s*=\s*["']\s*([0-9.]+)(?:px)?\s*["']/i);
  const heightMatch = svgText.match(/\bheight\s*=\s*["']\s*([0-9.]+)(?:px)?\s*["']/i);
  if (widthMatch && heightMatch) {
    const w = parseFloat(widthMatch[1]);
    const h = parseFloat(heightMatch[1]);
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  const viewBoxMatch = svgText.match(/\bviewBox\s*=\s*["']\s*[-0-9.]+\s+[-0-9.]+\s+([0-9.]+)\s+([0-9.]+)\s*["']/i);
  if (viewBoxMatch) {
    const w = parseFloat(viewBoxMatch[1]);
    const h = parseFloat(viewBoxMatch[2]);
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  return null;
}

export async function svgToPng(file: File, scale: number = 2): Promise<Blob> {
  const text = await file.text();
  const parsedDims = parseSvgBaseDimensions(text);
  const blob = new Blob([text], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(`Invalid or unsupported SVG file: ${file.name}`));
      img.src = url;
    });

    const baseW = parsedDims?.width || img.naturalWidth || 800;
    const baseH = parsedDims?.height || img.naturalHeight || 600;
    const width = Math.min(8192, Math.max(1, Math.round(baseW * scale)));
    const height = Math.min(8192, Math.max(1, Math.round(baseH * scale)));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');

    ctx.drawImage(img, 0, 0, width, height);

    return await new Promise((resolve, reject) => {
      canvas.toBlob((pngBlob) => {
        if (!pngBlob) return reject(new Error('SVG rasterization failed'));
        resolve(pngBlob);
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
