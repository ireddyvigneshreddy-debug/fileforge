/**
 * Lightweight in-memory file handoff store so dropping files on the homepage or global overlay
 * carries directly into the target tool without requiring a second file upload.
 */
let pendingFiles: File[] = [];

export function setPendingFiles(files: File[]) {
  pendingFiles = files.filter(Boolean);
}

export function consumePendingFiles(maxFiles: number = 50): File[] {
  if (pendingFiles.length === 0) return [];
  const files = maxFiles > 0 ? pendingFiles.slice(0, maxFiles) : [];
  pendingFiles = [];
  return files;
}

export function clearPendingFiles() {
  pendingFiles = [];
}
