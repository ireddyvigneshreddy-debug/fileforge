/**
 * Dedicated Web Worker & OffscreenCanvas client-side compression pipeline.
 * Offloads heavy canvas rendering, optional grayscale conversion, and JPEG/WebP encoding
 * off the main UI thread, with automatic handshake verification and seamless main-thread fallback.
 */

export interface EncodeTaskOptions {
  width: number;
  height: number;
  quality: number;
  mimeType?: string;
  grayscale?: boolean;
  signal?: AbortSignal;
}

export interface EncodeTaskResult {
  buffer: ArrayBuffer;
  size: number;
}

// Inline worker script source (avoids bundler asset resolution and CORS issues)
const WORKER_SCRIPT = `
(function init() {
  try {
    var testCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : null;
    var testCtx = testCanvas ? testCanvas.getContext('2d') : null;
    self.postMessage({ type: 'ready', ok: Boolean(testCtx) });
  } catch (e) {
    self.postMessage({ type: 'ready', ok: false });
  }
})();

let reusableWorkerCanvas = null;
function getWorkerCanvas(width, height) {
  if (!reusableWorkerCanvas) {
    reusableWorkerCanvas = new OffscreenCanvas(width, height);
  } else {
    if (reusableWorkerCanvas.width !== width) reusableWorkerCanvas.width = width;
    if (reusableWorkerCanvas.height !== height) reusableWorkerCanvas.height = height;
  }
  return reusableWorkerCanvas;
}

self.onmessage = async (e) => {
  const { id, type, bitmap, width, height, quality, mimeType, grayscale } = e.data;
  if (type === 'encode-bitmap') {
    try {
      if (typeof OffscreenCanvas === 'undefined') {
        throw new Error('OffscreenCanvas is not supported in this worker environment.');
      }
      const canvas = getWorkerCanvas(width, height);
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: Boolean(grayscale) });
      if (!ctx) {
        throw new Error('Failed to acquire OffscreenCanvas 2D context');
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);

      if (bitmap && typeof bitmap.close === 'function') {
        bitmap.close();
      }

      if (grayscale) {
        const imgData = ctx.getImageData(0, 0, width, height);
        const data = imgData.data;
        for (let i = 0; i < data.length; i += 4) {
          const gray = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) | 0;
          data[i] = gray;
          data[i + 1] = gray;
          data[i + 2] = gray;
        }
        ctx.putImageData(imgData, 0, 0);
      }

      const blob = await canvas.convertToBlob({
        type: mimeType || 'image/jpeg',
        quality: quality !== undefined ? quality : 0.75,
      });

      const buffer = await blob.arrayBuffer();
      self.postMessage({ id, success: true, buffer, size: blob.size }, [buffer]);
    } catch (err) {
      if (bitmap && typeof bitmap.close === 'function') {
        bitmap.close();
      }
      self.postMessage({
        id,
        success: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
};
`;

export class CompressionWorkerBridge {
  private worker: Worker | null = null;
  private blobUrl: string | null = null;
  private nextTaskId = 1;
  private pendingTasks = new Map<
    number,
    {
      resolve: (res: EncodeTaskResult) => void;
      reject: (err: Error) => void;
      cleanup?: () => void;
    }
  >();
  private fallbackCanvas: HTMLCanvasElement | null = null;
  private reusableOffscreen: OffscreenCanvas | null = null;
  private workerReady = false;
  private readyTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private readyPromise: Promise<boolean>;
  private resolveReady: ((ok: boolean) => void) | null = null;

  constructor() {
    this.readyPromise = new Promise<boolean>((resolve) => {
      this.resolveReady = resolve;
    });
    this.initWorker();
  }

