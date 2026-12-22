import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import { TextLayer } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useEffect, useRef, useState } from 'react';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfCanvasViewerProps {
  file: File | null;
  documentTitle: string;
  totalPages: number;
  currentPage: number;
  highlightedCitation?: { pageNumber: number; excerpt: string; fileName?: string } | null;
  onClearHighlight?: () => void;
  onPageChange: (page: number) => void;
  onAskAboutSelection: (selectedText: string) => void;
  onReattachFileClick: () => void;
}

export function PdfCanvasViewer({
  file,
  documentTitle,
  totalPages,
  currentPage,
  highlightedCitation,
  onClearHighlight,
  onPageChange,
  onAskAboutSelection,
  onReattachFileClick,
}: PdfCanvasViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);

  const [zoom, setZoom] = useState<number>(1.15);
  const [renderedPageCount, setRenderedPageCount] = useState<number>(totalPages || 1);
  const [rendering, setRendering] = useState<boolean>(false);
  const [selectedText, setSelectedText] = useState<string>('');
  const [pageInput, setPageInput] = useState<string>(String(currentPage));

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  // Load PDF binary into PDF.js when local File is available
  useEffect(() => {
    let cancelled = false;

    async function loadPdf() {
      if (!file) {
        pdfDocRef.current = null;
        setRenderedPageCount(totalPages || 1);
        return;
      }

      const buffer = await file.arrayBuffer();
      const doc = await pdfjsLib.getDocument({ data: buffer }).promise;
      if (cancelled) {
        void doc.destroy();
        return;
      }
      pdfDocRef.current = doc;
      setRenderedPageCount(doc.numPages);
    }

    void loadPdf();
    return () => {
      cancelled = true;
    };
  }, [file, totalPages]);

  // Render active page canvas + selectable text layer
  useEffect(() => {
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    async function renderCurrentPage() {
      const pdf = pdfDocRef.current;
      const canvas = canvasRef.current;
      const textLayerContainer = textLayerRef.current;
      if (!pdf || !canvas || !textLayerContainer) return;

      setRendering(true);
      try {
        const safePage = Math.max(1, Math.min(pdf.numPages, currentPage));
        const page = await pdf.getPage(safePage);
        if (cancelled) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: zoom });

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({
          canvasContext: ctx,
          canvas,
          viewport,
        });
        await renderTask.promise;
        if (cancelled) return;

        // Render genuine selectable text layer above the canvas
        textLayerContainer.innerHTML = '';
        textLayerContainer.style.width = `${Math.floor(viewport.width)}px`;
        textLayerContainer.style.height = `${Math.floor(viewport.height)}px`;
        textLayerContainer.style.setProperty('--scale-factor', String(zoom));

        const textContent = await page.getTextContent();
        if (cancelled) return;

        const layer = new TextLayer({
          textContentSource: textContent,
          container: textLayerContainer,
          viewport,
        });
        await layer.render();

        // Highlight matching source passage spans on the active page if a citation is active
        if (highlightedCitation && highlightedCitation.pageNumber === safePage) {
          const needles = highlightedCitation.excerpt
            .replace(/…$/g, '')
            .split(/\s+/)
            .filter((w) => w.length > 4)
            .slice(0, 8)
            .map((w) => w.toLowerCase());
          if (needles.length > 0) {
            const spans = Array.from(textLayerContainer.querySelectorAll('span'));
            for (const span of spans) {
              const txt = (span.textContent ?? '').toLowerCase();
              if (needles.some((word) => txt.includes(word))) {
                (span as HTMLElement).style.backgroundColor = 'rgba(217, 104, 70, 0.28)';
                (span as HTMLElement).style.borderRadius = '3px';
              }
            }
          }
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'RenderingCancelledException') {
          console.error('PDF render error:', err);
        }
      } finally {
        if (!cancelled) {
          setRendering(false);
        }
      }
    }

    void renderCurrentPage();
    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [currentPage, file, zoom, highlightedCitation]);

  const handleMouseUp = () => {
    const selection = window.getSelection()?.toString().trim() ?? '';
    setSelectedText(selection.length >= 4 ? selection : '');
  };

  const pageCount = file ? renderedPageCount : totalPages || 1;

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75">
      {/* Viewer Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E0D8] bg-[#FFFFFF]/85 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <FileText className="h-4 w-4 shrink-0 text-[#D96846]" />
          <span className="truncate font-display text-xs font-semibold text-[#2F3020] sm:text-sm">
            {documentTitle}
          </span>
        </div>

        {/* Page Navigation */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            aria-label="Previous page"
            className="rounded-lg border border-[#E5E0D8] bg-[#F7F5F1]/75 p-1.5 text-[#636553] transition-colors hover:border-[#D96846]/50 hover:text-[#2F3020] disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = Number(pageInput);
              if (!Number.isNaN(parsed)) {
                onPageChange(Math.max(1, Math.min(pageCount, Math.round(parsed))));
              }
            }}
            className="flex items-center gap-1.5 font-mono text-xs text-[#636553]"
          >
            <span>Page</span>
            <input
              type="text"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              aria-label="Current page number"
              className="w-10 rounded-md border border-[#E5E0D8] bg-[#F7F5F1]/75 py-0.5 text-center text-xs text-[#2F3020] focus:border-[#D96846] focus:outline-none"
            />
            <span>of {pageCount}</span>
          </form>

          <button
            type="button"
            disabled={currentPage >= pageCount}
            onClick={() => onPageChange(Math.min(pageCount, currentPage + 1))}
            aria-label="Next page"
            className="rounded-lg border border-[#E5E0D8] bg-[#F7F5F1]/75 p-1.5 text-[#636553] transition-colors hover:border-[#D96846]/50 hover:text-[#2F3020] disabled:opacity-40 cursor-pointer"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
            aria-label="Zoom out"
            className="rounded-lg border border-[#E5E0D8] bg-[#F7F5F1]/75 p-1.5 text-[#636553] hover:border-[#D96846]/50 hover:text-[#2F3020] cursor-pointer"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-12 text-center font-mono text-xs text-[#2F3020]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.1, Number((z + 0.15).toFixed(2))))}
            aria-label="Zoom in"
            className="rounded-lg border border-[#E5E0D8] bg-[#F7F5F1]/75 p-1.5 text-[#636553] hover:border-[#D96846]/50 hover:text-[#2F3020] cursor-pointer"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Highlighted Cited Passage Spotlight */}
      {highlightedCitation && highlightedCitation.pageNumber === currentPage && (
        <div className="flex items-start justify-between gap-3 border-b border-[#D96846]/35 bg-gradient-to-r from-[#D96846]/18 to-[#D96846]/12 px-4 py-2.5 text-xs">
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-wider text-[#D96846]">
              Highlighted Source · {highlightedCitation.fileName ?? documentTitle} · Page{' '}
              {highlightedCitation.pageNumber}
            </p>
            <p className="mt-0.5 line-clamp-2 italic text-[#2F3020]/90">
              “{highlightedCitation.excerpt}”
            </p>
          </div>
          {onClearHighlight && (
            <button
              type="button"
              onClick={onClearHighlight}
              className="shrink-0 font-mono text-[10px] text-[#636553] hover:text-[#2F3020] cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* Selected Text Action Banner */}
      {selectedText && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D96846]/40 bg-[#D96846]/15 px-4 py-2 text-xs">
          <span className="max-w-md truncate text-[#2F3020]">
            Selected: “{selectedText}”
          </span>
          <button
            type="button"
            onClick={() => {
              onAskAboutSelection(selectedText);
              setSelectedText('');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#D96846] px-3 py-1 font-mono text-[11px] font-medium text-white hover:bg-[#596235] cursor-pointer"
          >
            <Sparkles className="h-3 w-3" />
            <span>Ask AI About Selection</span>
          </button>
        </div>
      )}

      {/* Canvas Viewport */}
      <div
        onMouseUp={handleMouseUp}
        className="relative flex-1 overflow-auto bg-[#FFFFFF]/85 p-5"
      >
        {file ? (
          <div className="relative mx-auto w-fit rounded-lg border border-[#E5E0D8] shadow-[0_24px_64px_rgba(0,0,0,0.85)]">
            <canvas ref={canvasRef} className="block rounded-lg" />
            <div ref={textLayerRef} className="pdf-text-layer" />
            {rendering && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg bg-[#F7F5F1]/75 backdrop-blur-[1px]">
                <span className="font-mono text-xs text-[#D96846]">Rendering page {currentPage}...</span>
              </div>
            )}
          </div>
        ) : (
          <div className="flex h-full min-h-[380px] flex-col items-center justify-center rounded-2xl border border-dashed border-[#E5E0D8] bg-[#FFFFFF]/85 p-8 text-center">
            <FileText className="h-10 w-10 text-[#D96846]" />
            <h3 className="mt-4 font-display text-lg font-semibold text-[#2F3020]">
              Vector Index Ready · Re-attach Local PDF to Render Pages
            </h3>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-[#636553]">
              Your embeddings and page citations for <strong>{documentTitle}</strong> are active
              in RAG memory, so you can ask questions and run summaries right away. Attach the PDF
              file from disk if you also want to inspect pages visually.
            </p>
            <button
              type="button"
              onClick={onReattachFileClick}
              className="mt-5 rounded-xl border border-[#D96846]/45 bg-[#D96846]/10 px-4 py-2 font-mono text-xs text-[#D96846] hover:bg-[#D96846]/20 cursor-pointer"
            >
              Attach Local PDF File
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
