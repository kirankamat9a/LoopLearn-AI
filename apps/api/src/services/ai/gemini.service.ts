import type { GeminiConnectionState, ServiceReadiness } from '@looplearn/shared';
import { GoogleGenAI } from '@google/genai';
import { env, isGeminiConfigured } from '../../config/env.js';
import { AppError, ServiceNotConfiguredError } from '../../errors/AppError.js';

let client: GoogleGenAI | null = null;
let inFlightConnectivityCheck: Promise<ServiceReadiness> | null = null;

function getClient(): GoogleGenAI {
  if (!isGeminiConfigured()) {
    throw new ServiceNotConfiguredError('Gemini AI', 'GEMINI_API_KEY');
  }
  if (!client) {
    client = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }
  return client;
}

function isInvalidApiKeyError(message: string): boolean {
  return /API_KEY_INVALID|API key not valid|API key expired|invalid api key|UNAUTHENTICATED|"code":401|"status":401/i.test(
    message,
  );
}

function isModelNotFoundError(message: string): boolean {
  return /"code":404|NOT_FOUND|is not found for API version/i.test(message);
}

async function probeGeminiConnection(apiKey: string): Promise<ServiceReadiness> {
  const checkedAt = new Date().toISOString();
  const trimmedKey = apiKey.trim();

  if (!trimmedKey) {
    return {
      configured: false,
      status: 'unconfigured',
      connectionState: 'missing_key',
      model: env.GEMINI_MODEL,
      checkedAt,
      detail: 'Missing API Key: set GEMINI_API_KEY in apps/api/.env to enable Gemini AI.',
    };
  }

  const probeClient =
    trimmedKey === env.GEMINI_API_KEY.trim()
      ? getClient()
      : new GoogleGenAI({ apiKey: trimmedKey });

  const candidates = getCandidateModels();
  let lastMessage = 'Gemini connectivity check failed.';

  for (const model of candidates) {
    try {
      await probeClient.models.generateContent({
        model,
        contents: 'Ping. Reply with OK.',
        config: {
          maxOutputTokens: 4,
          temperature: 0,
        },
      });

      return {
        configured: true,
        status: 'ready',
        connectionState: 'connected',
        model,
        checkedAt,
        detail: `Connected to live Gemini API (${model}).`,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      lastMessage = message;

      if (isInvalidApiKeyError(message)) {
        return {
          configured: false,
          status: 'degraded',
          connectionState: 'invalid_key',
          model,
          checkedAt,
          detail: 'Invalid API Key: Gemini rejected GEMINI_API_KEY.',
        };
      }

      if (isTransientDemandError(error) || isModelNotFoundError(message)) {
        continue;
      }

      return {
        configured: false,
        status: 'degraded',
        connectionState: 'api_error',
        model,
        checkedAt,
        detail: `API Error: ${message.slice(0, 180)}`,
      };
    }
  }

  const connectionState: GeminiConnectionState = isInvalidApiKeyError(lastMessage)
    ? 'invalid_key'
    : 'api_error';

  return {
    configured: false,
    status: 'degraded',
    connectionState,
    model: env.GEMINI_MODEL,
    checkedAt,
    detail: `API Error: ${lastMessage.slice(0, 180)}`,
  };
}

/**
 * Verifies real connectivity to the Google Gemini API rather than merely
 * checking whether GEMINI_API_KEY is present in the environment.
 */
export async function verifyGeminiConnectivity(apiKeyOverride?: string): Promise<ServiceReadiness> {
  if (apiKeyOverride !== undefined) {
    return probeGeminiConnection(apiKeyOverride);
  }

  if (!inFlightConnectivityCheck) {
    inFlightConnectivityCheck = probeGeminiConnection(env.GEMINI_API_KEY).finally(() => {
      inFlightConnectivityCheck = null;
    });
  }

  return inFlightConnectivityCheck;
}

function getCandidateModels(): string[] {
  const fallbacks = [
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-3.7-flash',
    'gemini-3.8-flash',
  ];
  return Array.from(new Set([env.GEMINI_MODEL, ...fallbacks]));
}

function isTransientDemandError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.includes('"code":503') || msg.includes('UNAVAILABLE') || msg.includes('high demand');
}