  private initWorker() {
    if (typeof window === 'undefined' || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
      this.workerReady = false;
      this.resolveReady?.(false);
      this.resolveReady = null;
      return;
    }

    try {
      const blob = new Blob([WORKER_SCRIPT], { type: 'application/javascript' });
      this.blobUrl = URL.createObjectURL(blob);
      const w = new Worker(this.blobUrl);

      this.readyTimeoutId = setTimeout(() => {
        this.readyTimeoutId = null;
        if (this.resolveReady) {
          this.workerReady = false;
          this.resolveReady(false);
          this.resolveReady = null;
        }
        // Cleanly terminate stalled worker so it never leaks or flips ready mid-run
        w.onmessage = null;
        w.onerror = null;
        w.terminate();
        if (this.worker === w) {
          this.worker = null;
        }
        if (this.blobUrl) {
          URL.revokeObjectURL(this.blobUrl);
          this.blobUrl = null;
        }
      }, 600);

      w.onmessage = (e: MessageEvent) => {
        const data = e.data;
        if (data?.type === 'ready') {
          if (this.readyTimeoutId) {
            clearTimeout(this.readyTimeoutId);
            this.readyTimeoutId = null;
          }
          this.workerReady = Boolean(data.ok);
          this.resolveReady?.(this.workerReady);
          this.resolveReady = null;
          if (!this.workerReady) {
            w.onmessage = null;
            w.onerror = null;
            w.terminate();
            this.worker = null;
            if (this.blobUrl) {
              URL.revokeObjectURL(this.blobUrl);
              this.blobUrl = null;
            }
          }
          return;
        }

        const { id, success, buffer, size, error } = data;
        const task = this.pendingTasks.get(id);
        if (!task) return;
        this.pendingTasks.delete(id);
        task.cleanup?.();

        if (success) {
          task.resolve({ buffer, size });
        } else {
          task.reject(new Error(error || 'Worker encoding failed'));
        }
      };

      w.onerror = (e: ErrorEvent) => {
        if (this.readyTimeoutId) {
          clearTimeout(this.readyTimeoutId);
          this.readyTimeoutId = null;
        }
        console.warn('Compression worker error, switching to main-thread fallback:', e?.message || e);
        this.workerReady = false;
        this.resolveReady?.(false);
        this.resolveReady = null;
        this.worker = null;
        for (const [id, task] of this.pendingTasks.entries()) {
          this.pendingTasks.delete(id);
          task.cleanup?.();
          task.reject(new Error('Worker encoding interrupted'));
        }
      };

      this.worker = w;
    } catch (err) {
      console.warn('Unable to initialize compression worker, falling back to main-thread execution:', err);
      this.workerReady = false;
      this.resolveReady?.(false);
      this.resolveReady = null;
    }
  }

  /**
   * Encodes an ImageBitmap into JPEG/WebP bytes.
   * Runs in the Web Worker when verified ready, or falls back cleanly to main-thread canvas.
   */
  async encodeImageBitmap(
    bitmap: ImageBitmap,
    options: EncodeTaskOptions
  ): Promise<EncodeTaskResult> {
    const { width, height, quality, mimeType = 'image/jpeg', grayscale = false, signal } = options;

    if (signal?.aborted) {
      if (typeof bitmap.close === 'function') bitmap.close();
      throw new DOMException('Operation aborted', 'AbortError');
    }

    const isReady = await this.readyPromise;
    if (signal?.aborted) {
      if (typeof bitmap.close === 'function') bitmap.close();
      throw new DOMException('Operation aborted', 'AbortError');
    }

    const activeWorker = this.worker;
    if (isReady && this.workerReady && activeWorker) {
      return new Promise<EncodeTaskResult>((resolve, reject) => {
        const id = this.nextTaskId++;

        let abortListener: (() => void) | undefined;
        if (signal) {
          abortListener = () => {
            if (this.pendingTasks.has(id)) {
              this.pendingTasks.delete(id);
              reject(new DOMException('Operation aborted', 'AbortError'));
            }
          };
          signal.addEventListener('abort', abortListener, { once: true });
        }

        const cleanup = () => {
          if (signal && abortListener) {
            signal.removeEventListener('abort', abortListener);
          }
        };

        this.pendingTasks.set(id, { resolve, reject, cleanup });

        try {
          activeWorker.postMessage(
            {
              id,
              type: 'encode-bitmap',
              bitmap,
              width,
              height,
              quality,
              mimeType,
              grayscale,
            },
            [bitmap]
          );
        } catch {
          this.pendingTasks.delete(id);
          cleanup();
          this.fallbackEncode(bitmap, width, height, quality, mimeType, grayscale)
            .then(resolve)
            .catch(reject);
        }
      });
    }

    return this.fallbackEncode(bitmap, width, height, quality, mimeType, grayscale);
  }

