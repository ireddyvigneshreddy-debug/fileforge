import * as XLSX from 'xlsx';

const yieldToMain = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));
import JSZip from 'jszip';
import { PDFDocument, PDFImage, PDFFont, rgb, StandardFonts } from 'pdf-lib';
import { Encodings } from '@pdf-lib/standard-fonts';

// Unicode transliteration map for characters outside standard WinAnsi
const UNICODE_TO_WINANSI_MAP: Record<string, string> = {
  '→': '->',
  '←': '<-',
  '↔': '<->',
  '⇒': '=>',
  '⇐': '<=',
  '⇔': '<=>',
  '➔': '->',
  '➜': '->',
  '➡': '->',
  '↑': '^',
  '↓': 'v',
  '▲': '^',
  '▼': 'v',
  '◀': '<',
  '▶': '>',
  '“': '"',
  '”': '"',
  '‘': "'",
  '’': "'",
  '‚': ',',
  '„': ',,',
  '‹': '<',
  '›': '>',
  '–': '-',
  '—': '--',
  '―': '--',
  '…': '...',
  '•': '*',
  '◦': 'o',
  '▪': '*',
  '▫': '*',
  '‣': '>',
  '⁃': '-',
  '·': '.',
  '∙': '.',
  '✓': '[v]',
  '✔': '[v]',
  '✕': '[x]',
  '✖': '[x]',
  '✗': '[x]',
  '☐': '[ ]',
  '☑': '[x]',
  '☒': '[x]',
  '★': '*',
  '☆': '*',
  '✦': '*',
  '✧': '*',
  '❤': '<3',
  '♥': '<3',
  '≥': '>=',
  '≤': '<=',
  '≠': '!=',
  '≈': '~=',
  '≡': '==',
  '±': '+/-',
  '×': 'x',
  '÷': '/',
  '√': 'sqrt',
  '∞': 'inf',
  '∑': 'sum',
  '∏': 'prod',
  'π': 'pi',
  'µ': 'u',
  '₹': 'Rs.',
  '₽': 'RUB',
  '₿': 'BTC',
  '℃': 'C',
  '℉': 'F',
  '°': ' deg',
  '§': 'Sec.',
  '¶': 'P.',
  '©': '(C)',
  '®': '(R)',
  '™': '(TM)',
  '\u00A0': ' ',
  '\u200B': '',
  '\u200C': '',
  '\u200D': '',
  '\uFEFF': '',
  '\t': '    ',
};

// Ensures text is strictly encodable in standard PDF WinAnsi font without crashing
export function sanitizeForPdf(text: string): string {
  if (!text) return '';

  let s = text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");

  for (const [key, val] of Object.entries(UNICODE_TO_WINANSI_MAP)) {
    if (s.includes(key)) {
      s = s.replaceAll(key, val);
    }
  }

  const winAnsi = Encodings.WinAnsi;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const cp = s.codePointAt(i);
    if (cp === undefined) continue;

    if (winAnsi.canEncodeUnicodeCodePoint(cp)) {
      out += s[i];
    } else {
      if (cp > 0xffff) {
        i++;
      }
      out += ' ';
    }
  }

  return out;
}

// ================= LIGHTWEIGHT XML TREE HELPER (Browser DOMParser + Node Fallback) =================
interface XmlNode {
  localName: string;
  attrs: Record<string, string>;
  text: string;
  children: XmlNode[];
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function domElementToXmlNode(el: Element): XmlNode {
  const attrs: Record<string, string> = {};
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes[i];
    attrs[a.name] = a.value;
    if (a.localName && !(a.localName in attrs)) {
      attrs[a.localName] = a.value;
    }
  }
  const children: XmlNode[] = [];
  let text = '';
  for (let i = 0; i < el.childNodes.length; i++) {
    const c = el.childNodes[i];
    if (c.nodeType === 1) {
      children.push(domElementToXmlNode(c as Element));
    } else if (c.nodeType === 3 || c.nodeType === 4) {
      text += c.nodeValue || '';
    }
  }
  return {
    localName: el.localName || el.tagName.split(':').pop() || el.tagName,
    attrs,
    text,
    children,
  };
}

function parseXmlFallback(xml: string): XmlNode {
  const root: XmlNode = { localName: '__root__', attrs: {}, text: '', children: [] };
  const stack: XmlNode[] = [root];
  const tokenRe = /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([a-zA-Z0-9_:-]+)\s*>|<([a-zA-Z0-9_:-]+)((?:\s+[^<>]*?)?)(\/?)>|([^<]+)/g;

  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(xml)) !== null) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) {
      top.text += m[1];
    } else if (m[2]) {
      const closeLocal = m[2].split(':').pop() || m[2];
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].localName === closeLocal) {
          stack.length = i;
          break;
        }
      }
    } else if (m[3]) {
      const localName = m[3].split(':').pop() || m[3];
      const attrStr = m[4] || '';
      const selfClosing = m[5] === '/';
      const attrs: Record<string, string> = {};
      const attrRe = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let am: RegExpExecArray | null;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const val = decodeXmlEntities(am[2] ?? am[3] ?? '');
        attrs[am[1]] = val;
        const localAttr = am[1].split(':').pop();
        if (localAttr && !(localAttr in attrs)) {
          attrs[localAttr] = val;
        }
      }
      const node: XmlNode = { localName, attrs, text: '', children: [] };
      top.children.push(node);
      if (!selfClosing) {
        stack.push(node);
      }
    } else if (m[6]) {
      top.text += decodeXmlEntities(m[6]);
    }
  }

  return root.children[0] || root;
}

function parseXml(xml: string): XmlNode {
  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      if (doc.documentElement && doc.documentElement.nodeName !== 'parsererror') {
        return domElementToXmlNode(doc.documentElement);
      }
    } catch {
      // Fall back to lightweight parser
    }
  }
  return parseXmlFallback(xml);
}

function findChild(node: XmlNode | undefined, localName: string): XmlNode | undefined {
  return node?.children.find((c) => c.localName === localName);
}

function findChildren(node: XmlNode | undefined, localName: string): XmlNode[] {
  return node ? node.children.filter((c) => c.localName === localName) : [];
}

function findAllDescendants(node: XmlNode | undefined, localName: string, out: XmlNode[] = []): XmlNode[] {
  if (!node) return out;
  for (const child of node.children) {
    if (child.localName === localName) out.push(child);
    findAllDescendants(child, localName, out);
  }
  return out;
}

function findFirstDescendant(node: XmlNode | undefined, localName: string): XmlNode | undefined {
  if (!node) return undefined;
  for (const child of node.children) {
    if (child.localName === localName) return child;
    const found = findFirstDescendant(child, localName);
    if (found) return found;
  }
  return undefined;
}

// Wrap words AND break oversized unspaced tokens (URLs, hashes) cleanly
function wrapTextToWidth(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  if (!text) return [''];
  const tokens = text.split(' ');
  const lines: string[] = [];
  let current = '';

  const splitLongWord = (word: string) => {
    let chunk = '';
    for (const ch of word) {
      if (measure(chunk + ch) > maxWidth && chunk.length > 0) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    if (chunk) current = chunk;
  };

  for (const word of tokens) {
    const candidate = current ? `${current} ${word}` : word;
    if (measure(candidate) <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = '';
      }
      if (measure(word) > maxWidth) {
        splitLongWord(word);
      } else {
        current = word;
      }
    }
  }
  if (current || lines.length === 0) lines.push(current);
  return lines;
}

