'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  GripVertical,
  RotateCcw,
  RotateCw,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Copy,
  Undo2,
  Redo2,
  RefreshCw,
  FileText,
  SlidersHorizontal,
  Eye,
  EyeOff,
  Check,
  AlertCircle,
  ArrowLeftRight,
  Maximize2,
  X,
  CheckSquare,
  Square,
  Image as ImageIcon,
  ImagePlus,
  ImageUp,
  FilePlus2,
  FileUp,
  Plus,
  ArrowUpToLine,
  ArrowDownToLine,
  Move,
  UploadCloud,
} from 'lucide-react';
import { ReorderPagePlanItem } from '@/lib/pdf-engine';
import { openPdfDocument, destroyPdfDocument, yieldToMain } from '@/lib/pdfjs-client';
import {
  normalizeFileForOrganizer,
  ORGANIZER_ACCEPT_EXTENSIONS,
} from '@/lib/reorder-importer';

export interface PageReorderItem {
  id: string;
  sourceKind: 'original' | 'pdf' | 'image' | 'blank';
  originalIndex: number; // 0-based page index inside sourceFile (-1 for image/blank)
  originalPageNumber: number; // 1-based page number inside sourceFile
  sourceFile?: File | null; // PDF file behind 'original' / 'pdf' pages
  sourceLabel?: string; // Display filename
  convertedBadge?: string; // e.g. 'DOCX', 'PPTX', 'XLSX', 'MD', 'TXT', 'SVG'
  addedVia?: 'prop' | 'grid' | 'blank';
  previewUrl: string | null;
  originalPreviewUrl?: string | null;
  aspectRatio: number;
  rotation: number; // 0, 90, 180, 270
  isExcluded: boolean;
  selected?: boolean;
  customImageFile?: File | null;
  customImageName?: string | null;
  revertedSnapshot?: {
    sourceKind: 'original' | 'pdf' | 'blank';
    originalIndex: number;
    originalPageNumber: number;
    sourceFile?: File | null;
    sourceLabel?: string;
    convertedBadge?: string;
    previewUrl: string | null;
    aspectRatio: number;
  };
}

export interface ReorderChangeEvent {
  orderIndices: number[];
  rotations: number[];
  orderString: string;
  totalPages: number;
  activeCount: number;
  pagePlans?: ReorderPagePlanItem[];
}

interface PDFPageReorderGridProps {
  file?: File | null;
  files?: File[];
  initialOrderStr?: string;
  onOrderChange: (event: ReorderChangeEvent) => void;
}

const createPlaceholderSvg = (label: string, subtitle?: string) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="190" viewBox="0 0 140 190">
    <rect width="140" height="190" rx="8" fill="#1e293b" stroke="#334155" stroke-width="2"/>
    <text x="70" y="92" font-family="sans-serif" font-size="22" font-weight="bold" fill="#94a3b8" text-anchor="middle">${label}</text>
    <text x="70" y="118" font-family="sans-serif" font-size="9" fill="#64748b" text-anchor="middle">${subtitle || 'Loading preview...'}</text>
  </svg>`;
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
};

const createBlankPageSvg = () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="198" viewBox="0 0 140 198">
    <rect width="140" height="198" rx="4" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>
    <text x="70" y="96" font-family="sans-serif" font-size="11" font-weight="600" fill="#94a3b8" text-anchor="middle">BLANK PAGE</text>
    <text x="70" y="114" font-family="sans-serif" font-size="9" fill="#cbd5e1" text-anchor="middle">White Separator</text>
  </svg>`;
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
};

function makeUniqueId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

const ALL_FILES_ACCEPT = ORGANIZER_ACCEPT_EXTENSIONS.join(',');
const PHOTO_ACCEPT = 'image/png,image/jpeg,image/webp,image/jpg,image/gif,image/bmp,image/*';

