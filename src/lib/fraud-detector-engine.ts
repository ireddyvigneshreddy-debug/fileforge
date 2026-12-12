import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { sanitizeForPdf } from './document-engine';
import { openPdfDocument, destroyPdfDocument, notifyProcessingActivity, yieldToMain } from './pdfjs-client';

export type FindingSeverity = 'high' | 'medium' | 'low' | 'info';
export type FindingCategory = 'integrity' | 'revisions' | 'metadata' | 'typography' | 'structure' | 'visual';

export interface ForensicFinding {
  id: string;
  severity: FindingSeverity;
  category: FindingCategory;
  title: string;
  evidence: string;
  explanation: string;
}

export interface DocumentMetadataSummary {
  fileName: string;
  fileSize: number;
  mimeType: string;
  sha256: string;
  isPdf: boolean;
  pageCount?: number;
  pdfVersion?: string;
  revisionCount?: number;
  hasIncrementalUpdates?: boolean;
  creator?: string;
  producer?: string;
  author?: string;
  title?: string;
  creationDate?: string;
  modificationDate?: string;
  modifyVsCreateDelta?: string;
  detectedSoftware: string[];
  hasSignatures?: boolean;
  signatureStatus?: string;
  hasAcroForms?: boolean;
  hasAnnotations?: boolean;
  hasWhiteoutOverlays?: boolean;
  hasEmbeddedScripts?: boolean;
  imageWidth?: number;
  imageHeight?: number;
  exifSoftware?: string;
}

export interface ForensicAnalysisReport {
  id: string;
  timestamp: string;
  file: {
    name: string;
    size: number;
    type: string;
    sha256: string;
    magicBytesVerified: boolean;
    detectedType: string;
  };
  score: number; // 0 - 100
  verdict: 'low' | 'medium' | 'high';
  verdictLabel: string;
  summary: string;
  metadata: DocumentMetadataSummary;
  findings: ForensicFinding[];
  elaHeatmapUrl?: string;
  originalPreviewUrl?: string;
  pagesAnalyzed?: number;
}

// Configured via shared offline-ready pdfjs-client.ts

// Convert ArrayBuffer to Hex string
function bufferToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// Known editing / desktop graphics tools that shouldn't produce bank statements, marksheets or official certificates
const SUSPICIOUS_EDITING_TOOLS = [
  { name: 'Adobe Photoshop', pattern: /photoshop/i, risk: 'high' as const },
  { name: 'Canva', pattern: /canva/i, risk: 'high' as const },
  { name: 'Photopea', pattern: /photopea/i, risk: 'high' as const },
  { name: 'GIMP', pattern: /gimp/i, risk: 'high' as const },
  { name: 'Figma', pattern: /figma/i, risk: 'high' as const },
  { name: 'Sejda PDF Editor', pattern: /sejda/i, risk: 'high' as const },
  { name: 'iLovePDF', pattern: /ilovepdf/i, risk: 'high' as const },
  { name: 'Smallpdf', pattern: /smallpdf/i, risk: 'high' as const },
  { name: 'PDFescape', pattern: /pdfescape/i, risk: 'high' as const },
  { name: 'LibreOffice Draw', pattern: /libreoffice/i, risk: 'medium' as const },
  { name: 'Adobe Illustrator', pattern: /illustrator/i, risk: 'high' as const },
  { name: 'Adobe InDesign', pattern: /indesign/i, risk: 'medium' as const },
  { name: 'Inkscape', pattern: /inkscape/i, risk: 'medium' as const },
  { name: 'CorelDRAW', pattern: /coreldraw/i, risk: 'high' as const },
  { name: 'Nitro PDF', pattern: /nitro/i, risk: 'medium' as const },
  { name: 'Foxit Phantom', pattern: /foxit\s*phantom/i, risk: 'medium' as const },
  { name: 'PDF Architect', pattern: /pdf\s*architect/i, risk: 'medium' as const },
  { name: 'Wondershare PDFelement', pattern: /pdfelement|wondershare/i, risk: 'high' as const },
  { name: 'PDF24', pattern: /pdf24/i, risk: 'medium' as const },
];

/**
 * Parse PDF date strings: D:YYYYMMDDHHmmSSOHH'mm'
 */
