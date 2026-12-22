import os from 'node:os';
import path from 'node:path';
import { createCanvas, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api.js';
import { createWorker, type Worker } from 'tesseract.js';

export const MIN_SELECTABLE_PAGE_ALNUM = 25;
export const MIN_OCR_PAGE_ALNUM = 10;
export const DEFAULT_OCR_BATCH_SIZE = 4;
export const MAX_OCR_WORKER_CONCURRENCY = 3;
const MIN_RENDER_TARGET_PX = 1500;
const MAX_RENDER_DIMENSION_PX = 2200;

export interface NodeCanvasAndContext {
  canvas: Canvas;
  context: SKRSContext2D;
}

/**
 * Custom CanvasFactory compatible with `pdfjs-dist` v5 on Node.js via `@napi-rs/canvas`.
 */
export class NodeCanvasFactory {
  create(width: number, height: number): NodeCanvasAndContext {
    const safeW = Math.max(1, Math.ceil(width));
    const safeH = Math.max(1, Math.ceil(height));
    const canvas = createCanvas(safeW, safeH);
    const context = canvas.getContext('2d');
    return { canvas, context };
  }

  reset(canvasAndContext: NodeCanvasAndContext, width: number, height: number): void {
    canvasAndContext.canvas.width = Math.max(1, Math.ceil(width));
    canvasAndContext.canvas.height = Math.max(1, Math.ceil(height));
  }

  destroy(canvasAndContext: NodeCanvasAndContext): void {
    canvasAndContext.canvas.width = 0;
    canvasAndContext.canvas.height = 0;
  }
}

export function countReadableAlnum(text: string): number {
  return text.replace(/[^a-zA-Z0-9]/g, '').length;
}

/**
 * Cleans PDF or OCR extracted text while preserving meaningful punctuation & equations.
 */
export function cleanExtractedText(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/([a-zA-Z])-\r?\n([a-zA-Z])/g, '$1$2')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface OcrPageResult {
  pageNumber: number;
  text: string;
  confidence: number;
  readable: boolean;
  failureReason?: string;
}

export interface OcrBatchProgress {
  ocrPagesProcessed: number;
  ocrPagesTotal: number;
  currentPage: number;
  currentBatch: number;
  totalBatches: number;
  unreadablePages: number[];
}

export interface RunOcrOptions {
  batchSize?: number;
  onProgress?: (progress: OcrBatchProgress) => void;
}

function yieldEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * Applies adaptive contrast normalization and grayscale flattening onto rendered page pixels
 * so low-contrast scanned study notes produce significantly clearer OCR recognition.
 */
function enhanceContrastGrayscale(context: SKRSContext2D, width: number, height: number): void {
  const imageData = context.getImageData(0, 0, width, height);
  const data = imageData.data;

  // Compute fast min/max luma bounds on sampled pixels to preserve clean white paper background
  let minLuma = 255;
  let maxLuma = 0;
  for (let i = 0; i < data.length; i += 16) {
    const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    if (luma < minLuma) minLuma = luma;
    if (luma > maxLuma) maxLuma = luma;
  }

  const range = Math.max(40, maxLuma - minLuma);
  for (let i = 0; i < data.length; i += 4) {
    const rawLuma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const stretched = ((rawLuma - minLuma) / range) * 255;
    // Gentle S-curve boost around midtones without destroying anti-aliased glyphs
    const boosted = stretched > 215 ? 255 : stretched < 45 ? 0 : Math.max(0, Math.min(255, stretched));
    data[i] = boosted;
    data[i + 1] = boosted;
    data[i + 2] = boosted;
  }

  context.putImageData(imageData, 0, 0);
}

async function renderPdfPageToPng(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  factory: NodeCanvasFactory,
): Promise<Buffer> {
  const page = await pdf.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1.0 });
  const maxBaseDim = Math.max(baseViewport.width, baseViewport.height, 1);
  const scale = Math.max(
    1.5,
    Math.min(2.2, Math.max(MIN_RENDER_TARGET_PX / maxBaseDim, Math.min(2.0, MAX_RENDER_DIMENSION_PX / maxBaseDim))),
  );
  const viewport = page.getViewport({ scale });

  const canvasAndContext = factory.create(viewport.width, viewport.height);
  try {
    // Paint opaque white background so transparent PDF scans have crisp contrast for OCR
    canvasAndContext.context.fillStyle = '#ffffff';
    canvasAndContext.context.fillRect(
      0,
      0,
      canvasAndContext.canvas.width,
      canvasAndContext.canvas.height,
    );

    await page.render({
      canvas: canvasAndContext.canvas as unknown as HTMLCanvasElement,
      canvasContext: canvasAndContext.context as unknown as CanvasRenderingContext2D,
      viewport,
    }).promise;

    enhanceContrastGrayscale(
      canvasAndContext.context,
      canvasAndContext.canvas.width,
      canvasAndContext.canvas.height,
    );

    return canvasAndContext.canvas.toBuffer('image/png');
  } finally {
    factory.destroy(canvasAndContext);
    try {
      page.cleanup();
    } catch {
      // Ignore cleanup errors on already-disposed pages
    }
  }
}

