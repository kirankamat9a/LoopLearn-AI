import type { StudyNoteDocument } from '@looplearn/shared';
import katex from 'katex';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatBodyToPrintHtml(markdown: string): string {
  let html = escapeHtml(markdown);

  // Display math $$...$$
  html = html.replace(/\$\$([\s\S]*?)\$\$/g, (_, expr: string) => {
    try {
      return `<div class="math-block">${katex.renderToString(expr.trim(), {
        displayMode: true,
        throwOnError: false,
      })}</div>`;
    } catch {
      return `<pre>${expr}</pre>`;
    }
  });

  // Inline math $...$
  html = html.replace(/\$([^$\n]+)\$/g, (_, expr: string) => {
    try {
      return katex.renderToString(expr.trim(), {
        displayMode: false,
        throwOnError: false,
      });
    } catch {
      return expr;
    }
  });

  // Bold, italic, inline code
  html = html
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>');

  const lines = html.split('\n');
  const out: string[] = [];
  let inList = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
      continue;
    }

    if (line.startsWith('### ')) {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
      out.push(`<h4>${line.slice(4)}</h4>`);
    } else if (line.startsWith('## ') || line.startsWith('# ')) {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
      out.push(`<h3>${line.replace(/^#{1,2}\s+/, '')}</h3>`);
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${line.slice(2)}</li>`);
    } else {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
      out.push(`<p>${line}</p>`);
    }
  }

  if (inList) out.push('</ul>');
  return out.join('\n');
}

/**
 * Opens a clean publication-styled print view containing KaTeX math, headings,
 * bullet lists, flashcards, and verified page citations for one-click PDF export.
 */
export function exportNoteAsPdf(note: StudyNoteDocument): boolean {
  const printWindow = window.open('', '_blank', 'width=920,height=1080');
  if (!printWindow) {
    return false;
  }

  const sectionsHtml = note.sections
    .map(
      (sec) => `
      <section class="note-section">
        <div class="sec-header">
          <h2>${escapeHtml(sec.heading)}</h2>
          ${
            sec.sourcePages.length > 0
              ? `<span class="page-ref">Source Pages: ${sec.sourcePages.join(', ')}</span>`
              : ''
          }
        </div>
        <div class="sec-body">${formatBodyToPrintHtml(sec.body)}</div>
      </section>
    `,
    )
    .join('');

  const flashcardsHtml =
    note.flashcards.length > 0
      ? `
      <section class="flashcards">
        <h2>Active-Recall Flashcards</h2>
        <div class="cards-grid">
          ${note.flashcards
            .map(
              (fc) => `
              <div class="card">
                <div class="card-front"><strong>Q:</strong> ${formatBodyToPrintHtml(fc.front)}</div>
                <div class="card-back"><strong>A:</strong> ${formatBodyToPrintHtml(fc.back)}</div>
              </div>
            `,
            )
            .join('')}
        </div>
      </section>
    `
      : '';

  const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(note.title)} — LoopLearn AI</title>
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.21/dist/katex.min.css" />
    <style>
      body {
        font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
        color: #12142b;
        max-width: 820px;
        margin: 36px auto;
        padding: 0 24px;
        line-height: 1.6;
      }
      header {
        border-bottom: 2px solid #D96846;
        padding-bottom: 14px;
        margin-bottom: 24px;
      }
      .eyebrow {
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.14em;
        color: #5b3fd6;
        font-weight: 700;
      }
      h1 {
        margin: 6px 0 4px;
        font-size: 26px;
      }
      .meta {
        font-size: 12px;
        color: #555b7a;
      }
      .note-section {
        margin-bottom: 22px;
        page-break-inside: avoid;
      }
      .sec-header {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 12px;
        border-bottom: 1px solid #e4e6f2;
        padding-bottom: 4px;
      }
      h2 {
        font-size: 18px;
        margin: 0;
        color: #1c2046;
      }
      .page-ref {
        font-size: 11px;
        color: #5b3fd6;
        font-weight: 600;
      }
      ul {
        padding-left: 20px;
      }
      code {
        background: #f1f2f9;
        padding: 2px 5px;
        border-radius: 4px;
        font-size: 12px;
      }
      .math-block {
        margin: 12px 0;
        text-align: center;
      }
      .cards-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
      }
      .card {
        border: 1px solid #d7daf0;
        border-radius: 8px;
        padding: 10px 12px;
        font-size: 12px;
      }
      .card-back {
        margin-top: 6px;
        color: #2f355c;
      }
      @media print {
        body { margin: 16px auto; }
      }
    </style>
  </head>
  <body>
    <header>
      <div class="eyebrow">LoopLearn AI · Notes Studio (${escapeHtml(note.format)})</div>
      <h1>${escapeHtml(note.title)}</h1>
      <div class="meta">
        ${
          note.documentTitle
            ? `Source PDF: ${escapeHtml(note.documentTitle)} · `
            : note.topic
              ? `Topic: ${escapeHtml(note.topic)} · `
              : ''
        }
        Exported ${new Date().toLocaleDateString()}
      </div>
    </header>
    ${sectionsHtml}
    ${flashcardsHtml}
    <script>
      window.onload = function() { setTimeout(function() { window.print(); }, 350); };
    </script>
  </body>
</html>`;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  return true;
}
