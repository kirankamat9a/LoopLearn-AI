import crypto from 'node:crypto';
import type {
  DocumentCitation,
  FlashcardItem,
  GenerateNotesRequest,
  GenerateNotesResponse,
  NoteFormatId,
  NoteSectionItem,
  NotesPersonalizationInput,
  RagChunk,
  RegenerateNoteSectionRequest,
  RegenerateNoteSectionResponse,
  StudyNoteDocument,
} from '@looplearn/shared';
import { env } from '../../config/env.js';
import { AppError } from '../../errors/AppError.js';
import { assertOwnership } from '../../middleware/auth.js';
import { getFirestoreClient } from '../firebase/admin.js';
import { semanticVectorSearch } from '../rag/vectorSearch.service.js';
import { vectorStore } from '../rag/vectorStore.js';
import { saveStudentNote } from '../student/notesStorage.service.js';
import { getStudentPerformance, listQuizzes } from '../student/performance.service.js';
import { getStudentProfile } from '../student/profile.service.js';
import { embedSearchQuery, generateStructuredJson } from './gemini.service.js';

const VTU_DIRECTIVE = `VTU Exam-Oriented Notes Mode (Dedicated Exam Preparation):
Structure the notes cleanly into sections tailored for university/VTU written examinations:
1. Important Definitions (precise textbook terminology and formal definitions)
2. Key Concepts & Step-by-Step Explanations (clear breakdown of how and why mechanisms work)
3. Important Diagrams Described in Text (labeled block diagrams or ASCII architecture/flow diagrams in fenced code blocks)
4. Algorithms & Worked Examples (step-by-step pseudocode/equations + worked examples)
5. Short-Answer Questions (3–5 crisp 2–4 mark questions with model answers)
6. Long-Answer Questions (2–3 comprehensive 6–10 mark questions with structured outline answers)
7. Key Points for Quick Revision (last-minute scoring takeaways & common pitfalls)
CRITICAL EXAM INTEGRITY RULE: Never claim any question is "repeated", "most likely", or "guaranteed in exam" unless explicitly verified inside the supplied PDF excerpts.`;

const FORMAT_INSTRUCTIONS: Record<NoteFormatId, string> = {
  'short-revision':
    'Quick Revision Notes: Distill high-leverage bullet points, ultra-concise mental hooks, and rapid last-minute recap sections.',
  detailed:
    'Detailed Study Notes: Comprehensive structured sections covering intuition, mechanisms, derivations, edge cases, and examples.',
  'vtu-exam': VTU_DIRECTIVE,
  'exam-oriented': VTU_DIRECTIVE,
  definitions:
    'Important Definitions: Structured glossary-style sections with crisp formal definitions, intuitive meanings, and distinguishing contrasts.',
  'key-concepts':
    'Key Concepts: Break down the foundational mental models, core building blocks, cause-and-effect chains, and conceptual distinctions.',
  'formula-sheet':
    'Formula Sheet: Group core equations using LaTeX ($...$ inline and $$...$$ display), defining every variable, unit, and applicability condition.',
  'important-questions':
    'Important Questions Mode: Generate high-value short-answer (2-mark) and long-answer (8–10 mark) study questions with model answers grounded in the material. Never claim questions are repeated or guaranteed exam questions unless explicitly stated in the source material.',
  'chapter-summary':
    'Chapter Summary Mode: Synthesize section-by-section narrative summaries, overarching themes, key takeaways, and prerequisite links.',
  'concept-summary':
    'Concept Summaries: Synthesize big-picture conceptual relationships, cause-and-effect chains, and cross-topic takeaways.',
  flashcards:
    'Flashcards Mode: Generate 2 concise overview sections AND 6–10 high-yield active-recall flashcards (clear question/term front, crisp explanation/formula back).',
};

interface GeminiNotesPayload {
  title: string;
  personalizationSummary?: string;
  recommendedRevision?: string[];
  sections: Array<{
    heading: string;
    body: string;
    sourcePages?: number[];
  }>;
  flashcards?: Array<{
    front: string;
    back: string;
    sourcePage?: number;
  }>;
}

interface GeminiRegeneratePayload {
  heading: string;
  body: string;
  sourcePages?: number[];
}