  private async fallbackEncode(
    bitmap: ImageBitmap,
    width: number,
    height: number,
    quality: number,
    mimeType: string,
    grayscale: boolean
  ): Promise<EncodeTaskResult> {
    try {
      const applyGray = (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D) => {
        const imgData = ctx.getImageData(0, 0, width, height);
        const data = imgData.data;
        for (let i = 0; i < data.length; i += 4) {
          const gray = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) | 0;
          data[i] = gray;
          data[i + 1] = gray;
          data[i + 2] = gray;
        }
        ctx.putImageData(imgData, 0, 0);
      };

      if (typeof OffscreenCanvas !== 'undefined') {
        if (!this.reusableOffscreen) {
          this.reusableOffscreen = new OffscreenCanvas(width, height);
        } else {
          if (this.reusableOffscreen.width !== width) this.reusableOffscreen.width = width;
          if (this.reusableOffscreen.height !== height) this.reusableOffscreen.height = height;
        }
        const offCanvas = this.reusableOffscreen;
        const ctx = offCanvas.getContext('2d', { alpha: false, willReadFrequently: grayscale });
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(bitmap, 0, 0, width, height);
          if (grayscale) applyGray(ctx);
          const blob = await offCanvas.convertToBlob({ type: mimeType, quality });
          const buffer = await blob.arrayBuffer();
          return { buffer, size: blob.size };
        }
      }

      if (typeof document !== 'undefined') {
        if (!this.fallbackCanvas) {
          this.fallbackCanvas = document.createElement('canvas');
        }
        const canvas = this.fallbackCanvas;
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: grayscale });
        if (!ctx) throw new Error('Canvas 2D context unavailable');

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(bitmap, 0, 0, width, height);
        if (grayscale) applyGray(ctx);

        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => {
              if (b) resolve(b);
              else reject(new Error('Canvas export failed'));
            },
            mimeType,
            quality
          );
        });

        const buffer = await blob.arrayBuffer();
        return { buffer, size: blob.size };
      }

      throw new Error('No canvas implementation available for image encoding');
    } finally {
      if (bitmap && typeof bitmap.close === 'function') {
        bitmap.close();
      }
    }
  }

  /**
   * Terminate worker and clean up all allocated memory.
   */
  terminate() {
    if (this.readyTimeoutId) {
      clearTimeout(this.readyTimeoutId);
      this.readyTimeoutId = null;
    }
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.terminate();
      this.worker = null;
    }
    if (this.blobUrl) {
      URL.revokeObjectURL(this.blobUrl);
      this.blobUrl = null;
    }
    this.workerReady = false;
    this.resolveReady?.(false);
    this.resolveReady = null;
    for (const [, task] of this.pendingTasks.entries()) {
      task.cleanup?.();
      task.reject(new DOMException('Operation aborted', 'AbortError'));
    }
    this.pendingTasks.clear();
    if (this.fallbackCanvas) {
      this.fallbackCanvas.width = 1;
      this.fallbackCanvas.height = 1;
      this.fallbackCanvas = null;
    }
    if (this.reusableOffscreen) {
      this.reusableOffscreen.width = 1;
      this.reusableOffscreen.height = 1;
      this.reusableOffscreen = null;
    }
  }
}
