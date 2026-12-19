import { auth } from './firebase';
import type {
  AnalyzedLessonDraft,
  BotDifficulty,
  EngineEvaluation,
  GameAnalysisSummary,
  MoveExplainResult,
  SupportedLanguage,
  TtsVoiceName,
} from '../types/chess';

const YT_CLIENT_CACHE_PREFIX = 'km_yt_cache_v5:';
const YT_CLIENT_CACHE_TTL_MS = 30 * 60 * 1000;

function extractYoutubeIdClient(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live')) {
        return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function readClientYoutubeCache(url: string): AnalyzedLessonDraft | null {
  try {
    const id = extractYoutubeIdClient(url);
    if (!id) return null;
    const raw = localStorage.getItem(`${YT_CLIENT_CACHE_PREFIX}${id}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { expiresAt: number; lesson: AnalyzedLessonDraft };
    if (!parsed?.lesson || Date.now() > parsed.expiresAt) {
      localStorage.removeItem(`${YT_CLIENT_CACHE_PREFIX}${id}`);
      return null;
    }
    return { ...parsed.lesson, cached: true };
  } catch {
    return null;
  }
}

function writeClientYoutubeCache(url: string, lesson: AnalyzedLessonDraft): void {
  try {
    const id = extractYoutubeIdClient(url);
    if (!id || !lesson.steps || lesson.steps.length === 0) return;
    localStorage.setItem(
      `${YT_CLIENT_CACHE_PREFIX}${id}`,
      JSON.stringify({
        expiresAt: Date.now() + YT_CLIENT_CACHE_TTL_MS,
        lesson,
      }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

async function getAuthHeaders(requireToken = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const currentUser = auth.currentUser;
  if (currentUser) {
    const token = await currentUser.getIdToken();
    headers.Authorization = `Bearer ${token}`;
  } else if (requireToken) {
    throw new Error('Please sign in to save and continue your AI Chess Tutor session.');
  }
  return headers;
}

async function postJson<T>(
  url: string,
  body: unknown,
  requireToken = false,
  signal?: AbortSignal,
): Promise<T> {
  const headers = await getAuthHeaders(requireToken);
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    spokenScript?: string;
  };
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      spokenScript?: string;
    };
    if (data.spokenScript) {
      err.spokenScript = data.spokenScript;
    }
    throw err;
  }
  return data;
}

export async function apiEvaluatePosition(fen: string, depth = 11): Promise<EngineEvaluation> {
  return postJson<EngineEvaluation>('/api/engine/evaluate', { fen, depth }, false);
}

export async function apiGetBotMove(
  fen: string,
  difficulty: BotDifficulty,
): Promise<EngineEvaluation> {
  return postJson<EngineEvaluation>('/api/engine/move', { fen, difficulty }, false);
}

export interface AnalyzeProgressEvent {
  stage: 'extracting' | 'cache_hit' | 'analyzing' | 'structuring' | 'complete' | 'error';
  message?: string;
}

export async function apiAnalyzeContentStream(
  params: {
    mode: 'youtube' | 'pdf' | 'text';
    url?: string;
    pdfBase64?: string;
    fileName?: string;
    text?: string;
    title?: string;
  },
  onProgress?: (event: AnalyzeProgressEvent) => void,
  signal?: AbortSignal,
): Promise<AnalyzedLessonDraft> {
  if (params.mode === 'youtube' && params.url) {
    const cached = readClientYoutubeCache(params.url);
    if (cached) {
      onProgress?.({ stage: 'cache_hit', message: 'Loaded cached analysis instantly.' });
      return cached;
    }
  }

  const headers = await getAuthHeaders(false);
  const res = await fetch('/api/ai/analyze-content-stream', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
    signal,
  });

  if (!res.ok || !res.body) {
    const fallbackData = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(fallbackData.error || `Analysis request failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalLesson: AnalyzedLessonDraft | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n\n');
    buffer = lines.pop() ?? '';

    for (const chunk of lines) {
      const dataLine = chunk
        .split('\n')
        .find((line) => line.startsWith('data:'));
      if (!dataLine) continue;

      const jsonText = dataLine.slice(5).trim();
      if (!jsonText) continue;

      const event = JSON.parse(jsonText) as {
        stage?: AnalyzeProgressEvent['stage'];
        message?: string;
        lesson?: AnalyzedLessonDraft;
        error?: string;
      };

      if (event.stage === 'error') {
        throw new Error(event.error || 'Failed to analyze submitted content.');
      }

      if (event.stage === 'complete' && event.lesson) {
        finalLesson = event.lesson;
        if (params.mode === 'youtube' && params.url) {
          writeClientYoutubeCache(params.url, event.lesson);
        }
        onProgress?.({ stage: 'complete', message: 'Lesson ready.' });
      } else if (event.stage) {
        onProgress?.({ stage: event.stage, message: event.message });
      }
    }
  }

  if (!finalLesson) {
    throw new Error('Analysis stream closed before returning the lesson.');
  }
  return finalLesson;
}

export async function apiAnalyzeContent(params: {
  mode: 'youtube' | 'pdf' | 'text';
  url?: string;
  pdfBase64?: string;
  fileName?: string;
  text?: string;
  title?: string;
  language?: SupportedLanguage;
}): Promise<AnalyzedLessonDraft> {
  if (params.mode === 'youtube' && params.url) {
    const cached = readClientYoutubeCache(params.url);
    if (cached) return cached;
  }
  const lesson = await postJson<AnalyzedLessonDraft>('/api/ai/analyze-content', params, false);
  if (params.mode === 'youtube' && params.url) {
    writeClientYoutubeCache(params.url, lesson);
  }
  return lesson;
}

export async function apiExplainMove(
  params: {
    fenBefore: string;
    fenAfter: string;
    from: string;
    to: string;
    promotion?: string;
    actorLabel?: string;
    language: SupportedLanguage;
    voice?: TtsVoiceName;
    includeAudio?: boolean;
  },
  signal?: AbortSignal,
): Promise<MoveExplainResult> {
  return postJson<MoveExplainResult>('/api/ai/move-explain', params, false, signal);
}

export async function apiAskTutor(params: {
  question: string;
  fen: string;
  pgn?: string;
  language?: SupportedLanguage;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<{
  answer: string;
  voiceSummary: string;
  engineEval: EngineEvaluation;
}> {
  return postJson('/api/ai/tutor', params, true);
}

export async function apiAnalyzeGameWithCoach(params: {
  pgn: string;
  language?: SupportedLanguage;
}): Promise<{
  analysis: GameAnalysisSummary;
  coaching: {
    coachSummary: string;
    trainingFocus: string[];
    voiceSummary: string;
  };
}> {
  return postJson('/api/ai/analyze-coach', params, false);
}

export async function apiGenerateTts(
  params: {
    text: string;
    language: SupportedLanguage;
    voice?: TtsVoiceName;
  },
  signal?: AbortSignal,
): Promise<{ audioBase64: string; mimeType: string }> {
  return postJson('/api/ai/tts', params, false, signal);
}