export function parseGeminiJson<T>(rawText: string): T {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  const tryParse = (candidate: string): T | null => {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      try {
        // Fix unescaped LaTeX backslashes & trailing commas inside JSON
        const sanitized = candidate
          .replace(/\\(?!["\\/bfnrtu])/g, '\\\\')
          .replace(/,\s*([}\]])/g, '$1');
        return JSON.parse(sanitized) as T;
      } catch {
        return null;
      }
    }
  };

  const direct = tryParse(cleaned);
  if (direct !== null) {
    return direct;
  }

  // Extract outermost JSON object or array if Gemini included commentary
  const objStart = cleaned.indexOf('{');
  const objEnd = cleaned.lastIndexOf('}');
  const arrStart = cleaned.indexOf('[');
  const arrEnd = cleaned.lastIndexOf(']');

  if (objStart !== -1 && objEnd > objStart) {
    const sliced = tryParse(cleaned.slice(objStart, objEnd + 1));
    if (sliced !== null) return sliced;
  }
  if (arrStart !== -1 && arrEnd > arrStart) {
    const sliced = tryParse(cleaned.slice(arrStart, arrEnd + 1));
    if (sliced !== null) return sliced;
  }

  return JSON.parse(cleaned) as T;
}

export async function generateStructuredJson<T>(prompt: string, systemInstruction: string): Promise<T> {
  const ai = getClient();
  const candidates = getCandidateModels();
  let lastError: unknown;

  for (const model of candidates) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const effectiveInstruction =
          attempt === 0
            ? `${systemInstruction}\nIMPORTANT: Inside JSON strings, escape all backslashes as \\\\ (for example \\\\alpha, \\\\theta, \\\\frac).`
            : `${systemInstruction}\nCRITICAL: Return strictly valid RFC-8259 JSON. Double-escape every backslash (\\\\) in LaTeX or avoid raw backslashes.`;

        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction: effectiveInstruction,
            responseMimeType: 'application/json',
            temperature: attempt === 0 ? 0.4 : 0.2,
          },
        });

        const rawText = response.text?.trim();
        if (!rawText) {
          throw new AppError(502, 'GEMINI_EMPTY_RESPONSE', 'Gemini returned an empty response.');
        }

        return parseGeminiJson<T>(rawText);
      } catch (error) {
        lastError = error;
        if (isTransientDemandError(error)) {
          break;
        }
        if (error instanceof SyntaxError && attempt === 0) {
          continue;
        }
        if (error instanceof AppError) {
          throw error;
        }
        const message = error instanceof Error ? error.message : 'Unknown Gemini API error';
        throw new AppError(502, 'GEMINI_REQUEST_FAILED', `Gemini generation failed: ${message}`);
      }
    }
  }

  const message = lastError instanceof Error ? lastError.message : 'All Gemini models temporarily unavailable';
  throw new AppError(503, 'GEMINI_UNAVAILABLE', `Gemini temporarily busy: ${message}`);
}

export const EMBEDDING_DIMENSION = 768;

export type GeminiEmbeddingTaskType = 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY';

export async function embedText(
  text: string,
  options: {
    taskType?: GeminiEmbeddingTaskType;
    outputDimensionality?: number;
  } = {},
): Promise<number[]> {
  const ai = getClient();
  const dimensions = options.outputDimensionality ?? EMBEDDING_DIMENSION;
  const taskType = options.taskType ?? 'RETRIEVAL_QUERY';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await ai.models.embedContent({
        model: env.GEMINI_EMBEDDING_MODEL,
        contents: text,
        config: {
          taskType,
          outputDimensionality: dimensions,
        },
      });

      const values = response.embeddings?.[0]?.values;
      if (!values || values.length === 0) {
        throw new AppError(502, 'GEMINI_EMBEDDING_EMPTY', 'Gemini returned an empty embedding vector.');
      }
      if (values.length !== dimensions) {
        throw new AppError(
          502,
          'GEMINI_EMBEDDING_DIM_MISMATCH',
          `Expected ${dimensions}-dimensional vector, received ${values.length}.`,
        );
      }
      return values;
    } catch (error) {
      if (attempt === 0 && isTransientDemandError(error)) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        continue;
      }
      if (error instanceof AppError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : 'Unknown Gemini embedding error';
      if (/429|RESOURCE_EXHAUSTED|quota/i.test(message)) {
        throw new AppError(429, 'GEMINI_QUOTA_EXCEEDED', `Gemini embedding quota exceeded: ${message}`);
      }
      throw new AppError(502, 'GEMINI_EMBEDDING_FAILED', `Gemini embedding failed: ${message}`);
    }
  }

  throw new AppError(503, 'GEMINI_UNAVAILABLE', 'Gemini embedding model temporarily busy.');
}

export async function embedDocumentChunk(chunkText: string): Promise<number[]> {
  return embedText(chunkText, {
    taskType: 'RETRIEVAL_DOCUMENT',
    outputDimensionality: EMBEDDING_DIMENSION,
  });
}