function parsePdfDate(rawDate?: string): Date | null {
  if (!rawDate) return null;
  const cleaned = rawDate.replace(/^D:/, '').replace(/'/g, '');
  const m = cleaned.match(/^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?/);
  if (!m) {
    const d = new Date(rawDate);
    return isNaN(d.getTime()) ? null : d;
  }
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10) - 1;
  const day = parseInt(m[3], 10);
  const hour = m[4] ? parseInt(m[4], 10) : 0;
  const min = m[5] ? parseInt(m[5], 10) : 0;
  const sec = m[6] ? parseInt(m[6], 10) : 0;
  const d = new Date(Date.UTC(year, month, day, hour, min, sec));
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Format date for display
 */
function formatDate(d: Date | null | undefined): string {
  if (!d || isNaN(d.getTime())) return 'Unknown';
  return d.toISOString().replace('T', ' ').substring(0, 19) + ' UTC';
}

/**
 * Compute Error Level Analysis (ELA) on an HTML Canvas
 */
export async function computeErrorLevelAnalysis(
  sourceCanvas: HTMLCanvasElement,
  amplification: number = 20
): Promise<{ heatmapDataUrl: string; originalDataUrl: string; meanError: number; maxError: number }> {
  const width = sourceCanvas.width;
  const height = sourceCanvas.height;

  // 1. Get original canvas pixel data
  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) throw new Error('Failed to get 2D context from source canvas');
  const originalImageData = srcCtx.getImageData(0, 0, width, height);

  // 2. Re-compress canvas to JPEG at standard 92% quality
  const jpegBlob = await new Promise<Blob | null>((resolve) => {
    sourceCanvas.toBlob(resolve, 'image/jpeg', 0.92);
  });
  if (!jpegBlob) throw new Error('Failed to create JPEG re-compression blob for ELA');

  // 3. Re-load compressed JPEG
  const recompressedImg = await createImageBitmap(jpegBlob);
  let compImageData: ImageData;
  const compCanvas = document.createElement('canvas');
  try {
    compCanvas.width = width;
    compCanvas.height = height;
    const compCtx = compCanvas.getContext('2d', { willReadFrequently: true });
    if (!compCtx) throw new Error('Failed to get context for recompressed canvas');
    compCtx.drawImage(recompressedImg, 0, 0);
    compImageData = compCtx.getImageData(0, 0, width, height);
  } finally {
    compCanvas.width = 1;
    compCanvas.height = 1;
    if (typeof recompressedImg.close === 'function') recompressedImg.close();
  }

  // 4. Compute pixel difference and amplify into False-Color Forensic Heatmap
  const heatCanvas = document.createElement('canvas');
  try {
    heatCanvas.width = width;
    heatCanvas.height = height;
    const heatCtx = heatCanvas.getContext('2d');
    if (!heatCtx) throw new Error('Failed to get context for heat canvas');
    const heatImageData = heatCtx.createImageData(width, height);

    const orig = originalImageData.data;
    const comp = compImageData.data;
    const heat = heatImageData.data;
    const totalPixels = width * height;

    let totalDiff = 0;
    let maxDiff = 0;

    for (let i = 0; i < orig.length; i += 4) {
      const dr = Math.abs(orig[i] - comp[i]);
      const dg = Math.abs(orig[i + 1] - comp[i + 1]);
      const db = Math.abs(orig[i + 2] - comp[i + 2]);
      const diff = (dr + dg + db) / 3;

      totalDiff += diff;
      if (diff > maxDiff) maxDiff = diff;

      const amp = Math.min(255, diff * amplification);

      if (amp < 35) {
        heat[i] = Math.round(amp * 0.4);
        heat[i + 1] = Math.round(amp * 0.7);
        heat[i + 2] = Math.round(amp * 1.8);
      } else if (amp < 110) {
        heat[i] = 10;
        heat[i + 1] = Math.min(255, Math.round(amp * 1.6));
        heat[i + 2] = 230;
      } else if (amp < 190) {
        heat[i] = 255;
        heat[i + 1] = Math.round(amp * 0.85);
        heat[i + 2] = 20;
      } else {
        heat[i] = 255;
        heat[i + 1] = 40;
        heat[i + 2] = 120;
      }
      heat[i + 3] = 255;
    }

    heatCtx.putImageData(heatImageData, 0, 0);

    const meanError = totalPixels > 0 ? totalDiff / totalPixels : 0;
    const heatmapDataUrl = heatCanvas.toDataURL('image/png');
    const originalDataUrl = sourceCanvas.toDataURL('image/png');

    return {
      heatmapDataUrl,
      originalDataUrl,
      meanError,
      maxError: maxDiff,
    };
  } finally {
    heatCanvas.width = 1;
    heatCanvas.height = 1;
  }
}

/**
 * Main forensic analysis execution function
 */
