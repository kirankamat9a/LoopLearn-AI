import type { FlashcardRecord, FlashcardsDeckResponse, GeneratedQuizQuestion } from '@looplearn/shared';

export type FlashcardDeckFilter = 'all' | 'due' | 'missed' | 'bookmarked' | 'mastered';

export function clampDeckIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return Math.max(0, Math.min(index, length - 1));
}

export function stepCardIndex(
  currentIndex: number,
  direction: 'prev' | 'next',
  length: number,
): number {
  if (length <= 0) return 0;
  const safe = clampDeckIndex(currentIndex, length);
  if (direction === 'prev') return Math.max(0, safe - 1);
  return Math.min(length - 1, safe + 1);
}

export function shuffleCardIds(ids: string[], randomFn: () => number = Math.random): string[] {
  const unique = Array.from(new Set(ids));
  for (let i = unique.length - 1; i > 0; i -= 1) {
    const j = Math.floor(randomFn() * (i + 1));
    [unique[i], unique[j]] = [unique[j], unique[i]];
  }
  return unique;
}

export function filterFlashcardsDeck(
  deck: FlashcardsDeckResponse | null,
  filter: FlashcardDeckFilter,
  orderSeed: string[],
): FlashcardRecord[] {
  if (!deck) return [];

  let base: FlashcardRecord[];
  if (filter === 'due') base = deck.dailyRevision.dueToday;
  else if (filter === 'missed') base = deck.dailyRevision.missed;
  else if (filter === 'bookmarked') base = deck.cards.filter((c) => c.bookmarked);
  else if (filter === 'mastered') base = deck.dailyRevision.recentlyMastered;
  else base = deck.cards;

  // Deduplicate by cardId cleanly before applying session ordering
  const deduped: FlashcardRecord[] = [];
  const seen = new Set<string>();
  for (const card of base) {
    if (!seen.has(card.cardId)) {
      seen.add(card.cardId);
      deduped.push(card);
    }
  }

  if (orderSeed.length === 0) return deduped;
  const rank = new Map<string, number>();
  orderSeed.forEach((id, idx) => {
    if (!rank.has(id)) rank.set(id, idx);
  });
  return [...deduped].sort(
    (a, b) => (rank.get(a.cardId) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.cardId) ?? Number.MAX_SAFE_INTEGER),
  );
}

export function resolvePostReviewIndex(
  previousIndex: number,
  reviewedCardId: string,
  nextFilteredCards: FlashcardRecord[],
): number {
  if (nextFilteredCards.length === 0) return 0;
  const remainingIdx = nextFilteredCards.findIndex((c) => c.cardId === reviewedCardId);
  if (remainingIdx === -1) {
    // Card left the active filter bucket (e.g. moved out of Due Today) -> next card shifts into previousIndex
    return clampDeckIndex(previousIndex, nextFilteredCards.length);
  }
  if (remainingIdx < nextFilteredCards.length - 1) {
    return remainingIdx + 1;
  }
  return remainingIdx;
}

export function retainActiveQuestionAnswers(
  questions: GeneratedQuizQuestion[],
  answers: Record<string, string>,
): Record<string, string> {
  const validIds = new Set(questions.map((q) => q.id));
  const cleaned: Record<string, string> = {};
  for (const [qid, val] of Object.entries(answers)) {
    if (validIds.has(qid)) cleaned[qid] = val;
  }
  return cleaned;
}
