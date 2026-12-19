import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Loader2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
} from 'lucide-react';
import { apiGenerateTts } from '../lib/api';
import { VOICE_LANGUAGE_LABELS } from '../lib/i18n';
import {
  type BrowserSpeechSession,
  claimGlobalVoicePlayback,
  releaseGlobalVoicePlayback,
  startBrowserSpeechSession,
  TTS_VOICES,
} from '../lib/voicePlayback';
import type { SupportedLanguage, TtsVoiceName } from '../types/chess';

export interface VoiceSegment {
  title: string;
  text: string;
  stepIndex?: number;
}

interface VoicePlayerProps {
  text?: string;
  segments?: VoiceSegment[];
  language: SupportedLanguage;
  onLanguageChange?: (lang: SupportedLanguage) => void;
  voice?: TtsVoiceName;
  onVoiceChange?: (v: TtsVoiceName) => void;
  onActiveStepChange?: (stepIndex: number) => void;
  showVoiceSelect?: boolean;
  label?: string;
  compact?: boolean;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2] as const;

function splitTextIntoChunks(raw: string, maxChars = 1400): string[] {
  const cleaned = raw.trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const sentences = cleaned.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const s of sentences) {
    if (!s) continue;
    if ((current ? `${current} ${s}` : s).length > maxChars) {
      if (current) {
        chunks.push(current);
        current = s;
      } else {
        chunks.push(s.slice(0, maxChars));
        current = s.slice(maxChars);
      }
    } else {
      current = current ? `${current} ${s}` : s;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function estimateSpeechSeconds(text: string, speed = 1): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(2, (words / 2.45) / Math.max(0.5, speed));
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function VoicePlayer({
  text = '',
  segments,
  language,
  onLanguageChange,
  voice: controlledVoice,
  onVoiceChange,
  onActiveStepChange,
  showVoiceSelect = false,
  label = 'Play Voice-Over',
  compact = false,
}: VoicePlayerProps) {
  const [internalVoice, setInternalVoice] = useState<TtsVoiceName>('Kore');
  const activeVoice = controlledVoice ?? internalVoice;

  const normalizedSegments = useMemo<VoiceSegment[]>(() => {
    if (segments && segments.length > 0) {
      return segments.filter((s) => s.text.trim().length > 0);
    }
    const parts = splitTextIntoChunks(text, 1400);
    return parts.map((chunk, idx) => ({
      title: parts.length > 1 ? `Part ${idx + 1}` : label,
      text: chunk,
    }));
  }, [segments, text, label]);

  const segmentsKey = useMemo(
    () => normalizedSegments.map((s) => `${s.stepIndex ?? 'x'}:${s.title}:${s.text}`).join('||'),
    [normalizedSegments],
  );

  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const playbackSpeedRef = useRef<number>(1);
  playbackSpeedRef.current = playbackSpeed;

  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [activeSegIdx, setActiveSegIdx] = useState(0);
  const [segProgress, setSegProgress] = useState(0);
  const [actualSegDurations, setActualSegDurations] = useState<Record<number, number>>({});
  const [usingFallback, setUsingFallback] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const browserSpeechRef = useRef<BrowserSpeechSession | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const audioCacheRef = useRef<Map<string, Promise<{ audioUrl?: string; spokenScript?: string }>>>(
    new Map(),
  );
  const playbackSessionRef = useRef<number>(0);
  const currentSegIdxRef = useRef<number>(0);
  const ownerIdRef = useRef<number>(0);
  const onStepChangeRef = useRef(onActiveStepChange);
  onStepChangeRef.current = onActiveStepChange;

  const segmentBaseDurations = useMemo(
    () =>
      normalizedSegments.map((seg, idx) => {
        const measured = actualSegDurations[idx];
        return typeof measured === 'number' && measured > 0 ? measured : estimateSpeechSeconds(seg.text, 1);
      }),
    [normalizedSegments, actualSegDurations],
  );

  const totalBaseDuration = useMemo(
    () => segmentBaseDurations.reduce((sum, d) => sum + d, 0),
    [segmentBaseDurations],
  );

  const elapsedBaseDuration = useMemo(() => {
    let sum = 0;
    for (let i = 0; i < activeSegIdx && i < segmentBaseDurations.length; i++) {
      sum += segmentBaseDurations[i];
    }
    const currentDur = segmentBaseDurations[activeSegIdx] ?? 0;
    return sum + currentDur * segProgress;
  }, [activeSegIdx, segProgress, segmentBaseDurations]);

  const overallProgress =
    totalBaseDuration > 0 ? Math.min(1, Math.max(0, elapsedBaseDuration / totalBaseDuration)) : 0;

  const cleanupStreamsOnly = useCallback(() => {
    playbackSessionRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.ontimeupdate = null;
      audioRef.current.onloadedmetadata = null;
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (browserSpeechRef.current) {
      browserSpeechRef.current.stop();
      browserSpeechRef.current = null;
    }
  }, []);

  const stopAll = useCallback(
    (resetPosition = true) => {
      cleanupStreamsOnly();
      releaseGlobalVoicePlayback(ownerIdRef.current);
      setPlaying(false);
      setPaused(false);
      setLoading(false);
      if (resetPosition) {
        currentSegIdxRef.current = 0;
        setActiveSegIdx(0);
        setSegProgress(0);
      }
    },
    [cleanupStreamsOnly],
  );

  useEffect(() => {
    return () => {
      cleanupStreamsOnly();
      releaseGlobalVoicePlayback(ownerIdRef.current);
    };
  }, [cleanupStreamsOnly]);

  useEffect(() => {
    stopAll(true);
    setUsingFallback(false);
    setError(null);
    setActualSegDurations({});
  }, [segmentsKey, language, activeVoice, stopAll]);

  const fetchSegmentAudio = useCallback(
    (
      segText: string,
      signal?: AbortSignal,
    ): Promise<{ audioUrl?: string; spokenScript?: string; aborted?: boolean }> => {
      const cacheKey = `${language}:${activeVoice}:${segText}`;
      const existing = audioCacheRef.current.get(cacheKey);
      if (existing) return existing;

      const promise = apiGenerateTts(
        {
          text: segText,
          language,
          voice: activeVoice,
        },
        signal,
      )
        .then((res) => ({
          audioUrl: `data:${res.mimeType || 'audio/wav'};base64,${res.audioBase64}`,
        }))
        .catch((err) => {
          if ((err as Error)?.name === 'AbortError') {
            audioCacheRef.current.delete(cacheKey);
            return { aborted: true };
          }
          const spokenScript =
            err &&
            typeof err === 'object' &&
            'spokenScript' in err &&
            typeof (err as { spokenScript?: unknown }).spokenScript === 'string'
              ? (err as { spokenScript: string }).spokenScript
              : segText;
          return { spokenScript };
        });

      audioCacheRef.current.set(cacheKey, promise);
      return promise;
    },
    [language, activeVoice],
  );

  const playFromSegment = useCallback(
    async (idx: number, sessionId: number, initialRatio = 0) => {
      if (sessionId !== playbackSessionRef.current) return;
      if (idx < 0 || idx >= normalizedSegments.length) {
        stopAll(true);
        return;
      }

      const seg = normalizedSegments[idx];
      currentSegIdxRef.current = idx;
      setActiveSegIdx(idx);
      setSegProgress(initialRatio);
      setPaused(false);
      if (typeof seg.stepIndex === 'number') {
        onStepChangeRef.current?.(seg.stepIndex);
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setLoading(true);
      const resolved = await fetchSegmentAudio(seg.text, controller.signal);
      if (sessionId !== playbackSessionRef.current || controller.signal.aborted || resolved.aborted) {
        return;
      }
      setLoading(false);

      const nextSeg = normalizedSegments[idx + 1];
      if (nextSeg) {
        void fetchSegmentAudio(nextSeg.text);
      }

      const startFallback = (speechText: string, startRatio = initialRatio) => {
        if (sessionId !== playbackSessionRef.current) return;
        if (browserSpeechRef.current) {
          browserSpeechRef.current.stop();
          browserSpeechRef.current = null;
        }
        const session = startBrowserSpeechSession({
          text: speechText,
          language,
          rate: playbackSpeedRef.current,
          startRatio,
          onProgress: (ratio) => {
            if (sessionId === playbackSessionRef.current) {
              setSegProgress(ratio);
            }
          },
          onEnd: () => {
            if (sessionId !== playbackSessionRef.current) return;
            browserSpeechRef.current = null;
            void playFromSegment(idx + 1, sessionId, 0);
          },
        });
        if (session) {
          browserSpeechRef.current = session;
          setUsingFallback(true);
          setPlaying(true);
          setPaused(false);
        } else {
          setError('Voice playback could not start in this browser.');
          setPlaying(false);
        }
      };

      if (resolved.audioUrl) {
        try {
          if (audioRef.current) {
            audioRef.current.onended = null;
            audioRef.current.onerror = null;
            audioRef.current.ontimeupdate = null;
            audioRef.current.onloadedmetadata = null;
            audioRef.current.pause();
          }
          const audio = new Audio(resolved.audioUrl);
          audio.playbackRate = playbackSpeedRef.current;
          audioRef.current = audio;

          audio.onloadedmetadata = () => {
            if (sessionId !== playbackSessionRef.current) return;
            if (Number.isFinite(audio.duration) && audio.duration > 0) {
              setActualSegDurations((prev) => ({ ...prev, [idx]: audio.duration }));
              if (initialRatio > 0 && initialRatio < 0.98) {
                audio.currentTime = audio.duration * initialRatio;
              }
            }
          };

          audio.ontimeupdate = () => {
            if (sessionId !== playbackSessionRef.current) return;
            if (Number.isFinite(audio.duration) && audio.duration > 0) {
              setSegProgress(Math.min(1, audio.currentTime / audio.duration));
            }
          };

          audio.onended = () => {
            if (sessionId !== playbackSessionRef.current) return;
            void playFromSegment(idx + 1, sessionId, 0);
          };

          audio.onerror = () => {
            if (sessionId !== playbackSessionRef.current) return;
            startFallback(seg.text, initialRatio);
          };

          setUsingFallback(false);
          await audio.play();
          if (sessionId !== playbackSessionRef.current) {
            audio.pause();
            return;
          }
          setPlaying(true);
          setPaused(false);
          return;
        } catch {
          // Fall through cleanly to browser fallback
        }
      }

      startFallback(resolved.spokenScript || seg.text, initialRatio);
    },
    [normalizedSegments, fetchSegmentAudio, language, stopAll],
  );

  const handleTogglePlay = async (forceReplay = false) => {
    setError(null);
    if (normalizedSegments.length === 0) return;

    if (!forceReplay && playing) {
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setPlaying(false);
        setPaused(true);
        return;
      }
      if (browserSpeechRef.current) {
        browserSpeechRef.current.pause();
        setPlaying(false);
        setPaused(true);
        return;
      }
    }

    ownerIdRef.current = claimGlobalVoicePlayback(() => stopAll(true));

    if (!forceReplay && paused) {
      if (audioRef.current && audioRef.current.paused && !audioRef.current.ended) {
        try {
          audioRef.current.playbackRate = playbackSpeedRef.current;
          await audioRef.current.play();
          setPlaying(true);
          setPaused(false);
          return;
        } catch {
          // Restart segment from ratio below
        }
      }
      if (browserSpeechRef.current && browserSpeechRef.current.isPaused()) {
        browserSpeechRef.current.setRate(playbackSpeedRef.current);
        browserSpeechRef.current.resume();
        setPlaying(true);
        setPaused(false);
        return;
      }
    }

    cleanupStreamsOnly();
    const sessionId = ++playbackSessionRef.current;
    const startIdx = forceReplay ? 0 : currentSegIdxRef.current;
    const startRatio = forceReplay ? 0 : segProgress;
    await playFromSegment(startIdx, sessionId, startRatio);
  };

  const handleJumpSegment = (targetIdx: number) => {
    if (targetIdx < 0 || targetIdx >= normalizedSegments.length) return;
    setError(null);
    ownerIdRef.current = claimGlobalVoicePlayback(() => stopAll(true));
    cleanupStreamsOnly();
    const sessionId = ++playbackSessionRef.current;
    void playFromSegment(targetIdx, sessionId, 0);
  };

  const handleSpeedChange = (nextSpeed: number) => {
    setPlaybackSpeed(nextSpeed);
    playbackSpeedRef.current = nextSpeed;
    if (audioRef.current) {
      audioRef.current.playbackRate = nextSpeed;
    }
    if (browserSpeechRef.current) {
      browserSpeechRef.current.setRate(nextSpeed);
    }
  };

  const handleSeekBarClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (totalBaseDuration <= 0 || normalizedSegments.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickRatio = Math.max(0, Math.min(0.995, (e.clientX - rect.left) / rect.width));
    const targetSec = clickRatio * totalBaseDuration;

    let acc = 0;
    let targetIdx = 0;
    let localRatio = 0;
    for (let i = 0; i < segmentBaseDurations.length; i++) {
      const dur = segmentBaseDurations[i];
      if (targetSec <= acc + dur || i === segmentBaseDurations.length - 1) {
        targetIdx = i;
        localRatio = dur > 0 ? Math.max(0, Math.min(0.98, (targetSec - acc) / dur)) : 0;
        break;
      }
      acc += dur;
    }

    if (playing && targetIdx === activeSegIdx) {
      if (audioRef.current && Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0) {
        audioRef.current.currentTime = audioRef.current.duration * localRatio;
        setSegProgress(localRatio);
        return;
      }
      if (browserSpeechRef.current) {
        browserSpeechRef.current.seekRatio(localRatio);
        setSegProgress(localRatio);
        return;
      }
    }

    ownerIdRef.current = claimGlobalVoicePlayback(() => stopAll(true));
    cleanupStreamsOnly();
    const sessionId = ++playbackSessionRef.current;
    void playFromSegment(targetIdx, sessionId, localRatio);
  };

  const hasMultipleSegments = normalizedSegments.length > 1;
  const activeSegment = normalizedSegments[activeSegIdx];
  const displayElapsed = elapsedBaseDuration / playbackSpeed;
  const displayTotal = totalBaseDuration / playbackSpeed;
  const isActiveOrPaused = playing || paused || loading || activeSegIdx > 0 || segProgress > 0;

  return (
    <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3 space-y-2.5 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleTogglePlay(false)}
          disabled={normalizedSegments.length === 0}
          className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-lg border border-[#B58927] bg-[#D4AF37] text-[#0B2545] text-xs font-bold hover:bg-[#E2C258] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0B2545]" />
          ) : playing ? (
            <Pause className="w-3.5 h-3.5 text-[#0B2545]" />
          ) : (
            <Volume2 className="w-3.5 h-3.5 text-[#0B2545]" />
          )}
          <span>
            {loading ? 'Preparing...' : playing ? 'Pause' : paused ? 'Resume' : label}
          </span>
          {!loading && !playing && <Play className="w-3 h-3 text-[#0B2545]" />}
        </button>

        <button
          type="button"
          onClick={() => stopAll(true)}
          disabled={!isActiveOrPaused}
          title="Stop voice-over"
          aria-label="Stop voice-over"
          className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-[#0B2545] text-xs font-semibold hover:border-[#0B2545] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
        >
          <Square className="w-3 h-3 fill-[#0B2545] text-[#0B2545]" />
          {!compact && <span>Stop</span>}
        </button>

        {hasMultipleSegments && (
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleJumpSegment(activeSegIdx - 1)}
              disabled={activeSegIdx <= 0}
              title="Previous section"
              aria-label="Previous section"
              className="inline-flex items-center justify-center min-h-[36px] w-8 rounded-lg border border-[#CBD5E1] bg-white text-[#0B2545] hover:border-[#1E40AF] disabled:opacity-40 transition-colors"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleJumpSegment(activeSegIdx + 1)}
              disabled={activeSegIdx >= normalizedSegments.length - 1}
              title="Next section"
              aria-label="Next section"
              className="inline-flex items-center justify-center min-h-[36px] w-8 rounded-lg border border-[#CBD5E1] bg-white text-[#0B2545] hover:border-[#1E40AF] disabled:opacity-40 transition-colors"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => void handleTogglePlay(true)}
          disabled={normalizedSegments.length === 0}
          title="Replay from start"
          className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-[#0B2545] text-xs font-semibold hover:border-[#1E40AF] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5 text-[#B58927]" />
          {!compact && <span>Replay</span>}
        </button>

        <select
          aria-label="Playback speed"
          value={playbackSpeed}
          onChange={(e) => handleSpeedChange(Number(e.target.value))}
          className="min-h-[36px] px-2 py-1 text-xs font-semibold rounded-lg border border-[#CBD5E1] bg-white text-[#0B2545] focus:outline-none focus:border-[#1E40AF]"
        >
          {SPEED_OPTIONS.map((spd) => (
            <option key={spd} value={spd}>
              {spd}x
            </option>
          ))}
        </select>

        {onLanguageChange && (
          <select
            aria-label="Voice-over language"
            value={language}
            onChange={(e) => onLanguageChange(e.target.value as SupportedLanguage)}
            className="min-h-[36px] px-2.5 py-1 text-xs font-semibold rounded-lg border border-[#1E40AF]/30 bg-[#EFF6FF] text-[#0B2545] focus:outline-none focus:border-[#1E40AF]"
          >
            {(Object.keys(VOICE_LANGUAGE_LABELS) as SupportedLanguage[]).map((lang) => (
              <option key={lang} value={lang}>
                {VOICE_LANGUAGE_LABELS[lang]}
              </option>
            ))}
          </select>
        )}

        {showVoiceSelect && (
          <select
            aria-label="Select AI voice"
            value={activeVoice}
            onChange={(e) => {
              const val = e.target.value as TtsVoiceName;
              if (onVoiceChange) onVoiceChange(val);
              else setInternalVoice(val);
            }}
            className="min-h-[36px] px-2.5 py-1 text-xs font-medium rounded-lg border border-[#CBD5E1] bg-white text-[#0B2545] focus:outline-none focus:border-[#1E40AF]"
          >
            {TTS_VOICES.map((v) => (
              <option key={v} value={v}>
                Voice: {v}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Progress Bar & Active Section Sync */}
      <div className="space-y-1.5">
        <div
          role="slider"
          aria-label="Voice playback progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(overallProgress * 100)}
          tabIndex={0}
          onClick={handleSeekBarClick}
          className="h-2 w-full rounded-full bg-[#E2E8F0] overflow-hidden cursor-pointer relative"
        >
          <div
            className="h-full bg-gradient-to-r from-[#133C73] to-[#D4AF37] transition-[width] duration-150"
            style={{ width: `${Math.round(overallProgress * 100)}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-[#475569]">
          <span className="truncate font-medium">
            {isActiveOrPaused && activeSegment ? (
              <>
                <span className="font-bold text-[#0B2545]">
                  {hasMultipleSegments
                    ? `Part ${activeSegIdx + 1}/${normalizedSegments.length}: `
                    : 'Now Playing: '}
                </span>
                {activeSegment.title}
                {usingFallback ? ' · Browser Voice' : ''}
              </>
            ) : (
              <span>
                {hasMultipleSegments
                  ? `Ready · ${normalizedSegments.length} structured lesson parts`
                  : 'Ready for clear multi-language chess narration'}
              </span>
            )}
          </span>
          <span className="font-mono text-[#0B2545] font-semibold shrink-0 tabular-nums">
            {formatClock(displayElapsed)} / {formatClock(displayTotal)}
          </span>
        </div>
      </div>

      {error && <p className="text-xs font-medium text-[#B91C1C]">{error}</p>}
    </div>
  );
}
