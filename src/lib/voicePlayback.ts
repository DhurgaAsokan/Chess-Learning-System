import type { SupportedLanguage, TtsVoiceName } from '../types/chess';

export const TTS_VOICES: TtsVoiceName[] = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];

// Global active voice stream coordinator: guarantees only one audio stream plays at a time
type ActiveStopCallback = () => void;
let activeOwnerId = 0;
let activeStopCallback: ActiveStopCallback | null = null;

export function claimGlobalVoicePlayback(onPreempted: ActiveStopCallback): number {
  activeOwnerId += 1;
  const ownerId = activeOwnerId;
  if (activeStopCallback && activeStopCallback !== onPreempted) {
    try {
      activeStopCallback();
    } catch {
      // Ignore cleanup errors from previous owner
    }
  }
  activeStopCallback = onPreempted;
  return ownerId;
}

export function releaseGlobalVoicePlayback(ownerId: number): void {
  if (ownerId === activeOwnerId) {
    activeStopCallback = null;
  }
}

export function stopAllActiveVoicePlayback(): void {
  activeOwnerId += 1;
  const cb = activeStopCallback;
  activeStopCallback = null;
  if (cb) {
    try {
      cb();
    } catch {
      // Ignore cleanup error
    }
  }
  stopBrowserSpeech();
}

let speechSessionId = 0;
let keepAliveTimer: number | null = null;

function clearKeepAlive(): void {
  if (keepAliveTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
}

export function splitSpeechSentences(raw: string, maxChars = 165): string[] {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const sentences = cleaned.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const s of sentences) {
    if (!s) continue;
    if (s.length > maxChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const subParts = s.split(/(?<=[,;:])\s+/);
      for (const sub of subParts) {
        if ((current ? `${current} ${sub}` : sub).length > maxChars) {
          if (current) chunks.push(current);
          current = sub.slice(0, maxChars);
        } else {
          current = current ? `${current} ${sub}` : sub;
        }
      }
    } else if ((current ? `${current} ${s}` : s).length > maxChars) {
      chunks.push(current);
      current = s;
    } else {
      current = current ? `${current} ${s}` : s;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

export interface BrowserSpeechSession {
  pause: () => void;
  resume: () => void;
  stop: () => void;
  setRate: (rate: number) => void;
  seekRatio: (ratio: number) => void;
  isPaused: () => boolean;
}

export function startBrowserSpeechSession(params: {
  text: string;
  language: SupportedLanguage;
  rate?: number;
  startRatio?: number;
  onProgress?: (ratio: number) => void;
  onEnd?: () => void;
}): BrowserSpeechSession | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    params.onEnd?.();
    return null;
  }

  const parts = splitSpeechSentences(params.text, 165);
  if (parts.length === 0) {
    params.onEnd?.();
    return null;
  }

  const activeSession = ++speechSessionId;
  let currentRate = Math.max(0.5, Math.min(2.5, params.rate ?? 1));
  let currentIdx = Math.min(
    parts.length - 1,
    Math.max(0, Math.floor((params.startRatio ?? 0) * parts.length)),
  );
  let paused = false;
  let stopped = false;

  clearKeepAlive();
  window.speechSynthesis.cancel();

  keepAliveTimer = window.setInterval(() => {
    if (stopped || activeSession !== speechSessionId) {
      clearKeepAlive();
      return;
    }
    if (!paused && window.speechSynthesis.speaking && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
  }, 6000);

  const speakAt = (idx: number) => {
    if (stopped || paused || activeSession !== speechSessionId) return;
    if (idx >= parts.length) {
      clearKeepAlive();
      params.onProgress?.(1);
      params.onEnd?.();
      return;
    }
    currentIdx = idx;
    params.onProgress?.(idx / parts.length);

    const utterance = new SpeechSynthesisUtterance(parts[idx]);
    utterance.lang =
      params.language === 'ta' ? 'ta-IN' : params.language === 'thanglish' ? 'en-IN' : 'en-US';
    utterance.rate = currentRate;
    utterance.onend = () => {
      if (stopped || paused || activeSession !== speechSessionId) return;
      speakAt(idx + 1);
    };
    utterance.onerror = () => {
      if (stopped || paused || activeSession !== speechSessionId) return;
      speakAt(idx + 1);
    };
    window.speechSynthesis.speak(utterance);
  };

  speakAt(currentIdx);

  return {
    pause: () => {
      if (stopped || paused || activeSession !== speechSessionId) return;
      paused = true;
      window.speechSynthesis.cancel();
    },
    resume: () => {
      if (stopped || !paused || activeSession !== speechSessionId) return;
      paused = false;
      speakAt(currentIdx);
    },
    stop: () => {
      stopped = true;
      paused = false;
      if (activeSession === speechSessionId) {
        speechSessionId += 1;
      }
      clearKeepAlive();
      window.speechSynthesis.cancel();
    },
    setRate: (rate: number) => {
      currentRate = Math.max(0.5, Math.min(2.5, rate));
      if (!stopped && !paused && activeSession === speechSessionId) {
        window.speechSynthesis.cancel();
        speakAt(currentIdx);
      }
    },
    seekRatio: (ratio: number) => {
      const clamped = Math.max(0, Math.min(0.999, ratio));
      currentIdx = Math.min(parts.length - 1, Math.floor(clamped * parts.length));
      params.onProgress?.(currentIdx / parts.length);
      if (!stopped && !paused && activeSession === speechSessionId) {
        window.speechSynthesis.cancel();
        speakAt(currentIdx);
      }
    },
    isPaused: () => paused,
  };
}

export function speakWithBrowserFallback(
  text: string,
  language: SupportedLanguage,
  onEnd?: () => void,
  rate = 1,
): boolean {
  const session = startBrowserSpeechSession({
    text,
    language,
    rate,
    onEnd,
  });
  return session !== null;
}

export function stopBrowserSpeech(): void {
  speechSessionId += 1;
  clearKeepAlive();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}
