/**
 * Proposal File & PDF Extraction Utility
 * Supports PDFs (legacy polyfilled pdfjs-dist with Vite .js worker + CDN fallback + table-column preservation + selective Vision OCR),
 * WhatsApp/quote screenshots (PNG/JPG/WebP), Word documents (.docx), and Excel/CSV rate sheets (.xlsx/.xls/.csv).
 */

declare global {
  interface Window {
    pdfjsLib?: any;
  }
}

const PDFJS_CDN_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_CDN_WORKER_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
const PDFJS_CDN_CMAP_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/';

type PdfEngineSource = 'local' | 'cdn';

let pdfjsLoadingPromise: Promise<any> | null = null;
let pdfjsEngineSource: PdfEngineSource = 'local';

function configureLocalPdfWorker(pdfjs: any, workerUrl: string): void {
  if (pdfjs?.GlobalWorkerOptions && workerUrl) {
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  }
}

/**
 * Loads PDF.js locally via legacy polyfilled pdfjs-dist + Vite .js worker first,
 * falling back to CDN UMD build if local import fails.
 * Why .js worker (?worker&url) instead of new URL('...mjs'): some hosts/CDNs (including Hostinger)
 * serve `.mjs` with Content-Type: text/plain, causing browsers to block module workers & fake-worker imports.
 */
export async function loadPdfJs(forceCdn = false): Promise<any> {
  if (typeof window === 'undefined') {
    throw new Error('PDF extraction is only supported in browser environments.');
  }

  if (!forceCdn && window.pdfjsLib) {
    return window.pdfjsLib;
  }

  if (forceCdn) {
    pdfjsLoadingPromise = loadPdfJsFromCdn().then((cdnLib) => {
      pdfjsEngineSource = 'cdn';
      window.pdfjsLib = cdnLib;
      return cdnLib;
    });
    return pdfjsLoadingPromise;
  }

  if (pdfjsLoadingPromise) {
    return pdfjsLoadingPromise;
  }

  pdfjsLoadingPromise = (async () => {
    try {
      const [{ default: workerUrl }, pdfjs] = await Promise.all([
        import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&url'),
        import('pdfjs-dist/legacy/build/pdf.mjs'),
      ]);
      configureLocalPdfWorker(pdfjs, workerUrl);
      pdfjsEngineSource = 'local';
      window.pdfjsLib = pdfjs;
      return pdfjs;
    } catch (localErr) {
      console.warn('[PDF Extractor] Local pdfjs-dist load failed, trying CDN fallback:', localErr);
      const cdnLib = await loadPdfJsFromCdn();
      pdfjsEngineSource = 'cdn';
      window.pdfjsLib = cdnLib;
      return cdnLib;
    }
  })().catch((err) => {
    pdfjsLoadingPromise = null;
    throw err;
  });

  return pdfjsLoadingPromise;
}

function loadPdfJsFromCdn(): Promise<any> {
  return new Promise((resolve, reject) => {
    const existingScript = document.querySelector(`script[src="${PDFJS_CDN_URL}"]`) as HTMLScriptElement | null;
    if (existingScript) {
      if (window.pdfjsLib && pdfjsEngineSource === 'cdn') {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_CDN_WORKER_URL;
        resolve(window.pdfjsLib);
        return;
      }
      const onLoad = () => {
        if (window.pdfjsLib) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_CDN_WORKER_URL;
          resolve(window.pdfjsLib);
        } else {
          reject(new Error('PDF.js script loaded but window.pdfjsLib is undefined.'));
        }
      };
      if (existingScript.dataset.loaded === 'true') {
        onLoad();
        return;
      }
      existingScript.addEventListener('load', onLoad, { once: true });
      existingScript.addEventListener('error', () => reject(new Error('Failed to load PDF.js from CDN.')), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = PDFJS_CDN_URL;
    script.async = true;
    script.onload = () => {
      script.dataset.loaded = 'true';
      if (window.pdfjsLib) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_CDN_WORKER_URL;
        resolve(window.pdfjsLib);
      } else {
        reject(new Error('PDF.js script loaded but window.pdfjsLib is not available.'));
      }
    };
    script.onerror = () => reject(new Error('Failed to load PDF.js. Please check your internet connection.'));
    document.head.appendChild(script);
  });
}