// Embed PNG/JPG/WebP image from ZIP media entry into PDFDocument safely
async function embedZipImage(pdf: PDFDocument, zip: JSZip, targetPath: string): Promise<PDFImage | null> {
  const normalized = targetPath.replace(/^\/+/, '');
  const entry = zip.files[normalized];
  if (!entry) return null;

  try {
    const bytes = await entry.async('uint8array');
    const lower = normalized.toLowerCase();
    if (lower.endsWith('.png') || (bytes[0] === 0x89 && bytes[1] === 0x50)) {
      return await pdf.embedPng(bytes);
    }
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || (bytes[0] === 0xff && bytes[1] === 0xd8)) {
      return await pdf.embedJpg(bytes);
    }
    // Convert WebP/GIF/EMF/other raster if browser canvas is available
    if (typeof window !== 'undefined' && typeof createImageBitmap !== 'undefined') {
      const ext = lower.split('.').pop() || 'png';
      const mime = ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/png';
      const bmp = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: mime }));
      try {
        const canvas = document.createElement('canvas');
        canvas.width = bmp.width;
        canvas.height = bmp.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(bmp, 0, 0);
          const jpgBlob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
          if (jpgBlob) {
            return await pdf.embedJpg(new Uint8Array(await jpgBlob.arrayBuffer()));
          }
        }
      } finally {
        if (typeof bmp.close === 'function') bmp.close();
      }
    }
  } catch {
    return null;
  }
  return null;
}

function parseHexColorRgb(hex?: string): { r: number; g: number; b: number } | null {
  if (!hex) return null;
  const clean = hex.replace(/^#/, '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16) / 255,
    g: parseInt(clean.slice(2, 4), 16) / 255,
    b: parseInt(clean.slice(4, 6), 16) / 255,
  };
}

function resolveRelTarget(baseDir: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = `${baseDir}/${target}`.split('/').filter(Boolean);
  const resolved: string[] = [];
  for (const part of parts) {
    if (part === '..') resolved.pop();
    else if (part !== '.') resolved.push(part);
  }
  return resolved.join('/');
}

async function parseZipRels(zip: JSZip, relsPath: string, baseDir: string): Promise<Record<string, string>> {
  const map: Record<string, string> = {};
  const file = zip.files[relsPath];
  if (!file) return map;
  const xml = await file.async('string');
  const root = parseXml(xml);
  for (const rel of findAllDescendants(root, 'Relationship')) {
    const id = rel.attrs['Id'];
    const target = rel.attrs['Target'];
    if (id && target) {
      map[id] = resolveRelTarget(baseDir, target);
    }
  }
  return map;
}

