import type { PdfDocumentMetadata, RagPageContent } from '@looplearn/shared';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export const MAX_CLIENT_PDF_BYTES = 25 * 1024 * 1024; // 25 MB

export async function validateClientPdfFile(file: File): Promise<void> {
  if (!file.name.toLowerCase().endsWith('.pdf')) {
    throw new Error('Please upload a valid .pdf file.');
  }
  if (file.size === 0) {
    throw new Error('Uploaded PDF file is empty.');
  }
  if (file.size > MAX_CLIENT_PDF_BYTES) {
    throw new Error('PDF exceeds the 25 MB upload limit.');
  }
  const headerBytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const header = new TextDecoder('latin1').decode(headerBytes);
  if (!header.includes('%PDF-')) {
    throw new Error('File header is not a valid PDF document.');
  }
}

export interface ClientPdfExtractionResult {
  pages: RagPageContent[];
  fullText: string;
  pageCount: number;
  title: string;
  fileName: string;
  fileSize: number;
  metadata: PdfDocumentMetadata;
  requiresOcr: boolean;
}

function cleanMeta(val: unknown): string | undefined {
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : undefined;
}

/**
 * Extracts text per page plus document title and metadata in-browser using PDF.js,
 * preserving exact page numbers and detecting scanned PDFs that require OCR.
 */
export async function extractPagesFromPdf(
  file: File,
): Promise<ClientPdfExtractionResult> {
  if (!file.name.toLowerCase().endsWith('.pdf')) {
    throw new Error('Please upload a valid .pdf file.');
  }
  if (file.size === 0) {
    throw new Error('Uploaded PDF file is empty.');
  }
  if (file.size > MAX_CLIENT_PDF_BYTES) {
    throw new Error('PDF exceeds the 25 MB upload limit.');
  }

  const buffer = await file.arrayBuffer();
  const headerBytes = new Uint8Array(buffer.slice(0, 8));
  const header = new TextDecoder('latin1').decode(headerBytes);
  if (!header.includes('%PDF-')) {
    throw new Error('File header is not a valid PDF document.');
  }

  const loadingTask = pdfjsLib.getDocument({ data: buffer });
  const pdf = await loadingTask.promise;

  let metadata: PdfDocumentMetadata = {};
  try {
    const metaResult = await pdf.getMetadata();
    const info = (metaResult?.info ?? {}) as Record<string, unknown>;
    metadata = {
      title: cleanMeta(info.Title),
      author: cleanMeta(info.Author),
      subject: cleanMeta(info.Subject),
      creator: cleanMeta(info.Creator),
      producer: cleanMeta(info.Producer),
    };
  } catch {
    metadata = {};
  }

  const pages: RagPageContent[] = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const strings = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .filter(Boolean);
    pages.push({
      pageNumber,
      text: strings.join(' ').replace(/\s+/g, ' ').trim(),
    });
  }

  const fullText = pages.map((p) => p.text).filter(Boolean).join('\n\n');
  const readableChars = fullText.replace(/[^a-zA-Z0-9]/g, '').length;
  const requiresOcr = readableChars < 20 || !pages.some((p) => p.text.trim().length >= 10);

  return {
    pages,
    fullText,
    pageCount: pdf.numPages,
    title: metadata.title ?? (file.name.replace(/\.pdf$/i, '') || 'Untitled Document'),
    fileName: file.name,
    fileSize: file.size,
    metadata,
    requiresOcr,
  };
}

export async function extractTextFromPdf(
  file: File,
): Promise<{ text: string; pageCount: number }> {
  const result = await extractPagesFromPdf(file);
  return { text: result.fullText, pageCount: result.pageCount };
}
