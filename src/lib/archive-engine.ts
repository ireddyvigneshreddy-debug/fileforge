import JSZip from 'jszip';

const yieldToMain = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

export interface ZipEntryInfo {
  name: string;
  dir: boolean;
  uncompressedSize: number;
  date: Date;
}

const INCOMPRESSIBLE_EXTENSIONS = new Set([
  'pdf', 'jpg', 'jpeg', 'png', 'webp', 'gif', 'zip', 'gz', 'rar', '7z', 'mp4', 'webm', 'mp3', 'mov', 'docx', 'xlsx', 'pptx', 'fileforge', 'enc'
]);

export function isAlreadyCompressedFile(filename: string): boolean {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  return INCOMPRESSIBLE_EXTENSIONS.has(ext);
}

// 1. CREATE ZIP ARCHIVE (Honors compressionLevel 1-9 cleanly)
export async function createZipArchive(
  files: File[],
  compressionLevel: number = 6
): Promise<{ blob: Blob; size: number }> {
  const level = Math.max(1, Math.min(9, Math.round(compressionLevel)));
  const zip = new JSZip();
  const seenNames = new Map<string, number>();
  let hasCompressible = false;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    let name = file.name;
    const count = seenNames.get(name) || 0;
    if (count > 0) {
      const extMatch = name.match(/^(.*?)(\.[^.]+)?$/);
      name = `${extMatch?.[1] || name} (${count})${extMatch?.[2] || ''}`;
    }
    seenNames.set(file.name, count + 1);

    const arrayBuffer = await file.arrayBuffer();
    const isComp = isAlreadyCompressedFile(name);
    if (!isComp) hasCompressible = true;

    zip.file(name, arrayBuffer, {
      compression: isComp ? 'STORE' : 'DEFLATE',
      compressionOptions: isComp ? undefined : { level },
    });
    if ((i + 1) % 5 === 0) await yieldToMain();
  }

  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: hasCompressible ? 'DEFLATE' : 'STORE',
    compressionOptions: hasCompressible ? { level } : undefined,
  });

  return { blob: zipBlob, size: zipBlob.size };
}

// 2. INSPECT ZIP ARCHIVE
export async function inspectZipArchive(file: File): Promise<ZipEntryInfo[]> {
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const entries: ZipEntryInfo[] = [];

  zip.forEach((relativePath, zipEntry) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const uncompressedSize = (zipEntry as any)._data?.uncompressedSize || 0;
    entries.push({
      name: relativePath,
      dir: zipEntry.dir,
      uncompressedSize,
      date: zipEntry.date,
    });
  });

  return entries;
}

// 3. EXTRACT ALL FILES FROM ZIP
export async function extractAllFromZip(
  file: File
): Promise<{ name: string; blob: Blob; url: string; size: number }[]> {
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const extracted: { name: string; blob: Blob; url: string; size: number }[] = [];

  try {
    const entries = Object.entries(zip.files);
    for (let i = 0; i < entries.length; i++) {
      const [filename, zipEntry] = entries[i];
      if (zipEntry.dir) continue;
      const blob = await zipEntry.async('blob');
      const url = URL.createObjectURL(blob);
      extracted.push({
        name: filename,
        blob,
        url,
        size: blob.size,
      });
      if ((i + 1) % 8 === 0) await yieldToMain();
    }
    return extracted;
  } catch (err) {
    // Never leak Object URLs created prior to a mid-archive failure
    for (const item of extracted) {
      try {
        URL.revokeObjectURL(item.url);
      } catch {
        // ignore
      }
    }
    throw err;
  }
}

// 4. COMPRESS SINGLE FILE WITH GZIP STREAM
export async function compressFileGzip(file: File): Promise<{ blob: Blob; size: number }> {
  if (typeof CompressionStream !== 'undefined') {
    const stream = file.stream().pipeThrough(new CompressionStream('gzip'));
    const response = new Response(stream);
    const blob = await response.blob();
    return { blob, size: blob.size };
  }
  return createZipArchive([file], 9);
}

// 5. COMPRESS MULTIPLE GENERIC FILES WITH CUSTOM STRENGTH
export async function compressGenericFiles(
  files: File[],
  format: 'zip' | 'gzip',
  compressionLevel: number = 9
): Promise<{ blob: Blob; fileName: string; size: number }> {
  if (format === 'gzip') {
    if (files.length === 1) {
      const gz = await compressFileGzip(files[0]);
      return {
        blob: gz.blob,
        fileName: `${files[0].name}.gz`,
        size: gz.size,
      };
    }
    // Compress each file to .gz and bundle them cleanly in a STORE zip
    const gzItems: { name: string; blob: Blob }[] = [];
    for (const f of files) {
      const gz = await compressFileGzip(f);
      gzItems.push({ name: `${f.name}.gz`, blob: gz.blob });
    }
    const bundle = await createZipFromBlobs(gzItems, compressionLevel);
    return {
      blob: bundle,
      fileName: `gzipped-bundle-${files.length}-files.zip`,
      size: bundle.size,
    };
  }

  const res = await createZipArchive(files, compressionLevel);
  const baseName = files.length === 1 ? files[0].name.replace(/\.[^/.]+$/, '') : 'compressed-bundle';
  return {
    blob: res.blob,
    fileName: `${baseName}.zip`,
    size: res.size,
  };
}

// 6. CREATE ZIP FROM PROCESSED BLOBS (FOR BATCH MULTI-FILE OPERATIONS)
export async function createZipFromBlobs(
  items: { name: string; blob: Blob }[],
  compressionLevel: number = 6
): Promise<Blob> {
  const level = Math.max(1, Math.min(9, Math.round(compressionLevel)));
  const zip = new JSZip();
  const seenNames = new Map<string, number>();
  let hasCompressible = false;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    let name = item.name;
    const count = seenNames.get(name) || 0;
    if (count > 0) {
      const extMatch = name.match(/^(.*?)(\.[^.]+)?$/);
      const base = extMatch?.[1] || name;
      const ext = extMatch?.[2] || '';
      name = `${base} (${count})${ext}`;
    }
    seenNames.set(item.name, count + 1);

    const arrayBuffer = await item.blob.arrayBuffer();
    const isComp = isAlreadyCompressedFile(name);
    if (!isComp) hasCompressible = true;

    zip.file(name, arrayBuffer, {
      compression: isComp ? 'STORE' : 'DEFLATE',
      compressionOptions: isComp ? undefined : { level },
    });
    if ((i + 1) % 5 === 0) await yieldToMain();
  }

  return await zip.generateAsync({
    type: 'blob',
    compression: hasCompressible ? 'DEFLATE' : 'STORE',
    compressionOptions: hasCompressible ? { level } : undefined,
  });
}
