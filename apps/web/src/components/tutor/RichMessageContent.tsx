import katex from 'katex';
import 'katex/dist/katex.min.css';
import { Check, Copy, Terminal } from 'lucide-react';
import { Fragment, useState, type ReactNode } from 'react';

function renderMathHtml(expr: string, displayMode: boolean): string {
  try {
    return katex.renderToString(expr.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return expr;
  }
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-[#D96846]/35 bg-[#FFFFFF]/85">
      <div className="flex items-center justify-between border-b border-[#E5E0D8] bg-[#FFFFFF]/85 px-3.5 py-2">
        <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-[#D96846]">
          <Terminal className="h-3.5 w-3.5" />
          <span>{language || 'code'}</span>
        </div>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E0D8] bg-[#FFFFFF]/85 px-2.5 py-1 font-mono text-[10px] text-[#636553] transition-colors hover:border-[#D96846]/50 hover:text-[#2F3020] cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-[#D96846]" />
              <span className="text-[#D96846]">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-[#2F3020]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/**
 * Renders inline Markdown + inline KaTeX ($...$) safely as React nodes.
 */
function renderInlineTokens(text: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  // Match inline math ($...$), inline code (`...`), bold (**...**), or italic (*...*)
  const pattern = /(\$[^$\n]+\$|`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }

    const raw = match[0];
    if (raw.startsWith('$') && raw.endsWith('$')) {
      const html = renderMathHtml(raw.slice(1, -1), false);
      tokens.push(
        <span
          key={`m-${key++}`}
          className="mx-0.5 inline-block align-middle text-[#2F3020]"
          dangerouslySetInnerHTML={{ __html: html }}
        />,
      );
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push(
        <code
          key={`c-${key++}`}
          className="rounded-md border border-[#D96846]/30 bg-[#FFFFFF]/85 px-1.5 py-0.5 font-mono text-[0.85em] text-[#D96846]"
        >
          {raw.slice(1, -1)}
        </code>,
      );
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push(
        <strong key={`b-${key++}`} className="font-semibold text-[#2F3020]">
          {raw.slice(2, -2)}
        </strong>,
      );
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push(
        <em key={`i-${key++}`} className="italic text-[#D96846]">
          {raw.slice(1, -1)}
        </em>,
      );
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return tokens;
}

function renderProseBlock(blockText: string, blockKey: number): ReactNode {
  const lines = blockText.split('\n');
  const elements: ReactNode[] = [];
  let listItems: Array<{ ordered: boolean; text: string }> = [];

  const flushList = (keySuffix: number) => {
    if (listItems.length === 0) return;
    const isOrdered = listItems[0].ordered;
    const ListTag = isOrdered ? 'ol' : 'ul';
    elements.push(
      <ListTag
        key={`list-${blockKey}-${keySuffix}`}
        className={`my-2 space-y-1.5 pl-5 text-sm leading-relaxed text-[#2F3020] ${
          isOrdered ? 'list-decimal' : 'list-disc'
        }`}
      >
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInlineTokens(item.text)}</li>
        ))}
      </ListTag>,
    );
    listItems = [];
  };

  lines.forEach((line, lineIdx) => {
    const trimmed = line.trim();
    if (!trimmed) {
      flushList(lineIdx);
      return;
    }

    if (trimmed.startsWith('### ')) {
      flushList(lineIdx);
      elements.push(
        <h4
          key={`h3-${blockKey}-${lineIdx}`}
          className="mt-3 mb-1 font-display text-sm font-bold text-[#D96846]"
        >
          {renderInlineTokens(trimmed.slice(4))}
        </h4>,
      );
      return;
    }

    if (trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
      flushList(lineIdx);
      const headingText = trimmed.replace(/^#{1,2}\s+/, '');
      elements.push(
        <h3
          key={`h2-${blockKey}-${lineIdx}`}
          className="mt-4 mb-1.5 font-display text-base font-bold text-[#2F3020]"
        >
          {renderInlineTokens(headingText)}
        </h3>,
      );
      return;
    }

    const bulletMatch = /^[-*]\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      if (listItems.length > 0 && listItems[0].ordered) flushList(lineIdx);
      listItems.push({ ordered: false, text: bulletMatch[1] });
      return;
    }

    const orderedMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (orderedMatch) {
      if (listItems.length > 0 && !listItems[0].ordered) flushList(lineIdx);
      listItems.push({ ordered: true, text: orderedMatch[1] });
      return;
    }

    flushList(lineIdx);
    elements.push(
      <p
        key={`p-${blockKey}-${lineIdx}`}
        className="my-2 text-sm leading-relaxed text-[#2F3020]"
      >
        {renderInlineTokens(trimmed)}
      </p>,
    );
  });

  flushList(lines.length);
  return <Fragment key={`prose-${blockKey}`}>{elements}</Fragment>;
}

export function RichMessageContent({ content }: { content: string }) {
  // Split fenced code blocks and display math blocks ($$...$$) first
  const segments: ReactNode[] = [];
  const blockRegex = /(```[\w-]*\n[\s\S]*?```|\$\$[\s\S]*?\$\$)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let blockKey = 0;

  while ((match = blockRegex.exec(content)) !== null) {
    if (match.index > lastIdx) {
      segments.push(renderProseBlock(content.slice(lastIdx, match.index), blockKey++));
    }

    const raw = match[0];
    if (raw.startsWith('```')) {
      const firstNewline = raw.indexOf('\n');
      const language = raw.slice(3, firstNewline).trim();
      const code = raw.slice(firstNewline + 1, raw.length - 3).replace(/\n$/, '');
      segments.push(<CodeBlock key={`code-${blockKey++}`} language={language} code={code} />);
    } else if (raw.startsWith('$$') && raw.endsWith('$$')) {
      const html = renderMathHtml(raw.slice(2, -2), true);
      segments.push(
        <div
          key={`math-${blockKey++}`}
          className="my-3 overflow-x-auto rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-4 py-3 text-center text-[#2F3020]"
          dangerouslySetInnerHTML={{ __html: html }}
        />,
      );
    }

    lastIdx = blockRegex.lastIndex;
  }

  if (lastIdx < content.length) {
    segments.push(renderProseBlock(content.slice(lastIdx), blockKey++));
  }

  return <div className="space-y-1">{segments}</div>;
}
