import type { RagPageContent } from '@looplearn/shared';

export interface TextChunk {
  chunkIndex: number;
  pageNumber: number;
  content: string;
  tokenEstimate: number;
  extractionSource?: 'pdf-text' | 'ocr';
}

export interface ChunkingOptions {
  maxChars?: number;
  overlapChars?: number;
  pageNumber?: number;
  startIndex?: number;
}

function splitLongSentenceByWords(sentence: string, maxChars: number): string[] {
  const words = sentence.split(/\s+/).filter(Boolean);
  const slices: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      slices.push(current);
      current = word;
    }
  }
  if (current) {
    slices.push(current);
  }
  return slices;
}

function splitParagraphIntoSentences(paragraph: string, maxChars: number): string[] {
  // Split after terminal punctuation followed by whitespace while keeping punctuation intact
  const rawSentences = paragraph
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const result: string[] = [];
  for (const sentence of rawSentences) {
    if (sentence.length <= maxChars) {
      result.push(sentence);
    } else {
      result.push(...splitLongSentenceByWords(sentence, maxChars));
    }
  }
  return result;
}

function buildOverlapTail(sentences: string[], overlapChars: number): string[] {
  if (overlapChars <= 0 || sentences.length === 0) {
    return [];
  }

  const tail: string[] = [];
  let totalLen = 0;

  for (let i = sentences.length - 1; i >= 0; i -= 1) {
    const candidate = sentences[i];
    const nextLen = totalLen === 0 ? candidate.length : totalLen + 1 + candidate.length;
    if (nextLen > overlapChars && tail.length > 0) {
      break;
    }
    if (candidate.length > overlapChars && tail.length === 0) {
      // Take whole trailing words if a single sentence is longer than overlapChars
      const words = candidate.split(/\s+/);
      let wordTail = '';
      for (let w = words.length - 1; w >= 0; w -= 1) {
        const nextWord = wordTail ? `${words[w]} ${wordTail}` : words[w];
        if (nextWord.length > overlapChars && wordTail) break;
        wordTail = nextWord;
      }
      return wordTail ? [wordTail] : [];
    }
    tail.unshift(candidate);
    totalLen = nextLen;
  }

  return tail;
}

/**
 * Splits study material into sentence-preserving overlapping semantic chunks
 * while preserving exact page numbers and configurable chunk/overlap bounds.
 */
export function chunkText(rawText: string, options: ChunkingOptions = {}): TextChunk[] {
  const maxChars = Math.max(200, Math.min(4000, Math.round(options.maxChars ?? 900)));
  const overlapChars = Math.max(
    0,
    Math.min(Math.floor(maxChars / 2), Math.round(options.overlapChars ?? 140)),
  );
  const pageNumber = options.pageNumber ?? 1;
  const startIndex = options.startIndex ?? 0;

  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!normalized) {
    return [];
  }

  const paragraphs = normalized.split(/\n\n+/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const sentences: string[] = [];
  for (const para of paragraphs) {
    sentences.push(...splitParagraphIntoSentences(para, maxChars));
  }

  const chunks: TextChunk[] = [];
  let activeSentences: string[] = [];
  let activeLength = 0;

  const flushActive = () => {
    if (activeSentences.length === 0) return;
    const clean = activeSentences.join(' ').trim();
    if (!clean) return;
    chunks.push({
      chunkIndex: startIndex + chunks.length,
      pageNumber,
      content: clean,
      tokenEstimate: Math.ceil(clean.length / 4),
    });
  };

  for (const sentence of sentences) {
    const candidateLength =
      activeLength === 0 ? sentence.length : activeLength + 1 + sentence.length;

    if (candidateLength > maxChars && activeSentences.length > 0) {
      flushActive();
      const overlap = buildOverlapTail(activeSentences, overlapChars);
      // Guard against infinite overlap loops if overlap + sentence still exceeds maxChars
      const overlapJoinedLen = overlap.join(' ').length;
      if (overlapJoinedLen > 0 && overlapJoinedLen + 1 + sentence.length <= maxChars) {
        activeSentences = [...overlap, sentence];
        activeLength = overlapJoinedLen + 1 + sentence.length;
      } else {
        activeSentences = [sentence];
        activeLength = sentence.length;
      }
    } else {
      activeSentences.push(sentence);
      activeLength = candidateLength;
    }
  }

  flushActive();
  return chunks;
}

/**
 * Chunks an array of extracted PDF pages sequentially, preserving each chunk's source page number.
 */
export function chunkPages(
  pages: RagPageContent[],
  options: { maxChars?: number; overlapChars?: number } = {},
): TextChunk[] {
  const allChunks: TextChunk[] = [];
  for (const page of pages) {
    if (!page.text.trim()) continue;
    const pageChunks = chunkText(page.text, {
      ...options,
      pageNumber: page.pageNumber,
      startIndex: allChunks.length,
    }).map((c) => ({
      ...c,
      ...(page.extractionSource ? { extractionSource: page.extractionSource } : {}),
    }));
    allChunks.push(...pageChunks);
  }
  return allChunks;
}