// 1. CSV TO EXCEL (XLSX with auto-fitted column widths)
export async function csvToExcel(file: File): Promise<Blob> {
  const text = await file.text();
  const workbook = XLSX.read(text, { type: 'string' });
  const sheetName = workbook.SheetNames[0];
  if (sheetName) {
    const ws = workbook.Sheets[sheetName];
    const rows: unknown[][] = XLSX.utils.sheet_to_json(ws, { header: 1 });
    if (rows.length > 0) {
      let maxCols = 0;
      for (const r of rows) {
        if (r.length > maxCols) maxCols = r.length;
      }
      const colWidths: { wch: number }[] = [];
      for (let c = 0; c < maxCols; c++) {
        let maxLen = 8;
        const scanRows = Math.min(rows.length, 250);
        for (let r = 0; r < scanRows; r++) {
          const val = rows[r]?.[c];
          if (val !== undefined && val !== null) {
            maxLen = Math.max(maxLen, String(val).length + 2);
          }
        }
        colWidths.push({ wch: Math.min(60, maxLen) });
      }
      ws['!cols'] = colWidths;
    }
  }
  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  return new Blob([excelBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

// 2. EXCEL TO CSV (Single sheet or all sheets to ZIP)
export async function getExcelSheetNames(file: File): Promise<string[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', bookSheets: true });
  return workbook.SheetNames || [];
}

export async function excelToCsv(file: File, sheetIndex: number | 'all' = 0): Promise<Blob> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error('No worksheets found in this Excel file.');
  }

  if (sheetIndex === 'all' && workbook.SheetNames.length > 1) {
    const zip = new JSZip();
    for (const name of workbook.SheetNames) {
      const csv = XLSX.utils.sheet_to_csv(workbook.Sheets[name]);
      const safeName = name.replace(/[\\/:*?"<>|]/g, '_');
      zip.file(`${safeName}.csv`, csv);
    }
    return await zip.generateAsync({ type: 'blob' });
  }

  const idx = typeof sheetIndex === 'number' ? sheetIndex : 0;
  const sheetName = workbook.SheetNames[idx] || workbook.SheetNames[0];
  const worksheet = workbook.Sheets[sheetName];
  const csvContent = XLSX.utils.sheet_to_csv(worksheet);
  return new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
}

// 3. JSON TO CSV
export function jsonToCsv(jsonString: string): string {
  const parsed = JSON.parse(jsonString);
  const data = Array.isArray(parsed) ? parsed : [parsed];

  if (data.length === 0) return '';

  const headers = Array.from(
    new Set(data.flatMap((item) => (typeof item === 'object' && item !== null ? Object.keys(item) : ['value'])))
  );

  const csvRows: string[] = [];
  csvRows.push(headers.map((h) => `"${h.replace(/"/g, '""')}"`).join(','));

  for (const item of data) {
    const row = headers.map((header) => {
      let val = typeof item === 'object' && item !== null ? item[header] : item;
      if (val === undefined || val === null) val = '';
      else if (typeof val === 'object') val = JSON.stringify(val);
      const strVal = String(val).replace(/"/g, '""');
      return `"${strVal}"`;
    });
    csvRows.push(row.join(','));
  }

  return csvRows.join('\n');
}

// 4. CSV TO JSON
export function csvToJson(csvString: string): string {
  const workbook = XLSX.read(csvString, { type: 'string' });
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) return '[]';
  const data = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheet]);
  return JSON.stringify(data, null, 2);
}

// 5. EXCEL / CSV TO PDF (Proportional columns, full column bands without truncation, borders, wrapped cells)
export async function excelToPdf(file: File): Promise<Blob> {
  const buffer = await file.arrayBuffer();
  const isCsv = file.name.toLowerCase().endsWith('.csv');
  const workbook = isCsv
    ? XLSX.read(new TextDecoder('utf-8').decode(buffer), { type: 'string' })
    : XLSX.read(buffer, { type: 'array' });

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 841.89; // Landscape A4
  const pageHeight = 595.28;
  const margin = 32;
  const usableWidth = pageWidth - margin * 2;

  for (const sheetName of workbook.SheetNames) {
    const worksheet = workbook.Sheets[sheetName];
    const data: (string | number | boolean | null | undefined)[][] = XLSX.utils.sheet_to_json(worksheet, {
      header: 1,
      blankrows: false,
      defval: '',
    });

    if (data.length === 0) continue;

    // Determine exact column count safely (no spread stack overflow)
    let totalCols = 0;
    for (let r = 0; r < data.length; r++) {
      if (data[r] && data[r].length > totalCols) totalCols = data[r].length;
    }
    if (totalCols === 0) continue;

    // Measure natural column weights from header & sample rows
    const sampleLimit = Math.min(data.length, 100);
    const colNaturalWidths: number[] = new Array(totalCols).fill(42);
    for (let c = 0; c < totalCols; c++) {
      let maxW = 36;
      for (let r = 0; r < sampleLimit; r++) {
        const raw = data[r]?.[c];
        if (raw !== undefined && raw !== null && raw !== '') {
          const s = sanitizeForPdf(String(raw)).slice(0, 60);
          const w = font.widthOfTextAtSize(s, 8.5) + 14;
          if (w > maxW) maxW = w;
        }
      }
      colNaturalWidths[c] = Math.min(220, maxW);
    }

    // Group columns into page bands so wide tables (10+ columns) never drop columns!
    const colBands: { startCol: number; endCol: number; widths: number[] }[] = [];
    let bandStart = 0;
    while (bandStart < totalCols) {
      let bandEnd = bandStart;
      let sumW = 0;
      while (bandEnd < totalCols) {
        const nextW = colNaturalWidths[bandEnd];
        if (bandEnd > bandStart && sumW + nextW > usableWidth * 1.15) break;
        sumW += nextW;
        bandEnd++;
      }
      if (bandEnd === bandStart) bandEnd = bandStart + 1;
      const slice = colNaturalWidths.slice(bandStart, bandEnd);
      const sliceSum = slice.reduce((a, b) => a + b, 0) || 1;
      const scaled = slice.map((w) => (w / sliceSum) * usableWidth);
      colBands.push({ startCol: bandStart, endCol: bandEnd, widths: scaled });
      bandStart = bandEnd;
    }

    const fontSize = totalCols > 10 ? 7.5 : 8.5;
    const lineHeight = fontSize * 1.35;
    const headerRow = data[0] || [];

    for (let bandIdx = 0; bandIdx < colBands.length; bandIdx++) {
      const band = colBands[bandIdx];
      let page = pdf.addPage([pageWidth, pageHeight]);
      let currentY = pageHeight - margin;

      const drawSheetHeader = () => {
        const bandNote = colBands.length > 1 ? ` (Columns ${band.startCol + 1}-${band.endCol})` : '';
        page.drawText(sanitizeForPdf(`Sheet: ${sheetName}${bandNote}`), {
          x: margin,
          y: currentY - 12,
          size: 13,
          font: boldFont,
          color: rgb(0.1, 0.18, 0.35),
        });
        currentY -= 24;
      };

      const drawTableRow = (row: (string | number | boolean | null | undefined)[], isHeader: boolean, rowIdx: number) => {
        const cellLines: { lines: string[]; isNum: boolean }[] = [];
        let maxLines = 1;

        for (let c = band.startCol; c < band.endCol; c++) {
          const colW = band.widths[c - band.startCol];
          const rawVal = row[c] !== undefined && row[c] !== null ? String(row[c]) : '';
          const isNum = !isHeader && typeof row[c] === 'number';
          const safeVal = sanitizeForPdf(rawVal);
          const usedFont = isHeader ? boldFont : font;
          const wrapped = wrapTextToWidth(safeVal, Math.max(12, colW - 8), (s) =>
            usedFont.widthOfTextAtSize(s, fontSize)
          ).slice(0, 5);
          if (wrapped.length > maxLines) maxLines = wrapped.length;
          cellLines.push({ lines: wrapped, isNum });
        }

        const rowH = maxLines * lineHeight + 8;

        if (currentY - rowH < margin) {
          page = pdf.addPage([pageWidth, pageHeight]);
          currentY = pageHeight - margin;
          if (!isHeader && headerRow.length > 0) {
            drawTableRow(headerRow, true, 0);
          }
        }

        const rowBottom = currentY - rowH;

        // Background shading
        if (isHeader) {
          page.drawRectangle({
            x: margin,
            y: rowBottom,
            width: usableWidth,
            height: rowH,
            color: rgb(0.12, 0.22, 0.42),
          });
        } else if (rowIdx % 2 === 1) {
          page.drawRectangle({
            x: margin,
            y: rowBottom,
            width: usableWidth,
            height: rowH,
            color: rgb(0.96, 0.97, 0.99),
          });
        }

        // Cell text & borders
        let cellX = margin;
        for (let i = 0; i < cellLines.length; i++) {
          const colW = band.widths[i];
          const { lines, isNum } = cellLines[i];
          const usedFont = isHeader ? boldFont : font;

          page.drawRectangle({
            x: cellX,
            y: rowBottom,
            width: colW,
            height: rowH,
            borderColor: rgb(0.84, 0.87, 0.92),
            borderWidth: 0.5,
          });

          for (let li = 0; li < lines.length; li++) {
            const text = lines[li];
            if (!text) continue;
            const tw = usedFont.widthOfTextAtSize(text, fontSize);
            const tx = isNum ? Math.max(cellX + 4, cellX + colW - tw - 4) : cellX + 4;
            const ty = currentY - 5 - fontSize - li * lineHeight;
            page.drawText(text, {
              x: tx,
              y: ty,
              size: fontSize,
              font: usedFont,
              color: isHeader ? rgb(1, 1, 1) : rgb(0.15, 0.18, 0.22),
            });
          }

          cellX += colW;
        }

        currentY = rowBottom;
      };

      drawSheetHeader();
      for (let r = 0; r < data.length; r++) {
        drawTableRow(data[r] || [], r === 0, r);
        if ((r + 1) % 150 === 0) await yieldToMain();
      }
    }
  }

  if (pdf.getPageCount() === 0) {
    const emptyPage = pdf.addPage([pageWidth, pageHeight]);
    emptyPage.drawText('No spreadsheet data found.', { x: 48, y: pageHeight - 60, size: 12, font });
  }

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([new Uint8Array(pdfBytes) as unknown as BlobPart], { type: 'application/pdf' });
}

// Helper to draw a table inside PPTX or DOCX PDFs
function drawPdfTable(
  ctx: {
    pdf: PDFDocument;
    page: ReturnType<PDFDocument['addPage']>;
    pageWidth: number;
    pageHeight: number;
    margin: number;
    currentY: number;
    font: PDFFont;
    boldFont: PDFFont;
    allowPageBreak: boolean;
  },
  rows: { cells: { text: string; isHeader?: boolean; bg?: { r: number; g: number; b: number } }[] }[],
  tableX: number,
  colWidths: number[],
  fontSize: number = 9
): { page: ReturnType<PDFDocument['addPage']>; currentY: number } {
  const lineH = fontSize * 1.35;
  const totalW = colWidths.reduce((a, b) => a + b, 0);

  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const row = rows[rIdx];
    const wrappedCells: string[][] = [];
    let maxLines = 1;

    for (let c = 0; c < colWidths.length; c++) {
      const cell = row.cells[c];
      const cellFont = cell?.isHeader ? ctx.boldFont : ctx.font;
      const safe = sanitizeForPdf(cell?.text || '');
      const rawLines = safe.split(/\r?\n/);
      const wrapped: string[] = [];
      for (const rl of rawLines) {
        wrapped.push(
          ...wrapTextToWidth(rl, Math.max(12, colWidths[c] - 8), (s) =>
            cellFont.widthOfTextAtSize(s, fontSize)
          )
        );
      }
      if (wrapped.length > maxLines) maxLines = wrapped.length;
      wrappedCells.push(wrapped);
    }

    const rowH = maxLines * lineH + 8;

    if (ctx.allowPageBreak && ctx.currentY - rowH < ctx.margin) {
      ctx.page = ctx.pdf.addPage([ctx.pageWidth, ctx.pageHeight]);
      ctx.currentY = ctx.pageHeight - ctx.margin;
    }

    const rowBottom = ctx.currentY - rowH;
    let cx = tableX;

    for (let c = 0; c < colWidths.length; c++) {
      const cw = colWidths[c];
      const cell = row.cells[c];
      const cellFont = cell?.isHeader ? ctx.boldFont : ctx.font;
      const bg = cell?.bg || (cell?.isHeader ? { r: 0.92, g: 0.94, b: 0.98 } : rIdx % 2 === 1 ? { r: 0.98, g: 0.98, b: 0.99 } : null);

      ctx.page.drawRectangle({
        x: cx,
        y: rowBottom,
        width: cw,
        height: rowH,
        color: bg ? rgb(bg.r, bg.g, bg.b) : undefined,
        borderColor: rgb(0.8, 0.84, 0.9),
        borderWidth: 0.6,
      });

      const lines = wrappedCells[c];
      for (let li = 0; li < lines.length; li++) {
        if (!lines[li]) continue;
        ctx.page.drawText(lines[li], {
          x: cx + 4,
          y: ctx.currentY - 5 - fontSize - li * lineH,
          size: fontSize,
          font: cellFont,
          color: rgb(0.12, 0.14, 0.18),
        });
      }

      cx += cw;
    }

    ctx.currentY = rowBottom;
  }

  void totalW;
  return { page: ctx.page, currentY: ctx.currentY };
}

