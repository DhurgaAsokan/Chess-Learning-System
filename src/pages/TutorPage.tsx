import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Chess } from 'chess.js';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RotateCcw,
  Send,
} from 'lucide-react';
import { ChessBoardWidget } from '../components/ChessBoardWidget';
import { MoveVoiceCoachBar, type MoveTriggerPayload } from '../components/MoveVoiceCoachBar';
import { VoicePlayer } from '../components/VoicePlayer';
import { useAuth } from '../context/AuthContext';
import { apiAskTutor, apiEvaluatePosition } from '../lib/api';
import {
  appendTutorTurn,
  createBookmark,
  createTutorSessionWithFirstTurn,
  fetchTutorMessages,
  fetchTutorSessions,
} from '../lib/firebase';
import { UI_COPY, VOICE_LANGUAGE_LABELS } from '../lib/i18n';
import type { EngineEvaluation, SupportedLanguage, TutorSession } from '../types/chess';

const SAMPLE_POSITIONS = [
  {
    label: 'Starting Position',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  },
  {
    label: 'Sicilian Najdorf',
    fen: 'rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 6',
  },
  {
    label: 'Fried Liver Attack',
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p1N1/2B1P3/8/PPPP1PPP/RNBQK2R b KQkq - 5 4',
  },
];

interface ChatItem {
  role: 'user' | 'assistant';
  content: string;
  voiceSummary?: string;
  bestMove?: string;
}

