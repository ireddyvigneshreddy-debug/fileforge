import { docxToPdf, pptxToPdf, excelToPdf, csvToExcel, markdownToPdf } from './document-engine';
import { svgToPng } from './image-engine';
import { textToPDF } from './pdf-engine';

export const ORGANIZER_IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'];
export const ORGANIZER_ACCEPT_EXTENSIONS = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.svg',
  '.gif',
  '.bmp',
  '.docx',
  '.pptx',
  '.xlsx',
  '.xls',
  '.csv',
  '.md',
  '.markdown',
  '.txt',
  '.json',
  '.log',
];

export type NormalizedOrganizerSource =
  | {
      kind: 'image';
      imageFile: File;
      displayName: string;
      convertedFrom?: string;
    }
  | {
      kind: 'pdf';
      pdfFile: File;
      displayName: string;
      convertedFrom?: string;
    };

const TEXT_EXTENSIONS = new Set(['txt', 'json', 'log', 'xml', 'yaml', 'yml', 'ts', 'tsx', 'js', 'jsx', 'css', 'html']);

/**
 * Normalizes any supported user file (PDF, photo, SVG, Word DOCX, PowerPoint PPTX, Excel/CSV, Markdown, text)
 * into either a raster image File or a PDF File ready to inspect and organize visually in the browser.
 */
export async function normalizeFileForOrganizer(file: File): Promise<NormalizedOrganizerSource> {
  const lowerName = file.name.toLowerCase();
  const ext = lowerName.split('.').pop() || '';
  const baseName = file.name.replace(/\.[^/.]+$/, '') || 'document';

  // 1. Native PDF
  if (ext === 'pdf' || file.type === 'application/pdf') {
    return {
      kind: 'pdf',
      pdfFile: file,
      displayName: file.name,
    };
  }

  // 2. Vector SVG -> PNG raster for PDF embedding & sharp thumbnail
  if (ext === 'svg' || file.type === 'image/svg+xml') {
    const pngBlob = await svgToPng(file, 2);
    const pngFile = new File([pngBlob], `${baseName}.png`, { type: 'image/png' });
    return {
      kind: 'image',
      imageFile: pngFile,
      displayName: file.name,
      convertedFrom: 'SVG',
    };
  }

  // 3. Photos & Raster Images
  if (ORGANIZER_IMAGE_EXTENSIONS.includes(ext) || file.type.startsWith('image/')) {
    return {
      kind: 'image',
      imageFile: file,
      displayName: file.name,
    };
  }

  // 4. Word Document (.docx)
  if (ext === 'docx') {
    const pdfBlob = await docxToPdf(file);
    return {
      kind: 'pdf',
      pdfFile: new File([pdfBlob], `${baseName}.pdf`, { type: 'application/pdf' }),
      displayName: file.name,
      convertedFrom: 'DOCX',
    };
  }
  if (ext === 'doc') {
    throw new Error(`"${file.name}" uses legacy binary .doc format. Please save as .docx or PDF before inserting.`);
  }

  // 5. PowerPoint Presentation (.pptx)
  if (ext === 'pptx') {
    const pdfBlob = await pptxToPdf(file);
    return {
      kind: 'pdf',
      pdfFile: new File([pdfBlob], `${baseName}.pdf`, { type: 'application/pdf' }),
      displayName: file.name,
      convertedFrom: 'PPTX',
    };
  }
  if (ext === 'ppt') {
    throw new Error(`"${file.name}" uses legacy binary .ppt format. Please save as .pptx or PDF before inserting.`);
  }

  // 6. Excel & CSV Spreadsheets
  if (ext === 'xlsx' || ext === 'xls') {
    const pdfBlob = await excelToPdf(file);
    return {
      kind: 'pdf',
      pdfFile: new File([pdfBlob], `${baseName}.pdf`, { type: 'application/pdf' }),
      displayName: file.name,
      convertedFrom: ext.toUpperCase(),
    };
  }
  if (ext === 'csv') {
    const xlsxBlob = await csvToExcel(file);
    const xlsxFile = new File([xlsxBlob], `${baseName}.xlsx`, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const pdfBlob = await excelToPdf(xlsxFile);
    return {
      kind: 'pdf',
      pdfFile: new File([pdfBlob], `${baseName}.pdf`, { type: 'application/pdf' }),
      displayName: file.name,
      convertedFrom: 'CSV',
    };
  }

  // 7. Markdown (.md / .markdown)
  if (ext === 'md' || ext === 'markdown') {
    const text = await file.text();
    const pdfBlob = await markdownToPdf(text, { title: baseName });
    return {
      kind: 'pdf',
      pdfFile: new File([pdfBlob], `${baseName}.pdf`, { type: 'application/pdf' }),
      displayName: file.name,
      convertedFrom: 'MD',
    };
  }

  // 8. Plain Text / JSON / Logs
  if (TEXT_EXTENSIONS.has(ext) || file.type.startsWith('text/')) {
    const text = await file.text();
    const pdfBlob = await textToPDF(text, { title: file.name });
    return {
      kind: 'pdf',
      pdfFile: new File([pdfBlob], `${baseName}.pdf`, { type: 'application/pdf' }),
      displayName: file.name,
      convertedFrom: ext.toUpperCase() || 'TXT',
    };
  }

  throw new Error(
    `Unsupported file "${file.name}". Supported formats: PDF, Images (JPG/PNG/WebP/SVG), Word (.docx), PowerPoint (.pptx), Excel (.xlsx/.xls/.csv), Markdown (.md), and Text (.txt/.json).`
  );
}