async function resolveStudentPersonalization(
  ownerUid?: string,
  explicit?: NotesPersonalizationInput,
): Promise<NotesPersonalizationInput> {
  const merged: NotesPersonalizationInput = {
    academicLevel: explicit?.academicLevel,
    learningStyle: explicit?.learningStyle,
    weakConcepts: explicit?.weakConcepts ? [...explicit.weakConcepts] : [],
    recentQuizTopics: explicit?.recentQuizTopics ? [...explicit.recentQuizTopics] : [],
  };

  if (!ownerUid || !getFirestoreClient()) {
    return merged;
  }

  try {
    const [profile, perf, quizzes] = await Promise.all([
      getStudentProfile(ownerUid).catch(() => null),
      getStudentPerformance(ownerUid).catch(() => null),
      listQuizzes(ownerUid, 5).catch(() => []),
    ]);

    if (profile) {
      merged.academicLevel =
        merged.academicLevel ||
        [profile.academicYear, profile.department].filter(Boolean).join(' · ') ||
        undefined;
      merged.learningStyle = merged.learningStyle ?? profile.preferredLearningStyle;
    }

    if (perf && perf.weakConcepts.length > 0 && (merged.weakConcepts?.length ?? 0) === 0) {
      merged.weakConcepts = perf.weakConcepts.map((w) => w.topic).slice(0, 6);
    }

    if (quizzes.length > 0 && (merged.recentQuizTopics?.length ?? 0) === 0) {
      merged.recentQuizTopics = quizzes.map((q) => ({
        topic: q.topic,
        accuracy: q.accuracy,
      }));
    }
  } catch {
    // Non-blocking enrichment
  }

  return merged;
}

