import type {
  PdfDocumentMetadata,
  PdfExtractionMode,
  PdfOcrMetadata,
  RagPageContent,
} from '@looplearn/shared';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { AppError } from '../../errors/AppError.js';
import {
  cleanExtractedText,
  countReadableAlnum,
  MIN_SELECTABLE_PAGE_ALNUM,
  NodeCanvasFactory,
  runOcrOnPdfPages,
  type OcrBatchProgress,
} from './ocr.service.js';

export const MAX_PDF_FILE_BYTES = 25 * 1024 * 1024; // 25 MB

export interface PdfExtractionProgress {
  stage: 'detecting' | 'extracting' | 'ocr';
  stageLabel: string;
  detail: string;
  progressPercent: number;
  totalPages: number;
  processedPages: number;
  ocrPagesProcessed: number;
  ocrPagesTotal: number;
  unreadablePages: number[];
  pdfType?: PdfExtractionMode;
}

export interface ExtractPdfOptions {
  enableOcrFallback?: boolean;
  ocrBatchSize?: number;
  onProgress?: (progress: PdfExtractionProgress) => void;
}

export interface ExtractedPdfResult {
  title: string;
  pageCount: number;
  pages: RagPageContent[];
  fullText: string;
  metadata: PdfDocumentMetadata;
  requiresOcr: boolean;
  ocrReport: PdfOcrMetadata;
}

function cleanMetaString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

/**
 * Validates raw PDF magic header (`%PDF-`) and file size bounds before parsing.
 */
export function validatePdfBuffer(buffer: Buffer, fileName?: string): void {
  if (!buffer || buffer.length === 0) {
    throw new AppError(400, 'EMPTY_PDF_FILE', 'Uploaded PDF file is empty.');
  }
  if (buffer.length > MAX_PDF_FILE_BYTES) {
    throw new AppError(
      413,
      'PDF_TOO_LARGE',
      `PDF exceeds maximum allowed size of ${Math.round(MAX_PDF_FILE_BYTES / (1024 * 1024))} MB.`,
    );
  }
  if (fileName && !fileName.toLowerCase().endsWith('.pdf')) {
    throw new AppError(400, 'INVALID_FILE_TYPE', 'Only .pdf files are supported.');
  }

  const header = buffer.subarray(0, 8).toString('latin1');
  if (!header.includes('%PDF-')) {
    throw new AppError(
      400,
      'INVALID_PDF_SIGNATURE',
      'Uploaded file does not appear to be a valid PDF document.',
    );
  }
}

/**
 * Performs server-side PDF text & metadata extraction via PDF.js, automatically detecting
 * scanned or mixed pages and running Tesseract.js OCR fallback in controlled batches while
 * preserving exact original PDF page numbers.
 */