export async function embedSearchQuery(queryText: string): Promise<number[]> {
  return embedText(queryText, {
    taskType: 'RETRIEVAL_QUERY',
    outputDimensionality: EMBEDDING_DIMENSION,
  });
}

export async function verifyEmbeddingGenerationHealth(): Promise<{
  embeddingModel: ServiceReadiness;
  embeddingGeneration: ServiceReadiness;
}> {
  const checkedAt = new Date().toISOString();

  if (!isGeminiConfigured()) {
    return {
      embeddingModel: {
        configured: false,
        status: 'unconfigured',
        model: env.GEMINI_EMBEDDING_MODEL,
        checkedAt,
        detail: 'Missing GEMINI_API_KEY in apps/api/.env.',
      },
      embeddingGeneration: {
        configured: false,
        status: 'unconfigured',
        model: env.GEMINI_EMBEDDING_MODEL,
        checkedAt,
        detail: 'Embedding generation inactive without GEMINI_API_KEY.',
      },
    };
  }

  try {
    const vector = await embedDocumentChunk('LoopLearn AI vector health probe.');
    const valid = vector.length === EMBEDDING_DIMENSION;

    return {
      embeddingModel: {
        configured: valid,
        status: valid ? 'ready' : 'degraded',
        connectionState: valid ? 'connected' : 'api_error',
        model: env.GEMINI_EMBEDDING_MODEL,
        checkedAt,
        detail: `${env.GEMINI_EMBEDDING_MODEL} connected (${vector.length} dims).`,
      },
      embeddingGeneration: {
        configured: valid,
        status: valid ? 'ready' : 'degraded',
        connectionState: valid ? 'connected' : 'api_error',
        model: env.GEMINI_EMBEDDING_MODEL,
        checkedAt,
        detail: valid
          ? `768-dimensional RETRIEVAL_DOCUMENT vector generated.`
          : `Unexpected embedding dimension: ${vector.length}.`,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const invalidKey = isInvalidApiKeyError(message);

    return {
      embeddingModel: {
        configured: false,
        status: 'degraded',
        connectionState: invalidKey ? 'invalid_key' : 'api_error',
        model: env.GEMINI_EMBEDDING_MODEL,
        checkedAt,
        detail: invalidKey ? 'Invalid API Key for embedding model.' : `Model Error: ${message.slice(0, 140)}`,
      },
      embeddingGeneration: {
        configured: false,
        status: 'degraded',
        connectionState: invalidKey ? 'invalid_key' : 'api_error',
        model: env.GEMINI_EMBEDDING_MODEL,
        checkedAt,
        detail: `Embedding failed: ${message.slice(0, 140)}`,
      },
    };
  }
}

export interface GeminiChatContent {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
}

export async function streamChatWithGemini(options: {
  systemInstruction: string;
  contents: GeminiChatContent[];
  onChunk: (chunkText: string) => void;
  abortSignal?: AbortSignal;
}): Promise<string> {
  const ai = getClient();
  const candidates = getCandidateModels();
  let lastError: unknown;

  for (const model of candidates) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let emittedAny = false;
      try {
        const stream = await ai.models.generateContentStream({
          model,
          contents: options.contents,
          config: {
            systemInstruction: options.systemInstruction,
            temperature: 0.55,
          },
        });

        let fullText = '';
        for await (const chunk of stream) {
          if (options.abortSignal?.aborted) {
            break;
          }
          const delta = chunk.text;
          if (delta) {
            emittedAny = true;
            fullText += delta;
            options.onChunk(delta);
          }
        }
        return fullText;
      } catch (error) {
        lastError = error;
        const msg = error instanceof Error ? error.message : String(error);
        if (!emittedAny && (isTransientDemandError(error) || isModelNotFoundError(msg))) {
          if (isTransientDemandError(error) && attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 450));
            continue;
          }
          break;
        }
        if (error instanceof AppError) {
          throw error;
        }
        if (isTransientDemandError(error)) {
          throw new AppError(503, 'GEMINI_UNAVAILABLE', `Gemini streaming temporarily busy: ${msg}`);
        }
        throw new AppError(502, 'GEMINI_STREAM_FAILED', `Gemini streaming failed: ${msg}`);
      }
    }
  }

  const message = lastError instanceof Error ? lastError.message : 'All Gemini models temporarily unavailable';
  throw new AppError(503, 'GEMINI_UNAVAILABLE', `Gemini streaming temporarily busy: ${message}`);
}