export const PDFPageReorderGrid: React.FC<PDFPageReorderGridProps> = ({
  file,
  files: filesProp,
  onOrderChange,
}) => {
  const propFiles = useMemo(() => {
    if (filesProp && filesProp.length > 0) return filesProp;
    return file ? [file] : [];
  }, [filesProp, file]);

  const [pages, setPages] = useState<PageReorderItem[]>([]);
  const [undoStack, setUndoStack] = useState<PageReorderItem[][]>([]);
  const [redoStack, setRedoStack] = useState<PageReorderItem[][]>([]);

  const [isLoading, setIsLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('Loading pages...');
  const [loadProgress, setLoadProgress] = useState({ current: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);

  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [isExternalFileDragOver, setIsExternalFileDragOver] = useState(false);

  const [gridSize, setGridSize] = useState<'compact' | 'normal' | 'large'>('normal');
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualStr, setManualStr] = useState('');
  const [zoomPageId, setZoomPageId] = useState<string | null>(null);
  const [zoomHighResUrl, setZoomHighResUrl] = useState<string | null>(null);
  const [isZoomLoading, setIsZoomLoading] = useState(false);

  // Per-card Quick Jump ("Move to #") & Insert-After popover state
  const [jumpEditIndex, setJumpEditIndex] = useState<number | null>(null);
  const [jumpTargetValue, setJumpTargetValue] = useState<string>('');
  const [insertPopoverIndex, setInsertPopoverIndex] = useState<number | null>(null);

  // Refs for hidden file pickers
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const addFilesInputRef = useRef<HTMLInputElement | null>(null);
  const addPhotosInputRef = useRef<HTMLInputElement | null>(null);

  const targetReplaceIndexRef = useRef<number | null>(null);
  const pendingInsertAfterIndexRef = useRef<number | null>(null);
  const lastSelectedIndexRef = useRef<number | null>(null);

  // Active PDF.js documents keyed by normalized PDF File for multi-file previews & high-res zoom
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfDocsByFileRef = useRef<Map<File, any>>(new Map());
  // Maps an original user-selected prop File to the generated/normalized PDF File or image File(s)
  const importedPropFilesRef = useRef<Set<File>>(new Set());
  const propSourceOwnerMapRef = useRef<Map<File, File>>(new Map());
  const customBlobUrlsRef = useRef<Set<string>>(new Set());
  const isMountedRef = useRef(true);
  const activeJobsRef = useRef(0);
  const zoomRequestIdRef = useRef(0);

  const onOrderChangeRef = useRef(onOrderChange);
  useEffect(() => {
    onOrderChangeRef.current = onOrderChange;
  }, [onOrderChange]);

  const registerBlobUrl = useCallback((url: string) => {
    customBlobUrlsRef.current.add(url);
    return url;
  }, []);

  const revokeAllResources = useCallback(() => {
    for (const url of customBlobUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    customBlobUrlsRef.current.clear();
    for (const doc of pdfDocsByFileRef.current.values()) {
      void destroyPdfDocument(doc);
    }
    pdfDocsByFileRef.current.clear();
    importedPropFilesRef.current.clear();
    propSourceOwnerMapRef.current.clear();
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const onWipe = () => {
      revokeAllResources();
      setPages([]);
      setUndoStack([]);
      setRedoStack([]);
      setZoomPageId(null);
      setZoomHighResUrl(null);
      setError(null);
    };
    window.addEventListener('fileforge:wipe-memory', onWipe);
    return () => {
      isMountedRef.current = false;
      window.removeEventListener('fileforge:wipe-memory', onWipe);
      revokeAllResources();
    };
  }, [revokeAllResources]);

  const notifyParent = useCallback((currentPages: PageReorderItem[]) => {
    const activePages = currentPages.filter((p) => !p.isExcluded);
    const orderIndices = activePages.map((p) => (p.originalIndex >= 0 ? p.originalIndex : 0));
    const rotations = activePages.map((p) => p.rotation);
    const orderString = activePages
      .map((p) => {
        if (p.sourceKind === 'blank') return '[Blank]';
        if (p.sourceKind === 'image') return `[${p.customImageName || p.sourceLabel || 'Photo'}]`;
        if (p.sourceKind === 'pdf') return `[${p.sourceLabel || 'File'} p.${p.originalPageNumber}]`;
        return `${p.originalPageNumber}`;
      })
      .join(', ');

    const pagePlans: ReorderPagePlanItem[] = activePages.map((p) => {
      if (p.sourceKind === 'blank') {
        return {
          type: 'blank',
          rotation: p.rotation,
        };
      }
      if (p.sourceKind === 'image' && p.customImageFile) {
        return {
          type: 'image',
          imageFile: p.customImageFile,
          rotation: p.rotation,
        };
      }
      return {
        type: p.sourceKind === 'pdf' ? 'pdf' : 'original',
        originalIndex: p.originalIndex,
        sourceFile: p.sourceFile || undefined,
        rotation: p.rotation,
      };
    });

    setManualStr(orderString);
    onOrderChangeRef.current?.({
      orderIndices,
      rotations,
      orderString,
      totalPages: currentPages.length,
      activeCount: activePages.length,
      pagePlans,
    });
  }, []);

  // Commit state transition with Undo/Redo snapshot
  const updatePagesWithHistory = useCallback(
    (updater: (prev: PageReorderItem[]) => PageReorderItem[], recordHistory: boolean = true) => {
      setPages((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        if (recordHistory && prev.length > 0) {
          setUndoStack((stack) => [...stack.slice(-24), prev]);
          setRedoStack([]);
        }
        notifyParent(next);
        return next;
      });
    },
    [notifyParent]
  );

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((stack) => stack.slice(0, -1));
    setPages((current) => {
      setRedoStack((rStack) => [...rStack.slice(-24), current]);
      notifyParent(previous);
      return previous;
    });
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const restored = redoStack[redoStack.length - 1];
    setRedoStack((rStack) => rStack.slice(0, -1));
    setPages((current) => {
      setUndoStack((uStack) => [...uStack.slice(-24), current]);
      notifyParent(restored);
      return restored;
    });
  };

  // Progressive thumbnail renderer for any opened PDF File (batched state updates + zero-leak canvas)
  const renderThumbnailsForPdf = useCallback(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async (pdfFile: File, pdfDoc: any, initialCount: number) => {
      const canvas = document.createElement('canvas');
      const pendingUpdates = new Map<number, { previewUrl: string; aspectRatio: number }>();

      const flushPending = () => {
        if (pendingUpdates.size === 0 || !isMountedRef.current) return;
        const batch = new Map(pendingUpdates);
        pendingUpdates.clear();
        setPages((prev) =>
          prev.map((item) => {
            if (item.sourceFile === pdfFile && !item.customImageFile) {
              const upd = batch.get(item.originalIndex);
              if (upd) {
                return {
                  ...item,
                  previewUrl: upd.previewUrl,
                  originalPreviewUrl: upd.previewUrl,
                  aspectRatio: upd.aspectRatio,
                };
              }
            }
            return item;
          })
        );
      };

      try {
        for (let i = 1; i <= initialCount; i++) {
          if (!isMountedRef.current || pdfDocsByFileRef.current.get(pdfFile) !== pdfDoc) break;

          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          let page: any = null;
          let timeoutId: ReturnType<typeof setTimeout> | null = null;
          try {
            page = await pdfDoc.getPage(i);
            const unscaledViewport = page.getViewport({ scale: 1.0 });
            const targetWidth = 150;
            const scale = targetWidth / Math.max(1, unscaledViewport.width);
            const viewport = page.getViewport({ scale });

            canvas.width = Math.max(1, Math.floor(viewport.width));
            canvas.height = Math.max(1, Math.floor(viewport.height));
            const ctx = canvas.getContext('2d');

            if (ctx) {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, canvas.width, canvas.height);

              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const renderTask = page.render({ canvas, canvasContext: ctx, viewport, background: '#ffffff' } as any);
              await Promise.race([
                renderTask.promise,
                new Promise((_, reject) => {
                  timeoutId = setTimeout(() => {
                    try {
                      renderTask.cancel?.();
                    } catch {
                      // ignore
                    }
                    reject(new Error('Render timeout'));
                  }, 3500);
                }),
              ]);

              if (!isMountedRef.current) break;
              const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
              const ratio = viewport.width / viewport.height;
              pendingUpdates.set(i - 1, { previewUrl: dataUrl, aspectRatio: ratio });
              if (pendingUpdates.size >= 4 || i === initialCount) {
                flushPending();
              }
            }
          } catch (renderErr) {
            console.warn(`Thumbnail render fallback page ${i}:`, renderErr);
          } finally {
            if (timeoutId) clearTimeout(timeoutId);
            if (page && typeof page.cleanup === 'function') {
              page.cleanup();
            }
          }

          setLoadProgress((prev) => ({
            current: Math.min(prev.total, prev.current + 1),
            total: prev.total,
          }));
          await yieldToMain();
        }
        flushPending();
      } finally {
        canvas.width = 1;
        canvas.height = 1;
      }
    },
    []
  );

  // Unified importer for ANY supported files (PDF, images, SVG, DOCX, PPTX, XLSX/CSV, MD, TXT/JSON)
  const importFilesIntoOrganizer = useCallback(
    async (
      incomingFiles: File[],
      opts: {
        insertAfterIndex?: number | null;
        replaceIndex?: number | null;
        sourceOrigin?: 'prop' | 'grid';
        isFirstPrimaryProp?: boolean;
      } = {}
    ) => {
      if (incomingFiles.length === 0) return;

      activeJobsRef.current += 1;
      setIsLoading(true);
      setError(null);
      setLoadingMessage(`Importing ${incomingFiles.length} file${incomingFiles.length > 1 ? 's' : ''}...`);

      try {
        const builtItems: PageReorderItem[] = [];
        const pdfRenderTasks: { pdfFile: File; doc: unknown; numPages: number }[] = [];

        for (let fi = 0; fi < incomingFiles.length; fi++) {
          const rawFile = incomingFiles[fi];
          setLoadingMessage(`Converting & loading ${rawFile.name} (${fi + 1}/${incomingFiles.length})...`);

          const normalized = await normalizeFileForOrganizer(rawFile);

          if (normalized.kind === 'image') {
            const blobUrl = registerBlobUrl(URL.createObjectURL(normalized.imageFile));
            const item: PageReorderItem = {
              id: makeUniqueId('page-img'),
              sourceKind: 'image',
              originalIndex: -1,
              originalPageNumber: 0,
              sourceFile: null,
              sourceLabel: normalized.displayName,
              convertedBadge: normalized.convertedFrom || 'Photo',
              addedVia: opts.sourceOrigin || 'grid',
              previewUrl: blobUrl,
              originalPreviewUrl: blobUrl,
              customImageFile: normalized.imageFile,
              customImageName: normalized.displayName,
              aspectRatio: 0.75,
              rotation: 0,
              isExcluded: false,
              selected: false,
            };
            if (opts.sourceOrigin === 'prop') {
              propSourceOwnerMapRef.current.set(rawFile, normalized.imageFile);
            }
            builtItems.push(item);
          } else {
            const arrayBuffer = await normalized.pdfFile.arrayBuffer();
            const opened = await openPdfDocument(arrayBuffer);
            const pdfDoc = opened.doc;
            pdfDocsByFileRef.current.set(normalized.pdfFile, pdfDoc);
            if (opts.sourceOrigin === 'prop') {
              propSourceOwnerMapRef.current.set(rawFile, normalized.pdfFile);
            }

            const numPages: number = pdfDoc.numPages;
            const useOriginalKind = Boolean(opts.isFirstPrimaryProp && fi === 0 && !normalized.convertedFrom);

            for (let p = 0; p < numPages; p++) {
              const label = useOriginalKind ? `p.${p + 1}` : normalized.displayName;
              const placeholder = createPlaceholderSvg(`${p + 1}`, normalized.convertedFrom || 'PDF Page');
              builtItems.push({
                id: makeUniqueId(`page-${useOriginalKind ? 'orig' : 'pdf'}-${p}`),
                sourceKind: useOriginalKind ? 'original' : 'pdf',
                originalIndex: p,
                originalPageNumber: p + 1,
                sourceFile: normalized.pdfFile,
                sourceLabel: label,
                convertedBadge: normalized.convertedFrom,
                addedVia: opts.sourceOrigin || 'grid',
                previewUrl: placeholder,
                originalPreviewUrl: placeholder,
                aspectRatio: 0.72,
                rotation: 0,
                isExcluded: false,
                selected: false,
              });
            }

            pdfRenderTasks.push({ pdfFile: normalized.pdfFile, doc: pdfDoc, numPages });
          }
        }

        if (!isMountedRef.current || builtItems.length === 0) return;

        // Splice built items at requested position (replace, insert after, or append)
        updatePagesWithHistory((prev) => {
          const next = [...prev];
          if (opts.replaceIndex !== undefined && opts.replaceIndex !== null && next[opts.replaceIndex]) {
            const existing = next[opts.replaceIndex];
            if (builtItems.length === 1 && builtItems[0].sourceKind !== 'blank') {
              const replacement = {
                ...builtItems[0],
                rotation: existing.rotation,
                revertedSnapshot:
                  existing.revertedSnapshot ||
                  (existing.sourceKind !== 'image'
                    ? {
                        sourceKind: existing.sourceKind,
                        originalIndex: existing.originalIndex,
                        originalPageNumber: existing.originalPageNumber,
                        sourceFile: existing.sourceFile,
                        sourceLabel: existing.sourceLabel,
                        convertedBadge: existing.convertedBadge,
                        previewUrl: existing.originalPreviewUrl || existing.previewUrl,
                        aspectRatio: existing.aspectRatio,
                      }
                    : undefined),
              };
              next.splice(opts.replaceIndex, 1, replacement);
            } else {
              next.splice(opts.replaceIndex, 1, ...builtItems);
            }
          } else if (
            opts.insertAfterIndex !== undefined &&
            opts.insertAfterIndex !== null &&
            opts.insertAfterIndex >= 0 &&
            opts.insertAfterIndex < next.length
          ) {
            next.splice(opts.insertAfterIndex + 1, 0, ...builtItems);
          } else {
            next.push(...builtItems);
          }
          return next;
        }, opts.replaceIndex !== undefined || opts.insertAfterIndex !== undefined || opts.sourceOrigin !== 'prop');

        const totalRenderPages = pdfRenderTasks.reduce((sum, t) => sum + t.numPages, 0);
        if (totalRenderPages > 0) {
          setLoadProgress({ current: 0, total: totalRenderPages });
          setLoadingMessage('Rendering crisp page previews...');
          for (const task of pdfRenderTasks) {
            if (!isMountedRef.current) break;
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            await renderThumbnailsForPdf(task.pdfFile, task.doc as any, task.numPages);
          }
        }
      } catch (err: unknown) {
        if (isMountedRef.current) {
          console.error('Organizer import error:', err);
          setError(err instanceof Error ? err.message : 'Unable to load file into page organizer.');
        }
      } finally {
        activeJobsRef.current = Math.max(0, activeJobsRef.current - 1);
        if (isMountedRef.current && activeJobsRef.current === 0) {
          setIsLoading(false);
        }
      }
    },
    [registerBlobUrl, renderThumbnailsForPdf, updatePagesWithHistory]
  );

  // Sync top-level DropZone files incrementally without discarding user edits
  useEffect(() => {
    if (propFiles.length === 0) {
      if (importedPropFilesRef.current.size > 0) {
        const ownedTargets = new Set(propSourceOwnerMapRef.current.values());
        for (const target of ownedTargets) {
          const doc = pdfDocsByFileRef.current.get(target);
          if (doc) {
            pdfDocsByFileRef.current.delete(target);
            void destroyPdfDocument(doc);
          }
        }
        setPages((prev) => {
          const kept = prev.filter((p) => {
            const remove =
              p.addedVia === 'prop' ||
              Boolean(p.sourceFile && ownedTargets.has(p.sourceFile)) ||
              Boolean(p.customImageFile && ownedTargets.has(p.customImageFile));
            if (remove && p.previewUrl && p.previewUrl.startsWith('blob:') && customBlobUrlsRef.current.has(p.previewUrl)) {
              URL.revokeObjectURL(p.previewUrl);
              customBlobUrlsRef.current.delete(p.previewUrl);
            }
            return !remove;
          });
          notifyParent(kept);
          return kept;
        });
        importedPropFilesRef.current.clear();
        propSourceOwnerMapRef.current.clear();
      }
      return;
    }

    // Detect removed prop files
    const removedProps = Array.from(importedPropFilesRef.current).filter((f) => !propFiles.includes(f));
    if (removedProps.length > 0) {
      const removedOwners = new Set<File>();
      for (const rf of removedProps) {
        const mapped = propSourceOwnerMapRef.current.get(rf);
        if (mapped) removedOwners.add(mapped);
        importedPropFilesRef.current.delete(rf);
        propSourceOwnerMapRef.current.delete(rf);
      }
      if (removedOwners.size > 0) {
        for (const owner of removedOwners) {
          const doc = pdfDocsByFileRef.current.get(owner);
          if (doc) {
            pdfDocsByFileRef.current.delete(owner);
            void destroyPdfDocument(doc);
          }
        }
        setPages((prev) => {
          const kept = prev.filter((p) => {
            const remove =
              Boolean(p.sourceFile && removedOwners.has(p.sourceFile)) ||
              Boolean(p.customImageFile && removedOwners.has(p.customImageFile));
            if (remove && p.previewUrl && p.previewUrl.startsWith('blob:') && customBlobUrlsRef.current.has(p.previewUrl)) {
              URL.revokeObjectURL(p.previewUrl);
              customBlobUrlsRef.current.delete(p.previewUrl);
            }
            return !remove;
          });
          notifyParent(kept);
          return kept;
        });
      }
    }

    // Import newly added prop files
    const newlyAddedProps = propFiles.filter((f) => !importedPropFilesRef.current.has(f));
    if (newlyAddedProps.length > 0) {
      const hadExistingProps = importedPropFilesRef.current.size > 0;
      newlyAddedProps.forEach((f) => importedPropFilesRef.current.add(f));
      void importFilesIntoOrganizer(newlyAddedProps, {
        sourceOrigin: 'prop',
        isFirstPrimaryProp: !hadExistingProps && pages.length === 0,
      });
    }
    // Intentionally omit `pages.length` so edits don't re-trigger file imports
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propFiles, importFilesIntoOrganizer, notifyParent]);

  // Blank page insertion
  const insertBlankPage = (afterIndex: number | null = null) => {
    const blankItem: PageReorderItem = {
      id: makeUniqueId('page-blank'),
      sourceKind: 'blank',
      originalIndex: -1,
      originalPageNumber: 0,
      sourceFile: null,
      sourceLabel: 'Blank Page',
      convertedBadge: 'Blank',
      addedVia: 'blank',
      previewUrl: createBlankPageSvg(),
      originalPreviewUrl: createBlankPageSvg(),
      aspectRatio: 0.71,
      rotation: 0,
      isExcluded: false,
      selected: false,
    };

    updatePagesWithHistory((prev) => {
      const next = [...prev];
      if (afterIndex !== null && afterIndex >= 0 && afterIndex < next.length) {
        next.splice(afterIndex + 1, 0, blankItem);
      } else {
        next.push(blankItem);
      }
      return next;
    });
    setInsertPopoverIndex(null);
  };

  // High-Res Zoom Modal (works cleanly for EVERY source PDF, photo, and blank page)
  const zoomPageIndex = useMemo(() => {
    if (!zoomPageId) return -1;
    return pages.findIndex((p) => p.id === zoomPageId);
  }, [pages, zoomPageId]);
  const zoomPage = zoomPageIndex >= 0 ? pages[zoomPageIndex] : null;

  useEffect(() => {
    if (zoomPage && (zoomPage.sourceKind === 'image' || zoomPage.sourceKind === 'blank')) {
      setZoomHighResUrl(zoomPage.previewUrl);
    }
  }, [zoomPage]);

  const openZoomModal = useCallback(async (item: PageReorderItem) => {
    const reqId = ++zoomRequestIdRef.current;
    setZoomPageId(item.id);
    setZoomHighResUrl(item.previewUrl);
    setIsZoomLoading(false);

    if (item.sourceKind === 'image' || item.sourceKind === 'blank') {
      return;
    }

    const doc = item.sourceFile ? pdfDocsByFileRef.current.get(item.sourceFile) : null;
    if (doc && item.originalIndex >= 0) {
      setIsZoomLoading(true);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let page: any = null;
      const canvas = document.createElement('canvas');
      try {
        page = await doc.getPage(item.originalPageNumber);
        if (zoomRequestIdRef.current !== reqId) return;
        const unscaledViewport = page.getViewport({ scale: 1.0 });
        const targetWidth = Math.min(860, window.innerWidth * 0.9);
        const scale = targetWidth / Math.max(1, unscaledViewport.width);
        const viewport = page.getViewport({ scale });

        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext('2d');

        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await (page.render({ canvas, canvasContext: ctx, viewport, background: '#ffffff' } as any) as any).promise;
          if (zoomRequestIdRef.current !== reqId) return;
          const highRes = canvas.toDataURL('image/jpeg', 0.92);
          setZoomHighResUrl(highRes);
        }
      } catch (e) {
        console.warn('High-res render fallback:', e);
      } finally {
        canvas.width = 1;
        canvas.height = 1;
        if (page && typeof page.cleanup === 'function') {
          page.cleanup();
        }
        if (zoomRequestIdRef.current === reqId) {
          setIsZoomLoading(false);
        }
      }
    }
  }, []);

  // Keyboard shortcuts inside zoom modal (Escape, Left, Right)
  useEffect(() => {
    if (!zoomPageId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setZoomPageId(null);
      } else if (e.key === 'ArrowLeft' && zoomPageIndex > 0) {
        void openZoomModal(pages[zoomPageIndex - 1]);
      } else if (e.key === 'ArrowRight' && zoomPageIndex >= 0 && zoomPageIndex < pages.length - 1) {
        void openZoomModal(pages[zoomPageIndex + 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomPageId, zoomPageIndex, pages, openZoomModal]);

  // File Picker Triggers
  const triggerAddFiles = (insertAfterIndex: number | null = null) => {
    pendingInsertAfterIndexRef.current = insertAfterIndex;
    setInsertPopoverIndex(null);
    if (addFilesInputRef.current) {
      addFilesInputRef.current.value = '';
      addFilesInputRef.current.click();
    }
  };

  const triggerAddPhotos = (insertAfterIndex: number | null = null) => {
    pendingInsertAfterIndexRef.current = insertAfterIndex;
    setInsertPopoverIndex(null);
    if (addPhotosInputRef.current) {
      addPhotosInputRef.current.value = '';
      addPhotosInputRef.current.click();
    }
  };

  const triggerReplacePage = (index: number) => {
    targetReplaceIndexRef.current = index;
    if (replaceInputRef.current) {
      replaceInputRef.current.value = '';
      replaceInputRef.current.click();
    }
  };

  const handleFilesSelectedForAdd = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    if (selected.length === 0) return;
    const insertIdx = pendingInsertAfterIndexRef.current;
    pendingInsertAfterIndexRef.current = null;
    void importFilesIntoOrganizer(selected, {
      insertAfterIndex: insertIdx,
      sourceOrigin: 'grid',
    });
  };

  const handleReplaceFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    const replaceIdx = targetReplaceIndexRef.current;
    targetReplaceIndexRef.current = null;
    if (!picked || replaceIdx === null) return;
    void importFilesIntoOrganizer([picked], {
      replaceIndex: replaceIdx,
      sourceOrigin: 'grid',
    });
  };

  const revertReplacedPage = (index: number) => {
    const target = pages[index];
    if (!target?.revertedSnapshot) return;
    const snap = target.revertedSnapshot;
    updatePagesWithHistory((prev) =>
      prev.map((p, idx) =>
        idx !== index
          ? p
          : {
              ...p,
              sourceKind: snap.sourceKind,
              originalIndex: snap.originalIndex,
              originalPageNumber: snap.originalPageNumber,
              sourceFile: snap.sourceFile,
              sourceLabel: snap.sourceLabel,
              convertedBadge: snap.convertedBadge,
              previewUrl: snap.previewUrl,
              originalPreviewUrl: snap.previewUrl,
              aspectRatio: snap.aspectRatio,
              customImageFile: null,
              customImageName: null,
              revertedSnapshot: undefined,
            }
      )
    );
    if (zoomPageId === target.id) {
      setZoomHighResUrl(snap.previewUrl);
    }
  };

  // Card Reordering (Drag-and-drop cards OR files dropped directly onto grid!)
  const handleCardDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', `${index}`);
  };

  const handleCardDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (e.dataTransfer.types.includes('Files')) {
      e.dataTransfer.dropEffect = 'copy';
    } else {
      e.dataTransfer.dropEffect = 'move';
    }
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleCardDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    setIsExternalFileDragOver(false);

    // Dropped external files directly onto a specific card -> insert right after that card!
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0 && draggedIndex === null) {
      setDragOverIndex(null);
      void importFilesIntoOrganizer(Array.from(e.dataTransfer.files), {
        insertAfterIndex: targetIndex,
        sourceOrigin: 'grid',
      });
      return;
    }

    if (draggedIndex === null || draggedIndex === targetIndex) {
      setDraggedIndex(null);
      setDragOverIndex(null);
      return;
    }

    const fromIdx = draggedIndex;
    updatePagesWithHistory((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });

    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleContainerDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files') && draggedIndex === null) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!isExternalFileDragOver) setIsExternalFileDragOver(true);
    }
  };

  const handleContainerDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsExternalFileDragOver(false);
    }
  };

  const handleContainerDrop = (e: React.DragEvent) => {
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0 && draggedIndex === null) {
      e.preventDefault();
      e.stopPropagation();
      setIsExternalFileDragOver(false);
      setDragOverIndex(null);
      void importFilesIntoOrganizer(Array.from(e.dataTransfer.files), {
        sourceOrigin: 'grid',
      });
    }
  };

  const moveItem = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= pages.length) return;
    updatePagesWithHistory((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const moveItemToPosition = (fromIndex: number, oneBasedPosition: number) => {
    const clampedTarget = Math.max(0, Math.min(pages.length - 1, Math.round(oneBasedPosition) - 1));
    setJumpEditIndex(null);
    if (clampedTarget === fromIndex || Number.isNaN(clampedTarget)) return;
    updatePagesWithHistory((prev) => {
      const next = [...prev];
      const [item] = next.splice(fromIndex, 1);
      next.splice(clampedTarget, 0, item);
      return next;
    });
  };

  const rotatePage = (index: number, angleDelta: number = 90) => {
    updatePagesWithHistory((prev) =>
      prev.map((p, idx) =>
        idx === index ? { ...p, rotation: (p.rotation + angleDelta + 360) % 360 } : p
      )
    );
  };

  const toggleExcludePage = (index: number) => {
    updatePagesWithHistory((prev) =>
      prev.map((p, idx) => (idx === index ? { ...p, isExcluded: !p.isExcluded } : p))
    );
  };

  const duplicatePage = (index: number) => {
    updatePagesWithHistory((prev) => {
      const src = prev[index];
      if (!src) return prev;
      const clone: PageReorderItem = {
        ...src,
        id: makeUniqueId('page-copy'),
        selected: false,
      };
      const next = [...prev];
      next.splice(index + 1, 0, clone);
      return next;
    });
  };

  // Selection helpers (Shift+Click range select + Select All/Invert/Odd/Even)
  const toggleSelectPage = (index: number, shiftKey: boolean = false) => {
    setPages((prev) => {
      if (shiftKey && lastSelectedIndexRef.current !== null) {
        const start = Math.min(lastSelectedIndexRef.current, index);
        const end = Math.max(lastSelectedIndexRef.current, index);
        return prev.map((p, i) => (i >= start && i <= end ? { ...p, selected: true } : p));
      }
      lastSelectedIndexRef.current = index;
      return prev.map((p, i) => (i === index ? { ...p, selected: !p.selected } : p));
    });
  };

  const selectPattern = (mode: 'all' | 'none' | 'invert' | 'odd' | 'even') => {
    setPages((prev) => {
      let activeCounter = 0;
      return prev.map((p) => {
        if (p.isExcluded) return { ...p, selected: false };
        activeCounter++;
        if (mode === 'all') return { ...p, selected: true };
        if (mode === 'none') return { ...p, selected: false };
        if (mode === 'invert') return { ...p, selected: !p.selected };
        if (mode === 'odd') return { ...p, selected: activeCounter % 2 === 1 };
        return { ...p, selected: activeCounter % 2 === 0 };
      });
    });
  };

  const rotateSelected = (deg: number) => {
    updatePagesWithHistory((prev) =>
      prev.map((p) => (p.selected && !p.isExcluded ? { ...p, rotation: (p.rotation + deg + 360) % 360 } : p))
    );
  };

  const duplicateSelected = () => {
    updatePagesWithHistory((prev) => {
      const next: PageReorderItem[] = [];
      for (const p of prev) {
        next.push(p);
        if (p.selected && !p.isExcluded) {
          next.push({ ...p, id: makeUniqueId('page-copy'), selected: false });
        }
      }
      return next;
    });
  };

  const moveSelectedToEdge = (edge: 'start' | 'end') => {
    updatePagesWithHistory((prev) => {
      const chosen = prev.filter((p) => p.selected && !p.isExcluded);
      if (chosen.length === 0) return prev;
      const rest = prev.filter((p) => !(p.selected && !p.isExcluded));
      return edge === 'start' ? [...chosen, ...rest] : [...rest, ...chosen];
    });
  };

  const deleteSelected = () => {
    updatePagesWithHistory((prev) =>
      prev.map((p) => (p.selected ? { ...p, isExcluded: true, selected: false } : p))
    );
  };

  const resetToOriginal = () => {
    updatePagesWithHistory((prev) => {
      const origPrimary = prev.filter((p) => p.sourceKind === 'original' || (p.sourceKind === 'pdf' && p.addedVia === 'prop'));
      if (origPrimary.length === 0) {
        return prev.map((p) => ({ ...p, rotation: 0, isExcluded: false, selected: false }));
      }
      return prev
        .map((p) => {
          if (p.revertedSnapshot) {
            const s = p.revertedSnapshot;
            return {
              ...p,
              sourceKind: s.sourceKind,
              originalIndex: s.originalIndex,
              originalPageNumber: s.originalPageNumber,
              sourceFile: s.sourceFile,
              sourceLabel: s.sourceLabel,
              convertedBadge: s.convertedBadge,
              previewUrl: s.previewUrl,
              originalPreviewUrl: s.previewUrl,
              aspectRatio: s.aspectRatio,
              customImageFile: null,
              customImageName: null,
              revertedSnapshot: undefined,
              rotation: 0,
              isExcluded: false,
              selected: false,
            };
          }
          return { ...p, rotation: 0, isExcluded: false, selected: false };
        })
        .sort((a, b) => {
          if (a.sourceFile === b.sourceFile) return a.originalIndex - b.originalIndex;
          return 0;
        });
    });
  };

  const reverseOrder = () => {
    updatePagesWithHistory((prev) => [...prev].reverse());
  };

  const rotateAll = (deg: number) => {
    updatePagesWithHistory((prev) =>
      prev.map((p) => ({ ...p, rotation: (p.rotation + deg + 360) % 360 }))
    );
  };

  const restoreAll = () => {
    updatePagesWithHistory((prev) => prev.map((p) => ({ ...p, isExcluded: false })));
  };

  // Manual sequence apply (handles both numeric indices AND [Blank] / [Photo] / [Doc p.N] tokens)
  const applyManualString = (str: string) => {
    setManualStr(str);
    const tokens = str
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;

    updatePagesWithHistory((prev) => {
      const byPosition = prev.filter((p) => !p.isExcluded);
      const origLookup = new Map<number, PageReorderItem>();
      const labelLookup = new Map<string, PageReorderItem[]>();
      byPosition.forEach((p) => {
        if (p.sourceKind === 'original' && p.originalPageNumber > 0 && !origLookup.has(p.originalPageNumber)) {
          origLookup.set(p.originalPageNumber, p);
        }
        const tokenKey =
          p.sourceKind === 'blank'
            ? '[Blank]'
            : p.sourceKind === 'image'
            ? `[${p.customImageName || p.sourceLabel || 'Photo'}]`
            : p.sourceKind === 'pdf'
            ? `[${p.sourceLabel || 'File'} p.${p.originalPageNumber}]`
            : `${p.originalPageNumber}`;
        const list = labelLookup.get(tokenKey) || [];
        list.push(p);
        labelLookup.set(tokenKey, list);
      });

      const usedCounts = new Map<string, number>();
      const nextPages: PageReorderItem[] = [];
      tokens.forEach((tok, idx) => {
        let match: PageReorderItem | undefined;
        if (tok.startsWith('[')) {
          const list = labelLookup.get(tok);
          if (list && list.length > 0) {
            const used = usedCounts.get(tok) || 0;
            match = list[used % list.length];
            usedCounts.set(tok, used + 1);
          }
        } else {
          const num = parseInt(tok, 10);
          if (!isNaN(num) && num > 0) {
            match = origLookup.get(num) || byPosition[num - 1];
          }
        }
        if (match) {
          nextPages.push({
            ...match,
            id: `${match.id}-m-${idx}`,
            isExcluded: false,
          });
        }
      });
      return nextPages.length > 0 ? nextPages : prev;
    });
  };

  const activePages = pages.filter((p) => !p.isExcluded);
  const excludedPages = pages.filter((p) => p.isExcluded);
  const selectedPages = pages.filter((p) => p.selected && !p.isExcluded);
  const addedFilesCount = pages.filter((p) => !p.isExcluded && p.sourceKind === 'pdf').length;
  const photosCount = pages.filter((p) => !p.isExcluded && p.sourceKind === 'image').length;
  const blankCount = pages.filter((p) => !p.isExcluded && p.sourceKind === 'blank').length;

  const gridColsClass =
    gridSize === 'compact'
      ? 'grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7'
      : gridSize === 'large'
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
      : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5';

  return (
    <div
      className="space-y-4 relative"
      onDragOver={handleContainerDragOver}
      onDragLeave={handleContainerDragLeave}
      onDrop={handleContainerDrop}
    >
      {/* Hidden pickers for Add Files, Add Photos, and Replace Page */}
      <input
        type="file"
        ref={replaceInputRef}
        accept={ALL_FILES_ACCEPT}
        className="hidden"
        onChange={handleReplaceFileSelected}
      />
      <input
        type="file"
        ref={addFilesInputRef}
        multiple
        accept={ALL_FILES_ACCEPT}
        className="hidden"
        onChange={handleFilesSelectedForAdd}
      />
      <input
        type="file"
        ref={addPhotosInputRef}
        multiple
        accept={PHOTO_ACCEPT}
        className="hidden"
        onChange={handleFilesSelectedForAdd}
      />

      {/* External File Drag-Over Glow Indicator */}
      {isExternalFileDragOver && (
        <div className="fixed inset-0 z-40 pointer-events-none bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="max-w-md w-full p-8 rounded-3xl border-2 border-dashed border-cyan-400 bg-slate-900/95 text-center space-y-3 shadow-2xl shadow-cyan-500/20">
            <div className="w-14 h-14 rounded-2xl bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 flex items-center justify-center mx-auto">
              <UploadCloud className="w-7 h-7" />
            </div>
            <h4 className="text-base font-bold text-white">Drop Files to Add Pages</h4>
            <p className="text-xs text-slate-300">
              Supports PDFs, Photos (JPG/PNG/WebP/SVG), Word (.docx), PowerPoint (.pptx), Excel/CSV, Markdown (.md), and Text files.
            </p>
          </div>
        </div>
      )}

      {/* Top Studio Header & Insert Bar */}
      <div className="p-3.5 rounded-2xl bg-slate-950/85 border border-white/10 shadow-lg shadow-black/30 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Status Summary */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500/20 to-indigo-500/20 border border-blue-500/30 text-blue-400 flex items-center justify-center font-bold text-sm shadow-inner">
              {activePages.length}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <h4 className="text-xs sm:text-sm font-bold text-white">Interactive PDF Studio &amp; Page Editor</h4>
                {addedFilesCount > 0 && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-medium">
                    +{addedFilesCount} Added Doc Page{addedFilesCount > 1 ? 's' : ''}
                  </span>
                )}
                {photosCount > 0 && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-medium flex items-center gap-1">
                    <ImageIcon className="w-2.5 h-2.5" />
                    {photosCount} Photo{photosCount > 1 ? 's' : ''}
                  </span>
                )}
                {blankCount > 0 && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-700/60 text-slate-200 border border-white/15 font-medium">
                    {blankCount} Blank
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400">
                {activePages.length} active page{activePages.length === 1 ? '' : 's'}
                {excludedPages.length > 0 && ` • ${excludedPages.length} removed`} • Drag cards, jump to #, or drop files anywhere
              </p>
            </div>
          </div>

          {/* Primary Insert & History Controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => triggerAddFiles(null)}
              className="px-3 py-1.5 rounded-xl bg-blue-600/25 hover:bg-blue-600/40 text-blue-200 border border-blue-500/40 transition flex items-center gap-1.5 text-xs font-semibold cursor-pointer shadow-sm"
              title="Append or convert PDF, Word (.docx), PowerPoint (.pptx), Excel/CSV, Markdown (.md), or Text files"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-cyan-300" />
              <span>+ Add Files</span>
            </button>

            <button
              type="button"
              onClick={() => triggerAddPhotos(null)}
              className="px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-200 border border-emerald-500/35 transition flex items-center gap-1.5 text-xs font-semibold cursor-pointer shadow-sm"
              title="Add JPG, PNG, WebP, or SVG photos from your device"
            >
              <ImagePlus className="w-3.5 h-3.5 text-emerald-300" />
              <span>+ Add Photos</span>
            </button>

            <button
              type="button"
              onClick={() => insertBlankPage(null)}
              className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/15 text-slate-200 border border-white/15 transition flex items-center gap-1.5 text-xs font-medium cursor-pointer"
              title="Insert a clean blank separator page"
            >
              <Plus className="w-3.5 h-3.5 text-slate-300" />
              <span>Blank Page</span>
            </button>

            <div className="flex items-center gap-1 pl-1 border-l border-white/10">
              <button
                type="button"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 disabled:opacity-30 border border-white/10 transition cursor-pointer disabled:cursor-not-allowed"
                title="Undo last edit"
                aria-label="Undo"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={redoStack.length === 0}
                onClick={handleRedo}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 disabled:opacity-30 border border-white/10 transition cursor-pointer disabled:cursor-not-allowed"
                title="Redo edit"
                aria-label="Redo"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Secondary Toolbar: Selection, Bulk Transforms & View Controls */}
        {pages.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-white/5 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-slate-500 font-medium mr-1">Select:</span>
              <button
                type="button"
                onClick={() => selectPattern('all')}
                className="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 cursor-pointer"
              >
                All
              </button>
              <button
                type="button"
                onClick={() => selectPattern('odd')}
                className="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 cursor-pointer"
              >
                Odd
              </button>
              <button
                type="button"
                onClick={() => selectPattern('even')}
                className="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 cursor-pointer"
              >
                Even
              </button>
              <button
                type="button"
                onClick={() => selectPattern('invert')}
                className="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 cursor-pointer"
              >
                Invert
              </button>
              {selectedPages.length > 0 && (
                <button
                  type="button"
                  onClick={() => selectPattern('none')}
                  className="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Grid Density */}
              <div className="flex items-center bg-white/5 rounded-lg border border-white/10 p-0.5">
                {(['compact', 'normal', 'large'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setGridSize(sz)}
                    className={`px-2 py-0.5 rounded capitalize transition-colors cursor-pointer ${
                      gridSize === sz ? 'bg-blue-600 text-white font-semibold' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {sz === 'compact' ? 'Small' : sz === 'normal' ? 'Med' : 'Large'}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => rotateAll(-90)}
                className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 flex items-center gap-1 cursor-pointer"
                title="Rotate all pages 90° counter-clockwise"
              >
                <RotateCcw className="w-3 h-3 text-blue-400" />
                <span>All -90°</span>
              </button>
              <button
                type="button"
                onClick={() => rotateAll(90)}
                className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 flex items-center gap-1 cursor-pointer"
                title="Rotate all pages 90° clockwise"
              >
                <RotateCw className="w-3 h-3 text-blue-400" />
                <span>All +90°</span>
              </button>
              <button
                type="button"
                onClick={reverseOrder}
                className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 flex items-center gap-1 cursor-pointer"
                title="Reverse page sequence"
              >
                <ArrowLeftRight className="w-3 h-3 text-slate-400" />
                <span>Reverse</span>
              </button>
              <button
                type="button"
                onClick={resetToOriginal}
                className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 flex items-center gap-1 cursor-pointer"
                title="Reset rotations, replacements, and original sequence"
              >
                <RefreshCw className="w-3 h-3 text-slate-400" />
                <span>Reset</span>
              </button>
              {excludedPages.length > 0 && (
                <button
                  type="button"
                  onClick={restoreAll}
                  className="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 flex items-center gap-1 cursor-pointer"
                >
                  <Undo2 className="w-3 h-3" />
                  <span>Restore ({excludedPages.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowManualInput(!showManualInput)}
                className={`px-2 py-1 rounded-lg border flex items-center gap-1 cursor-pointer ${
                  showManualInput
                    ? 'bg-blue-500/20 text-blue-300 border-blue-500/40'
                    : 'bg-white/5 text-slate-400 hover:text-white border-white/10'
                }`}
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>Text Order</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Multi-Selection Batch Action Bar */}
      {selectedPages.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-blue-950/90 border border-blue-500/40 text-xs text-white shadow-xl">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-md bg-blue-500 text-white font-bold text-[11px]">
              {selectedPages.length} selected
            </span>
            <button
              type="button"
              onClick={() => selectPattern('none')}
              className="text-slate-300 hover:text-white underline text-[11px] cursor-pointer"
            >
              Deselect
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => rotateSelected(-90)}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 flex items-center gap-1 text-[11px] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3 text-blue-300" />
              <span>-90°</span>
            </button>
            <button
              type="button"
              onClick={() => rotateSelected(90)}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 flex items-center gap-1 text-[11px] cursor-pointer"
            >
              <RotateCw className="w-3 h-3 text-blue-300" />
              <span>+90°</span>
            </button>
            <button
              type="button"
              onClick={() => moveSelectedToEdge('start')}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 flex items-center gap-1 text-[11px] cursor-pointer"
              title="Move selected pages to the beginning"
            >
              <ArrowUpToLine className="w-3 h-3 text-cyan-300" />
              <span>To Start</span>
            </button>
            <button
              type="button"
              onClick={() => moveSelectedToEdge('end')}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 flex items-center gap-1 text-[11px] cursor-pointer"
              title="Move selected pages to the end"
            >
              <ArrowDownToLine className="w-3 h-3 text-cyan-300" />
              <span>To End</span>
            </button>
            <button
              type="button"
              onClick={duplicateSelected}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 flex items-center gap-1 text-[11px] cursor-pointer"
            >
              <Copy className="w-3 h-3 text-emerald-300" />
              <span>Duplicate</span>
            </button>
            <button
              type="button"
              onClick={deleteSelected}
              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 border border-rose-500/40 flex items-center gap-1 text-[11px] cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Remove</span>
            </button>
          </div>
        </div>
      )}

      {/* Non-blocking background scan/import progress */}
      {isLoading && (
        <div className="flex items-center gap-3 p-3 rounded-xl bg-blue-500/10 border border-blue-500/25 text-xs text-blue-200">
          <div className="w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full animate-spin shrink-0" />
          <div className="flex-1 space-y-1">
            <div className="flex justify-between items-center text-[11px]">
              <span>{loadingMessage}</span>
              {loadProgress.total > 0 && (
                <span className="font-mono text-slate-300">
                  {loadProgress.current} / {loadProgress.total}
                </span>
              )}
            </div>
            {loadProgress.total > 0 && (
              <div className="w-full bg-slate-900 rounded-full h-1 overflow-hidden">
                <div
                  className="bg-blue-400 h-1 transition-all duration-150"
                  style={{ width: `${(loadProgress.current / loadProgress.total) * 100}%` }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Inline error notice */}
      {error && (
        <div className="flex items-start justify-between gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} className="text-rose-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Manual Text Sequence Input */}
      {showManualInput && (
        <div className="p-3.5 rounded-xl bg-slate-950/80 border border-white/10 space-y-2">
          <label className="block text-xs font-medium text-slate-300">
            Manual Page Sequence (Comma Separated):
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={manualStr}
              onChange={(e) => setManualStr(e.target.value)}
              className="flex-1 bg-slate-900 px-3 py-1.5 rounded-lg border border-white/15 text-xs text-white font-mono"
              placeholder="e.g. 2, 1, 3, 4"
            />
            <button
              type="button"
              onClick={() => applyManualString(manualStr)}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
            >
              Apply
            </button>
          </div>
        </div>
      )}

      {/* Empty State with Immediate Build Options */}
      {pages.length === 0 && !isLoading && (
        <div className="p-8 rounded-2xl border-2 border-dashed border-white/15 bg-slate-950/40 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center mx-auto">
            <FileText className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-100">Drop PDFs, Word Docs, Spreadsheets, or Photos to Start Editing</p>
            <p className="text-xs text-slate-400 max-w-lg mx-auto">
              Upload above or drop files right here. Combine multiple PDFs, Word (.docx), PowerPoint (.pptx), Excel/CSV, Markdown (.md), Text, SVG, Photos, and Blank separator pages into one organized PDF.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => triggerAddFiles(null)}
              className="px-3.5 py-2 rounded-xl bg-blue-600/25 hover:bg-blue-600/40 text-blue-200 border border-blue-500/40 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>Add PDF / Doc / Data Files</span>
            </button>
            <button
              type="button"
              onClick={() => triggerAddPhotos(null)}
              className="px-3.5 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-200 border border-emerald-500/35 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Add Photos</span>
            </button>
            <button
              type="button"
              onClick={() => insertBlankPage(null)}
              className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/15 text-slate-200 border border-white/15 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Start with Blank Page</span>
            </button>
          </div>
        </div>
      )}

      {/* Interactive Visual Page Grid */}
      {pages.length > 0 && (
        <div className={`grid ${gridColsClass} gap-3 sm:gap-4`}>
          {pages.map((item, index) => {
            const isDragging = draggedIndex === index;
            const isOver = dragOverIndex === index;
            const isCurrentExcluded = item.isExcluded;
            const isSelected = !!item.selected;
            const isAddedPdf = item.sourceKind === 'pdf';
            const isCustomImage = item.sourceKind === 'image';
            const isBlank = item.sourceKind === 'blank';

            let activePos = -1;
            if (!isCurrentExcluded) {
              let c = 0;
              for (let i = 0; i <= index; i++) {
                if (!pages[i].isExcluded) c++;
              }
              activePos = c;
            }

            return (
              <div
                key={item.id}
                draggable={!isCurrentExcluded}
                onDragStart={(e) => handleCardDragStart(e, index)}
                onDragOver={(e) => handleCardDragOver(e, index)}
                onDrop={(e) => handleCardDrop(e, index)}
                onDragEnd={() => {
                  setDraggedIndex(null);
                  setDragOverIndex(null);
                }}
                className={`group relative flex flex-col rounded-2xl border transition-all duration-150 select-none overflow-visible ${
                  isDragging
                    ? 'opacity-40 scale-95 border-blue-400 ring-2 ring-blue-500/50 bg-blue-500/10'
                    : isOver
                    ? 'border-cyan-400 ring-2 ring-cyan-400 bg-cyan-500/15 scale-[1.02]'
                    : isSelected
                    ? 'border-blue-400 ring-2 ring-blue-500/60 bg-blue-950/40 shadow-lg'
                    : isCustomImage
                    ? 'border-emerald-500/40 bg-emerald-950/20 hover:border-emerald-400 shadow-md shadow-black/20'
                    : isAddedPdf
                    ? 'border-indigo-500/40 bg-indigo-950/20 hover:border-indigo-400 shadow-md shadow-black/20'
                    : isCurrentExcluded
                    ? 'border-white/5 bg-slate-950/40 opacity-50 grayscale'
                    : 'border-white/10 hover:border-blue-500/40 bg-slate-900/70 hover:bg-slate-900/90 shadow-md shadow-black/20'
                }`}
              >
                {/* Card Header: Checkbox, Click-to-Jump Position Badge, Rotation & Source Pill */}
                <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-white/5 bg-slate-950/75 text-[11px] rounded-t-2xl">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => toggleSelectPage(index, e.shiftKey)}
                      className="text-slate-400 hover:text-white transition-colors cursor-pointer"
                      title="Click to select (Shift+Click selects a range)"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-3.5 h-3.5 text-blue-400" />
                      ) : (
                        <Square className="w-3.5 h-3.5 text-slate-500" />
                      )}
                    </button>

                    {jumpEditIndex === index ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          moveItemToPosition(index, parseInt(jumpTargetValue, 10));
                        }}
                        className="flex items-center gap-1"
                      >
                        <input
                          type="number"
                          min={1}
                          max={pages.length}
                          autoFocus
                          value={jumpTargetValue}
                          onChange={(e) => setJumpTargetValue(e.target.value)}
                          onBlur={() => setJumpEditIndex(null)}
                          className="w-11 px-1 py-0.5 rounded bg-slate-900 border border-cyan-400 text-[10px] font-mono text-white text-center focus:outline-none"
                        />
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (!isCurrentExcluded) {
                            setJumpEditIndex(index);
                            setJumpTargetValue(String(activePos));
                          }
                        }}
                        className={`font-semibold px-1.5 py-0.5 rounded-md text-[10px] flex items-center gap-0.5 cursor-pointer ${
                          isCurrentExcluded
                            ? 'bg-rose-500/20 text-rose-300'
                            : isCustomImage
                            ? 'bg-emerald-500/25 text-emerald-300 font-mono hover:bg-emerald-500/40'
                            : isAddedPdf
                            ? 'bg-indigo-500/25 text-indigo-300 font-mono hover:bg-indigo-500/40'
                            : 'bg-blue-500/25 text-blue-300 font-mono hover:bg-blue-500/40'
                        }`}
                        title="Click position number to jump directly to another page slot"
                      >
                        <span>{isCurrentExcluded ? 'Removed' : `#${activePos}`}</span>
                        {!isCurrentExcluded && <Move className="w-2.5 h-2.5 opacity-60" />}
                      </button>
                    )}

                    {item.rotation !== 0 && (
                      <span className="text-[10px] text-amber-300 font-mono">{item.rotation}°</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 text-[10px] text-slate-400 truncate max-w-[90px]">
                    {item.convertedBadge ? (
                      <span className="px-1.5 py-0.2 rounded bg-white/10 text-slate-200 font-semibold text-[9px] truncate">
                        {item.convertedBadge}
                      </span>
                    ) : isAddedPdf ? (
                      <span className="text-indigo-300 font-mono truncate" title={item.sourceLabel}>
                        p.{item.originalPageNumber}
                      </span>
                    ) : isBlank ? (
                      <span className="text-slate-400">Blank</span>
                    ) : (
                      <span className="font-mono text-slate-300">Orig {item.originalPageNumber}</span>
                    )}
                  </div>
                </div>

                {/* Card Body: Thumbnail & Hover/Badge Overlays */}
                <div
                  className="relative flex items-center justify-center p-2.5 min-h-[145px] sm:min-h-[165px] bg-slate-950/40 overflow-hidden cursor-grab active:cursor-grabbing"
                  title="Drag to reorder, or drop new files onto this card to insert after it"
                >
                  <div className="absolute top-2 left-2 z-10 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity bg-black/70 backdrop-blur-md rounded-md p-1 text-slate-300 pointer-events-none">
                    <GripVertical className="w-3.5 h-3.5" />
                  </div>

                  <button
                    type="button"
                    onClick={() => void openZoomModal(item)}
                    className="absolute top-2 right-2 z-10 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity bg-black/70 hover:bg-blue-600 backdrop-blur-md rounded-md p-1 text-slate-300 hover:text-white cursor-pointer"
                    title="Inspect enlarged preview"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>

                  {/* Origin filename banner + Revert button when replaced */}
                  {(isCustomImage || isAddedPdf || item.revertedSnapshot) && (
                    <div className="absolute bottom-2 left-2 right-2 z-10 bg-slate-950/90 backdrop-blur-md border border-white/15 rounded-lg px-2 py-1 flex items-center justify-between text-[10px] shadow-lg">
                      <span
                        className={`truncate font-medium max-w-[95px] ${
                          isCustomImage ? 'text-emerald-300' : 'text-indigo-300'
                        }`}
                        title={item.customImageName || item.sourceLabel || 'Added File'}
                      >
                        {item.customImageName || item.sourceLabel || 'Added'}
                      </span>
                      {item.revertedSnapshot && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            revertReplacedPage(index);
                          }}
                          className="text-slate-300 hover:text-white flex items-center gap-0.5 ml-1 cursor-pointer shrink-0"
                          title="Revert replacement back to original page"
                        >
                          <Undo2 className="w-2.5 h-2.5 text-amber-400" />
                          <span className="text-[9px]">Revert</span>
                        </button>
                      )}
                    </div>
                  )}

                  {item.previewUrl && (
                    <div
                      onClick={() => void openZoomModal(item)}
                      className="relative transition-transform duration-200 ease-out shadow-md shadow-black/40 rounded-sm overflow-hidden cursor-pointer"
                      style={{ transform: `rotate(${item.rotation}deg)`, maxWidth: '100%' }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.previewUrl}
                        alt={`Page ${activePos > 0 ? activePos : index + 1}`}
                        className="w-auto h-auto max-h-[125px] sm:max-h-[145px] object-contain rounded-sm pointer-events-none"
                      />
                    </div>
                  )}

                  {isCurrentExcluded && (
                    <div className="absolute inset-0 bg-slate-950/85 backdrop-blur-xs flex flex-col items-center justify-center gap-1.5 p-2 text-center z-20">
                      <EyeOff className="w-5 h-5 text-rose-400" />
                      <span className="text-[11px] font-medium text-rose-300">Removed</span>
                      <button
                        type="button"
                        onClick={() => toggleExcludePage(index)}
                        className="mt-1 px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-white text-[11px] font-medium cursor-pointer"
                      >
                        Restore
                      </button>
                    </div>
                  )}
                </div>

                {/* Card Footer: Move, Replace (Any File/Photo), Insert After (+), Rotate, Duplicate, Remove */}
                <div className="relative flex items-center justify-between px-1.5 py-1.5 bg-slate-950/85 border-t border-white/5 text-slate-400 rounded-b-2xl">
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => moveItem(index, -1)}
                      className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-white/10 hover:text-white disabled:opacity-20 cursor-pointer"
                      title="Move page left"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={index === pages.length - 1}
                      onClick={() => moveItem(index, 1)}
                      className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-white/10 hover:text-white disabled:opacity-20 cursor-pointer"
                      title="Move page right"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        setInsertPopoverIndex(insertPopoverIndex === index ? null : index)
                      }
                      className={`w-6 h-6 flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                        insertPopoverIndex === index
                          ? 'bg-cyan-500/30 text-cyan-200'
                          : 'bg-cyan-500/10 hover:bg-cyan-500/25 text-cyan-300'
                      }`}
                      title="Insert new PDF, document, photo, or blank page right after this page"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => triggerReplacePage(index)}
                      className="w-6 h-6 flex items-center justify-center rounded-md bg-emerald-500/10 hover:bg-emerald-500/25 text-emerald-300 transition-colors cursor-pointer"
                      title="Replace this page with a photo or file (PDF, Word, Excel, Markdown, Text)"
                    >
                      <FileUp className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => rotatePage(index, 90)}
                      className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-blue-500/20 hover:text-blue-300 transition-colors cursor-pointer"
                      title="Rotate 90° clockwise"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => duplicatePage(index)}
                      className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                      title="Duplicate page"
                    >
                      <Copy className="w-3 h-3" />
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleExcludePage(index)}
                      className={`w-6 h-6 flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                        isCurrentExcluded
                          ? 'hover:bg-emerald-500/20 text-emerald-400'
                          : 'hover:bg-rose-500/20 hover:text-rose-400'
                      }`}
                      title={isCurrentExcluded ? 'Restore page' : 'Remove page'}
                    >
                      {isCurrentExcluded ? <Eye className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  {/* Compact Insert-After Popover */}
                  {insertPopoverIndex === index && (
                    <div className="absolute bottom-9 right-1 z-30 w-48 p-1.5 rounded-xl bg-slate-900 border border-cyan-500/40 shadow-2xl space-y-1 text-[11px]">
                      <div className="px-2 py-1 text-[10px] font-semibold text-cyan-300 border-b border-white/10">
                        Insert After Page #{activePos > 0 ? activePos : index + 1}
                      </div>
                      <button
                        type="button"
                        onClick={() => triggerAddFiles(index)}
                        className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-white/10 text-slate-200 flex items-center gap-2 cursor-pointer"
                      >
                        <FilePlus2 className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Add File (PDF / Doc)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerAddPhotos(index)}
                        className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-white/10 text-slate-200 flex items-center gap-2 cursor-pointer"
                      >
                        <ImagePlus className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Add Photo / Image</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => insertBlankPage(index)}
                        className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-white/10 text-slate-200 flex items-center gap-2 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-slate-400" />
                        <span>Insert Blank Page</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Footer Sequence Summary */}
      {activePages.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-950/60 border border-white/5 text-xs text-slate-400">
          <div className="flex items-center gap-2 min-w-0">
            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="truncate">
              Sequence: <span className="font-mono text-slate-200">{manualStr}</span>
            </span>
          </div>
          <span className="text-[11px] text-slate-500">
            Click <strong className="text-slate-300">#N</strong> to jump position • Click <strong className="text-cyan-300">+</strong> on any card to insert files/photos inline
          </span>
        </div>
      )}

      {/* High-Resolution Inspector Modal with Page Prev/Next + Live Editing Actions */}
      {zoomPage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
          onClick={() => setZoomPageId(null)}
        >
          <div
            className="relative max-w-3xl w-full bg-slate-950 border border-white/15 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-white/10 bg-slate-900/75">
              <div className="flex items-center gap-2 text-xs">
                <span className="px-2 py-0.5 rounded-md bg-blue-500/25 text-blue-300 font-bold font-mono">
                  Card {zoomPageIndex + 1} / {pages.length}
                </span>
                {zoomPage.sourceKind === 'image' ? (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 font-semibold flex items-center gap-1">
                    <ImageIcon className="w-3 h-3" />
                    {zoomPage.customImageName || zoomPage.sourceLabel}
                  </span>
                ) : zoomPage.sourceKind === 'blank' ? (
                  <span className="px-2 py-0.5 rounded-md bg-slate-700 text-slate-200 font-semibold">Blank Page</span>
                ) : (
                  <span className="px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 font-mono">
                    {zoomPage.convertedBadge ? `${zoomPage.convertedBadge} • ` : ''}Page {zoomPage.originalPageNumber}
                  </span>
                )}
                {zoomPage.rotation !== 0 && (
                  <span className="text-amber-300 font-mono text-[11px]">{zoomPage.rotation}°</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => triggerReplacePage(zoomPageIndex)}
                  className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-xs flex items-center gap-1 cursor-pointer"
                >
                  <ImageUp className="w-3.5 h-3.5" />
                  <span>Replace</span>
                </button>
                <button
                  type="button"
                  onClick={() => rotatePage(zoomPageIndex, -90)}
                  className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-blue-300" />
                  <span>-90°</span>
                </button>
                <button
                  type="button"
                  onClick={() => rotatePage(zoomPageIndex, 90)}
                  className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs flex items-center gap-1 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5 text-blue-300" />
                  <span>+90°</span>
                </button>
                <button
                  type="button"
                  onClick={() => insertBlankPage(zoomPageIndex)}
                  className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-cyan-300" />
                  <span>Insert Blank After</span>
                </button>
                <button
                  type="button"
                  onClick={() => setZoomPageId(null)}
                  className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Canvas View */}
            <div className="relative flex-1 overflow-auto p-6 flex items-center justify-center bg-slate-950/70">
              {isZoomLoading && (
                <div className="absolute inset-0 flex items-center justify-center bg-slate-950/60 z-10">
                  <div className="w-8 h-8 border-2 border-white/10 border-t-blue-400 rounded-full animate-spin" />
                </div>
              )}
              {zoomHighResUrl && (
                <div className="transition-transform duration-200" style={{ transform: `rotate(${zoomPage.rotation}deg)` }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={zoomHighResUrl}
                    alt={`Preview page ${zoomPageIndex + 1}`}
                    className="max-h-[65vh] object-contain rounded shadow-2xl"
                  />
                </div>
              )}
            </div>

            {/* Modal Footer with Prev/Next */}
            <div className="flex items-center justify-between px-4 py-2.5 border-t border-white/10 bg-slate-900/75 text-xs text-slate-400">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={zoomPageIndex <= 0}
                  onClick={() => void openZoomModal(pages[zoomPageIndex - 1])}
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white disabled:opacity-30 flex items-center gap-1 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev Page</span>
                </button>
                <button
                  type="button"
                  disabled={zoomPageIndex >= pages.length - 1}
                  onClick={() => void openZoomModal(pages[zoomPageIndex + 1])}
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white disabled:opacity-30 flex items-center gap-1 cursor-pointer"
                >
                  <span>Next Page</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => setZoomPageId(null)}
                className="px-3.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