export async function extractPdfFromBuffer(
  buffer: Buffer,
  fileName = 'document.pdf',
  options: ExtractPdfOptions = {},
): Promise<ExtractedPdfResult> {
  validatePdfBuffer(buffer, fileName);

  const enableOcrFallback = options.enableOcrFallback ?? true;

  options.onProgress?.({
    stage: 'detecting',
    stageLabel: 'Detecting PDF type',
    detail: `Inspecting "${fileName}" structure and page text streams...`,
    progressPercent: 8,
    totalPages: 0,
    processedPages: 0,
    ocrPagesProcessed: 0,
    ocrPagesTotal: 0,
    unreadablePages: [],
  });

  let pdf: Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']> | null = null;

  try {
    const uint8 = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    const loadingTask = pdfjsLib.getDocument({
      data: uint8,
      CanvasFactory: NodeCanvasFactory as unknown as new (params: unknown) => object,
      useSystemFonts: true,
      disableFontFace: true,
      disableAutoFetch: true,
      verbosity: 0,
    });
    pdf = await loadingTask.promise;

    let metadata: PdfDocumentMetadata = {};
    try {
      const metaResult = await pdf.getMetadata();
      const info = (metaResult?.info ?? {}) as Record<string, unknown>;
      const candidate: PdfDocumentMetadata = {};
      const titleVal = cleanMetaString(info.Title);
      const authorVal = cleanMetaString(info.Author);
      const subjectVal = cleanMetaString(info.Subject);
      const creatorVal = cleanMetaString(info.Creator);
      const producerVal = cleanMetaString(info.Producer);
      if (titleVal) candidate.title = titleVal;
      if (authorVal) candidate.author = authorVal;
      if (subjectVal) candidate.subject = subjectVal;
      if (creatorVal) candidate.creator = creatorVal;
      if (producerVal) candidate.producer = producerVal;
      metadata = candidate;
    } catch {
      metadata = {};
    }

    const totalPages = pdf.numPages;
    if (totalPages === 0) {
      throw new AppError(400, 'EMPTY_PDF_PAGES', 'Uploaded PDF contains zero pages.');
    }

    const pages: RagPageContent[] = [];
    const scannedPageNumbers: number[] = [];
    let textPagesCount = 0;

    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        const strings = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .filter(Boolean);
        const cleanedPageText = cleanExtractedText(strings.join(' '));
        const readableAlnum = countReadableAlnum(cleanedPageText);

        if (readableAlnum >= MIN_SELECTABLE_PAGE_ALNUM) {
          textPagesCount += 1;
          pages.push({
            pageNumber,
            text: cleanedPageText,
            extractionSource: 'pdf-text',
          });
        } else {
          scannedPageNumbers.push(pageNumber);
          pages.push({
            pageNumber,
            text: cleanedPageText,
            extractionSource: 'pdf-text',
          });
        }
      } finally {
        try {
          page.cleanup();
        } catch {
          // Ignore cleanup errors on disposed page
        }
      }

      if (pageNumber % 5 === 0 || pageNumber === totalPages) {
        options.onProgress?.({
          stage: 'extracting',
          stageLabel: 'Extracting text',
          detail: `Scanning selectable text on page ${pageNumber} of ${totalPages}...`,
          progressPercent: 10 + Math.round((pageNumber / totalPages) * 18),
          totalPages,
          processedPages: pageNumber,
          ocrPagesProcessed: 0,
          ocrPagesTotal: scannedPageNumbers.length,
          unreadablePages: [],
        });
        await new Promise((resolve) => setImmediate(resolve));
      }
    }

    const pdfType: PdfExtractionMode =
      scannedPageNumbers.length === 0
        ? 'text'
        : scannedPageNumbers.length === totalPages
          ? 'scanned'
          : 'mixed';

    let ocrPagesCount = 0;
    let unreadablePages: number[] = [];
    let averageConfidence: number | undefined;

    if (scannedPageNumbers.length > 0 && enableOcrFallback) {
      options.onProgress?.({
        stage: 'ocr',
        stageLabel: 'OCR processing',
        detail:
          pdfType === 'mixed'
            ? `Mixed PDF detected (${textPagesCount} text, ${scannedPageNumbers.length} scanned pages). Starting Tesseract OCR...`
            : `Scanned PDF detected (${scannedPageNumbers.length} pages). Starting Tesseract OCR...`,
        progressPercent: 30,
        totalPages,
        processedPages: textPagesCount,
        ocrPagesProcessed: 0,
        ocrPagesTotal: scannedPageNumbers.length,
        unreadablePages: [],
        pdfType,
      });

      const ocrOutcome = await runOcrOnPdfPages(pdf, scannedPageNumbers, {
        batchSize: options.ocrBatchSize,
        onProgress: (p: OcrBatchProgress) => {
          const ocrRatio = p.ocrPagesTotal > 0 ? p.ocrPagesProcessed / p.ocrPagesTotal : 1;
          options.onProgress?.({
            stage: 'ocr',
            stageLabel: 'OCR processing',
            detail: `OCR batch ${p.currentBatch}/${p.totalBatches} · Page ${p.currentPage} (${p.ocrPagesProcessed}/${p.ocrPagesTotal} scanned pages)`,
            progressPercent: 30 + Math.round(ocrRatio * 42),
            totalPages,
            processedPages: textPagesCount + p.ocrPagesProcessed,
            ocrPagesProcessed: p.ocrPagesProcessed,
            ocrPagesTotal: p.ocrPagesTotal,
            unreadablePages: p.unreadablePages,
            pdfType,
          });
        },
      });

      unreadablePages = ocrOutcome.unreadablePages;
      averageConfidence = ocrOutcome.averageConfidence;

      for (let i = 0; i < pages.length; i += 1) {
        const ocrPage = ocrOutcome.results.get(pages[i].pageNumber);
        if (!ocrPage) continue;

        if (ocrPage.readable && ocrPage.text) {
          ocrPagesCount += 1;
          pages[i] = {
            pageNumber: pages[i].pageNumber,
            text: ocrPage.text,
            extractionSource: 'ocr',
            ocrConfidence: ocrPage.confidence,
          };
        } else if (ocrPage.text && countReadableAlnum(ocrPage.text) > countReadableAlnum(pages[i].text)) {
          pages[i] = {
            pageNumber: pages[i].pageNumber,
            text: ocrPage.text,
            extractionSource: 'ocr',
            ocrConfidence: ocrPage.confidence,
          };
        }
      }
    }

    const fullText = pages.map((p) => p.text).filter(Boolean).join('\n\n');
    const readableChars = countReadableAlnum(fullText);

    if (enableOcrFallback && readableChars < 15) {
      throw new AppError(
        422,
        'UNREADABLE_SCANNED_PDF',
        `OCR could not extract readable text from "${fileName}" (${totalPages} page${totalPages === 1 ? '' : 's'}).`,
        'Pages appear blank, excessively blurry, or unsupported image scans. Try a clearer scan or PDF.',
      );
    }

    const requiresOcr = !enableOcrFallback && (readableChars < 20 || !pages.some((p) => p.text.trim().length >= 10));
    const fallbackTitle = fileName.replace(/\.pdf$/i, '').trim() || 'Untitled Document';

    const ocrReport: PdfOcrMetadata = {
      extractionMode: pdfType,
      ...(ocrPagesCount > 0 ? { ocrEngine: 'tesseract.js' as const } : {}),
      totalPages,
      textPagesCount,
      ocrPagesCount,
      unreadablePages,
      ...(averageConfidence !== undefined ? { averageConfidence } : {}),
    };

    return {
      title: metadata.title ?? fallbackTitle,
      pageCount: totalPages,
      pages,
      fullText,
      metadata,
      requiresOcr,
      ocrReport,
    };
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : 'PDF parsing error.';
    throw new AppError(
      400,
      'PDF_EXTRACTION_FAILED',
      `Failed to read PDF "${fileName}": ${message}`,
      'Ensure the file is an uncorrupted, unencrypted .pdf document.',
    );
  } finally {
    if (pdf) {
      try {
        await pdf.destroy();
      } catch {
        // Ignore cleanup failures
      }
    }
  }
}