/**
 * Runs Tesseract.js OCR across selected PDF page numbers in controlled worker-thread batches.
 * Preserves exact original page numbers, records unreadable pages explicitly, and yields
 * between batches to avoid blocking the Node.js event loop.
 */
export async function runOcrOnPdfPages(
  pdf: PDFDocumentProxy,
  pageNumbers: number[],
  options: RunOcrOptions = {},
): Promise<{
  results: Map<number, OcrPageResult>;
  unreadablePages: number[];
  averageConfidence?: number;
}> {
  const results = new Map<number, OcrPageResult>();
  const unreadablePages: number[] = [];

  if (pageNumbers.length === 0) {
    return { results, unreadablePages };
  }

  const batchSize = Math.max(1, Math.min(8, options.batchSize ?? DEFAULT_OCR_BATCH_SIZE));
  const workerCount = Math.max(1, Math.min(MAX_OCR_WORKER_CONCURRENCY, pageNumbers.length));
  const cachePath = path.join(os.tmpdir(), 'looplearn-tesseract-cache');

  const workers: Worker[] = [];
  try {
    for (let i = 0; i < workerCount; i += 1) {
      const worker = await createWorker('eng', 1, {
        cachePath,
        logger: () => {
          // Suppress noisy per-frame stdout logs
        },
      });
      await worker.setParameters({
        preserve_interword_spaces: '1',
      });
      workers.push(worker);
    }

    const totalBatches = Math.ceil(pageNumbers.length / batchSize);
    let processedCount = 0;
    let confidenceSum = 0;
    let confidenceCount = 0;

    for (let batchIdx = 0; batchIdx < totalBatches; batchIdx += 1) {
      const slice = pageNumbers.slice(batchIdx * batchSize, (batchIdx + 1) * batchSize);
      const factory = new NodeCanvasFactory();

      // Render pages cleanly one at a time inside the batch to keep canvas heap bounded
      const renderedBatch: Array<{
        pageNumber: number;
        png?: Buffer;
        renderError?: string;
      }> = [];

      for (const pageNumber of slice) {
        try {
          const png = await renderPdfPageToPng(pdf, pageNumber, factory);
          renderedBatch.push({ pageNumber, png });
        } catch (err) {
          const reason = err instanceof Error ? err.message : 'Page rendering failed.';
          renderedBatch.push({ pageNumber, renderError: reason });
        }
        await yieldEventLoop();
      }

      // Recognize batch images in parallel across dedicated Tesseract Node worker threads
      await Promise.all(
        renderedBatch.map(async (item, idx) => {
          if (!item.png || item.renderError) {
            unreadablePages.push(item.pageNumber);
            results.set(item.pageNumber, {
              pageNumber: item.pageNumber,
              text: '',
              confidence: 0,
              readable: false,
              failureReason: item.renderError ?? 'Failed to render scanned page to image.',
            });
          } else {
            const worker = workers[idx % workers.length];
            try {
              const ocrRes = await worker.recognize(item.png);
              const cleaned = cleanExtractedText(ocrRes.data.text ?? '');
              const alnum = countReadableAlnum(cleaned);
              const confidence = Number((ocrRes.data.confidence ?? 0).toFixed(1));
              const readable = alnum >= MIN_OCR_PAGE_ALNUM;

              if (readable) {
                confidenceSum += confidence;
                confidenceCount += 1;
                results.set(item.pageNumber, {
                  pageNumber: item.pageNumber,
                  text: cleaned,
                  confidence,
                  readable: true,
                });
              } else {
                unreadablePages.push(item.pageNumber);
                results.set(item.pageNumber, {
                  pageNumber: item.pageNumber,
                  text: cleaned,
                  confidence,
                  readable: false,
                  failureReason: 'No readable text detected on scanned page after OCR.',
                });
              }
            } catch (err) {
              const reason = err instanceof Error ? err.message : 'Tesseract recognition error.';
              unreadablePages.push(item.pageNumber);
              results.set(item.pageNumber, {
                pageNumber: item.pageNumber,
                text: '',
                confidence: 0,
                readable: false,
                failureReason: reason,
              });
            }
          }

          processedCount += 1;
          options.onProgress?.({
            ocrPagesProcessed: processedCount,
            ocrPagesTotal: pageNumbers.length,
            currentPage: item.pageNumber,
            currentBatch: batchIdx + 1,
            totalBatches,
            unreadablePages: [...unreadablePages].sort((a, b) => a - b),
          });
        }),
      );

      await yieldEventLoop();
    }

    unreadablePages.sort((a, b) => a - b);
    return {
      results,
      unreadablePages,
      averageConfidence:
        confidenceCount > 0 ? Number((confidenceSum / confidenceCount).toFixed(1)) : undefined,
    };
  } finally {
    await Promise.allSettled(workers.map((w) => w.terminate()));
  }
}