// 6. POWERPOINT (PPTX) TO PDF (True slide order, EMU geometry, embedded images, tables, full wrapped runs)
export async function pptxToPdf(file: File): Promise<Blob> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    throw new Error('Legacy binary .ppt format detected. Please convert or save it as .pptx in PowerPoint/Google Slides first.');
  }

  const zip = await JSZip.loadAsync(buffer);
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italicFont = await pdf.embedFont(StandardFonts.HelveticaOblique);

  const EMU_PER_PT = 12700;
  let slideWidth = 960;
  let slideHeight = 540;
  let orderedSlidePaths: string[] = [];

  // Read presentation.xml for exact slide size & logical slide order
  const presXmlFile = zip.files['ppt/presentation.xml'];
  if (presXmlFile) {
    const presRoot = parseXml(await presXmlFile.async('string'));
    const sldSz = findFirstDescendant(presRoot, 'sldSz');
    if (sldSz) {
      const cx = parseInt(sldSz.attrs['cx'] || '0', 10);
      const cy = parseInt(sldSz.attrs['cy'] || '0', 10);
      if (cx > 0 && cy > 0) {
        slideWidth = cx / EMU_PER_PT;
        slideHeight = cy / EMU_PER_PT;
      }
    }

    const presRels = await parseZipRels(zip, 'ppt/_rels/presentation.xml.rels', 'ppt');
    const sldIds = findAllDescendants(presRoot, 'sldId');
    for (const sldId of sldIds) {
      const rId = sldId.attrs['r:id'] || sldId.attrs['id'];
      const target = rId ? presRels[rId] : undefined;
      if (target && zip.files[target]) {
        orderedSlidePaths.push(target);
      }
    }
  }

  if (orderedSlidePaths.length === 0) {
    orderedSlidePaths = Object.keys(zip.files)
      .filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p))
      .sort((a, b) => {
        const na = parseInt(a.match(/slide(\d+)\.xml/)?.[1] || '0', 10);
        const nb = parseInt(b.match(/slide(\d+)\.xml/)?.[1] || '0', 10);
        return na - nb;
      });
  }

  if (orderedSlidePaths.length === 0) {
    throw new Error('Invalid PowerPoint file: no slides found inside ppt/slides/.');
  }

  for (let i = 0; i < orderedSlidePaths.length; i++) {
    const slidePath = orderedSlidePaths[i];
    const slideFileName = slidePath.split('/').pop() || '';
    const relsPath = `ppt/slides/_rels/${slideFileName}.rels`;
    const slideRels = await parseZipRels(zip, relsPath, 'ppt/slides');

    const xmlContent = await zip.files[slidePath].async('string');
    const slideRoot = parseXml(xmlContent);

    const page = pdf.addPage([slideWidth, slideHeight]);
    // White slide canvas
    page.drawRectangle({
      x: 0,
      y: 0,
      width: slideWidth,
      height: slideHeight,
      color: rgb(1, 1, 1),
    });

    const spTree = findFirstDescendant(slideRoot, 'spTree');
    const treeChildren = spTree ? spTree.children : [];

    // Fallback vertical flow cursor for shapes lacking explicit xfrm
    let fallbackY = slideHeight - 60;

    const processShape = async (node: XmlNode) => {
      if (node.localName === 'grpSp') {
        for (const c of node.children) await processShape(c);
        return;
      }

      if (node.localName === 'pic') {
        const blip = findFirstDescendant(node, 'blip');
        const rId = blip?.attrs['r:embed'] || blip?.attrs['embed'];
        const target = rId ? slideRels[rId] : undefined;
        const xfrm = findFirstDescendant(node, 'xfrm');
        const off = findChild(xfrm, 'off');
        const ext = findChild(xfrm, 'ext');

        if (target && off && ext) {
          const embedded = await embedZipImage(pdf, zip, target);
          if (embedded) {
            const x = parseInt(off.attrs['x'] || '0', 10) / EMU_PER_PT;
            const yTop = parseInt(off.attrs['y'] || '0', 10) / EMU_PER_PT;
            const w = parseInt(ext.attrs['cx'] || '0', 10) / EMU_PER_PT;
            const h = parseInt(ext.attrs['cy'] || '0', 10) / EMU_PER_PT;
            if (w > 1 && h > 1) {
              page.drawImage(embedded, {
                x,
                y: slideHeight - yTop - h,
                width: w,
                height: h,
              });
            }
          }
        }
        return;
      }

      if (node.localName === 'graphicFrame') {
        const tbl = findFirstDescendant(node, 'tbl');
        if (!tbl) return;
        const xfrm = findFirstDescendant(node, 'xfrm');
        const off = findChild(xfrm, 'off');
        const ext = findChild(xfrm, 'ext');

        const tx = off ? parseInt(off.attrs['x'] || '0', 10) / EMU_PER_PT : 40;
        const tyTop = off ? parseInt(off.attrs['y'] || '0', 10) / EMU_PER_PT : 120;
        const tw = ext ? parseInt(ext.attrs['cx'] || '0', 10) / EMU_PER_PT : slideWidth - 80;

        const gridCols = findAllDescendants(findChild(tbl, 'tblGrid'), 'gridCol');
        let colWidths = gridCols.map((gc) => parseInt(gc.attrs['w'] || '0', 10) / EMU_PER_PT);
        const trs = findChildren(tbl, 'tr');
        const maxCols = trs.reduce((acc, tr) => Math.max(acc, findChildren(tr, 'tc').length), 0);
        if (colWidths.length === 0 && maxCols > 0) {
          colWidths = new Array(maxCols).fill(tw / maxCols);
        } else if (colWidths.length > 0) {
          const sum = colWidths.reduce((a, b) => a + b, 0) || 1;
          colWidths = colWidths.map((w) => (w / sum) * tw);
        }

        const tableRows = trs.map((tr, rIdx) => ({
          cells: findChildren(tr, 'tc').map((tc) => {
            const texts = findAllDescendants(tc, 't').map((t) => t.text).join(' ');
            return { text: texts, isHeader: rIdx === 0 };
          }),
        }));

        if (colWidths.length > 0 && tableRows.length > 0) {
          drawPdfTable(
            {
              pdf,
              page,
              pageWidth: slideWidth,
              pageHeight: slideHeight,
              margin: 24,
              currentY: slideHeight - tyTop,
              font,
              boldFont,
              allowPageBreak: false,
            },
            tableRows,
            tx,
            colWidths,
            10
          );
        }
        return;
      }

      if (node.localName === 'sp') {
        const spPr = findChild(node, 'spPr');
        const xfrm = findChild(spPr, 'xfrm');
        const off = findChild(xfrm, 'off');
        const ext = findChild(xfrm, 'ext');

        const hasBox = Boolean(off && ext);
        const bx = hasBox ? parseInt(off!.attrs['x'] || '0', 10) / EMU_PER_PT : 56;
        const byTop = hasBox ? parseInt(off!.attrs['y'] || '0', 10) / EMU_PER_PT : slideHeight - fallbackY;
        const bw = hasBox ? Math.max(40, parseInt(ext!.attrs['cx'] || '0', 10) / EMU_PER_PT) : slideWidth - 112;
        const bh = hasBox ? Math.max(20, parseInt(ext!.attrs['cy'] || '0', 10) / EMU_PER_PT) : 200;

        // Draw shape fill if explicit solidFill exists on spPr
        const spFill = findChild(spPr, 'solidFill');
        const fillHex = findChild(spFill, 'srgbClr')?.attrs['val'];
        const fillRgb = parseHexColorRgb(fillHex);
        if (hasBox && fillRgb) {
          page.drawRectangle({
            x: bx,
            y: slideHeight - byTop - bh,
            width: bw,
            height: bh,
            color: rgb(fillRgb.r, fillRgb.g, fillRgb.b),
          });
        }

        const txBody = findChild(node, 'txBody');
        if (!txBody) return;

        const nvPr = findFirstDescendant(node, 'nvPr');
        const phType = findChild(nvPr, 'ph')?.attrs['type'] || '';
        const isTitlePh = phType === 'title' || phType === 'ctrTitle';

        const paragraphs = findChildren(txBody, 'p');
        let cursorY = hasBox ? slideHeight - byTop - 8 : fallbackY;
        let autoNumCounter = 1;

        for (const pNode of paragraphs) {
          const pPr = findChild(pNode, 'pPr');
          const align = pPr?.attrs['algn'] || (phType === 'ctrTitle' ? 'ctr' : 'l');
          const hasBullet = Boolean(findChild(pPr, 'buChar'));
          const hasAutoNum = Boolean(findChild(pPr, 'buAutoNum'));
          const lvl = parseInt(pPr?.attrs['lvl'] || '0', 10) || 0;
          const indentX = lvl * 16;

          const runs = findChildren(pNode, 'r');
          let paraText = '';
          let maxSz = isTitlePh ? 28 : 15;
          let isBold = isTitlePh;
          let isItalic = false;
          let textColor = { r: 0.12, g: 0.15, b: 0.22 };

          for (const rNode of runs) {
            const rPr = findChild(rNode, 'rPr');
            if (rPr) {
              const szAttr = parseInt(rPr.attrs['sz'] || '0', 10);
              if (szAttr > 0) maxSz = Math.min(48, Math.max(8, szAttr / 100));
              if (rPr.attrs['b'] === '1' || rPr.attrs['b'] === 'true') isBold = true;
              if (rPr.attrs['i'] === '1' || rPr.attrs['i'] === 'true') isItalic = true;
              const runColor = findChild(findChild(rPr, 'solidFill'), 'srgbClr')?.attrs['val'];
              const parsedColor = parseHexColorRgb(runColor);
              if (parsedColor) textColor = parsedColor;
            }
            const tNode = findChild(rNode, 't');
            if (tNode) paraText += tNode.text;
          }

          // Also include field text (<a:fld><a:t>) such as slide numbers
          for (const fld of findChildren(pNode, 'fld')) {
            const tNode = findChild(fld, 't');
            if (tNode) paraText += tNode.text;
          }

          const clean = sanitizeForPdf(paraText.trim());
          if (!clean) {
            cursorY -= maxSz * 0.8;
            continue;
          }

          const prefix = hasAutoNum ? `${autoNumCounter++}. ` : hasBullet ? '* ' : '';
          const fullText = prefix + clean;
          const usedFont = isBold ? boldFont : isItalic ? italicFont : font;
          const availW = Math.max(40, bw - 12 - indentX);
          const wrappedLines = wrapTextToWidth(fullText, availW, (s) => usedFont.widthOfTextAtSize(s, maxSz));
          const lineSpacing = maxSz * 1.3;

          for (const line of wrappedLines) {
            if (cursorY - maxSz < 16) break;
            const lw = usedFont.widthOfTextAtSize(line, maxSz);
            let drawX = bx + 6 + indentX;
            if (align === 'ctr') {
              drawX = bx + Math.max(6, (bw - lw) / 2);
            } else if (align === 'r') {
              drawX = bx + Math.max(6, bw - lw - 6);
            }

            page.drawText(line, {
              x: drawX,
              y: cursorY - maxSz,
              size: maxSz,
              font: usedFont,
              color: rgb(textColor.r, textColor.g, textColor.b),
            });
            cursorY -= lineSpacing;
          }
          cursorY -= maxSz * 0.25;
        }

        if (!hasBox) {
          fallbackY = cursorY - 10;
        }
      }
    };

    for (const child of treeChildren) {
      await processShape(child);
    }

    // Subtle footer badge
    page.drawText(`Slide ${i + 1} / ${orderedSlidePaths.length}`, {
      x: slideWidth - 95,
      y: 16,
      size: 9.5,
      font,
      color: rgb(0.55, 0.58, 0.65),
    });
    if ((i + 1) % 3 === 0) await yieldToMain();
  }

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([new Uint8Array(pdfBytes) as unknown as BlobPart], { type: 'application/pdf' });
}