export function TutorPage() {
  const { user, authReady, language, setLanguage } = useAuth();
  const location = useLocation();

  const [fen, setFen] = useState<string>(() => {
    const paramFen = new URLSearchParams(location.search).get('fen');
    if (paramFen) {
      try {
        return new Chess(paramFen).fen();
      } catch {
        // fallback
      }
    }
    return SAMPLE_POSITIONS[0].fen;
  });
  const [fenInput, setFenInput] = useState(fen);
  const [pgnInput, setPgnInput] = useState('');
  const [pgnFens, setPgnFens] = useState<string[]>([]);
  const [pgnCursor, setPgnCursor] = useState(0);

  const [engineEval, setEngineEval] = useState<EngineEvaluation | null>(null);
  const [evalLoading, setEvalLoading] = useState(false);

  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sessions, setSessions] = useState<TutorSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [bookmarkMsg, setBookmarkMsg] = useState<string | null>(null);
  const [latestMoveTrigger, setLatestMoveTrigger] = useState<MoveTriggerPayload | null>(null);

  const runEvaluation = useCallback(async (targetFen: string) => {
    setEvalLoading(true);
    try {
      const ev = await apiEvaluatePosition(targetFen, 11);
      setEngineEval(ev);
    } catch (err) {
      console.error('Eval error:', err);
    } finally {
      setEvalLoading(false);
    }
  }, []);

  useEffect(() => {
    setFenInput(fen);
    void runEvaluation(fen);
  }, [fen, runEvaluation]);

  useEffect(() => {
    if (!authReady || !user) {
      setSessions([]);
      return;
    }
    void (async () => {
      try {
        const list = await fetchTutorSessions(user.uid);
        setSessions(list);
        const sessionParam = new URLSearchParams(location.search).get('sessionId');
        if (sessionParam) {
          const found = list.find((s) => s.id === sessionParam);
          if (found) {
            setActiveSessionId(found.id);
            setFen(found.fen);
            const msgs = await fetchTutorMessages(user.uid, found.id);
            setMessages(
              msgs.map((m) => ({
                role: m.role,
                content: m.content,
                voiceSummary: m.content,
                bestMove: m.bestMove,
              })),
            );
          }
        }
      } catch (err) {
        console.error('Failed to load tutor sessions:', err);
      }
    })();
  }, [authReady, user, location.search]);

  const handleOpenSession = async (session: TutorSession) => {
    if (!user) return;
    setActiveSessionId(session.id);
    setFen(session.fen);
    try {
      const msgs = await fetchTutorMessages(user.uid, session.id);
      setMessages(
        msgs.map((m) => ({
          role: m.role,
          content: m.content,
          voiceSummary: m.content,
          bestMove: m.bestMove,
        })),
      );
    } catch (err) {
      console.error('Failed to load session messages:', err);
    }
  };

  const handleApplyFen = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const validated = new Chess(fenInput.trim()).fen();
      setPgnFens([]);
      setFen(validated);
    } catch {
      setError('Invalid FEN string. Please verify all 8 ranks and piece letters.');
    }
  };

  const handleApplyPgn = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = pgnInput.trim();
    if (!trimmed) {
      setError('Paste PGN notation first.');
      return;
    }
    try {
      const game = new Chess();
      game.loadPgn(trimmed);
      const history = game.history();
      const replay = new Chess();
      const fens = [replay.fen()];
      for (const san of history) {
        replay.move(san);
        fens.push(replay.fen());
      }
      setPgnFens(fens);
      setPgnCursor(fens.length - 1);
      setFen(fens[fens.length - 1]);
    } catch {
      setError('Could not parse PGN. Check move spelling and turn order.');
    }
  };

  const handleSendQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = question.trim();
    if (!trimmed) return;
    if (!user) {
      setError('Please sign in to chat with the AI Chess Tutor.');
      return;
    }

    const nextHistory = [...messages, { role: 'user' as const, content: trimmed }];
    setMessages(nextHistory);
    setQuestion('');
    setAsking(true);

    try {
      const res = await apiAskTutor({
        question: trimmed,
        fen,
        pgn: pgnInput.trim() || undefined,
        history: messages.map((m) => ({ role: m.role, content: m.content })),
      });
      setEngineEval(res.engineEval);

      const assistantItem: ChatItem = {
        role: 'assistant',
        content: res.answer,
        voiceSummary: res.voiceSummary,
        bestMove: res.engineEval.bestMoveSan,
      };
      const updatedMsgs = [...nextHistory, assistantItem];
      setMessages(updatedMsgs);

      if (!activeSessionId) {
        const sid = await createTutorSessionWithFirstTurn(user.uid, {
          title: trimmed.slice(0, 60),
          fen,
          language,
          userQuestion: trimmed,
          assistantAnswer: res.answer,
          bestMove: res.engineEval.bestMoveSan,
        });
        setActiveSessionId(sid);
      } else {
        await appendTutorTurn(user.uid, activeSessionId, {
          fen,
          language,
          userQuestion: trimmed,
          assistantAnswer: res.answer,
          bestMove: res.engineEval.bestMoveSan,
          nextMessageCount: updatedMsgs.length,
        });
      }

      const refreshed = await fetchTutorSessions(user.uid);
      setSessions(refreshed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI Chess Tutor failed to respond.');
    } finally {
      setAsking(false);
    }
  };

  const handleBookmarkPosition = async () => {
    if (!user) {
      setBookmarkMsg('Sign in to bookmark positions.');
      return;
    }
    const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
    await createBookmark(user.uid, {
      title: `Tutor Position (Best: ${engineEval?.bestMoveSan || 'Analysis'})`,
      itemType: 'position',
      referenceId: activeSessionId || 'tutor_board',
      fen,
      note:
        lastAssistant?.content.slice(0, 1200) ||
        `Engine line: ${engineEval?.pvLineSan.join(' ') || 'N/A'}`,
      language,
    });
    setBookmarkMsg('Position bookmarked to your Dashboard.');
  };

  const evalLabel = engineEval
    ? engineEval.mateIn !== null
      ? `Mate in ${Math.abs(engineEval.mateIn)}`
      : `${engineEval.evaluationCp >= 0 ? '+' : ''}${(engineEval.evaluationCp / 100).toFixed(2)}`
    : '0.00';

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-7 text-[#0B2545]">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0B2545]">
            AI Chess Tutor
          </h1>
          <p className="text-sm text-[#475569] mt-1">
            {UI_COPY.tutorSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <span className="text-xs font-semibold text-[#475569]">Voice:</span>
          <div className="inline-flex items-center gap-1 p-1 bg-[#F8FAFC] rounded-lg border border-[#CBD5E1]">
            {(Object.keys(VOICE_LANGUAGE_LABELS) as SupportedLanguage[]).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => void setLanguage(lang)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  language === lang
                    ? 'bg-[#0B2545] text-[#FFFFFF]'
                    : 'text-[#475569] hover:text-[#0B2545]'
                }`}
              >
                {lang === 'en' ? 'English' : lang === 'ta' ? 'Tamil' : 'Thanglish'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start text-[#0B2545]">
        {/* Left: Board + FEN + PGN + Voice Coach */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl p-5 shadow-sm">
            <div className="flex items-center justify-between mb-2.5 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[#475569]">Stockfish Eval:</span>
                <span className="font-mono text-sm font-bold text-[#0B2545] tabular-nums">
                  {evalLoading ? '...' : evalLabel}
                </span>
              </div>
              {engineEval?.bestMoveSan && (
                <span className="font-mono font-bold text-[#B58927]">
                  Best: {engineEval.bestMoveSan}
                </span>
              )}
            </div>

            <div className="w-full h-2.5 rounded-full bg-[#E2E8F0] overflow-hidden mb-4">
              <div
                className="h-full bg-gradient-to-r from-[#0B2545] to-[#D4AF37] transition-all duration-300"
                style={{ width: `${engineEval?.winProbability ?? 50}%` }}
              />
            </div>

            <div className="max-w-[440px] mx-auto">
              <ChessBoardWidget
                fen={fen}
                interactive
                hintMove={
                  engineEval?.from && engineEval?.to
                    ? { from: engineEval.from, to: engineEval.to }
                    : null
                }
                onMove={(m) => {
                  setFen(m.fen);
                  setLatestMoveTrigger({
                    fenBefore: m.fenBefore,
                    fenAfter: m.fen,
                    from: m.from,
                    to: m.to,
                    promotion: m.promotion,
                    actorLabel: 'You',
                  });
                }}
              />
            </div>

            {pgnFens.length > 1 && (
              <div className="mt-3 flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <span className="text-xs text-[#475569] tabular-nums">
                  PGN Ply {pgnCursor} / {pgnFens.length - 1}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const prev = Math.max(0, pgnCursor - 1);
                      setPgnCursor(prev);
                      setFen(pgnFens[prev]);
                    }}
                    disabled={pgnCursor <= 0}
                    className="p-1.5 rounded bg-white border border-[#CBD5E1] text-[#0B2545] disabled:opacity-40"
                    aria-label="Previous PGN move"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = Math.min(pgnFens.length - 1, pgnCursor + 1);
                      setPgnCursor(next);
                      setFen(pgnFens[next]);
                    }}
                    disabled={pgnCursor >= pgnFens.length - 1}
                    className="p-1.5 rounded bg-white border border-[#CBD5E1] text-[#0B2545] disabled:opacity-40"
                    aria-label="Next PGN move"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {engineEval?.pvLineSan && engineEval.pvLineSan.length > 0 && (
              <p className="mt-3 text-xs font-mono text-[#475569]">
                Line: {engineEval.pvLineSan.join(' ')}
              </p>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setPgnFens([]);
                  setFen(SAMPLE_POSITIONS[0].fen);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#F8FAFC] border border-[#CBD5E1] text-[#0B2545] rounded-lg hover:border-[#1E40AF]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Board</span>
              </button>
              <button
                type="button"
                onClick={() => void handleBookmarkPosition()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold border border-[#B58927] bg-[#D4AF37] text-[#0B2545] rounded-lg hover:bg-[#E2C258] transition-colors"
              >
                <Bookmark className="w-3.5 h-3.5" />
                <span>Bookmark Position</span>
              </button>
            </div>
            {bookmarkMsg && <p className="mt-2 text-xs font-medium text-[#1E40AF]">{bookmarkMsg}</p>}
          </div>

          <MoveVoiceCoachBar
            language={language}
            onLanguageChange={(lang) => void setLanguage(lang)}
            latestMoveTrigger={latestMoveTrigger}
            compact
          />

          {/* Preset Positions, Custom FEN & PGN Input */}
          <div className="bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl p-4 space-y-3 shadow-sm">
            <p className="text-xs font-bold text-[#133C73] uppercase tracking-wider">
              Quick Positions, FEN &amp; PGN
            </p>
            <div className="flex flex-wrap gap-2">
              {SAMPLE_POSITIONS.map((pos) => (
                <button
                  key={pos.label}
                  type="button"
                  onClick={() => {
                    setPgnFens([]);
                    setFen(pos.fen);
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium bg-[#F8FAFC] border border-[#CBD5E1] text-[#0B2545] rounded-md hover:border-[#1E40AF] transition-colors"
                >
                  {pos.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleApplyFen} className="flex gap-2">
              <input
                type="text"
                value={fenInput}
                onChange={(e) => setFenInput(e.target.value)}
                aria-label="Custom FEN input"
                placeholder="Paste FEN position..."
                className="flex-1 px-2.5 py-1.5 text-xs font-mono bg-[#F8FAFC] border border-[#CBD5E1] rounded-md text-[#0B2545] placeholder:text-[#64748B] focus:outline-none focus:border-[#1E40AF]"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-bold bg-[#0B2545] text-[#FFFFFF] rounded-md hover:bg-[#133C73] whitespace-nowrap"
              >
                Load FEN
              </button>
            </form>

            <form onSubmit={handleApplyPgn} className="space-y-2">
              <textarea
                rows={2}
                value={pgnInput}
                onChange={(e) => setPgnInput(e.target.value)}
                aria-label="Custom PGN input"
                placeholder="Paste PGN game moves (e.g., 1. e4 e5 2. Nf3 Nc6 3. Bb5...)"
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#F8FAFC] border border-[#CBD5E1] rounded-md text-[#0B2545] placeholder:text-[#64748B] focus:outline-none focus:border-[#1E40AF]"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-bold bg-[#EFF6FF] border border-[#BFDBFE] text-[#133C73] rounded-md hover:bg-[#D4AF37] hover:text-[#0B2545] hover:border-[#B58927] transition-colors"
              >
                Load PGN onto Board
              </button>
            </form>
          </div>
        </div>

        {/* Right: AI Tutor Chat + Session History */}
        <div className="lg:col-span-7 bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl p-5 sm:p-6 flex flex-col min-h-[600px] shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E2E8F0]">
            <div>
              <h2 className="font-display text-lg font-bold text-[#0B2545]">
                Personal Coaching Thread
              </h2>
              <p className="text-xs text-[#475569]">
                Written guidance in English · Audio playback in {VOICE_LANGUAGE_LABELS[language]}
              </p>
            </div>
            {sessions.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  aria-label="Saved tutor sessions"
                  value={activeSessionId || ''}
                  onChange={(e) => {
                    const found = sessions.find((s) => s.id === e.target.value);
                    if (found) void handleOpenSession(found);
                  }}
                  className="text-xs border border-[#CBD5E1] rounded-lg px-2.5 py-1.5 bg-[#F8FAFC] text-[#0B2545] max-w-[210px]"
                >
                  <option value="">Recent Sessions ({sessions.length})</option>
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSessionId(null);
                    setMessages([]);
                  }}
                  className="text-xs font-semibold text-[#1E40AF] hover:underline"
                >
                  New Chat
                </button>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto py-5 space-y-4">
            {messages.length === 0 ? (
              <div className="text-center py-10 px-4">
                <p className="text-sm font-bold text-[#0B2545]">
                  Ask anything about the position or PGN on the board
                </p>
                <p className="text-xs text-[#475569] mt-1 mb-5">
                  Move pieces on the chessboard, load a FEN or PGN, and ask for plans, tactics, or mistake breakdowns.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {[
                    'What is the best plan for White here?',
                    'Explain the main tactical threat in this position.',
                    'Why does Stockfish recommend this top move?',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setQuestion(preset)}
                      className="px-3 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] hover:border-[#1E40AF] text-[#0B2545] rounded-lg transition-colors"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`p-4 rounded-xl text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#0B2545] text-[#FFFFFF] ml-6 sm:ml-10 font-medium'
                      : 'bg-[#F8FAFC] border border-[#E2E8F0] text-[#0B2545] mr-4 sm:mr-8'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5 text-xs opacity-90">
                    <span className="font-bold">
                      {msg.role === 'user' ? 'You' : 'KnightMind AI Tutor'}
                    </span>
                    {msg.bestMove && (
                      <span
                        className={`font-mono px-1.5 py-0.5 rounded ${
                          msg.role === 'user'
                            ? 'bg-[#133C73] text-[#F3D27A]'
                            : 'bg-[#EFF6FF] border border-[#BFDBFE] text-[#133C73]'
                        }`}
                      >
                        Best: {msg.bestMove}
                      </span>
                    )}
                  </div>
                  <p className="whitespace-pre-line">{msg.content}</p>
                  {msg.role === 'assistant' && msg.voiceSummary && (
                    <div className="mt-3 pt-2 border-t border-[#E2E8F0]">
                      <VoicePlayer
                        text={msg.voiceSummary}
                        language={language}
                        onLanguageChange={(lang) => void setLanguage(lang)}
                        showVoiceSelect
                        compact
                        label="Listen to Tutor Voice-Over"
                      />
                    </div>
                  )}
                </div>
              ))
            )}
            {asking && (
              <div className="flex items-center gap-2 text-xs text-[#475569] px-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#1E40AF]" />
                <span>Evaluating with Stockfish and composing coaching advice...</span>
              </div>
            )}
          </div>

          {!user && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg px-3.5 py-2.5">
              <span>Sign in to ask your personal AI Chess Tutor and save coaching history.</span>
              <Link
                to="/login?redirect=/tutor"
                className="px-3 py-1.5 bg-[#0B2545] text-[#FFFFFF] font-bold rounded-md hover:bg-[#133C73] whitespace-nowrap"
              >
                Sign In
              </Link>
            </div>
          )}
          {error && <p className="mb-3 text-xs font-medium text-[#B91C1C]">{error}</p>}

          <form onSubmit={handleSendQuestion} className="pt-3 border-t border-[#E2E8F0] flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about plans, tactics, or mistakes in this position..."
              className="flex-1 min-h-[42px] px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0B2545] placeholder:text-[#64748B] focus:outline-none focus:border-[#1E40AF] focus:bg-[#FFFFFF]"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 py-2.5 bg-[#0B2545] text-[#FFFFFF] text-sm font-bold rounded-lg hover:bg-[#133C73] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4 text-[#D4AF37]" />
              <span>Ask</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