export async function generateStructuredNotes(
  req: GenerateNotesRequest,
  ownerUid?: string,
): Promise<GenerateNotesResponse> {
  let docTitle: string | undefined;
  let docFileName: string | undefined;
  let validPages = new Set<number>();
  let excerpts: Array<{ pageNumber: number; content: string; score: number; chunkId?: string }> = [];

  if (req.sourceKind === 'pdf') {
    if (!ownerUid) {
      throw new AppError(
        401,
        'AUTH_REQUIRED',
        'Sign in with Firebase Authentication to generate notes from your uploaded PDFs.',
      );
    }
    if (!req.documentId) {
      throw new AppError(400, 'DOCUMENT_REQUIRED', 'Select an uploaded PDF document first.');
    }

    const doc = await vectorStore.getDocumentForUser(req.documentId, ownerUid);
    if (!doc) {
      throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found or access denied.');
    }
    assertOwnership(doc.ownerUid ?? doc.userId, ownerUid, 'document');
    docTitle = doc.title;
    docFileName = doc.fileName ?? `${doc.title}.pdf`;

    const ragQuery = [req.chapter?.trim(), req.focusPrompt?.trim()].filter(Boolean).join(' — ');
    if (ragQuery) {
      try {
        const searchRes = await semanticVectorSearch({
          ownerUid,
          query: ragQuery,
          documentId: req.documentId,
          topK: 10,
          similarityThreshold: 0.2,
        });
        excerpts = searchRes.hits.map((h) => ({
          pageNumber: h.pageNumber,
          content: h.content,
          score: h.score,
          chunkId: h.chunkId,
        }));
      } catch (err) {
        if (err instanceof AppError && err.code === 'VECTOR_INDEX_PENDING') {
          const queryVec = await embedSearchQuery(ragQuery);
          const hits = await vectorStore.searchByEmbedding(queryVec, {
            topK: 10,
            documentId: req.documentId,
            ownerUid,
          });
          excerpts = hits.map((h) => ({
            pageNumber: h.pageNumber,
            content: h.content,
            score: h.score,
            chunkId: h.chunkId,
          }));
        } else {
          throw err;
        }
      }
    }

    if (excerpts.length === 0) {
      const allChunks: RagChunk[] = await vectorStore.getDocumentChunksForUser(
        req.documentId,
        ownerUid,
      );
      const maxSample = 14;
      const sampled =
        allChunks.length <= maxSample
          ? allChunks
          : Array.from({ length: maxSample }, (_, idx) => {
              const i = Math.floor((idx * (allChunks.length - 1)) / (maxSample - 1));
              return allChunks[i];
            });
      excerpts = sampled.map((c) => ({
        pageNumber: c.pageNumber,
        content: c.content,
        score: 1,
        chunkId: c.id,
      }));
    }

    if (excerpts.length === 0) {
      throw new AppError(
        400,
        'EMPTY_DOCUMENT',
        'No indexed text chunks were found for this PDF document.',
      );
    }

    validPages = new Set(excerpts.map((e) => e.pageNumber));
  } else if (!req.topic?.trim() && !req.chapter?.trim()) {
    throw new AppError(400, 'TOPIC_REQUIRED', 'Enter a chapter or topic to generate notes.');
  }

  const personalization = await resolveStudentPersonalization(ownerUid, req.personalization);

  const personalizationContext = [
    personalization.academicLevel ? `Academic Level: ${personalization.academicLevel}` : null,
    personalization.learningStyle ? `Learning Preference: ${personalization.learningStyle}` : null,
    personalization.weakConcepts && personalization.weakConcepts.length > 0
      ? `Weak Concepts to reinforce gently: ${personalization.weakConcepts.join(', ')}`
      : null,
    personalization.recentQuizTopics && personalization.recentQuizTopics.length > 0
      ? `Recent Quiz Scores: ${personalization.recentQuizTopics
          .map((q) => `${q.topic} (${q.accuracy}%)`)
          .join(', ')}`
      : null,
  ]
    .filter(Boolean)
    .join('\n');

  const sourceContext =
    req.sourceKind === 'pdf'
      ? `Grounded PDF Document: "${docFileName}" (${docTitle})${
          req.chapter?.trim() ? `\nTarget Chapter/Topic: "${req.chapter.trim()}"` : ''
        }${req.focusPrompt?.trim() ? `\nFocus Instruction: "${req.focusPrompt.trim()}"` : ''}

Retrieved PDF Excerpts (cite ONLY page numbers shown in [Page X] tags):
${excerpts.map((e) => `[Page ${e.pageNumber}]\n${e.content}`).join('\n\n')}`
      : `Topic / Chapter: "${(req.chapter ?? req.topic ?? '').trim()}"${
          req.focusPrompt?.trim() ? `\nAdditional Focus: "${req.focusPrompt.trim()}"` : ''
        }`;

  const systemInstruction = `You are LoopLearn AI's Intelligent Academic Notes Architect.
Create personalized, structured, publication-grade study notes.

Format Directive:
${FORMAT_INSTRUCTIONS[req.format]}

Student Personalization Context:
${personalizationContext || 'General university / self-directed learner'}

STRICT SOURCE & GROUNDING RULES:
- Use Markdown headings (###), bullet points (- ...), bold key terms (**term**), italics (*...*), and LaTeX math ($...$ inline, $$...$$ display).
- When PDF excerpts are supplied:
  1. Ground facts strictly in the retrieved PDF excerpts. Preserve the original technical meaning.
  2. Cite ONLY page numbers that actually appear in [Page X] tags below. Never invent citations or page numbers.
  3. Clearly distinguish PDF-grounded facts from any clarifying extra examples by prefixing outside examples with "*(Illustrative Example — outside PDF)*".
- When generating from a topic (no PDF), return empty "sourcePages": [].
- Adapt explanation clarity to the student's academic level and weak concepts, and provide 2–3 concise "recommendedRevision" action bullets.

Return strictly valid JSON:
{
  "title": string,
  "personalizationSummary": string (1 sentence explaining how notes were adapted to the student),
  "recommendedRevision": string[] (2-3 actionable revision suggestions),
  "sections": [
    {
      "heading": string,
      "body": string (Markdown + LaTeX),
      "sourcePages": number[]
    }
  ],
  "flashcards": [
    {
      "front": string,
      "back": string,
      "sourcePage": number (optional, only if grounded in PDF)
    }
  ]
}`;

  const aiResult = await generateStructuredJson<GeminiNotesPayload>(
    sourceContext,
    systemInstruction,
  );

  const rawSections = Array.isArray(aiResult.sections) ? aiResult.sections : [];
  const sections: NoteSectionItem[] = (
    rawSections.length > 0
      ? rawSections
      : [
          {
            heading: 'Overview',
            body: aiResult.personalizationSummary || 'Structured study synthesis generated.',
            sourcePages: [],
          },
        ]
  ).map((sec, idx) => {
    const verifiedPages =
      req.sourceKind === 'pdf' && Array.isArray(sec.sourcePages)
        ? Array.from(
            new Set(
              sec.sourcePages.filter((p) => typeof p === 'number' && validPages.has(p)),
            ),
          )
        : [];
    return {
      id: `sec-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
      heading: String(sec.heading || `Section ${idx + 1}`).slice(0, 220),
      body: String(sec.body || '').trim() || '- Key point',
      sourcePages: verifiedPages,
    };
  });

  const flashcards: FlashcardItem[] = (Array.isArray(aiResult.flashcards) ? aiResult.flashcards : [])
    .filter((card) => card && String(card.front ?? '').trim() && String(card.back ?? '').trim())
    .map((card, idx) => ({
      id: `fc-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
      front: String(card.front).trim(),
      back: String(card.back).trim(),
      ...(req.sourceKind === 'pdf' && typeof card.sourcePage === 'number' && validPages.has(card.sourcePage)
        ? { sourcePage: card.sourcePage }
        : {}),
    }));

  const citedPageNumbers = Array.from(
    new Set(sections.flatMap((s) => s.sourcePages)),
  ).sort((a, b) => a - b);

  // If PDF mode returned sections without explicit section sourcePages, anchor from retrieved excerpts
  const finalPages =
    req.sourceKind === 'pdf' && citedPageNumbers.length === 0 && excerpts.length > 0
      ? Array.from(new Set(excerpts.slice(0, 3).map((e) => e.pageNumber))).sort((a, b) => a - b)
      : citedPageNumbers;

  const citations: DocumentCitation[] =
    req.sourceKind === 'pdf'
      ? finalPages.map((pageNum) => {
          const match = excerpts.find((e) => e.pageNumber === pageNum) ?? excerpts[0];
          const textContent = String(match.content ?? '');
          return {
            ...(req.documentId ? { documentId: req.documentId } : {}),
            ...(docFileName ? { fileName: docFileName } : {}),
            ...(docTitle ? { documentTitle: docTitle } : {}),
            ...(match.chunkId ? { chunkId: match.chunkId } : {}),
            pageNumber: pageNum,
            excerpt: textContent.slice(0, 180) + (textContent.length > 180 ? '…' : ''),
            score: Number((match.score ?? 1).toFixed(2)),
          };
        })
      : [];

  const now = new Date().toISOString();
  const topicLabel = (req.topic ?? req.chapter ?? '').trim();
  const note: StudyNoteDocument = {
    noteId: crypto.randomUUID(),
    ...(ownerUid ? { ownerUid, userId: ownerUid } : {}),
    title:
      String(aiResult.title || '').trim() ||
      (req.sourceKind === 'pdf' ? `${docTitle} — Study Notes` : `${topicLabel} — Notes`),
    format: req.format,
    sourceKind: req.sourceKind,
    ...(req.documentId ? { documentId: req.documentId } : {}),
    ...(docTitle ? { documentTitle: docTitle } : {}),
    ...(docFileName ? { fileName: docFileName } : {}),
    ...(topicLabel ? { topic: topicLabel } : {}),
    ...(req.chapter?.trim() ? { chapter: req.chapter.trim() } : {}),
    ...(aiResult.personalizationSummary
      ? { personalizationSummary: String(aiResult.personalizationSummary).slice(0, 580) }
      : {}),
    ...(Array.isArray(aiResult.recommendedRevision) && aiResult.recommendedRevision.length > 0
      ? { recommendedRevision: aiResult.recommendedRevision.map((r) => String(r).slice(0, 280)).slice(0, 4) }
      : {}),
    sections,
    flashcards,
    citations,
    createdAt: now,
    updatedAt: now,
  };

  if (ownerUid) {
    try {
      const saved = await saveStudentNote(ownerUid, note);
      return { note: saved, modelUsed: env.GEMINI_MODEL };
    } catch {
      // Fall back cleanly to returning generated note if Firestore write fails transiently
    }
  }

  return { note, modelUsed: env.GEMINI_MODEL };
}

