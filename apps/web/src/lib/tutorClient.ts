import type {
  ApiErrorPayload,
  TutorAnswerEnrichment,
  TutorHistoryResponse,
  TutorNewConversationResponse,
  TutorStreamRequest,
} from '@looplearn/shared';
import { ApiRequestError } from './apiClient';
import { getCurrentIdToken } from './firebase';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

function getTutorSessionId(): string {
  try {
    const key = 'looplearn.tutor.session';
    let id = window.sessionStorage.getItem(key);
    if (!id) {
      id = `ses-${Math.random().toString(36).slice(2, 10)}`;
      window.sessionStorage.setItem(key, id);
    }
    return id;
  } catch {
    return 'ses-default';
  }
}

async function buildTutorHeaders(): Promise<Record<string, string>> {
  const token = await getCurrentIdToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-session-id': getTutorSessionId(),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function fetchTutorHistory(conversationId?: string): Promise<TutorHistoryResponse> {
  const headers = await buildTutorHeaders();
  const query = conversationId ? `?conversationId=${encodeURIComponent(conversationId)}` : '';
  const response = await fetch(`${API_BASE}/api/ai/tutor/history${query}`, { headers });
  if (!response.ok) {
    throw new Error(`Failed to fetch tutor history (${response.status})`);
  }
  return (await response.json()) as TutorHistoryResponse;
}

export async function createNewTutorConversation(): Promise<TutorNewConversationResponse> {
  const headers = await buildTutorHeaders();
  const response = await fetch(`${API_BASE}/api/ai/tutor/conversations/new`, {
    method: 'POST',
    headers,
  });
  if (!response.ok) {
    throw new Error(`Failed to create new tutor conversation (${response.status})`);
  }
  return (await response.json()) as TutorNewConversationResponse;
}

export interface StreamTutorCallbacks {
  onContext?: (info: { ragCount: number; model: string }) => void;
  onDelta: (text: string) => void;
  onEnrichment: (enrichment: TutorAnswerEnrichment) => void;
  onDone?: () => void;
}

export async function streamTutorTurn(
  payload: TutorStreamRequest,
  callbacks: StreamTutorCallbacks,
  signal?: AbortSignal,
): Promise<void> {
  const headers = await buildTutorHeaders();

  const response = await fetch(`${API_BASE}/api/ai/tutor/stream`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    let errPayload: ApiErrorPayload | null = null;
    try {
      errPayload = (await response.json()) as ApiErrorPayload;
    } catch {
      errPayload = null;
    }
    throw new ApiRequestError(
      response.status,
      errPayload?.error?.code ?? 'HTTP_ERROR',
      errPayload?.error?.message ?? `Tutor request failed (${response.status})`,
      errPayload?.error?.hint,
    );
  }

  if (!response.body) {
    throw new Error('Streaming response body unavailable.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const processEventBlock = (block: string) => {
    const lines = block.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n');
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      return;
    }

    if (eventName === 'context') {
      callbacks.onContext?.(parsed as { ragCount: number; model: string });
    } else if (eventName === 'delta') {
      const text = (parsed as { text?: string }).text;
      if (text) callbacks.onDelta(text);
    } else if (eventName === 'enrichment') {
      callbacks.onEnrichment(parsed as TutorAnswerEnrichment);
    } else if (eventName === 'error') {
      const errObj = parsed as { code?: string; message?: string };
      throw new ApiRequestError(
        502,
        errObj.code ?? 'STREAM_ERROR',
        errObj.message ?? 'Gemini stream encountered an error.',
      );
    } else if (eventName === 'done') {
      callbacks.onDone?.();
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';

    for (const block of blocks) {
      if (block.trim()) {
        processEventBlock(block);
      }
    }
  }

  if (buffer.trim()) {
    processEventBlock(buffer);
  }
}