// 7. WORD (DOCX) TO PDF (DOMParser-based: headings, inline styles, bullets, numbering, alignment, tables, embedded images, page breaks)
export async function docxToPdf(file: File): Promise<Blob> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    throw new Error('Legacy binary .doc format detected. Please convert or save it as .docx in Word/Google Docs first.');
  }

  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.files['word/document.xml'];
  if (!docFile) {
    throw new Error('Invalid Word file: word/document.xml is missing.');
  }

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italicFont = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const boldItalicFont = await pdf.embedFont(StandardFonts.HelveticaBoldOblique);

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const margin = 48;
  const maxW = pageWidth - margin * 2;

  // Parse style definitions from word/styles.xml
  const styleNames: Record<string, string> = {};
  if (zip.files['word/styles.xml']) {
    const stylesRoot = parseXml(await zip.files['word/styles.xml'].async('string'));
    for (const st of findAllDescendants(stylesRoot, 'style')) {
      const id = st.attrs['styleId'];
      const nameNode = findChild(st, 'name');
      const nameVal = nameNode?.attrs['val'];
      if (id && nameVal) styleNames[id] = nameVal;
    }
  }

  const docRels = await parseZipRels(zip, 'word/_rels/document.xml.rels', 'word');
  const docRoot = parseXml(await docFile.async('string'));
  const body = findFirstDescendant(docRoot, 'body') || docRoot;

  let page = pdf.addPage([pageWidth, pageHeight]);
  let currentY = pageHeight - margin;
  const listCounters: Record<string, number> = {};

  const ensureSpace = (needed: number) => {
    if (currentY - needed < margin) {
      page = pdf.addPage([pageWidth, pageHeight]);
      currentY = pageHeight - margin;
    }
  };

  interface TextSegment {
    text: string;
    bold: boolean;
    italic: boolean;
    color: { r: number; g: number; b: number };
  }

  const extractSegmentsAndBreaks = (
    pNode: XmlNode,
    defaultBold: boolean
  ): { segments: TextSegment[]; hasPageBreak: boolean; imageEmbedIds: string[] } => {
    const segments: TextSegment[] = [];
    const imageEmbedIds: string[] = [];
    let hasPageBreak = false;

    const pPr = findChild(pNode, 'pPr');
    if (findChild(pPr, 'pageBreakBefore')) hasPageBreak = true;

    const visitInline = (node: XmlNode) => {
      if (node.localName === 'r') {
        const rPr = findChild(node, 'rPr');
        const isBold = defaultBold || Boolean(findChild(rPr, 'b') && findChild(rPr, 'b')?.attrs['val'] !== '0');
        const isItalic = Boolean(findChild(rPr, 'i') && findChild(rPr, 'i')?.attrs['val'] !== '0');
        const colorHex = findChild(rPr, 'color')?.attrs['val'];
        const color = parseHexColorRgb(colorHex) || { r: 0.14, g: 0.16, b: 0.2 };

        for (const child of node.children) {
          if (child.localName === 't' || child.localName === 'delText') {
            if (child.text) {
              segments.push({ text: child.text, bold: isBold, italic: isItalic, color });
            }
          } else if (child.localName === 'tab') {
            segments.push({ text: '    ', bold: isBold, italic: isItalic, color });
          } else if (child.localName === 'br') {
            if (child.attrs['type'] === 'page') hasPageBreak = true;
            else segments.push({ text: '\n', bold: isBold, italic: isItalic, color });
          } else if (child.localName === 'drawing' || child.localName === 'pict') {
            const blips = findAllDescendants(child, 'blip');
            for (const b of blips) {
              const rId = b.attrs['r:embed'] || b.attrs['embed'];
              if (rId) imageEmbedIds.push(rId);
            }
          }
        }
        return;
      }
      if (node.localName === 'hyperlink' || node.localName === 'smartTag' || node.localName === 'sdtContent') {
        for (const c of node.children) visitInline(c);
      }
    };

    for (const c of pNode.children) {
      if (c.localName !== 'pPr') visitInline(c);
    }

    return { segments, hasPageBreak, imageEmbedIds };
  };

  const renderParagraph = async (pNode: XmlNode) => {
    const pPr = findChild(pNode, 'pPr');
    const styleId = findChild(pPr, 'pStyle')?.attrs['val'] || '';
    const resolvedStyle = `${styleId} ${styleNames[styleId] || ''}`.toLowerCase();
    const align = findChild(pPr, 'jc')?.attrs['val'] || 'left';
    const numPr = findChild(pPr, 'numPr');

    let fontSize = 10.5;
    let isHeading = false;
    let headingColor = { r: 0.08, g: 0.12, b: 0.24 };

    if (/title/.test(resolvedStyle) && !/sub/.test(resolvedStyle)) {
      fontSize = 19;
      isHeading = true;
    } else if (/subtitle/.test(resolvedStyle)) {
      fontSize = 13.5;
      isHeading = true;
      headingColor = { r: 0.25, g: 0.32, b: 0.44 };
    } else if (/heading\s*1|h1/.test(resolvedStyle)) {
      fontSize = 15.5;
      isHeading = true;
    } else if (/heading\s*2|h2/.test(resolvedStyle)) {
      fontSize = 13;
      isHeading = true;
    } else if (/heading\s*[3-6]|h[3-6]/.test(resolvedStyle)) {
      fontSize = 11.5;
      isHeading = true;
    }

    const { segments, hasPageBreak, imageEmbedIds } = extractSegmentsAndBreaks(pNode, isHeading);

    if (hasPageBreak && currentY < pageHeight - margin - 10) {
      page = pdf.addPage([pageWidth, pageHeight]);
      currentY = pageHeight - margin;
    }

    // Embed any inline images in the paragraph
    for (const rId of imageEmbedIds) {
      const target = docRels[rId];
      if (!target) continue;
      const embedded = await embedZipImage(pdf, zip, target);
      if (embedded) {
        const scale = Math.min(1, maxW / embedded.width, (pageHeight - margin * 2) / embedded.height);
        const drawW = embedded.width * scale;
        const drawH = embedded.height * scale;
        ensureSpace(drawH + 10);
        const drawX = align === 'center' ? margin + (maxW - drawW) / 2 : margin;
        page.drawImage(embedded, {
          x: drawX,
          y: currentY - drawH,
          width: drawW,
          height: drawH,
        });
        currentY -= drawH + 10;
      }
    }

    const combinedRaw = segments.map((s) => s.text).join('');
    if (!combinedRaw.trim()) {
      currentY -= 6;
      return;
    }

    let prefix = '';
    let indent = 0;
    if (numPr) {
      const numId = findChild(numPr, 'numId')?.attrs['val'] || '0';
      const ilvl = parseInt(findChild(numPr, 'ilvl')?.attrs['val'] || '0', 10) || 0;
      indent = (ilvl + 1) * 16;
      if (numId !== '0') {
        const key = `${numId}:${ilvl}`;
        const prev = listCounters[key] || 0;
        listCounters[key] = prev + 1;
        prefix = '* ';
      }
    }

    // Build styled word tokens preserving run bold/italic
    interface WordToken {
      text: string;
      font: PDFFont;
      color: { r: number; g: number; b: number };
      isNewline?: boolean;
    }
    const tokens: WordToken[] = [];
    if (prefix) {
      tokens.push({ text: prefix, font: boldFont, color: { r: 0.2, g: 0.25, b: 0.35 } });
    }

    for (const seg of segments) {
      const segFont =
        seg.bold && seg.italic
          ? boldItalicFont
          : seg.bold
          ? boldFont
          : seg.italic
          ? italicFont
          : font;
      const segColor = isHeading ? headingColor : seg.color;
      const cleanSeg = sanitizeForPdf(seg.text);
      const parts = cleanSeg.split('\n');
      for (let pi = 0; pi < parts.length; pi++) {
        if (pi > 0) {
          tokens.push({ text: '', font: segFont, color: segColor, isNewline: true });
        }
        const words = parts[pi].split(/(\s+)/);
        for (const w of words) {
          if (w.length > 0) {
            tokens.push({ text: w, font: segFont, color: segColor });
          }
        }
      }
    }

    // Lay out tokens into wrapped lines
    const availW = Math.max(60, maxW - indent);
    const lines: WordToken[][] = [[]];

    for (const tok of tokens) {
      if (tok.isNewline) {
        lines.push([]);
        continue;
      }
      const curLine = lines[lines.length - 1];
      if (curLine.length === 0 && /^\s+$/.test(tok.text)) continue;

      const curW = curLine.reduce((sum, t) => sum + t.font.widthOfTextAtSize(t.text, fontSize), 0);
      const tokW = tok.font.widthOfTextAtSize(tok.text, fontSize);

      if (curW + tokW <= availW || curLine.length === 0) {
        if (tokW > availW && curLine.length === 0) {
          // Break oversized word
          let chunk = '';
          for (const ch of tok.text) {
            if (tok.font.widthOfTextAtSize(chunk + ch, fontSize) > availW && chunk) {
              lines[lines.length - 1].push({ ...tok, text: chunk });
              lines.push([]);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          if (chunk) lines[lines.length - 1].push({ ...tok, text: chunk });
        } else {
          curLine.push(tok);
        }
      } else {
        lines.push(/^\s+$/.test(tok.text) ? [] : [tok]);
      }
    }

    const lineSpacing = fontSize * 1.42;
    for (const lineTokens of lines) {
      if (lineTokens.length === 0) {
        currentY -= lineSpacing * 0.5;
        continue;
      }
      ensureSpace(lineSpacing);

      const lineW = lineTokens.reduce((sum, t) => sum + t.font.widthOfTextAtSize(t.text, fontSize), 0);
      let cursorX = margin + indent;
      if (align === 'center') cursorX = margin + Math.max(0, (maxW - lineW) / 2);
      else if (align === 'right') cursorX = margin + Math.max(0, maxW - lineW);

      for (const t of lineTokens) {
        page.drawText(t.text, {
          x: cursorX,
          y: currentY - fontSize,
          size: fontSize,
          font: t.font,
          color: rgb(t.color.r, t.color.g, t.color.b),
        });
        cursorX += t.font.widthOfTextAtSize(t.text, fontSize);
      }
      currentY -= lineSpacing;
    }

    currentY -= isHeading ? 6 : 4;
  };

  for (let idx = 0; idx < body.children.length; idx++) {
    const child = body.children[idx];
    if (child.localName === 'p') {
      await renderParagraph(child);
    } else if (child.localName === 'tbl') {
      const trs = findChildren(child, 'tr');
      if (trs.length === 0) continue;

      const gridCols = findAllDescendants(findChild(child, 'tblGrid'), 'gridCol');
      let colWidths = gridCols.map((gc) => parseInt(gc.attrs['w'] || '0', 10) / 20);
      const maxCells = trs.reduce((acc, tr) => Math.max(acc, findChildren(tr, 'tc').length), 0);
      if (colWidths.length === 0 && maxCells > 0) {
        colWidths = new Array(maxCells).fill(maxW / maxCells);
      } else if (colWidths.length > 0) {
        const total = colWidths.reduce((a, b) => a + b, 0) || 1;
        colWidths = colWidths.map((w) => (w / total) * maxW);
      }

      const tableRows = trs.map((tr, rIdx) => {
        const trPr = findChild(tr, 'trPr');
        const isTblHeader = Boolean(findChild(trPr, 'tblHeader')) || rIdx === 0;
        const tcs = findChildren(tr, 'tc');
        return {
          cells: tcs.map((tc) => {
            const ps = findChildren(tc, 'p');
            const text = ps
              .map((p) => findAllDescendants(p, 't').map((t) => t.text).join(''))
              .join('\n')
              .trim();
            return { text, isHeader: isTblHeader };
          }),
        };
      });

      if (colWidths.length > 0 && tableRows.length > 0) {
        const res = drawPdfTable(
          { pdf, page, pageWidth, pageHeight, margin, currentY, font, boldFont, allowPageBreak: true },
          tableRows,
          margin,
          colWidths,
          9.5
        );
        page = res.page;
        currentY = res.currentY - 10;
      }
    }
    if ((idx + 1) % 25 === 0) await yieldToMain();
  }

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([new Uint8Array(pdfBytes) as unknown as BlobPart], { type: 'application/pdf' });
}

// 8. MARKDOWN TO PDF (True parser: headings, bold/italic/code, fenced code blocks, blockquotes, lists, tables, rules)
export async function markdownToPdf(
  markdown: string,
  options: { title?: string } = {}
): Promise<Blob> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italicFont = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const monoFont = await pdf.embedFont(StandardFonts.Courier);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 48;
  const maxW = pageWidth - margin * 2;

  let page = pdf.addPage([pageWidth, pageHeight]);
  let currentY = pageHeight - margin;

  const ensureSpace = (needed: number) => {
    if (currentY - needed < margin) {
      page = pdf.addPage([pageWidth, pageHeight]);
      currentY = pageHeight - margin;
    }
  };

  if (options.title) {
    page.drawText(sanitizeForPdf(options.title), {
      x: margin,
      y: currentY - 14,
      size: 16,
      font: boldFont,
      color: rgb(0.08, 0.14, 0.28),
    });
    currentY -= 30;
  }

  interface MdSpan {
    text: string;
    font: PDFFont;
    color: { r: number; g: number; b: number };
    isCode?: boolean;
  }

  const parseInlineMarkdown = (raw: string, baseBold: boolean = false): MdSpan[] => {
    // Convert markdown links [label](url) -> label (url)
    const normalized = raw.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)');
    const spans: MdSpan[] = [];
    const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_)/g;
    let lastIdx = 0;
    let m: RegExpExecArray | null;

    while ((m = tokenRe.exec(normalized)) !== null) {
      if (m.index > lastIdx) {
        spans.push({
          text: sanitizeForPdf(normalized.slice(lastIdx, m.index)),
          font: baseBold ? boldFont : font,
          color: { r: 0.16, g: 0.18, b: 0.22 },
        });
      }
      const token = m[0];
      if (token.startsWith('`')) {
        spans.push({
          text: sanitizeForPdf(token.slice(1, -1)),
          font: monoFont,
          color: { r: 0.12, g: 0.3, b: 0.55 },
          isCode: true,
        });
      } else if (token.startsWith('**') || token.startsWith('__')) {
        spans.push({
          text: sanitizeForPdf(token.slice(2, -2)),
          font: boldFont,
          color: { r: 0.1, g: 0.12, b: 0.16 },
        });
      } else {
        spans.push({
          text: sanitizeForPdf(token.slice(1, -1)),
          font: italicFont,
          color: { r: 0.22, g: 0.24, b: 0.28 },
        });
      }
      lastIdx = m.index + token.length;
    }

    if (lastIdx < normalized.length) {
      spans.push({
        text: sanitizeForPdf(normalized.slice(lastIdx)),
        font: baseBold ? boldFont : font,
        color: { r: 0.16, g: 0.18, b: 0.22 },
      });
    }
    return spans;
  };

  const drawStyledSpans = (spans: MdSpan[], fontSize: number, indentX: number = 0) => {
    const words: MdSpan[] = [];
    for (const sp of spans) {
      const parts = sp.text.split(/(\s+)/);
      for (const p of parts) {
        if (p) words.push({ ...sp, text: p });
      }
    }

    const availW = Math.max(60, maxW - indentX);
    const lines: MdSpan[][] = [[]];
    for (const w of words) {
      const curLine = lines[lines.length - 1];
      if (curLine.length === 0 && /^\s+$/.test(w.text)) continue;
      const curW = curLine.reduce((sum, item) => sum + item.font.widthOfTextAtSize(item.text, fontSize), 0);
      const wW = w.font.widthOfTextAtSize(w.text, fontSize);
      if (curW + wW <= availW || curLine.length === 0) {
        curLine.push(w);
      } else {
        lines.push(/^\s+$/.test(w.text) ? [] : [w]);
      }
    }

    const lineH = fontSize * 1.45;
    for (const line of lines) {
      if (line.length === 0) continue;
      ensureSpace(lineH);
      let x = margin + indentX;
      for (const seg of line) {
        const w = seg.font.widthOfTextAtSize(seg.text, fontSize);
        if (seg.isCode) {
          page.drawRectangle({
            x: x - 1.5,
            y: currentY - fontSize - 2,
            width: w + 3,
            height: fontSize + 4,
            color: rgb(0.93, 0.95, 0.98),
          });
        }
        page.drawText(seg.text, {
          x,
          y: currentY - fontSize,
          size: fontSize,
          font: seg.font,
          color: rgb(seg.color.r, seg.color.g, seg.color.b),
        });
        x += w;
      }
      currentY -= lineH;
    }
  };

  const rawLines = markdown.split(/\r?\n/);
  let i = 0;
  while (i < rawLines.length) {
    const line = rawLines[i];
    const trimmed = line.trim();

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < rawLines.length && !rawLines[i].trim().startsWith('```')) {
        codeLines.push(rawLines[i]);
        i++;
      }
      i++; // skip closing ```
      const codeFontSize = 9;
      const codeLineH = codeFontSize * 1.4;
      const wrappedCode: string[] = [];
      for (const cl of codeLines) {
        wrappedCode.push(
          ...wrapTextToWidth(sanitizeForPdf(cl), maxW - 20, (s) => monoFont.widthOfTextAtSize(s, codeFontSize))
        );
      }
      const blockH = Math.max(20, wrappedCode.length * codeLineH + 14);
      ensureSpace(blockH);
      page.drawRectangle({
        x: margin,
        y: currentY - blockH,
        width: maxW,
        height: blockH,
        color: rgb(0.95, 0.96, 0.98),
        borderColor: rgb(0.84, 0.87, 0.92),
        borderWidth: 0.75,
      });
      let cy = currentY - 8;
      for (const wl of wrappedCode) {
        page.drawText(wl, {
          x: margin + 10,
          y: cy - codeFontSize,
          size: codeFontSize,
          font: monoFont,
          color: rgb(0.15, 0.18, 0.25),
        });
        cy -= codeLineH;
      }
      currentY -= blockH + 10;
      continue;
    }

    // Markdown table
    if (trimmed.startsWith('|') && i + 1 < rawLines.length && /^\|\s*[-:]+/.test(rawLines[i + 1].trim())) {
      const tableRawRows: string[] = [];
      while (i < rawLines.length && rawLines[i].trim().startsWith('|')) {
        tableRawRows.push(rawLines[i].trim());
        i++;
      }
      const parseCells = (rowStr: string) =>
        rowStr.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const headerCells = parseCells(tableRawRows[0]);
      const dataRows = tableRawRows.slice(2).map(parseCells);
      const colCount = headerCells.length || 1;
      const colWidths = new Array(colCount).fill(maxW / colCount);

      const rows = [
        { cells: headerCells.map((t) => ({ text: t, isHeader: true })) },
        ...dataRows.map((dr) => ({ cells: dr.map((t) => ({ text: t, isHeader: false })) })),
      ];
      const res = drawPdfTable(
        { pdf, page, pageWidth, pageHeight, margin, currentY, font, boldFont, allowPageBreak: true },
        rows,
        margin,
        colWidths,
        9.5
      );
      page = res.page;
      currentY = res.currentY - 10;
      continue;
    }

    // Blank line
    if (!trimmed) {
      currentY -= 8;
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      ensureSpace(14);
      page.drawLine({
        start: { x: margin, y: currentY - 6 },
        end: { x: pageWidth - margin, y: currentY - 6 },
        thickness: 0.75,
        color: rgb(0.8, 0.84, 0.9),
      });
      currentY -= 14;
      i++;
      continue;
    }

    // Headings (# .. ####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const hSize = level === 1 ? 18 : level === 2 ? 15 : level === 3 ? 12.5 : 11;
      ensureSpace(hSize * 1.8);
      drawStyledSpans(parseInlineMarkdown(headingMatch[2], true), hSize, 0);
      if (level === 1) {
        page.drawLine({
          start: { x: margin, y: currentY + 2 },
          end: { x: pageWidth - margin, y: currentY + 2 },
          thickness: 0.75,
          color: rgb(0.85, 0.88, 0.92),
        });
        currentY -= 6;
      } else {
        currentY -= 3;
      }
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteText = trimmed.replace(/^>\s*/, '');
      const startY = currentY;
      drawStyledSpans(parseInlineMarkdown(quoteText), 10.5, 16);
      page.drawLine({
        start: { x: margin + 4, y: startY },
        end: { x: margin + 4, y: currentY + 4 },
        thickness: 2.5,
        color: rgb(0.35, 0.55, 0.85),
      });
      currentY -= 4;
      i++;
      continue;
    }

    // Bullet or Numbered list
    const bulletMatch = trimmed.match(/^[-*+]\s+(.+)$/);
    const numMatch = trimmed.match(/^(\d+\.)\s+(.+)$/);
    if (bulletMatch) {
      drawStyledSpans([{ text: '* ', font: boldFont, color: { r: 0.2, g: 0.3, b: 0.5 } }, ...parseInlineMarkdown(bulletMatch[1])], 10.5, 14);
      currentY -= 2;
      i++;
      continue;
    }
    if (numMatch) {
      drawStyledSpans([{ text: `${numMatch[1]} `, font: boldFont, color: { r: 0.2, g: 0.3, b: 0.5 } }, ...parseInlineMarkdown(numMatch[2])], 10.5, 14);
      currentY -= 2;
      i++;
      continue;
    }

    // Standard paragraph
    drawStyledSpans(parseInlineMarkdown(trimmed), 10.5, 0);
    currentY -= 4;
    i++;
  }

  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([new Uint8Array(pdfBytes) as unknown as BlobPart], { type: 'application/pdf' });
}