function isPasswordProtectedPdfError(err: any): boolean {
  const name = String(err?.name || '');
  const msg = String(err?.message || '');
  return name === 'PasswordException' || /password/i.test(msg);
}

function buildPdfDocumentOptions(pdfjs: any, rawBytes: Uint8Array, source: PdfEngineSource): Record<string, any> {
  // Always clone bytes (.slice()) because PDF.js transfers the ArrayBuffer to its worker, detaching the original
  const data = rawBytes.slice();
  if (source === 'cdn') {
    return {
      data,
      cMapUrl: PDFJS_CDN_CMAP_URL,
      cMapPacked: true,
    };
  }
  const ver = String(pdfjs?.version || '6.5.438').replace(/[^0-9a-zA-Z._-]/g, '') || '6.5.438';
  const cdnBase = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${ver}`;
  return {
    data,
    cMapUrl: `${cdnBase}/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${cdnBase}/standard_fonts/`,
    wasmUrl: `${cdnBase}/wasm/`,
  };
}

async function runWithPdfDocument<T>(
  rawBytes: Uint8Array,
  signal: AbortSignal | undefined,
  task: (pdfDoc: any, pdfjs: any) => Promise<T>
): Promise<T> {
  throwIfAborted(signal);
  let pdfjs = await loadPdfJs(false);
  let source: PdfEngineSource = pdfjsEngineSource;

  const executeAttempt = async (engine: any, engineSource: PdfEngineSource): Promise<T> => {
    throwIfAborted(signal);
    const loadingTask = engine.getDocument(buildPdfDocumentOptions(engine, rawBytes, engineSource));
    let pdfDoc: any = null;
    try {
      pdfDoc = await loadingTask.promise;
      throwIfAborted(signal);
      return await task(pdfDoc, engine);
    } finally {
      try {
        await loadingTask?.destroy?.();
      } catch {
        // Ignore cleanup errors
      }
    }
  };

  try {
    return await executeAttempt(pdfjs, source);
  } catch (firstErr: any) {
    if (firstErr?.name === 'AbortError' || signal?.aborted) {
      throw firstErr;
    }
    if (isPasswordProtectedPdfError(firstErr)) {
      throw new Error('This PDF is password-protected. Please remove the password or paste the quote text.');
    }

    if (source === 'local') {
      console.warn('[PDF Extractor] Local PDF.js attempt failed, retrying with CDN PDF.js:', firstErr);
      try {
        pdfjs = await loadPdfJs(true);
        source = 'cdn';
        return await executeAttempt(pdfjs, source);
      } catch (cdnErr: any) {
        if (cdnErr?.name === 'AbortError' || signal?.aborted) {
          throw cdnErr;
        }
        if (isPasswordProtectedPdfError(cdnErr)) {
          throw new Error('This PDF is password-protected. Please remove the password or paste the quote text.');
        }
        const detail = cdnErr?.message || firstErr?.message || 'PDF could not be decoded';
        throw new Error(`Could not read this PDF (${detail}). Try re-saving it or uploading page screenshots.`);
      }
    }

    const detail = firstErr?.message || 'PDF could not be decoded';
    throw new Error(`Could not read this PDF (${detail}). Try re-saving it or uploading page screenshots.`);
  }
}

export interface ExtractedPdfPage {
  pageNumber: number;
  text: string;
  charCount: number;
  imageCount: number;
  needsVisionOcr: boolean;
  hasDenseColumns?: boolean;
}

export interface ExtractedPdfData {
  text: string;
  realCharCount: number;
  pageCount: number;
  pages: ExtractedPdfPage[];
  fileName: string;
}

export interface ExtractedProposalInput {
  fileKind: 'pdf' | 'image' | 'docx' | 'spreadsheet' | 'text' | 'multi';
  fileName: string;
  rawText: string;
  pageCount: number;
  pages: ExtractedPdfPage[];
  images: Array<{ pageNumber: number; label?: string; dataUrl: string }>;
  ocrPagesRendered: number[];
  skippedOcrPages?: number[];
  sourceLabels?: string[];
}

export function createAbortError(message = 'Extraction cancelled.'): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

/**
 * Reconstructs readable lines from PDF.js text items, inserting ' | ' separators
 * between widely spaced columns so hotel & pricing tables stay aligned.
 */
function reconstructPageLines(items: any[]): string {
  if (!items || items.length === 0) return '';

  const sortedItems = [...items].sort((a: any, b: any) => {
    const yA = a.transform ? a.transform[5] : 0;
    const yB = b.transform ? b.transform[5] : 0;
    if (Math.abs(yA - yB) > 4) {
      return yB - yA;
    }
    const xA = a.transform ? a.transform[4] : 0;
    const xB = b.transform ? b.transform[4] : 0;
    return xA - xB;
  });

  const lines: string[] = [];
  let currentLineY: number | null = null;
  let currentLineText = '';
  let lastEndX: number | null = null;

  for (const item of sortedItems) {
    const str = (item.str || '').trim();
    if (!str) continue;

    const x = item.transform ? Number(item.transform[4]) || 0 : 0;
    const y = item.transform ? Number(item.transform[5]) || 0 : 0;
    const fontHeight = item.transform ? Math.abs(Number(item.transform[0]) || 10) : 10;
    const approxWidth = typeof item.width === 'number' && item.width > 0 ? item.width : str.length * fontHeight * 0.5;

    if (currentLineY === null || Math.abs(currentLineY - y) <= 4) {
      if (currentLineY === null) {
        currentLineY = y;
        currentLineText = str;
      } else {
        const gap = lastEndX !== null ? x - lastEndX : 0;
        const colThreshold = Math.max(18, fontHeight * 1.6);
        currentLineText += (gap > colThreshold ? ' | ' : ' ') + str;
      }
      lastEndX = x + approxWidth;
    } else {
      if (currentLineText.trim()) lines.push(currentLineText.trim());
      currentLineText = str;
      currentLineY = y;
      lastEndX = x + approxWidth;
    }
  }

  if (currentLineText.trim()) {
    lines.push(currentLineText.trim());
  }

  // Merge soft-wrapped narrative fragments while keeping table rows (' | '), headers, and bullets distinct
  const mergedLines: string[] = [];
  for (const rawLine of lines) {
    const prev = mergedLines.length > 0 ? mergedLines[mergedLines.length - 1] : '';
    const isSoftContinuation =
      prev &&
      !prev.includes(' | ') &&
      !rawLine.includes(' | ') &&
      !/[.:;!?)]$/.test(prev) &&
      !/^(?:Day\s*\d+|[-•*▪➢➤]|INCLUSION|EXCLUSION|HOTEL|STAY|PRICE|COST|NOTE|TERM)/i.test(rawLine) &&
      /^(?:[a-z(&]|and\b|or\b|to\b|with\b|at\b|from\b|per\b)/i.test(rawLine);
    if (isSoftContinuation) {
      mergedLines[mergedLines.length - 1] = `${prev} ${rawLine}`.replace(/\s{2,}/g, ' ').trim();
    } else {
      mergedLines.push(rawLine);
    }
  }

  return mergedLines.join('\n').trim();
}

async function countEmbeddedImagesOnPage(page: any, pdfjs: any): Promise<number> {
  try {
    const opList = await page.getOperatorList();
    const ops = pdfjs?.OPS || {};
    const imageOps = new Set([
      ops.paintImageXObject,
      ops.paintInlineImageXObject,
      ops.paintImageMaskXObject,
      ops.paintJpegXObject,
    ].filter(v => typeof v === 'number'));
    if (imageOps.size === 0 || !Array.isArray(opList?.fnArray)) return 0;
    let count = 0;
    for (const fn of opList.fnArray) {
      if (imageOps.has(fn)) count++;
    }
    return count;
  } catch {
    return 0;
  }
}

/**
 * Extracts plain text & per-page image/OCR metadata from an uploaded PDF file.
 */
export async function extractTextFromPdf(file: File, signal?: AbortSignal): Promise<ExtractedPdfData> {
  throwIfAborted(signal);
  const rawBytes = new Uint8Array(await file.arrayBuffer());
  throwIfAborted(signal);
  if (rawBytes.byteLength === 0) {
    throw new Error(`The file "${file.name}" is empty (0 bytes).`);
  }

  return runWithPdfDocument(rawBytes, signal, async (pdfDoc, pdfjs) => {
    const pageCount = pdfDoc.numPages;
    const pages: ExtractedPdfPage[] = [];

    for (let i = 1; i <= pageCount; i++) {
      throwIfAborted(signal);
      const page = await pdfDoc.getPage(i);
      const textContent = await page.getTextContent();
      const pageText = reconstructPageLines(textContent.items || []);
      const charCount = pageText.replace(/\s+/g, '').length;
      const imageCount = await countEmbeddedImagesOnPage(page, pdfjs);
      const reconstructedLines = pageText ? pageText.split('\n').filter(Boolean) : [];
      const pipeLineCount = reconstructedLines.filter(line => line.includes(' | ')).length;
      // Trigger visual Vision OCR on multi-column/table PDFs (>20% pipe-delimited rows) even when text charCount >= 600
      const hasDenseColumns =
        reconstructedLines.length >= 5 &&
        pipeLineCount >= 3 &&
        (pipeLineCount / reconstructedLines.length) > 0.2;
      const needsVisionOcr =
        charCount < 100 ||
        hasDenseColumns ||
        (imageCount >= 1 && charCount < 600);

      pages.push({
        pageNumber: i,
        text: pageText,
        charCount,
        imageCount,
        needsVisionOcr,
        hasDenseColumns,
      });
    }

    const nonEmptyPages = pages.filter(p => p.charCount > 0);
    const fullText = nonEmptyPages
      .map(p => `--- PAGE ${p.pageNumber} ---\n${p.text}`)
      .join('\n\n');
    const realCharCount = pages.reduce((sum, p) => sum + p.charCount, 0);

    return {
      text: fullText,
      realCharCount,
      pageCount,
      pages,
      fileName: file.name,
    };
  });
}

/**
 * Converts a File to Base64 data URL string.
 */
export async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = error => reject(error);
    reader.readAsDataURL(file);
  });
}

/**
 * Renders selected PDF pages (or first N pages) to compressed JPEG data URLs for Vision OCR.
 */
export async function renderPdfPagesToImages(
  file: File,
  maxPages = 12,
  pageNumbers?: number[],
  signal?: AbortSignal
): Promise<Array<{ pageNumber: number; label?: string; dataUrl: string }>> {
  try {
    throwIfAborted(signal);
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    throwIfAborted(signal);
    if (rawBytes.byteLength === 0) return [];

    return await runWithPdfDocument(rawBytes, signal, async (pdfDoc) => {
      const targetPages = (pageNumbers && pageNumbers.length > 0
        ? pageNumbers.filter(n => n >= 1 && n <= pdfDoc.numPages)
        : Array.from({ length: pdfDoc.numPages }, (_, idx) => idx + 1)
      ).slice(0, maxPages);

      const rendered: Array<{ pageNumber: number; label?: string; dataUrl: string }> = [];

      for (const pageNum of targetPages) {
        throwIfAborted(signal);
        const page = await pdfDoc.getPage(pageNum);
        const baseViewport = page.getViewport({ scale: 1 });
        // Cap both width and height so ultra-tall scroll PDFs never exceed browser canvas limits
        const widthScale = 1400 / Math.max(baseViewport.width, 1);
        const heightScale = 2400 / Math.max(baseViewport.height, 1);
        const targetScale = Math.min(1.6, Math.max(0.4, Math.min(widthScale, heightScale)));
        const viewport = page.getViewport({ scale: targetScale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext('2d');
        try {
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvas, canvasContext: ctx, viewport }).promise;
            const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
            if (dataUrl && dataUrl.startsWith('data:image/') && dataUrl.length > 32) {
              rendered.push({
                pageNumber: pageNum,
                label: `${file.name} · Page ${pageNum}`,
                dataUrl,
              });
            }
          }
        } finally {
          canvas.width = 0;
          canvas.height = 0;
        }
      }

      return rendered;
    });
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) throw err;
    console.warn('[PDF Extractor] Could not render PDF pages to images:', err);
    return [];
  }
}

async function extractZipMediaImages(
  zip: any,
  mediaPattern: RegExp,
  fileName: string,
  maxImages = MAX_OCR_PAGES
): Promise<Array<{ pageNumber: number; label?: string; dataUrl: string }>> {
  const images: Array<{ pageNumber: number; label?: string; dataUrl: string }> = [];
  const mediaEntries = Object.keys(zip.files)
    .filter(name => mediaPattern.test(name))
    .slice(0, maxImages);

  for (let i = 0; i < mediaEntries.length; i++) {
    const entry = mediaEntries[i];
    const base64 = await zip.file(entry)?.async('base64');
    if (base64) {
      const ext = entry.split('.').pop()?.toLowerCase() || 'jpeg';
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
      images.push({
        pageNumber: i + 1,
        label: `${fileName} · Embedded Image ${i + 1}`,
        dataUrl: `data:${mime};base64,${base64}`,
      });
    }
  }
  return images;
}

function extractWordXmlLines(xmlStr: string): string[] {
  const xml = new DOMParser().parseFromString(xmlStr, 'application/xml');
  const lines: string[] = [];

  const getTextOfNode = (node: Element, keepNewlines = true): string => {
    const texts: string[] = [];
    const walker = xml.createTreeWalker(node, NodeFilter.SHOW_ELEMENT);
    let current = walker.currentNode as Element | null;
    while (current) {
      if (current.localName === 't' || current.localName === 'delText') {
        texts.push(current.textContent || '');
      } else if (current.localName === 'tab') {
        texts.push(' ');
      } else if (current.localName === 'br' || current.localName === 'cr') {
        texts.push('\n');
      }
      current = walker.nextNode() as Element | null;
    }
    const joined = texts.join('');
    if (!keepNewlines) {
      return joined.replace(/\s+/g, ' ').trim();
    }
    return joined
      .split('\n')
      .map(part => part.replace(/[ \t]+/g, ' ').trim())
      .filter(Boolean)
      .join('\n');
  };

  const visitElement = (el: Element): void => {
    if (el.localName === 'p') {
      const text = getTextOfNode(el, true);
      if (text) {
        text.split('\n').forEach(line => {
          if (line.trim()) lines.push(line.trim());
        });
      }
      return;
    }
    if (el.localName === 'tbl') {
      const rows = Array.from(el.children).filter(c => c.localName === 'tr');
      const fallbackRows = rows.length > 0 ? rows : Array.from(el.getElementsByTagNameNS('*', 'tr'));
      fallbackRows.forEach(tr => {
        const directCells = Array.from(tr.children).filter(c => c.localName === 'tc');
        const cellNodes = directCells.length > 0 ? directCells : Array.from(tr.getElementsByTagNameNS('*', 'tc'));
        const cells = cellNodes
          .map(tc => getTextOfNode(tc, false))
          .filter(Boolean);
        if (cells.length > 0) lines.push(cells.join(' | '));
      });
      return;
    }
    Array.from(el.children).forEach(visitElement);
  };

  const root = xml.getElementsByTagNameNS('*', 'body')[0] || xml.documentElement;
  if (root) {
    visitElement(root);
  }
  return lines;
}

async function extractFromImageFile(file: File, signal?: AbortSignal): Promise<ExtractedProposalInput> {
  throwIfAborted(signal);
  if (file.size === 0) {
    throw new Error(`The image "${file.name}" is empty (0 bytes).`);
  }
  let processedFile = file;
  if (file.size > 900 * 1024) {
    try {
      const { default: imageCompression } = await import('browser-image-compression');
      processedFile = await imageCompression(file, {
        maxSizeMB: 0.9,
        maxWidthOrHeight: 1800,
        useWebWorker: true,
      });
    } catch {
      processedFile = file;
    }
  }
  throwIfAborted(signal);
  const dataUrl = await fileToBase64(processedFile);
  if (!dataUrl || !dataUrl.startsWith('data:image/') || dataUrl.length < 32) {
    throw new Error(`Could not read image "${file.name}". Please check the file or try another screenshot.`);
  }
  return {
    fileKind: 'image',
    fileName: file.name,
    rawText: '',
    pageCount: 1,
    pages: [{ pageNumber: 1, text: '', charCount: 0, imageCount: 1, needsVisionOcr: true }],
    images: [{ pageNumber: 1, label: file.name, dataUrl }],
    ocrPagesRendered: [1],
  };
}

async function extractFromDocxFile(file: File): Promise<ExtractedProposalInput> {
  if (file.size === 0) {
    throw new Error(`The Word file "${file.name}" is empty (0 bytes).`);
  }
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) {
    throw new Error('Could not find document content inside this Word (.docx) file.');
  }

  const lines = extractWordXmlLines(docXml);
  const seen = new Set(lines);

  // Also include Word headers/footers (often hold package title, supplier contact, or pricing notes)
  const extraParts = Object.keys(zip.files)
    .filter(name => /^word\/(header|footer)\d*\.xml$/i.test(name))
    .sort();
  for (const partName of extraParts) {
    const partXml = await zip.file(partName)?.async('string');
    if (partXml) {
      for (const extraLine of extractWordXmlLines(partXml)) {
        if (!seen.has(extraLine)) {
          seen.add(extraLine);
          lines.push(extraLine);
        }
      }
    }
  }

  const rawText = lines.join('\n').trim();
  const images = rawText.replace(/\s+/g, '').length < 80
    ? await extractZipMediaImages(zip, /^word\/media\/.+\.(png|jpe?g|webp)$/i, file.name)
    : [];

  return {
    fileKind: 'docx',
    fileName: file.name,
    rawText,
    pageCount: 1,
    pages: [{
      pageNumber: 1,
      text: rawText,
      charCount: rawText.replace(/\s+/g, '').length,
      imageCount: images.length,
      needsVisionOcr: images.length > 0 && rawText.length < 80,
    }],
    images,
    ocrPagesRendered: images.map(img => img.pageNumber),
  };
}

async function extractFromSpreadsheetFile(file: File): Promise<ExtractedProposalInput> {
  if (file.size === 0) {
    throw new Error(`The spreadsheet "${file.name}" is empty (0 bytes).`);
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    const text = (await file.text()).replace(/^\uFEFF/, '').trim();
    return {
      fileKind: 'spreadsheet',
      fileName: file.name,
      rawText: text,
      pageCount: 1,
      pages: [{ pageNumber: 1, text, charCount: text.replace(/\s+/g, '').length, imageCount: 0, needsVisionOcr: false }],
      images: [],
      ocrPagesRendered: [],
    };
  }

  const buffer = await file.arrayBuffer();
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetTexts: string[] = [];

  for (const sheetName of wb.SheetNames) {
    if (sheetTexts.length >= 20) break;
    const sheet = wb.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, defval: '', raw: false });
    const rowLines = rows
      .map(r => (Array.isArray(r) ? r.map(c => String(c ?? '').trim()).filter(Boolean).join(' | ') : ''))
      .filter(Boolean);
    if (rowLines.length > 0) {
      sheetTexts.push(`--- SHEET: ${sheetName} ---\n${rowLines.join('\n')}`);
    }
  }

  const rawText = sheetTexts.join('\n\n').trim();
  let images: Array<{ pageNumber: number; label?: string; dataUrl: string }> = [];

  if (rawText.replace(/\s+/g, '').length < 80 && /\.(xlsx|xlsm)$/i.test(lower)) {
    try {
      const JSZip = (await import('jszip')).default;
      const zip = await JSZip.loadAsync(buffer);
      images = await extractZipMediaImages(zip, /^xl\/media\/.+\.(png|jpe?g|webp)$/i, file.name);
    } catch {
      images = [];
    }
  }

  return {
    fileKind: 'spreadsheet',
    fileName: file.name,
    rawText,
    pageCount: Math.max(1, wb.SheetNames.length),
    pages: [{
      pageNumber: 1,
      text: rawText,
      charCount: rawText.replace(/\s+/g, '').length,
      imageCount: images.length,
      needsVisionOcr: images.length > 0 && rawText.length < 80,
    }],
    images,
    ocrPagesRendered: images.map(img => img.pageNumber),
  };
}

const MAX_OCR_PAGES = 12;

async function extractSingleFileProposal(
  input: File,
  onProgress?: (status: string, percent?: number) => void,
  signal?: AbortSignal
): Promise<ExtractedProposalInput> {
  throwIfAborted(signal);
  const lowerName = input.name.toLowerCase();
  const mime = (input.type || '').toLowerCase();

  if (mime.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(lowerName)) {
    onProgress?.(`Preparing screenshot "${input.name}" for Vision AI...`, 22);
    return extractFromImageFile(input, signal);
  }

  if (lowerName.endsWith('.docx')) {
    onProgress?.(`Extracting tables and text from "${input.name}"...`, 24);
    return extractFromDocxFile(input);
  }

  if (/\.(xlsx|xls|csv|txt)$/i.test(lowerName)) {
    onProgress?.(`Reading spreadsheet "${input.name}"...`, 24);
    return extractFromSpreadsheetFile(input);
  }

  onProgress?.(`Extracting text & layout from "${input.name}"...`, 18);
  let extracted: ExtractedPdfData = {
    text: '',
    realCharCount: 0,
    pageCount: 0,
    pages: [],
    fileName: input.name,
  };
  let pdfExtractError: Error | null = null;

  try {
    extracted = await extractTextFromPdf(input, signal);
  } catch (extractErr: any) {
    if (extractErr?.name === 'AbortError' || signal?.aborted) throw extractErr;
    if (isPasswordProtectedPdfError(extractErr)) throw extractErr;
    pdfExtractError = extractErr instanceof Error ? extractErr : new Error(String(extractErr || 'Failed to read PDF'));
    console.warn('[Proposal Extractor] PDF text extraction failed after local & fallback attempts:', extractErr);
  }

  throwIfAborted(signal);
  if (pdfExtractError && extracted.pageCount === 0) {
    throw pdfExtractError;
  }

  const ocrPageNums = extracted.pages.filter(p => p.needsVisionOcr).map(p => p.pageNumber);
  const allCandidatePages = ocrPageNums.length > 0
    ? ocrPageNums
    : (extracted.realCharCount < 80
      ? Array.from({ length: extracted.pageCount || 0 }, (_, idx) => idx + 1)
      : []);

  let images: Array<{ pageNumber: number; label?: string; dataUrl: string }> = [];
  let skippedOcrPages: number[] = [];

  if (allCandidatePages.length > 0) {
    const targetNums = allCandidatePages.slice(0, MAX_OCR_PAGES);
    skippedOcrPages = allCandidatePages.slice(MAX_OCR_PAGES);
    onProgress?.(
      `Rendering ${targetNums.length} scanned/table page(s) for Vision AI...`,
      38
    );
    images = await renderPdfPagesToImages(input, MAX_OCR_PAGES, targetNums, signal);
  }

  return {
    fileKind: 'pdf',
    fileName: input.name,
    rawText: extracted.text,
    pageCount: extracted.pageCount || Math.max(1, images.length),
    pages: extracted.pages,
    images,
    ocrPagesRendered: images.map(i => i.pageNumber),
    ...(skippedOcrPages.length > 0 ? { skippedOcrPages } : {}),
    sourceLabels: [input.name],
  };
}

/**
 * Unified proposal extractor supporting single or multiple PDFs, Images, Word (.docx),
 * Excel/CSV sheets, and raw pasted text with cancellation support.
 */
export async function extractProposalInput(
  input: File | File[] | string,
  onProgress?: (status: string, percent?: number) => void,
  signal?: AbortSignal
): Promise<ExtractedProposalInput> {
  throwIfAborted(signal);

  if (typeof input === 'string') {
    const rawText = input.trim();
    onProgress?.('Reading pasted quotation text...', 20);
    return {
      fileKind: 'text',
      fileName: 'Supplier WhatsApp / Email Quotation',
      rawText,
      pageCount: 1,
      pages: [{
        pageNumber: 1,
        text: rawText,
        charCount: rawText.replace(/\s+/g, '').length,
        imageCount: 0,
        needsVisionOcr: false,
      }],
      images: [],
      ocrPagesRendered: [],
      sourceLabels: ['Pasted Text'],
    };
  }

  if (Array.isArray(input)) {
    const files = input.filter(Boolean);
    if (files.length === 0) {
      throw new Error('Please upload at least one supplier proposal file.');
    }
    if (files.length === 1) {
      return extractSingleFileProposal(files[0], onProgress, signal);
    }

    const textSections: string[] = [];
    const combinedPages: ExtractedPdfPage[] = [];
    const combinedImages: Array<{ pageNumber: number; label?: string; dataUrl: string }> = [];
    const skippedOcrPages: number[] = [];
    let totalPages = 0;

    for (let i = 0; i < files.length; i++) {
      throwIfAborted(signal);
      const f = files[i];
      const basePct = Math.round(14 + (i / files.length) * 28);
      onProgress?.(`Reading file ${i + 1}/${files.length}: "${f.name}"...`, basePct);
      const part = await extractSingleFileProposal(f, undefined, signal);
      totalPages += part.pageCount || 1;
      if (part.rawText.trim()) {
        textSections.push(`=== DOCUMENT ${i + 1}: ${f.name} ===\n${part.rawText.trim()}`);
      }
      part.pages.forEach(p => {
        combinedPages.push({ ...p, pageNumber: combinedPages.length + 1 });
      });
      part.images.forEach(img => {
        if (combinedImages.length < MAX_OCR_PAGES) {
          combinedImages.push({
            pageNumber: combinedImages.length + 1,
            label: img.label || f.name,
            dataUrl: img.dataUrl,
          });
        } else {
          skippedOcrPages.push(combinedImages.length + skippedOcrPages.length + 1);
        }
      });
      if (part.skippedOcrPages?.length) {
        part.skippedOcrPages.forEach(p => skippedOcrPages.push(p));
      }
    }

    return {
      fileKind: 'multi',
      fileName: `${files.length} Files (${files.map(f => f.name).join(', ')})`,
      rawText: textSections.join('\n\n'),
      pageCount: totalPages,
      pages: combinedPages,
      images: combinedImages,
      ocrPagesRendered: combinedImages.map(i => i.pageNumber),
      ...(skippedOcrPages.length > 0 ? { skippedOcrPages } : {}),
      sourceLabels: files.map(f => f.name),
    };
  }

  return extractSingleFileProposal(input, onProgress, signal);
}