export async function runForensicScan(
  file: File,
  options?: {
    onProgress?: (progress: number, message: string) => void;
    elaAmplification?: number;
  }
): Promise<{
  report: ForensicAnalysisReport;
  recomputeEla: (amplification: number) => Promise<string>;
  dispose: () => void;
}> {
  const onProgress = options?.onProgress || (() => {});
  const elaAmp = options?.elaAmplification || 20;

  onProgress(5, 'Computing SHA-256 cryptographic checksum...');
  const arrayBuffer = await file.arrayBuffer();
  const sha256Buffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
  const sha256 = bufferToHex(sha256Buffer);

  const bytes = new Uint8Array(arrayBuffer);
  const findings: ForensicFinding[] = [];
  const detectedSoftware: string[] = [];

  // ================= 1. FILE INTEGRITY & MAGIC-BYTE VERIFICATION =================
  onProgress(15, 'Validating magic bytes and file signature headers...');
  let detectedType = 'Unknown Binary';
  let magicVerified = false;

  const isPdfMagic =
    bytes.length >= 4 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46; // %PDF

  const isJpegMagic =
    bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff; // FF D8 FF

  const isPngMagic =
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a; // 89 50 4E 47 0D 0A 1A 0A

  const isWebpMagic =
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50; // RIFF....WEBP

  if (isPdfMagic) {
    detectedType = 'application/pdf';
    magicVerified = true;
  } else if (isJpegMagic) {
    detectedType = 'image/jpeg';
    magicVerified = true;
  } else if (isPngMagic) {
    detectedType = 'image/png';
    magicVerified = true;
  } else if (isWebpMagic) {
    detectedType = 'image/webp';
    magicVerified = true;
  }

  const isPdf = isPdfMagic || file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  if (file.name.toLowerCase().endsWith('.pdf') && !isPdfMagic) {
    findings.push({
      id: 'mime-mismatch',
      severity: 'high',
      category: 'integrity',
      title: 'MIME / Magic Byte Mismatch (Spoofed Extension)',
      evidence: `File claims .pdf extension but binary header is 0x${Array.from(bytes.slice(0, 4)).map((b) => b.toString(16).padStart(2, '0')).join(' ')}`,
      explanation:
        'The file was renamed with a .pdf extension but lacks the valid %PDF magic header bytes. Often seen in disguised or corrupted files.',
    });
  }

  // Raw Latin1 string decode (cap full decode at 25MB to prevent giant string OOM on huge PDFs)
  const decoder = new TextDecoder('latin1');
  const rawText =
    bytes.length <= 25 * 1024 * 1024
      ? decoder.decode(bytes)
      : decoder.decode(bytes.subarray(0, 6 * 1024 * 1024)) +
        '\n' +
        decoder.decode(bytes.subarray(bytes.length - 6 * 1024 * 1024));

  // Metadata summary structure
  const metadata: DocumentMetadataSummary = {
    fileName: file.name,
    fileSize: file.size,
    mimeType: file.type || detectedType,
    sha256,
    isPdf,
    detectedSoftware: [],
  };

  let cachedSourceCanvas: HTMLCanvasElement | null = null;

  // ================= 2. PDF DEEP FORENSICS =================
  if (isPdf) {
    onProgress(30, 'Analyzing PDF revision trail & incremental updates...');

    // A. Incremental updates and %%EOF count
    const eofMatches = Array.from(rawText.matchAll(/%%EOF/g));
    const eofCount = eofMatches.length;
    metadata.revisionCount = Math.max(1, eofCount);
    metadata.hasIncrementalUpdates = eofCount > 1;

    const startXrefMatches = Array.from(rawText.matchAll(/startxref/g));
    const prevMatches = Array.from(rawText.matchAll(/\/Prev\s+(\d+)/g));

    if (eofCount > 2) {
      findings.push({
        id: 'pdf-multi-revisions',
        severity: 'high',
        category: 'revisions',
        title: `Multiple Incremental Revisions Detected (${eofCount} Saves)`,
        evidence: `Found ${eofCount} separate %%EOF trailers and ${startXrefMatches.length} xref tables with /Prev pointers.`,
        explanation:
          'Official bank statements, transcripts, and certificates are generated once by automated batch engines. Multiple %%EOF markers confirm this PDF was re-opened, modified, and saved multiple times after initial generation.',
      });
    } else if (eofCount === 2 || prevMatches.length > 0) {
      findings.push({
        id: 'pdf-incremental-update',
        severity: 'medium',
        category: 'revisions',
        title: 'Incremental PDF Revision Detected (Re-saved File)',
        evidence: `Found 2 %%EOF trailers and /Prev pointer: ${prevMatches[0]?.[0] || 'xref link'}.`,
        explanation:
          'Document contains an appended update section. This indicates post-generation modifications (such as editing text, adding annotations, or saving through an external PDF viewer).',
      });
    } else if (eofCount === 1) {
      findings.push({
        id: 'pdf-single-eof',
        severity: 'info',
        category: 'revisions',
        title: 'Clean Single-Revision Structure',
        evidence: 'Exactly 1 %%EOF delimiter and 1 cross-reference section found.',
        explanation: 'Document structure conforms to single-pass export with no appended incremental updates.',
      });
    } else {
      findings.push({
        id: 'pdf-missing-eof',
        severity: 'high',
        category: 'integrity',
        title: 'Missing PDF End-of-File (%%EOF) Delimiter',
        evidence: 'Zero %%EOF markers found in file stream.',
        explanation: 'The PDF trailer is truncated or corrupted, which can hide injected objects or prevent validation.',
      });
    }

    // Trailing payload after last %%EOF
    if (eofMatches.length > 0) {
      const lastEof = eofMatches[eofMatches.length - 1];
      const lastEofEnd = (lastEof.index || 0) + 5;
      const trailingBytes = bytes.length - lastEofEnd;
      // Exclude normal newline/whitespace padding up to 128 bytes
      if (trailingBytes > 128) {
        const trailingChunk = rawText.slice(lastEofEnd).trim();
        if (trailingChunk.length > 32) {
          findings.push({
            id: 'pdf-trailing-data',
            severity: 'medium',
            category: 'integrity',
            title: 'Trailing Appended Data After %%EOF',
            evidence: `${trailingBytes} bytes present after the final %%EOF delimiter.`,
            explanation:
              'Content appended after the final %%EOF marker is ignored by standard PDF renderers but can conceal payloads or injected secondary files.',
          });
        }
      }
    }

    // PDF Version header
    const versionMatch = rawText.match(/%PDF-(\d+\.\d+)/);
    if (versionMatch) {
      metadata.pdfVersion = versionMatch[1];
    }

    // B. Metadata extraction & Software Audit (pdf-lib + raw parsing)
    onProgress(45, 'Auditing PDF metadata dictionary & XMP stream...');
    let pdfDoc: PDFDocument | null = null;
    try {
      pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
      metadata.pageCount = pdfDoc.getPageCount();
      metadata.creator = pdfDoc.getCreator() || undefined;
      metadata.producer = pdfDoc.getProducer() || undefined;
      metadata.author = pdfDoc.getAuthor() || undefined;
      metadata.title = pdfDoc.getTitle() || undefined;
      metadata.creationDate = formatDate(pdfDoc.getCreationDate());
      metadata.modificationDate = formatDate(pdfDoc.getModificationDate());
    } catch {
      // Fallback to regex extraction if pdf-lib encountered unsupported structures
      const creatorMatch = rawText.match(/\/Creator\s*\(([^)]+)\)/);
      if (creatorMatch) metadata.creator = creatorMatch[1];
      const producerMatch = rawText.match(/\/Producer\s*\(([^)]+)\)/);
      if (producerMatch) metadata.producer = producerMatch[1];
      const authorMatch = rawText.match(/\/Author\s*\(([^)]+)\)/);
      if (authorMatch) metadata.author = authorMatch[1];
    }

    // Raw XMP Packet extraction
    let xmpCreatorTool = '';
    let xmpProducer = '';
    let xmpCreateDate = '';
    let xmpModifyDate = '';
    const xmpMatch = rawText.match(/<x:xmpmeta[\s\S]*?<\/x:xmpmeta>/i) || rawText.match(/<\?xpacket begin[\s\S]*?<\?xpacket end/i);
    if (xmpMatch) {
      const xmpText = xmpMatch[0];
      const ctMatch = xmpText.match(/<(?:xmp:)?CreatorTool>([^<]+)<\//i);
      if (ctMatch) xmpCreatorTool = ctMatch[1];

      const prodMatch = xmpText.match(/<(?:pdf:)?Producer>([^<]+)<\//i);
      if (prodMatch) xmpProducer = prodMatch[1];

      const cdMatch = xmpText.match(/<(?:xmp:)?CreateDate>([^<]+)<\//i);
      if (cdMatch) xmpCreateDate = cdMatch[1];

      const mdMatch = xmpText.match(/<(?:xmp:)?ModifyDate>([^<]+)<\//i);
      if (mdMatch) xmpModifyDate = mdMatch[1];
    }

    // Check for editing software signatures
    const allMetadataHaystack = `${metadata.creator || ''} ${metadata.producer || ''} ${xmpCreatorTool} ${xmpProducer} ${rawText.slice(0, 8000)} ${rawText.slice(-8000)}`;

    for (const tool of SUSPICIOUS_EDITING_TOOLS) {
      if (tool.pattern.test(allMetadataHaystack)) {
        detectedSoftware.push(tool.name);
        findings.push({
          id: `software-${tool.name.toLowerCase().replace(/\s+/g, '-')}`,
          severity: tool.risk,
          category: 'metadata',
          title: `Desktop Editor / Manipulation Tool Detected: ${tool.name}`,
          evidence: `Signature detected in metadata or stream (Creator: "${metadata.creator || 'None'}", Producer: "${metadata.producer || 'None'}", XMP: "${xmpCreatorTool || xmpProducer || 'None'}").`,
          explanation:
            `The document contains artifacts from ${tool.name}. Official documents, salary slips, and bank statements are produced by automated billing/server engines (e.g. Jasper, SAP, iText, Quartz), not consumer graphic design or PDF modification tools.`,
        });
      }
    }

    // Date disparity checks
    const cDate = parsePdfDate(metadata.creationDate || xmpCreateDate);
    const mDate = parsePdfDate(metadata.modificationDate || xmpModifyDate);
    const now = new Date();

    if (cDate && mDate) {
      const deltaMs = mDate.getTime() - cDate.getTime();
      const deltaHours = deltaMs / (1000 * 60 * 60);
      const deltaDays = Math.floor(deltaHours / 24);

      if (deltaDays > 1) {
        metadata.modifyVsCreateDelta = `${deltaDays} days later`;
        findings.push({
          id: 'date-modify-gap',
          severity: deltaDays > 30 ? 'high' : 'medium',
          category: 'metadata',
          title: 'Significant Modification Time Discrepancy',
          evidence: `Created: ${formatDate(cDate)} | Modified: ${formatDate(mDate)} (Gap: ${deltaDays} days).`,
          explanation:
            'A large time gap between creation date and modification date indicates the document was altered long after the official issuance event.',
        });
      }

      if (mDate.getTime() > now.getTime() + 1000 * 60 * 60 * 2) {
        findings.push({
          id: 'future-timestamp',
          severity: 'high',
          category: 'metadata',
          title: 'Future Modification Timestamp Detected',
          evidence: `Modification Date: ${formatDate(mDate)} is ahead of current time (${formatDate(now)}).`,
          explanation: 'Timestamps in the future indicate local clock manipulation or spoofed metadata generation.',
        });
      }
    }

    // Metadata Conflict / Identity Spoofing (e.g. Info claims printer/scanner, XMP claims Photoshop)
    if (metadata.producer && xmpCreatorTool && metadata.producer !== xmpProducer) {
      const isKnownDiff = SUSPICIOUS_EDITING_TOOLS.some((t) => t.pattern.test(xmpCreatorTool) && !t.pattern.test(metadata.producer || ''));
      if (isKnownDiff) {
        findings.push({
          id: 'metadata-conflict',
          severity: 'high',
          category: 'metadata',
          title: 'Metadata Spoofing / Identity Conflict',
          evidence: `Info Producer claims: "${metadata.producer}" while embedded XMP CreatorTool reveals: "${xmpCreatorTool}".`,
          explanation:
            'The standard PDF Info dictionary was overwritten to mimic an official generator, but the embedded XMP stream retained the actual editing tool identity.',
        });
      }
    }

    // C. Typography, Annotations & Overlay Forensics
    onProgress(60, 'Inspecting typography baselines, whiteouts & overlay masks...');

    // Check for Square annotations with white interior color
    const whiteSquarePattern =
      /\/Subtype\s*\/Square[\s\S]{0,250}?(?:\/IC\s*\[\s*1(?:\.0)?\s+1(?:\.0)?\s+1(?:\.0)?\s*\]|\/C\s*\[\s*1(?:\.0)?\s+1(?:\.0)?\s+1(?:\.0)?\s*\])/g;
    const whiteSquareMatches = rawText.match(whiteSquarePattern) || [];
    let whiteOverlayRectCount = whiteSquareMatches.length;

    // Interactive AcroForms and Unflattened Form Fields
    const hasAcroForm = /\/AcroForm/i.test(rawText);
    const hasFields = /\/Fields\s*\[/i.test(rawText);
    metadata.hasAcroForms = hasAcroForm && hasFields;

    if (metadata.hasAcroForms) {
      findings.push({
        id: 'unflattened-acroform',
        severity: 'medium',
        category: 'structure',
        title: 'Unflattened Interactive Form Fields Present',
        evidence: 'Document contains active /AcroForm dictionary with interactive /Fields array.',
        explanation:
          'Interactive form fields can be altered by any user without modifying the static PDF body. Official issued records should always be flattened.',
      });
    }

    // Unflattened Annotations (/FreeText, /Stamp, /Widget)
    const annotationMatches = rawText.match(/\/Subtype\s*\/(?:FreeText|Stamp|Widget|Ink|Popup)/g) || [];
    metadata.hasAnnotations = annotationMatches.length > 0;
    if (annotationMatches.length > 0) {
      findings.push({
        id: 'unflattened-annotations',
        severity: 'medium',
        category: 'structure',
        title: `Unflattened Overlay Annotations (${annotationMatches.length} Found)`,
        evidence: `Annotation subtypes detected: ${Array.from(new Set(annotationMatches.map((s) => s.replace('/Subtype /', '')))).join(', ')}.`,
        explanation:
          'Annotations exist in a floating layer above the PDF page content, making it easy to superimpose stamps or text over genuine document layers.',
      });
    }

    // Embedded JavaScript or Executable Launch actions
    const hasJs = /\/(?:JavaScript|JS)\b/i.test(rawText);
    const hasLaunch = /\/(?:Launch|OpenAction)\b/i.test(rawText);
    metadata.hasEmbeddedScripts = hasJs || hasLaunch;
    if (hasJs || hasLaunch) {
      findings.push({
        id: 'embedded-scripts',
        severity: 'high',
        category: 'structure',
        title: 'Embedded Scripts or Auto-Launch Actions Detected',
        evidence: `Found ${hasJs ? '/JavaScript ' : ''}${hasLaunch ? '/Launch /OpenAction' : ''} in object dictionary.`,
        explanation:
          'Executable scripts inside PDFs can manipulate visible form values upon opening or dynamically display different numbers based on viewer environment.',
      });
    }

    // Digital Signature & Integrity check
    const sigMatches = rawText.match(/\/Type\s*\/Sig\b/g);
    const byteRangeMatch = rawText.match(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/);

    if (sigMatches && byteRangeMatch) {
      metadata.hasSignatures = true;
      const offset2 = parseInt(byteRangeMatch[3], 10);
      const len2 = parseInt(byteRangeMatch[4], 10);
      const signedBoundary = offset2 + len2;
      const extraBytes = bytes.length - signedBoundary;

      if (extraBytes > 64) {
        metadata.signatureStatus = 'Tampered (Appended Bytes)';
        findings.push({
          id: 'signature-tampering',
          severity: 'high',
          category: 'integrity',
          title: 'Post-Signature Modification Detected',
          evidence: `${extraBytes} bytes were appended to the PDF after the signed ByteRange [${byteRangeMatch[1]} ${byteRangeMatch[2]} ${offset2} ${len2}].`,
          explanation:
            'A digital signature certifies only the bytes within its ByteRange. Content was appended to this file after it was digitally signed, invalidating the authentic certificate seal.',
        });
      } else {
        metadata.signatureStatus = 'Valid Boundary';
        findings.push({
          id: 'signature-valid',
          severity: 'info',
          category: 'integrity',
          title: 'Digital Signature Container Present',
          evidence: `Signed ByteRange matches file boundary within ${extraBytes} byte tolerance.`,
          explanation: 'Document contains a recognized digital certificate signature dictionary.',
        });
      }
    }

    // D. Typography, Whiteout Overlay Operators & Baseline Consistency Scan via local PDF.js
    onProgress(75, 'Deep scanning font consistency, operators, and baseline typography...');
    notifyProcessingActivity(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let pdfDocJs: any = null;
    try {
      const opened = await openPdfDocument(arrayBuffer);
      const pdfjs = opened.pdfjs;
      pdfDocJs = opened.doc;
      const totalPages = pdfDocJs.numPages;
      metadata.pageCount = totalPages;

      let typographyAnomaliesCount = 0;
      const maxPagesToAnalyze = Math.min(totalPages, 5);

      const normalizeFontFamily = (fontName: string, styles?: Record<string, { fontFamily?: string }>) => {
        const rawFam = styles?.[fontName]?.fontFamily || fontName || 'Unknown';
        return rawFam
          .replace(/^[A-Z]{6}\+/, '')
          .replace(/[-_,\s]+(Bold|Italic|Oblique|Regular|Roman|Medium|Light|Semibold|Book|MT|PSMT)+$/gi, '')
          .trim()
          .toLowerCase();
      };

      for (let p = 1; p <= maxPagesToAnalyze; p++) {
        const page = await pdfDocJs.getPage(p);
        try {
          // Inspect operator list for white rectangles painted AFTER text was drawn
          try {
            const opList = await page.getOperatorList();
            const OPS = pdfjs.OPS;
            let seenText = false;
            let isWhiteFill = false;
            let pendingRect = false;

            for (let k = 0; k < opList.fnArray.length; k++) {
              const fn = opList.fnArray[k];
              const args = opList.argsArray[k];

              if (fn === OPS.showText || fn === OPS.showSpacedText || fn === OPS.nextLineShowText || fn === OPS.nextLineSetSpacingShowText) {
                seenText = true;
              } else if (fn === OPS.setFillRGBColor && Array.isArray(args)) {
                const [rVal, gVal, bVal] = args;
                // pdfjs normalizes RGB args either 0..255 or '#ffffff'
                isWhiteFill =
                  (typeof rVal === 'string' && /^#f{6}$/i.test(rVal)) ||
                  (typeof rVal === 'number' && rVal >= 250 && gVal >= 250 && bVal >= 250);
              } else if (fn === OPS.setFillGray && Array.isArray(args)) {
                isWhiteFill = typeof args[0] === 'number' && args[0] >= 0.98;
              } else if (fn === OPS.rectangle || fn === OPS.constructPath) {
                pendingRect = true;
              } else if (fn === OPS.fill || fn === OPS.eoFill || fn === OPS.fillStroke) {
                if (seenText && isWhiteFill && pendingRect) {
                  whiteOverlayRectCount++;
                }
                pendingRect = false;
              } else if (fn === OPS.endPath) {
                pendingRect = false;
              }
            }
          } catch {
            // Operator list optional on unusual PDFs
          }

          const textContent = await page.getTextContent();
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const items = (textContent.items || []) as any[];
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const styles = (textContent.styles || {}) as Record<string, any>;

          // Group text items by Y baseline (within 3pt tolerance)
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const lineGroups: { [baseline: number]: any[] } = {};

          for (const item of items) {
            if (!item.str || item.str.trim().length === 0 || !item.transform) continue;
            const baselineY = Math.round(item.transform[5] / 3) * 3;
            if (!lineGroups[baselineY]) lineGroups[baselineY] = [];
            lineGroups[baselineY].push(item);
          }

          for (const [, lineItems] of Object.entries(lineGroups)) {
            if (lineItems.length < 2) continue;

            const numericItems = lineItems.filter((i) => /[\$€£₹]?\d/.test(i.str));
            if (numericItems.length === 0) continue;

            const distinctFamilies = Array.from(
              new Set(numericItems.map((i) => normalizeFontFamily(i.fontName || 'Unknown', styles)))
            );
            const fontSizes = numericItems.map((i) => Math.round(Math.hypot(i.transform[0], i.transform[1]) * 10) / 10);
            const yPositions = numericItems.map((i) => i.transform[5] as number);
            const minSize = Math.min(...fontSizes);
            const maxSize = Math.max(...fontSizes);
            const sizeJump = maxSize - minSize;
            const baselineDrift = Math.max(...yPositions) - Math.min(...yPositions);

            const lineStr = lineItems.map((i) => i.str).join(' ');

            if (distinctFamilies.length > 1 && typographyAnomaliesCount < 3) {
              typographyAnomaliesCount++;
              findings.push({
                id: `typography-anomaly-p${p}-${typographyAnomaliesCount}`,
                severity: 'high',
                category: 'typography',
                title: `Typography Anomaly: Mixed Font Families on Same Line (Page ${p})`,
                evidence: `Families: [${distinctFamilies.join(', ')}] on line: "${lineStr.slice(0, 50)}${lineStr.length > 50 ? '...' : ''}"`,
                explanation:
                  'Numeric figures on this line use different underlying font families. In financial records and ID cards, this often indicates spliced digits or edited balances.',
              });
            } else if ((sizeJump > 3.5 || baselineDrift > 1.8) && typographyAnomaliesCount < 3) {
              typographyAnomaliesCount++;
              findings.push({
                id: `typography-size-p${p}-${typographyAnomaliesCount}`,
                severity: 'medium',
                category: 'typography',
                title: `Numeric Baseline / Scale Discontinuity (Page ${p})`,
                evidence: `Size jump: ${sizeJump.toFixed(1)}pt | Vertical baseline shift: ${baselineDrift.toFixed(1)}pt in line: "${lineStr.slice(0, 50)}"`,
                explanation:
                  'Numbers on the same horizontal row exhibit mismatched scale or baseline alignment, which can indicate pasted figures.',
              });
            }
          }

          // Render page 1 to an offscreen canvas for Error Level Analysis (ELA)
          if (p === 1 && typeof document !== 'undefined') {
            const viewport = page.getViewport({ scale: 1.5 });
            const canvas = document.createElement('canvas');
            const scaleAdjust = Math.min(1, 1600 / Math.max(1, viewport.width), 2200 / Math.max(1, viewport.height));
            const adjustedViewport = page.getViewport({ scale: 1.5 * scaleAdjust });

            canvas.width = Math.max(1, Math.floor(adjustedViewport.width));
            canvas.height = Math.max(1, Math.floor(adjustedViewport.height));

            const ctx = canvas.getContext('2d', { alpha: false });
            if (ctx) {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              await page.render({
                canvas,
                canvasContext: ctx,
                viewport: adjustedViewport,
                background: '#ffffff',
              }).promise;
              cachedSourceCanvas = canvas;
            }
          }
        } finally {
          page.cleanup();
        }
        await yieldToMain();
      }

      metadata.hasWhiteoutOverlays = whiteOverlayRectCount > 0;
      if (whiteOverlayRectCount > 0) {
        findings.push({
          id: 'whiteout-overlays',
          severity: 'high',
          category: 'structure',
          title: `Whiteout / Masking Overlays Detected (${whiteOverlayRectCount} instances)`,
          evidence: `Detected ${whiteOverlayRectCount} opaque white masking rectangle(s) drawn after text or via square annotations.`,
          explanation:
            'Opaque white rectangles drawn on top of existing content or white annotation overlays are commonly used to conceal genuine numbers or text before overlaying fake values.',
        });
      }
    } catch (pdfErr) {
      console.warn('PDF.js text / render parsing error:', pdfErr);
    } finally {
      notifyProcessingActivity(false);
      if (pdfDocJs) {
        await destroyPdfDocument(pdfDocJs);
      }
    }
  } else {
    // ================= 3. IMAGE DEEP FORENSICS =================
    onProgress(40, 'Inspecting image EXIF metadata and software chunks...');

    // Extract EXIF / PNG chunk text
    const imgString = rawText.slice(0, 15000);
    for (const tool of SUSPICIOUS_EDITING_TOOLS) {
      if (tool.pattern.test(imgString)) {
        detectedSoftware.push(tool.name);
        findings.push({
          id: `image-software-${tool.name.toLowerCase().replace(/\s+/g, '-')}`,
          severity: tool.risk,
          category: 'metadata',
          title: `Editing Software Signature in Image: ${tool.name}`,
          evidence: `Found tag/chunk referencing "${tool.name}" in file header.`,
          explanation: `Image contains metadata fingerprints from ${tool.name}. Unaltered camera photos, phone scans, and scanner outputs do not contain desktop photo-editor signatures.`,
        });
      }
    }

    // Load image into canvas for ELA
    if (typeof document !== 'undefined') {
      let bmp: ImageBitmap | null = null;
      try {
        bmp = await createImageBitmap(file);
        metadata.imageWidth = bmp.width;
        metadata.imageHeight = bmp.height;

        const maxDim = 1600;
        let w = bmp.width;
        let h = bmp.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(bmp, 0, 0, w, h);
          cachedSourceCanvas = canvas;
        }
      } catch (imgErr) {
        console.warn('Failed to rasterize image for ELA:', imgErr);
      } finally {
        if (bmp && typeof bmp.close === 'function') {
          bmp.close();
        }
      }
    }
  }

  metadata.detectedSoftware = Array.from(new Set(detectedSoftware));

  // ================= 4. ERROR LEVEL ANALYSIS (ELA) HEATMAP =================
  let elaHeatmapUrl: string | undefined;
  let originalPreviewUrl: string | undefined;

  if (cachedSourceCanvas) {
    onProgress(85, 'Running Error Level Analysis (ELA) pixel compression audit...');
    try {
      const elaRes = await computeErrorLevelAnalysis(cachedSourceCanvas, elaAmp);
      elaHeatmapUrl = elaRes.heatmapDataUrl;
      originalPreviewUrl = elaRes.originalDataUrl;

      // If peak error is unusually concentrated or mean error is high
      if (elaRes.maxError > 85 && elaRes.meanError > 8) {
        findings.push({
          id: 'ela-splice-anomaly',
          severity: 'medium',
          category: 'visual',
          title: 'Visual Compression Inconsistency (ELA Heatmap)',
          evidence: `Peak compression error: ${elaRes.maxError.toFixed(0)} / 255 | Average: ${elaRes.meanError.toFixed(1)}.`,
          explanation:
            'Localized pixel regions compress at a sharply different rate compared to the surrounding background. This is typical of spliced signatures, pasted stamps, or photoshopped figures.',
        });
      }
    } catch (elaErr) {
      console.warn('ELA computation error:', elaErr);
    }
  }

  // ================= 5. RISK SCORING ALGORITHM =================
  onProgress(95, 'Synthesizing forensic findings and risk score...');
  let score = 0;

  for (const f of findings) {
    if (f.severity === 'high') score += 32;
    else if (f.severity === 'medium') score += 16;
    else if (f.severity === 'low') score += 6;
  }

  score = Math.min(100, Math.max(0, score));

  let verdict: 'low' | 'medium' | 'high' = 'low';
  let verdictLabel = 'Low Risk — Authentic Document Signals';

  if (score >= 60) {
    verdict = 'high';
    verdictLabel = 'High Risk — Strong Tampering & Forgery Signals';
  } else if (score >= 25) {
    verdict = 'medium';
    verdictLabel = 'Medium Risk — Suspicious Anomalies (Review Recommended)';
  }

  // Generate Executive Summary
  let summary = '';
  if (verdict === 'high') {
    summary = `Critical forensic indicators detected. This document exhibits strong signals of digital alteration, including ${
      detectedSoftware.length > 0 ? `desktop editing tools (${detectedSoftware.join(', ')})` : ''
    }${metadata.hasIncrementalUpdates ? `, ${metadata.revisionCount} separate post-generation revisions` : ''}${
      metadata.hasWhiteoutOverlays ? ', whiteout masking overlays' : ''
    }. Immediate manual verification with the original issuer is advised.`;
  } else if (verdict === 'medium') {
    summary = `Potential tampering indicators detected. The file contains anomalies such as ${
      metadata.hasIncrementalUpdates ? 'incremental re-save history' : 'metadata timestamp discrepancies or active form elements'
    }. Recommended to conduct a visual inspection using the ELA heatmap and confirm authenticity.`;
  } else {
    summary =
      'Document structure, metadata headers, and typography show clean, consistent generation signatures. No evidence of multi-revision saves, desktop editing software fingerprints, or whiteout overlay masks detected.';
  }

  const report: ForensicAnalysisReport = {
    id: `ff-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
    timestamp: new Date().toISOString(),
    file: {
      name: file.name,
      size: file.size,
      type: file.type || detectedType,
      sha256,
      magicBytesVerified: magicVerified,
      detectedType,
    },
    score,
    verdict,
    verdictLabel,
    summary,
    metadata,
    findings,
    elaHeatmapUrl,
    originalPreviewUrl,
    pagesAnalyzed: metadata.pageCount || 1,
  };

  onProgress(100, 'Forensic scan complete.');

  // Return report along with dynamic recompute & explicit dispose to free canvas memory
  const recomputeEla = async (amplification: number): Promise<string> => {
    if (!cachedSourceCanvas) return elaHeatmapUrl || '';
    const res = await computeErrorLevelAnalysis(cachedSourceCanvas, amplification);
    return res.heatmapDataUrl;
  };

  const dispose = () => {
    if (cachedSourceCanvas) {
      cachedSourceCanvas.width = 1;
      cachedSourceCanvas.height = 1;
      cachedSourceCanvas = null;
    }
  };

  return { report, recomputeEla, dispose };
}

/**
 * Export Forensic Report as formatted JSON
 */
export function exportReportAsJSON(report: ForensicAnalysisReport): string {
  const exportPayload = {
    fileforgeForensicReport: {
      version: '1.0.0',
      system: 'FileForge Client-Side Forensic Scanner',
      reportId: report.id,
      timestamp: report.timestamp,
      file: report.file,
      verdict: report.verdict,
      verdictLabel: report.verdictLabel,
      tamperRiskScore: report.score,
      summary: report.summary,
      metadata: report.metadata,
      findings: report.findings,
      disclaimer:
        'This forensic report was computed 100% in-browser via deterministic client-side analysis. It identifies digital structural anomalies, metadata inconsistencies, and compression artifacts. It does not constitute official database issuer verification.',
    },
  };
  return JSON.stringify(exportPayload, null, 2);
}

/**
 * Generate Downloadable Forensic Report PDF using pdf-lib
 */
export async function generateForensicReportPdf(report: ForensicAnalysisReport): Promise<Blob> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  // A4 dimensions: 595.28 x 841.89 points
  let page = pdfDoc.addPage([595.28, 841.89]);
  let y = 800;

  const drawHeader = () => {
    // Dark top banner bar
    page.drawRectangle({
      x: 0,
      y: 770,
      width: 595.28,
      height: 71.89,
      color: rgb(0.06, 0.09, 0.16),
    });

    page.drawText('FILEFORGE FORENSIC AUDIT REPORT', {
      x: 40,
      y: 805,
      size: 16,
      font: fontBold,
      color: rgb(0.2, 0.8, 1),
    });

    page.drawText('100% Client-Side Digital Tampering & Document Integrity Verification', {
      x: 40,
      y: 788,
      size: 9,
      font: fontRegular,
      color: rgb(0.7, 0.75, 0.85),
    });

    y = 740;
  };

  drawHeader();

  // Verdict Box
  const isHigh = report.verdict === 'high';
  const isMed = report.verdict === 'medium';
  const boxBg = isHigh
    ? rgb(0.99, 0.92, 0.92)
    : isMed
    ? rgb(1.0, 0.97, 0.88)
    : rgb(0.92, 0.99, 0.94);
  const boxBorder = isHigh
    ? rgb(0.88, 0.2, 0.2)
    : isMed
    ? rgb(0.85, 0.55, 0.1)
    : rgb(0.1, 0.65, 0.35);

  page.drawRectangle({
    x: 40,
    y: y - 65,
    width: 515.28,
    height: 65,
    color: boxBg,
    borderColor: boxBorder,
    borderWidth: 1.5,
  });

  page.drawText(`TAMPER RISK SCORE: ${report.score} / 100`, {
    x: 55,
    y: y - 25,
    size: 15,
    font: fontBold,
    color: boxBorder,
  });

  page.drawText(`VERDICT: ${report.verdictLabel.toUpperCase()}`, {
    x: 55,
    y: y - 45,
    size: 10,
    font: fontBold,
    color: rgb(0.15, 0.15, 0.2),
  });

  y -= 85;

  // File Details Table
  page.drawText('FILE & CRYPTOGRAPHIC IDENTITY', {
    x: 40,
    y,
    size: 11,
    font: fontBold,
    color: rgb(0.1, 0.15, 0.25),
  });
  y -= 15;

  const fileInfo = [
    `File Name:      ${report.file.name}`,
    `File Size:      ${(report.file.size / 1024).toFixed(1)} KB (${report.file.size.toLocaleString()} bytes)`,
    `Detected MIME:  ${report.file.detectedType}`,
    `SHA-256:        ${report.file.sha256}`,
    `Scan Timestamp: ${report.timestamp.replace('T', ' ').substring(0, 19)} UTC`,
  ];

  for (const line of fileInfo) {
    page.drawText(sanitizeForPdf(line), {
      x: 45,
      y,
      size: 8.5,
      font: fontMono,
      color: rgb(0.2, 0.25, 0.3),
    });
    y -= 13;
  }

  y -= 10;

  // Metadata Summary Section
  page.drawText('METADATA & STRUCTURAL FORENSICS', {
    x: 40,
    y,
    size: 11,
    font: fontBold,
    color: rgb(0.1, 0.15, 0.25),
  });
  y -= 15;

  const metaRows = [
    `Revisions / %%EOF: ${report.metadata.revisionCount || 1} save(s) (${report.metadata.hasIncrementalUpdates ? 'Incremental updates found' : 'Single clean export'})`,
    `Creator Software:  ${report.metadata.creator || 'None listed'}`,
    `Producer Engine:   ${report.metadata.producer || 'None listed'}`,
    `Detected Editors:  ${report.metadata.detectedSoftware.length > 0 ? report.metadata.detectedSoftware.join(', ') : 'None detected'}`,
    `Creation Date:     ${report.metadata.creationDate || 'Unknown'}`,
    `Modification Date: ${report.metadata.modificationDate || 'Unknown'}`,
    `Overlays / Forms:  Whiteout Overlays: ${report.metadata.hasWhiteoutOverlays ? 'YES (FLAGGED)' : 'None'} | AcroForms: ${report.metadata.hasAcroForms ? 'YES' : 'None'}`,
  ];

  for (const row of metaRows) {
    page.drawText(sanitizeForPdf(row), {
      x: 45,
      y,
      size: 8.5,
      font: fontMono,
      color: rgb(0.2, 0.25, 0.3),
    });
    y -= 13;
  }

  y -= 10;

  // Itemized Findings Section
  page.drawText(`ITEMIZED FORENSIC FINDINGS (${report.findings.length})`, {
    x: 40,
    y,
    size: 11,
    font: fontBold,
    color: rgb(0.1, 0.15, 0.25),
  });
  y -= 18;

    const wrapWords = (text: string, maxChars: number): string[] => {
      const clean = sanitizeForPdf(text);
      if (!clean) return [''];
      const words = clean.split(/\s+/);
      const out: string[] = [];
      let cur = '';
      for (const word of words) {
        if (!cur) {
          cur = word.length > maxChars ? word.slice(0, maxChars) : word;
        } else if (cur.length + 1 + word.length <= maxChars) {
          cur += ' ' + word;
        } else {
          out.push(cur);
          cur = word.length > maxChars ? word.slice(0, maxChars) : word;
        }
      }
      if (cur) out.push(cur);
      return out.length > 0 ? out : [''];
    };

    for (const finding of report.findings) {
      if (y < 110) {
        page = pdfDoc.addPage([595.28, 841.89]);
        drawHeader();
      }

      const sevColor =
        finding.severity === 'high'
          ? rgb(0.85, 0.15, 0.15)
          : finding.severity === 'medium'
          ? rgb(0.8, 0.5, 0.05)
          : finding.severity === 'low'
          ? rgb(0.2, 0.5, 0.8)
          : rgb(0.3, 0.6, 0.4);

      for (const titleLine of wrapWords(`[${finding.severity.toUpperCase()}] ${finding.title}`, 86)) {
        if (y < 75) {
          page = pdfDoc.addPage([595.28, 841.89]);
          drawHeader();
        }
        page.drawText(titleLine, {
          x: 45,
          y,
          size: 9.5,
          font: fontBold,
          color: sevColor,
        });
        y -= 13;
      }

      for (const evLine of wrapWords(`Evidence: ${finding.evidence}`, 92)) {
        if (y < 75) {
          page = pdfDoc.addPage([595.28, 841.89]);
          drawHeader();
        }
        page.drawText(evLine, {
          x: 55,
          y,
          size: 8,
          font: fontMono,
          color: rgb(0.35, 0.35, 0.4),
        });
        y -= 11;
      }

      for (const exLine of wrapWords(`Note: ${finding.explanation}`, 102)) {
        if (y < 75) {
          page = pdfDoc.addPage([595.28, 841.89]);
          drawHeader();
        }
        page.drawText(exLine, {
          x: 55,
          y,
          size: 8,
          font: fontRegular,
          color: rgb(0.4, 0.45, 0.5),
        });
        y -= 11;
      }
      y -= 8;
    }

  // Legal Disclaimer on bottom of page
  if (y < 70) {
    page = pdfDoc.addPage([595.28, 841.89]);
    drawHeader();
  }

  page.drawLine({
    start: { x: 40, y: 55 },
    end: { x: 555.28, y: 55 },
    color: rgb(0.8, 0.85, 0.9),
    thickness: 1,
  });

  page.drawText(
    'DISCLAIMER: This forensic audit report was generated 100% client-side in the browser with zero cloud uploads.',
    {
      x: 40,
      y: 42,
      size: 7,
      font: fontRegular,
      color: rgb(0.5, 0.55, 0.6),
    }
  );
  page.drawText(
    'Findings identify digital structural anomalies, metadata discrepancies, and compression artifacts, not official database issuer verification.',
    {
      x: 40,
      y: 32,
      size: 7,
      font: fontRegular,
      color: rgb(0.5, 0.55, 0.6),
    }
  );

  const pdfBytes = await pdfDoc.save();
  return new Blob([new Uint8Array(pdfBytes) as unknown as BlobPart], { type: 'application/pdf' });
}
