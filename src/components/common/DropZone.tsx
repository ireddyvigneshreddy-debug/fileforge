'use client';

import React, { useRef, useState } from 'react';
import { UploadCloud, File, Trash2, ArrowUp, ArrowDown, AlertCircle, Camera } from 'lucide-react';
import { CameraCaptureModal } from '@/components/common/CameraCaptureModal';
import { CrosshairCorners } from '@/components/studio/EditorialPrimitives';
import { emitSpatialActivity } from '@/components/studio/spatial-world-types';

interface DropZoneProps {
  files: File[];
  onFilesChange: (files: File[]) => void;
  accept: string[];
  maxFiles: number;
  label?: string;
}

export const DropZone: React.FC<DropZoneProps> = ({
  files,
  onFilesChange,
  accept,
  maxFiles,
  label = 'Drag & drop your files here, or click to browse',
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50, hover: false });
  const inputRef = useRef<HTMLInputElement>(null);

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) {
      setIsDragging(true);
      emitSpatialActivity({ dragging: true });
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    emitSpatialActivity({ dragging: false });
  };

  const validateAndAddFiles = (incoming: FileList | null) => {
    if (!incoming || incoming.length === 0) return;
    setErrorMsg(null);

    const newFiles = Array.from(incoming);
    if (maxFiles === 1) {
      onFilesChange([newFiles[0]]);
      return;
    }

    const combined = [...files, ...newFiles].slice(0, maxFiles);
    onFilesChange(combined);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    emitSpatialActivity({ dragging: false, pulse: 0.7 });
    validateAndAddFiles(e.dataTransfer.files);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    validateAndAddFiles(e.target.files);
    if (inputRef.current) inputRef.current.value = '';
  };

  const removeFile = (index: number) => {
    const updated = files.filter((_, i) => i !== index);
    onFilesChange(updated);
  };

  const moveFile = (index: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= files.length) return;
    const reordered = [...files];
    const temp = reordered[index];
    reordered[index] = reordered[targetIdx];
    reordered[targetIdx] = temp;
    onFilesChange(reordered);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const nx = (x - rect.width / 2) / (rect.width / 2);
    const ny = (y - rect.height / 2) / (rect.height / 2);
    setTilt({
      rx: -ny * 3.2,
      ry: nx * 3.6,
      gx: (x / rect.width) * 100,
      gy: (y / rect.height) * 100,
      hover: true,
    });
  };

  const handleMouseLeave = () => {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 50, hover: false });
  };

  const acceptString = accept.length > 0 ? accept.join(',') : '*/*';

  return (
    <div className="space-y-4" style={{ perspective: '1200px' }}>
      {/* Animated 3D / Glass Drop Zone Stage */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onClick={() => inputRef.current?.click()}
        className={`group relative border border-dashed rounded-3xl p-8 sm:p-12 text-center cursor-pointer overflow-hidden transition-all duration-300 studio-glass ${
          isDragging
            ? 'border-[#7dd3fc] bg-[#7dd3fc]/10 scale-[1.01]'
            : 'border-[#f3f2ee]/20 hover:border-[#f3f2ee]/45'
        }`}
        style={{
          transformStyle: 'preserve-3d',
          transform: isDragging
            ? 'rotateX(2deg) scale(1.01)'
            : tilt.hover
            ? `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`
            : 'rotateX(0deg) rotateY(0deg)',
          boxShadow: isDragging
            ? '0 28px 60px -16px rgba(125, 211, 252, 0.32), inset 0 0 42px rgba(125, 211, 252, 0.16)'
            : 'inset 0 1px 0 rgba(243, 242, 238, 0.1), 0 24px 56px -22px rgba(0, 0, 0, 0.85)',
        }}
      >
        <CrosshairCorners tone={isDragging ? 'bright' : 'subtle'} />

        {/* Ambient Live Shimmer Sweep */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-[#7dd3fc]/[0.06] to-transparent animate-shimmer-sweep"
        />

        {/* Dynamic Cursor Glare */}
        {tilt.hover && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-px rounded-3xl"
            style={{
              background: `radial-gradient(360px circle at ${tilt.gx}% ${tilt.gy}%, rgba(243, 242, 238, 0.08) 0%, rgba(125, 211, 252, 0.04) 40%, transparent 72%)`,
            }}
          />
        )}

        <input
          ref={inputRef}
          type="file"
          multiple={maxFiles > 1}
          accept={acceptString}
          onChange={handleInputChange}
          className="hidden"
        />

        <div className="relative z-10 flex flex-col items-center" style={{ transformStyle: 'preserve-3d' }}>
          {/* Floating 3D Glass Document Prism */}
          <div
            className="relative mb-5 animate-float"
            style={{
              transform: tilt.hover || isDragging ? 'translateZ(28px)' : 'translateZ(10px)',
              transition: 'transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <div
              className={`absolute -inset-3 rounded-full border border-dashed border-[#7dd3fc]/30 animate-orbit-slow transition-all duration-500 ${
                isDragging ? 'scale-125 opacity-100' : 'scale-100 opacity-60 group-hover:scale-110'
              }`}
            />
            <div
              className={`relative w-16 h-16 rounded-2xl flex items-center justify-center border transition-all duration-300 shadow-[0_14px_30px_-10px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(243,242,238,0.22)] ${
                isDragging
                  ? 'bg-[#7dd3fc]/20 border-[#7dd3fc]/60 text-[#7dd3fc] scale-110 rotate-6'
                  : 'bg-[#f3f2ee]/[0.06] border-[#f3f2ee]/15 text-[#f3f2ee] group-hover:text-[#7dd3fc] group-hover:border-[#7dd3fc]/40'
              }`}
            >
              <UploadCloud className="w-8 h-8" />
            </div>
          </div>

          <h3
            className="font-display text-base sm:text-xl font-bold text-[#f3f2ee] mb-1.5 tracking-tight"
            style={{ transform: 'translateZ(16px)' }}
          >
            {label}
          </h3>
          <p
            className="text-xs sm:text-sm text-[#9395a0] mb-6 font-mono-studio"
            style={{ transform: 'translateZ(12px)' }}
          >
            {accept.length > 0 ? accept.slice(0, 6).join(', ') : 'All formats'}
            {accept.length > 6 ? ' +' : ''} • Max {maxFiles > 1 ? `${maxFiles} files (Batch)` : '1 file'}
          </p>

          <div
            className="flex flex-wrap items-center justify-center gap-3"
            style={{ transform: 'translateZ(20px)' }}
          >
            <button
              type="button"
              className="px-6 py-2.5 rounded-[100px] bg-[#f3f2ee] hover:bg-[#7dd3fc] text-[#060609] text-xs sm:text-sm font-semibold transition-colors duration-250 cursor-pointer"
            >
              Choose {maxFiles > 1 ? 'Files (Batch)' : 'File'}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowCameraModal(true);
              }}
              className="px-5 py-2.5 rounded-[100px] bg-[#f3f2ee]/[0.07] hover:bg-[#f3f2ee] border border-[#f3f2ee]/18 text-[#f3f2ee] hover:text-[#060609] text-xs sm:text-sm font-semibold transition-all duration-250 flex items-center gap-2 cursor-pointer"
              title="Take a photo directly with your camera"
            >
              <Camera className="w-4 h-4" />
              <span>Take Photo</span>
            </button>
          </div>
        </div>
      </div>

      {/* Live Camera Viewfinder Modal */}
      <CameraCaptureModal
        isOpen={showCameraModal}
        onClose={() => setShowCameraModal(false)}
        onPhotosCaptured={(newPhotos) => {
          if (maxFiles === 1) {
            onFilesChange([newPhotos[0]]);
          } else {
            const combined = [...files, ...newPhotos].slice(0, maxFiles);
            onFilesChange(combined);
          }
        }}
        maxPhotos={maxFiles === 1 ? 1 : Math.max(1, maxFiles - files.length)}
      />

      {/* Error message */}
      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Selected Files List */}
      {files.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs text-[#9395a0] px-1">
            <span className="font-mono-studio">
              SELECTED ({files.length} {files.length === 1 ? 'FILE' : 'FILES'})
              {files.length > 1 && (
                <span className="ml-2 px-2.5 py-0.5 rounded-[100px] bg-[#f3f2ee]/[0.07] border border-[#f3f2ee]/15 text-[#7dd3fc] text-[10px]">
                  BATCH
                </span>
              )}
            </span>
            {files.length > 1 && (
              <button
                type="button"
                onClick={() => onFilesChange([])}
                className="font-mono-studio text-[11px] text-rose-300 hover:text-rose-200 transition cursor-pointer"
              >
                CLEAR ALL
              </button>
            )}
          </div>

          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1" data-lenis-prevent>
            {files.map((file, idx) => (
              <div
                key={`${file.name}-${idx}`}
                className="flex items-center justify-between p-3 rounded-2xl bg-[#060609]/75 border border-[#f3f2ee]/10 hover:border-[#f3f2ee]/25 transition"
              >
                <div className="flex items-center gap-3 overflow-hidden">
                  <div className="w-8 h-8 rounded-xl bg-[#f3f2ee]/[0.06] border border-[#f3f2ee]/12 text-[#7dd3fc] flex items-center justify-center shrink-0">
                    <File className="w-4 h-4" />
                  </div>
                  <div className="truncate">
                    <p className="text-xs font-medium text-[#f3f2ee] truncate">{file.name}</p>
                    <p className="font-mono-studio text-[10px] text-[#9395a0]">{formatSize(file.size)}</p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {maxFiles > 1 && (
                    <>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveFile(idx, 'up')}
                        className="p-1.5 rounded-full text-[#9395a0] hover:text-[#f3f2ee] hover:bg-[#f3f2ee]/10 disabled:opacity-30 cursor-pointer"
                        title="Move up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === files.length - 1}
                        onClick={() => moveFile(idx, 'down')}
                        className="p-1.5 rounded-full text-[#9395a0] hover:text-[#f3f2ee] hover:bg-[#f3f2ee]/10 disabled:opacity-30 cursor-pointer"
                        title="Move down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => removeFile(idx)}
                    className="p-1.5 rounded-full text-[#9395a0] hover:text-rose-300 hover:bg-rose-500/10 transition ml-1 cursor-pointer"
                    title="Remove file"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
