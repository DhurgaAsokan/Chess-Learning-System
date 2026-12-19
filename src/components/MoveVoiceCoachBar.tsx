import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Pause, Play, RotateCcw, Square, Volume2, VolumeX } from 'lucide-react';
import { apiExplainMove } from '../lib/api';
import { VOICE_LANGUAGE_LABELS } from '../lib/i18n';
import {
  type BrowserSpeechSession,
  claimGlobalVoicePlayback,
  releaseGlobalVoicePlayback,
  startBrowserSpeechSession,
  TTS_VOICES,
} from '../lib/voicePlayback';
import type { MoveExplainResult, SupportedLanguage, TtsVoiceName } from '../types/chess';

export interface MoveTriggerPayload {
  fenBefore: string;
  fenAfter: string;
  from: string;
  to: string;
  promotion?: string;
  actorLabel?: string;
}

interface MoveVoiceCoachBarProps {
  language: SupportedLanguage;
  onLanguageChange?: (lang: SupportedLanguage) => void;
  latestMoveTrigger: MoveTriggerPayload | null;
  compact?: boolean;
}

export function MoveVoiceCoachBar({
  language,
  onLanguageChange,
  latestMoveTrigger,
  compact = false,
}: MoveVoiceCoachBarProps) {
  const [autoVoice, setAutoVoice] = useState(true);
  const [voice, setVoice] = useState<TtsVoiceName>('Kore');
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [result, setResult] = useState<MoveExplainResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const speechRef = useRef<BrowserSpeechSession | null>(null);
  const lastAudioSrcRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastProcessedKeyRef = useRef<string>('');
  const ownerIdRef = useRef<number>(0);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (speechRef.current) {
      speechRef.current.stop();
      speechRef.current = null;
    }
    releaseGlobalVoicePlayback(ownerIdRef.current);
    setPlaying(false);
    setPaused(false);
  }, []);

  const playCurrentAudio = useCallback(
    async (text: string, audioBase64?: string, mimeType?: string) => {
      stopAudio();
      ownerIdRef.current = claimGlobalVoicePlayback(stopAudio);
      if (audioBase64) {
        try {
          const src = `data:${mimeType || 'audio/wav'};base64,${audioBase64}`;
          lastAudioSrcRef.current = src;
          const audio = new Audio(src);
          audioRef.current = audio;
          audio.onended = () => {
            setPlaying(false);
            setPaused(false);
            releaseGlobalVoicePlayback(ownerIdRef.current);
          };
          await audio.play();
          setPlaying(true);
          setPaused(false);
          return;
        } catch {
          // Fall back to browser speech synthesis if autoplay or decode fails
        }
      }
      if (text.trim()) {
        const session = startBrowserSpeechSession({
          text,
          language,
          onEnd: () => {
            speechRef.current = null;
            setPlaying(false);
            setPaused(false);
            releaseGlobalVoicePlayback(ownerIdRef.current);
          },
        });
        if (session) {
          speechRef.current = session;
          setPlaying(true);
          setPaused(false);
        }
      }
    },
    [language, stopAudio],
  );

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopAudio();
    };
  }, [stopAudio]);

  useEffect(() => {
    if (!latestMoveTrigger) return;
    const key = `${latestMoveTrigger.fenBefore}|${latestMoveTrigger.from}${latestMoveTrigger.to}${latestMoveTrigger.promotion || ''}|${language}`;
    if (lastProcessedKeyRef.current === key) return;
    lastProcessedKeyRef.current = key;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    lastAudioSrcRef.current = null;

    void (async () => {
      try {
        const explain = await apiExplainMove(
          {
            ...latestMoveTrigger,
            language,
            voice,
            includeAudio: autoVoice,
          },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setResult(explain);
        if (autoVoice) {
          await playCurrentAudio(explain.explanation, explain.audioBase64, explain.mimeType);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to analyze move right now.');
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    })();
  }, [latestMoveTrigger, language, voice, autoVoice, playCurrentAudio]);

  const handleTogglePlayPause = async () => {
    if (!result) return;
    if (playing) {
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setPlaying(false);
        setPaused(true);
        return;
      }
      if (speechRef.current) {
        speechRef.current.pause();
        setPlaying(false);
        setPaused(true);
        return;
      }
      stopAudio();
      return;
    }

    if (paused) {
      ownerIdRef.current = claimGlobalVoicePlayback(stopAudio);
      if (audioRef.current && audioRef.current.paused && !audioRef.current.ended) {
        try {
          await audioRef.current.play();
          setPlaying(true);
          setPaused(false);
          return;
        } catch {
          // Fall through
        }
      }
      if (speechRef.current && speechRef.current.isPaused()) {
        speechRef.current.resume();
        setPlaying(true);
        setPaused(false);
        return;
      }
    }

    if (lastAudioSrcRef.current) {
      try {
        ownerIdRef.current = claimGlobalVoicePlayback(stopAudio);
        const audio = new Audio(lastAudioSrcRef.current);
        audioRef.current = audio;
        audio.onended = () => {
          setPlaying(false);
          setPaused(false);
          releaseGlobalVoicePlayback(ownerIdRef.current);
        };
        await audio.play();
        setPlaying(true);
        setPaused(false);
        return;
      } catch {
        // Fallback below
      }
    }

    await playCurrentAudio(result.explanation, result.audioBase64, result.mimeType);
  };

  const handleReplay = async () => {
    if (!result) return;
    await playCurrentAudio(result.explanation, result.audioBase64, result.mimeType);
  };

  return (
    <div className="rounded-xl border border-[#CBD5E1] bg-white text-[#0B2545] p-4 space-y-2.5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-[#133C73]">
            Move Voice Coach
          </span>
          {result && (
            <span className="px-2 py-0.5 text-[11px] font-mono font-semibold rounded bg-[#EFF6FF] border border-[#BFDBFE] text-[#133C73]">
              {result.moveQuality} ·{' '}
              {result.mateIn !== null
                ? `M${Math.abs(result.mateIn)}`
                : `${result.evalCp >= 0 ? '+' : ''}${(result.evalCp / 100).toFixed(2)}`}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            const next = !autoVoice;
            setAutoVoice(next);
            if (!next) stopAudio();
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
            autoVoice
              ? 'bg-[#D4AF37] text-[#0B2545] border-[#B58927]'
              : 'bg-[#F8FAFC] text-[#475569] border-[#CBD5E1] hover:border-[#0B2545]'
          }`}
        >
          {autoVoice ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          <span>{autoVoice ? 'Auto Voice On' : 'Auto Voice Off'}</span>
        </button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-[#475569] py-1">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#133C73]" />
          <span>Evaluating move with Stockfish and preparing voice-over...</span>
        </div>
      ) : result ? (
        <p className="text-xs text-[#1E293B] leading-relaxed">{result.explanation}</p>
      ) : (
        <p className="text-xs text-[#64748B]">
          Make any move on the chessboard to see instant Stockfish evaluation and hear voice coaching.
        </p>
      )}

      {error && <p className="text-xs font-medium text-[#B91C1C]">{error}</p>}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => void handleTogglePlayPause()}
          disabled={!result || loading}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#0B2545] text-white text-xs font-semibold hover:bg-[#133C73] disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          {playing ? (
            <Pause className="w-3.5 h-3.5 text-[#D4AF37]" />
          ) : (
            <Play className="w-3.5 h-3.5 text-[#D4AF37]" />
          )}
          <span>{playing ? 'Pause' : paused ? 'Resume' : 'Play'}</span>
        </button>

        <button
          type="button"
          onClick={stopAudio}
          disabled={!playing && !paused}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#F8FAFC] border border-[#CBD5E1] text-[#0B2545] text-xs font-medium hover:border-[#0B2545] disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          <Square className="w-3 h-3 fill-[#0B2545] text-[#0B2545]" />
          <span>Stop</span>
        </button>

        <button
          type="button"
          onClick={() => void handleReplay()}
          disabled={!result || loading}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#F8FAFC] border border-[#CBD5E1] text-[#0B2545] text-xs font-medium hover:border-[#1E40AF] disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5 text-[#B58927]" />
          <span>Replay</span>
        </button>

        {!compact && (
          <select
            aria-label="Voice speaker selection"
            value={voice}
            onChange={(e) => setVoice(e.target.value as TtsVoiceName)}
            className="px-2 py-1.5 text-xs rounded-md bg-[#F8FAFC] border border-[#CBD5E1] text-[#0B2545] focus:outline-none focus:border-[#1E40AF]"
          >
            {TTS_VOICES.map((v) => (
              <option key={v} value={v}>
                Voice: {v}
              </option>
            ))}
          </select>
        )}

        {onLanguageChange && (
          <select
            aria-label="Voice-over language"
            value={language}
            onChange={(e) => onLanguageChange(e.target.value as SupportedLanguage)}
            className="px-2 py-1.5 text-xs rounded-md bg-[#EFF6FF] border border-[#1E40AF]/30 text-[#0B2545] font-semibold focus:outline-none focus:border-[#1E40AF]"
          >
            {(Object.keys(VOICE_LANGUAGE_LABELS) as SupportedLanguage[]).map((lang) => (
              <option key={lang} value={lang}>
                {VOICE_LANGUAGE_LABELS[lang]}
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}