export async function regenerateNoteSection(
  req: RegenerateNoteSectionRequest,
  ownerUid?: string,
): Promise<RegenerateNoteSectionResponse> {
  let validPages = new Set<number>();
  let ragContext = '';

  if (req.documentId && ownerUid) {
    const doc = await vectorStore.getDocumentForUser(req.documentId, ownerUid);
    if (doc) {
      assertOwnership(doc.ownerUid ?? doc.userId, ownerUid, 'document');
      const query = `${req.sectionHeading} ${req.instruction ?? ''}`.trim();
      const vec = await embedSearchQuery(query);
      const hits = await vectorStore.searchByEmbedding(vec, {
        topK: 4,
        documentId: req.documentId,
        ownerUid,
      });
      validPages = new Set(hits.map((h) => h.pageNumber));
      if (hits.length > 0) {
        ragContext = `Grounded PDF Excerpts (${doc.fileName ?? doc.title}):\n${hits
          .map((h) => `[Page ${h.pageNumber}]\n${h.content}`)
          .join('\n\n')}`;
      }
    }
  }

  const systemInstruction = `You are refining a single section of a student's academic notes.
Format style: ${FORMAT_INSTRUCTIONS[req.format]}
Return strictly valid JSON:
{
  "heading": string,
  "body": string (Markdown bullets, bold terms, $...$ / $$...$$ math),
  "sourcePages": number[] (ONLY page numbers from provided [Page X] excerpts, or [] if none)
}`;

  const prompt = `Note Title: ${req.noteTitle}
Section Heading: ${req.sectionHeading}
Current Content:
${req.currentBody}

Student Refinement Instruction: ${req.instruction?.trim() || 'Improve clarity, precision, and structure.'}

${ragContext}`;

  const result = await generateStructuredJson<GeminiRegeneratePayload>(
    prompt,
    systemInstruction,
  );

  const verifiedPages = Array.isArray(result.sourcePages)
    ? Array.from(new Set(result.sourcePages.filter((p) => validPages.has(p))))
    : [];

  return {
    heading: result.heading || req.sectionHeading,
    body: result.body || req.currentBody,
    sourcePages: verifiedPages,
    modelUsed: env.GEMINI_MODEL,
  };
}
