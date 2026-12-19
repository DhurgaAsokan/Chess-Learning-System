import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Chess } from 'chess.js';
import {
  AlertTriangle,
  Bookmark,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  FlipVertical2,
  FolderOpen,
  Lightbulb,
  Redo2,
  RotateCcw,
  Sparkles,
  Undo2,
  Youtube,
} from 'lucide-react';
import { ChessBoardWidget } from '../components/ChessBoardWidget';
import { MoveVoiceCoachBar, type MoveTriggerPayload } from '../components/MoveVoiceCoachBar';
import { VoicePlayer } from '../components/VoicePlayer';
import { useAuth } from '../context/AuthContext';
import { CURATED_LESSONS, curatedToAnalyzedDraft } from '../data/curatedLessons';
import { apiAnalyzeContentStream, apiEvaluatePosition } from '../lib/api';
import {
  createBookmark,
  fetchLessonById,
  fetchLessonSteps,
  fetchUserLessons,
  saveLessonWithSteps,
  toggleLessonBookmark,
  updateLessonProgress,
  updateUserStats,
} from '../lib/firebase';
import { VOICE_LANGUAGE_LABELS } from '../lib/i18n';
import { buildOrderedLessonNarration } from '../lib/lessonNarration';
import type {
  AnalyzedLessonDraft,
  ChessLesson,
  SupportedLanguage,
  TtsVoiceName,
} from '../types/chess';

type WorkspaceTab = 'lesson' | 'library';

export function WorkspacePage() {
  const { user, profile, authReady, language, setLanguage, refreshProfile } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [draft, setDraft] = useState<AnalyzedLessonDraft>(() =>
    curatedToAnalyzedDraft(CURATED_LESSONS[0], language),
  );
  const [savedLessonMeta, setSavedLessonMeta] = useState<ChessLesson | null>(null);
  const [savedLessons, setSavedLessons] = useState<ChessLesson[]>([]);
  const [loadingSource, setLoadingSource] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState<string>('');
  const [sourceError, setSourceError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('lesson');
  const [stepIdx, setStepIdx] = useState(0);
  const [orientation, setOrientation] = useState<'w' | 'b'>('w');
  const [showHint, setShowHint] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [voiceName, setVoiceName] = useState<TtsVoiceName>('Kore');
  const [notice, setNotice] = useState<string | null>(null);
  const [savingToCloud, setSavingToCloud] = useState(false);

  const [fenHistory, setFenHistory] = useState<string[]>([CURATED_LESSONS[0].initialFen]);
  const [historyCursor, setHistoryCursor] = useState(0);
  const [moveSans, setMoveSans] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [latestMoveTrigger, setLatestMoveTrigger] = useState<MoveTriggerPayload | null>(null);
  const [evalLabel, setEvalLabel] = useState<string>('0.00');

  const profileRef = useRef(profile);
  profileRef.current = profile;

  const currentFen = fenHistory[historyCursor] || draft.initialFen;

  const loadDraftIntoBoard = (nextDraft: AnalyzedLessonDraft, initialStep = 0) => {
    setDraft(nextDraft);
    const clampedStep = Math.max(0, Math.min(initialStep, Math.max(0, nextDraft.steps.length - 1)));
    setStepIdx(clampedStep);
    const targetFen = nextDraft.steps[clampedStep]?.fen || nextDraft.initialFen;
    setFenHistory([targetFen]);
    setHistoryCursor(0);
    setMoveSans([]);
    setLastMove(null);
    setShowHint(false);
    setLatestMoveTrigger(null);
  };

  useEffect(() => {
    if (!authReady || !user) {
      setSavedLessons([]);
      return;
    }
    void fetchUserLessons(user.uid)
      .then(setSavedLessons)
      .catch(() => setSavedLessons([]));
  }, [authReady, user]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const lessonId = params.get('lessonId');
    const youtubeParam = params.get('youtube');

    if (lessonId && authReady && user) {
      const cachedRaw = sessionStorage.getItem('knightmind_active_analysis');
      if (cachedRaw) {
        try {
          const parsed = JSON.parse(cachedRaw) as AnalyzedLessonDraft;
          if (parsed && parsed.id === lessonId && Array.isArray(parsed.steps) && parsed.steps.length > 0) {
            loadDraftIntoBoard(parsed, 0);
            return;
          }
        } catch {
          // Proceed to Firestore load
        }
      }

      setLoadingSource(true);
      setLoadingMessage('Opening saved lesson...');
      setSourceError(null);
      void (async () => {
        try {
          const [lessonDoc, steps] = await Promise.all([
            fetchLessonById(lessonId),
            fetchLessonSteps(user.uid, lessonId),
          ]);
          if (lessonDoc) {
            setSavedLessonMeta(lessonDoc);
            const loadedDraft: AnalyzedLessonDraft = {
              id: lessonDoc.id,
              title: lessonDoc.title,
              sourceType: lessonDoc.sourceType,
              sourceUrl: lessonDoc.sourceUrl,
              category: lessonDoc.category,
              difficulty: lessonDoc.difficulty,
              language: lessonDoc.language,
              summary: lessonDoc.summary,
              extractedText: lessonDoc.extractedText,
              hasChessMoves: lessonDoc.keyMoves.length > 0 || steps.some((s) => Boolean(s.bestMoveSan)),
              initialFen: lessonDoc.initialFen,
              keyMoves: lessonDoc.keyMoves,
              concepts: lessonDoc.concepts,
              takeaways: lessonDoc.takeaways,
              timestamps: lessonDoc.timestamps,
              steps:
                steps.length > 0
                  ? steps.map((s) => ({
                      stepIndex: s.stepIndex,
                      title: s.title,
                      fen: s.fen,
                      bestMoveSan: s.bestMoveSan,
                      timestamp: s.timestamp || '',
                      explanation: s.explanation,
                      voiceScript: s.voiceScript,
                    }))
                  : [
                      {
                        stepIndex: 0,
                        title: lessonDoc.title,
                        fen: lessonDoc.initialFen,
                        bestMoveSan: '',
                        timestamp: '',
                        explanation: lessonDoc.summary,
                        voiceScript: lessonDoc.summary,
                      },
                    ],
            };
            loadDraftIntoBoard(loadedDraft, 0);
          }
        } catch (err) {
          setSourceError(err instanceof Error ? err.message : 'Could not open saved lesson.');
        } finally {
          setLoadingSource(false);
          setLoadingMessage('');
        }
      })();
      return;
    }

    if (youtubeParam) {
      setLoadingSource(true);
      setLoadingMessage('Analyzing YouTube chess video...');
      setSourceError(null);
      void apiAnalyzeContentStream(
        { mode: 'youtube', url: youtubeParam },
        (evt) => {
          if (evt.message) setLoadingMessage(evt.message);
        },
      )
        .then((res) => {
          sessionStorage.setItem('knightmind_active_analysis', JSON.stringify(res));
          loadDraftIntoBoard(res, 0);
        })
        .catch((err) => {
          setSourceError(err instanceof Error ? err.message : 'Failed to analyze YouTube URL.');
        })
        .finally(() => {
          setLoadingSource(false);
          setLoadingMessage('');
        });
      return;
    }

    const cachedRaw = sessionStorage.getItem('knightmind_active_analysis');
    if (cachedRaw) {
      try {
        const parsed = JSON.parse(cachedRaw) as AnalyzedLessonDraft;
        if (parsed && Array.isArray(parsed.steps) && parsed.steps.length > 0) {
          loadDraftIntoBoard(parsed, 0);
          return;
        }
      } catch {
        // Fallback to default curated module
      }
    }
  }, [location.search, authReady, user]);

  useEffect(() => {
    if (!user) return;
    const interval = window.setInterval(() => {
      const p = profileRef.current;
      if (!p) return;
      void updateUserStats(user.uid, {
        eloRating: p.eloRating,
        lessonsCompleted: p.lessonsCompleted,
        gamesPlayed: p.gamesPlayed,
        gamesWon: p.gamesWon,
        streakDays: p.streakDays,
        learningMinutes: (p.learningMinutes ?? 0) + 1,
      }).then(() => void refreshProfile());
    }, 60000);
    return () => window.clearInterval(interval);
  }, [user, refreshProfile]);

  useEffect(() => {
    let cancelled = false;
    void apiEvaluatePosition(currentFen, 9)
      .then((ev) => {
        if (cancelled) return;
        if (ev.mateIn !== null) {
          setEvalLabel(`M${Math.abs(ev.mateIn)}`);
        } else {
          const val = (ev.evaluationCp / 100).toFixed(2);
          setEvalLabel(ev.evaluationCp >= 0 ? `+${val}` : val);
        }
      })
      .catch(() => {
        // Ignore transient eval errors
      });
    return () => {
      cancelled = true;
    };
  }, [currentFen]);

  const currentStep = draft.steps[stepIdx] ?? draft.steps[0];

  const hintMoveCoords = useMemo(() => {
    if (!showHint || !currentStep?.bestMoveSan) return null;
    try {
      const board = new Chess(currentFen);
      const mv = board.move(currentStep.bestMoveSan);
      if (!mv) return null;
      return { from: mv.from, to: mv.to };
    } catch {
      return null;
    }
  }, [showHint, currentStep?.bestMoveSan, currentFen]);

  const turnLabel = useMemo(() => {
    try {
      const c = new Chess(currentFen);
      return c.turn() === 'w' ? 'White to move' : 'Black to move';
    } catch {
      return 'White to move';
    }
  }, [currentFen]);

  const selectStep = (nextIdx: number) => {
    const safeIdx = Math.max(0, Math.min(nextIdx, draft.steps.length - 1));
    setStepIdx(safeIdx);
    const nextFen = draft.steps[safeIdx]?.fen || draft.initialFen;
    setFenHistory([nextFen]);
    setHistoryCursor(0);
    setMoveSans([]);
    setLastMove(null);
    setShowHint(false);

    if (user && savedLessonMeta) {
      const pct = Math.round(((safeIdx + 1) / Math.max(1, draft.steps.length)) * 100);
      const done = safeIdx === draft.steps.length - 1;
      void updateLessonProgress(savedLessonMeta.id, pct, done);
      if (done && !savedLessonMeta.completed && profile) {
        setSavedLessonMeta({ ...savedLessonMeta, completed: true, progressPercent: 100 });
        void updateUserStats(user.uid, {
          eloRating: profile.eloRating,
          lessonsCompleted: profile.lessonsCompleted + 1,
          gamesPlayed: profile.gamesPlayed,
          gamesWon: profile.gamesWon,
          streakDays: profile.streakDays,
          learningMinutes: profile.learningMinutes ?? 0,
        }).then(() => void refreshProfile());
      }
    }
  };

  const handleBoardMove = (move: {
    from: string;
    to: string;
    promotion?: string;
    san: string;
    fen: string;
    fenBefore: string;
  }) => {
    const slicedHistory = fenHistory.slice(0, historyCursor + 1);
    const slicedMoves = moveSans.slice(0, historyCursor);
    setFenHistory([...slicedHistory, move.fen]);
    setHistoryCursor(slicedHistory.length);
    setMoveSans([...slicedMoves, move.san]);
    setLastMove({ from: move.from, to: move.to });
    setShowHint(false);

    setLatestMoveTrigger({
      fenBefore: move.fenBefore,
      fenAfter: move.fen,
      from: move.from,
      to: move.to,
      promotion: move.promotion,
      actorLabel: 'You',
    });
  };

  const handleUndo = () => {
    if (historyCursor <= 0) return;
    setHistoryCursor((c) => c - 1);
    setLastMove(null);
  };

  const handleRedo = () => {
    if (historyCursor >= fenHistory.length - 1) return;
    setHistoryCursor((c) => c + 1);
  };

  const handleResetBoard = () => {
    const baseFen = currentStep?.fen || draft.initialFen;
    setFenHistory([baseFen]);
    setHistoryCursor(0);
    setMoveSans([]);
    setLastMove(null);
    setShowHint(false);
  };

  const handleSaveToLibrary = async () => {
    setNotice(null);
    if (!user) {
      navigate('/login?redirect=/workspace');
      return;
    }
    setSavingToCloud(true);
    try {
      if (savedLessonMeta) {
        const nextBookmarked = !savedLessonMeta.bookmarked;
        await toggleLessonBookmark(savedLessonMeta.id, nextBookmarked);
        setSavedLessonMeta({ ...savedLessonMeta, bookmarked: nextBookmarked });
        setNotice(nextBookmarked ? 'Bookmarked in your Library.' : 'Removed bookmark.');
      } else {
        const newId = await saveLessonWithSteps(user.uid, {
          title: draft.title,
          sourceUrl: draft.sourceUrl,
          sourceType: draft.sourceType,
          language: 'en',
          category: draft.category,
          difficulty: draft.difficulty,
          summary: draft.summary,
          extractedText: draft.extractedText,
          initialFen: draft.initialFen,
          keyMoves: draft.keyMoves,
          concepts: draft.concepts,
          takeaways: draft.takeaways,
          timestamps: draft.timestamps,
          steps: draft.steps,
        });
        await toggleLessonBookmark(newId, true);
        const refreshed = await fetchUserLessons(user.uid);
        setSavedLessons(refreshed);
        const created = refreshed.find((l) => l.id === newId) ?? null;
        setSavedLessonMeta(created);
        setNotice('Saved and bookmarked in your Dashboard.');
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not save lesson.');
    } finally {
      setSavingToCloud(false);
    }
  };

  const handleBookmarkPosition = async () => {
    setNotice(null);
    if (!user) {
      navigate('/login?redirect=/workspace');
      return;
    }
    try {
      await createBookmark(user.uid, {
        title: `${draft.title.slice(0, 50)} · ${currentStep?.title || 'Board'}`,
        itemType: 'position',
        referenceId: savedLessonMeta?.id || draft.id || 'workspace',
        fen: currentFen,
        note: currentStep?.explanation || draft.summary,
        language,
      });
      setNotice('Position bookmarked to your Dashboard.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to bookmark position.');
    }
  };

  const sourceLabel =
    draft.sourceType === 'youtube'
      ? 'YouTube Analysis'
      : draft.sourceType === 'pdf'
        ? 'PDF Document'
        : draft.sourceType === 'text'
          ? 'Text / PGN Analysis'
          : 'Curated Module';

  // Ordered 10-step narration matching the exact required teaching order
  const lessonVoiceSegments = useMemo(() => buildOrderedLessonNarration(draft), [draft]);

  return (
    <div className="bg-[#F8FAFC] text-[#0B2545] lg:h-[calc(100vh-64px)] lg:overflow-hidden">
      <div className="max-w-[1360px] mx-auto px-3 sm:px-5 py-3.5 h-full flex flex-col">
        {loadingSource && loadingMessage && (
          <div className="mb-2 px-3.5 py-2 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-xs font-medium text-[#133C73]">
            {loadingMessage}
          </div>
        )}
        {sourceError && (
          <div className="mb-2 px-3.5 py-2 rounded-lg bg-[#FEF2F2] border border-[#FCA5A5] text-xs text-[#991B1B] flex items-center justify-between">
            <span>{sourceError}</span>
            <Link to="/" className="text-[#1E40AF] font-semibold underline shrink-0 ml-3">
              Analyze Another Source
            </Link>
          </div>
        )}

        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* LEFT COLUMN: Viewport-Fitted Interactive Chessboard + Controls */}
          <div className="lg:col-span-5 xl:col-span-5 h-full flex flex-col bg-[#FFFFFF] text-[#0B2545] border border-[#CBD5E1] rounded-2xl p-4 shadow-sm min-h-[380px]">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 shrink-0">
              <div className="flex items-center gap-2 text-xs font-medium text-[#475569]">
                <span className="font-bold text-[#0B2545]">{turnLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono font-bold text-[#1E40AF] tabular-nums">
                  Eval {evalLabel}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={historyCursor <= 0}
                  title="Undo move"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#F8FAFC] border border-[#CBD5E1] text-[#0B2545] hover:border-[#1E40AF] disabled:opacity-40"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Undo</span>
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={historyCursor >= fenHistory.length - 1}
                  title="Redo move"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#F8FAFC] border border-[#CBD5E1] text-[#0B2545] hover:border-[#1E40AF] disabled:opacity-40"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Redo</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetBoard}
                  title="Reset board to active step"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#F8FAFC] border border-[#CBD5E1] text-[#0B2545] hover:border-[#1E40AF]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Reset</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
                  title="Flip board"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#F8FAFC] border border-[#CBD5E1] text-[#0B2545] hover:border-[#1E40AF]"
                >
                  <FlipVertical2 className="w-3.5 h-3.5" />
                </button>
                {currentStep?.bestMoveSan && (
                  <button
                    type="button"
                    onClick={() => setShowHint((h) => !h)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-md border transition-colors ${
                      showHint
                        ? 'bg-[#D4AF37] text-[#0B2545] border-[#B58927]'
                        : 'bg-[#EFF6FF] text-[#133C73] border-[#BFDBFE] hover:bg-[#D4AF37] hover:text-[#0B2545] hover:border-[#B58927]'
                    }`}
                  >
                    <Lightbulb className="w-3.5 h-3.5" />
                    <span>{showHint ? currentStep.bestMoveSan : 'Hint'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 min-h-0 flex items-center justify-center py-1">
              <div className="w-full h-full flex items-center justify-center">
                <div className="w-full max-w-[460px] lg:h-full lg:w-auto lg:max-h-full lg:max-w-full aspect-square flex items-center justify-center">
                  <ChessBoardWidget
                    fen={currentFen}
                    orientation={orientation}
                    interactive
                    lastMove={lastMove}
                    hintMove={hintMoveCoords}
                    maxWidthClass="h-full w-full max-h-full max-w-full"
                    onMove={handleBoardMove}
                  />
                </div>
              </div>
            </div>

            <div className="pt-2.5 shrink-0">
              <div className="px-3 py-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center gap-2 overflow-x-auto text-xs font-mono">
                <span className="text-[#133C73] font-bold shrink-0">Moves:</span>
                {moveSans.length === 0 ? (
                  <span className="text-[#64748B] font-sans">
                    Click or drag pieces to test moves and hear live voice feedback.
                  </span>
                ) : (
                  moveSans.map((san, i) => (
                    <button
                      key={`${san}-${i}`}
                      type="button"
                      onClick={() => setHistoryCursor(i + 1)}
                      className={`px-1.5 py-0.5 rounded shrink-0 tabular-nums ${
                        historyCursor === i + 1
                          ? 'bg-[#0B2545] text-[#FFFFFF] font-bold'
                          : 'text-[#334155] hover:bg-[#EFF6FF]'
                      }`}
                    >
                      {i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ` : ''}
                      {san}
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Complete Analyzed Lesson + Ordered Voice-Over Narration */}
          <div className="lg:col-span-7 xl:col-span-7 h-full flex flex-col bg-[#FFFFFF] text-[#0B2545] border border-[#CBD5E1] rounded-2xl overflow-hidden shadow-sm">
            {/* Header Inside Right Panel */}
            <div className="p-4 sm:p-5 border-b border-[#E2E8F0] bg-[#0B2545] text-[#FFFFFF] shrink-0 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#F3D27A] uppercase tracking-wider mb-1">
                    {draft.sourceType === 'youtube' ? (
                      <Youtube className="w-3.5 h-3.5 text-[#D4AF37]" />
                    ) : draft.sourceType === 'pdf' ? (
                      <FileText className="w-3.5 h-3.5 text-[#D4AF37]" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
                    )}
                    <span>{sourceLabel}</span>
                    <span className="text-[#64748B]">·</span>
                    <span className="text-[#CBD5E1] capitalize">{draft.difficulty}</span>
                    <span className="text-[#64748B]">·</span>
                    <span className="text-[#CBD5E1] tabular-nums">{draft.steps.length} sections</span>
                    {draft.cached && (
                      <>
                        <span className="text-[#64748B]">·</span>
                        <span className="text-[#F3D27A]">Cached</span>
                      </>
                    )}
                  </div>
                  <h1 className="font-display text-lg sm:text-xl font-bold text-[#FFFFFF] leading-snug">
                    {draft.title}
                  </h1>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleSaveToLibrary()}
                    disabled={savingToCloud}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border border-[#B58927] bg-[#D4AF37] text-[#0B2545] hover:bg-[#E2C258] transition-colors whitespace-nowrap"
                  >
                    {savedLessonMeta?.bookmarked ? (
                      <Check className="w-3.5 h-3.5 text-[#0B2545]" />
                    ) : (
                      <Bookmark className="w-3.5 h-3.5 text-[#0B2545]" />
                    )}
                    <span>{savedLessonMeta?.bookmarked ? 'Bookmarked' : 'Save Lesson'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleBookmarkPosition()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#2B5288] bg-[#133C73] text-[#FFFFFF] hover:border-[#D4AF37] whitespace-nowrap"
                  >
                    Bookmark Board
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#071A33] border border-[#1D4073]">
                  <button
                    type="button"
                    onClick={() => setActiveTab('lesson')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      activeTab === 'lesson'
                        ? 'bg-[#D4AF37] text-[#0B2545]'
                        : 'text-[#CBD5E1] hover:text-[#FFFFFF]'
                    }`}
                  >
                    Complete Lesson ({draft.steps.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('library')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      activeTab === 'library'
                        ? 'bg-[#D4AF37] text-[#0B2545]'
                        : 'text-[#CBD5E1] hover:text-[#FFFFFF]'
                    }`}
                  >
                    Switch Module
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold text-[#CBD5E1] hidden sm:inline">
                    Voice-Over:
                  </span>
                  <select
                    aria-label="Voice-over language"
                    value={language}
                    onChange={(e) => void setLanguage(e.target.value as SupportedLanguage)}
                    className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-[#071A33] border border-[#D4AF37]/70 text-[#F3D27A] focus:outline-none focus:border-[#D4AF37]"
                  >
                    {(Object.keys(VOICE_LANGUAGE_LABELS) as SupportedLanguage[]).map((lang) => (
                      <option key={lang} value={lang}>
                        {VOICE_LANGUAGE_LABELS[lang]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {notice && <p className="text-xs font-medium text-[#F3D27A]">{notice}</p>}
            </div>

            {/* Scrollable Lesson Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-5 bg-[#FFFFFF]">
              {activeTab === 'lesson' && (
                <>
                  {/* 1. Lesson Summary & Full Ordered Voice-Over */}
                  <div className="space-y-3 pb-4 border-b border-[#E2E8F0]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-xs font-bold uppercase tracking-wider text-[#133C73]">
                        Lesson Summary
                      </h2>
                      {draft.sourceUrl && (
                        <a
                          href={draft.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs font-semibold text-[#1E40AF] hover:underline truncate max-w-[260px]"
                        >
                          Open Source Link
                        </a>
                      )}
                    </div>

                    <p className="text-sm text-[#1E293B] leading-relaxed whitespace-pre-line">
                      {draft.summary}
                    </p>

                    {draft.mainConcept && (
                      <div className="p-3 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE]">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#133C73]">
                          Main Concept
                        </p>
                        <p className="text-xs text-[#0B2545] mt-0.5 leading-relaxed">
                          {draft.mainConcept}
                        </p>
                      </div>
                    )}

                    <div className="pt-1">
                      <VoicePlayer
                        segments={lessonVoiceSegments}
                        language={language}
                        onLanguageChange={(lang) => void setLanguage(lang)}
                        voice={voiceName}
                        onVoiceChange={setVoiceName}
                        onActiveStepChange={(idx) => selectStep(idx)}
                        showVoiceSelect
                        label={`Listen to Full Lesson (${draft.steps.length} Steps)`}
                      />
                    </div>
                  </div>

                  {/* 2. Key Chess Moves, Timestamps & Core Concepts */}
                  {(draft.keyMoves.length > 0 || draft.concepts.length > 0 || draft.timestamps.length > 0) && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pb-4 border-b border-[#E2E8F0]">
                      {draft.concepts.length > 0 && (
                        <div className="space-y-1.5">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-[#133C73]">
                            Important Chess Principles
                          </h3>
                          <ul className="space-y-1 text-xs text-[#334155]">
                            {draft.concepts.map((concept, idx) => (
                              <li key={idx} className="flex items-start gap-2 leading-relaxed">
                                <span className="font-mono font-bold text-[#B58927] shrink-0">
                                  0{idx + 1}.
                                </span>
                                <span>{concept}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="space-y-3">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-[#133C73] mb-1">
                            Key Moves
                          </h3>
                          {draft.keyMoves.length > 0 ? (
                            <p className="font-mono text-xs font-bold text-[#0B2545] leading-relaxed">
                              {draft.keyMoves.slice(0, 12).join(' · ')}
                            </p>
                          ) : (
                            <p className="text-xs text-[#64748B]">Concept-focused explanation.</p>
                          )}
                        </div>

                        {draft.timestamps.length > 0 && (
                          <div>
                            <h3 className="text-xs font-bold uppercase tracking-wider text-[#133C73] mb-1">
                              Timestamps
                            </h3>
                            <ul className="space-y-0.5 text-xs font-mono text-[#475569]">
                              {draft.timestamps.slice(0, 6).map((ts, i) => (
                                <li key={i} className="leading-snug truncate">
                                  {ts}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* 3. Focused Lesson Steps */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-bold uppercase tracking-wider text-[#133C73]">
                        Lesson Steps ({draft.steps.length})
                      </h2>
                      <span className="text-[11px] text-[#64748B]">
                        Select any step to sync board
                      </span>
                    </div>

                    <div className="divide-y divide-[#E2E8F0] border border-[#CBD5E1] rounded-xl bg-[#FFFFFF] overflow-hidden">
                      {draft.steps.map((step, idx) => {
                        const isActive = idx === stepIdx;
                        return (
                          <div
                            key={`${step.stepIndex}-${idx}`}
                            onClick={() => selectStep(idx)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') selectStep(idx);
                            }}
                            className={`cursor-pointer p-4 space-y-2.5 transition-colors ${
                              isActive
                                ? 'bg-[#EFF6FF] ring-1 ring-inset ring-[#D4AF37]'
                                : 'bg-[#FFFFFF] hover:bg-[#F8FAFC]'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
                              <div className="flex items-center gap-2 font-mono">
                                <span
                                  className={`font-bold ${
                                    isActive ? 'text-[#1E40AF]' : 'text-[#475569]'
                                  }`}
                                >
                                  Section {idx + 1}
                                </span>
                                {step.timestamp && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="inline-flex items-center gap-1 text-[#475569]">
                                      <Clock className="w-3 h-3 text-[#B58927]" />
                                      {step.timestamp}
                                    </span>
                                  </>
                                )}
                              </div>

                              {step.bestMoveSan && (
                                <span className="font-mono text-xs font-bold text-[#B58927]">
                                  Move {step.bestMoveSan}
                                </span>
                              )}
                            </div>

                            <h3 className="font-display text-base font-bold text-[#0B2545]">
                              {step.title}
                            </h3>

                            <p className="text-sm text-[#334155] leading-relaxed whitespace-pre-line">
                              {step.explanation}
                            </p>

                            <div className="pt-1" onClick={(e) => e.stopPropagation()}>
                              <VoicePlayer
                                text={step.voiceScript || step.explanation}
                                language={language}
                                voice={voiceName}
                                compact
                                label={`Play Section ${idx + 1} Voice-Over`}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Strategic Advantages/Disadvantages, Tactical Ideas & Mistakes to Avoid */}
                  {(draft.advantagesDisadvantages ||
                    (draft.tacticalIdeas && draft.tacticalIdeas.length > 0) ||
                    (draft.mistakesToAvoid && draft.mistakesToAvoid.length > 0)) && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {draft.advantagesDisadvantages && (
                        <div className="rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] p-4 space-y-1">
                          <h3 className="text-xs font-bold text-[#133C73] uppercase tracking-wide">
                            Strategic Advantages &amp; Disadvantages
                          </h3>
                          <p className="text-xs text-[#334155] leading-relaxed">
                            {draft.advantagesDisadvantages}
                          </p>
                        </div>
                      )}

                      {draft.tacticalIdeas && draft.tacticalIdeas.length > 0 && (
                        <div className="rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] p-4 space-y-1.5">
                          <h3 className="text-xs font-bold text-[#133C73] uppercase tracking-wide inline-flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-[#B58927]" />
                            <span>Tactical Ideas</span>
                          </h3>
                          <ul className="space-y-1 text-xs text-[#1E293B]">
                            {draft.tacticalIdeas.map((idea, i) => (
                              <li key={i} className="flex items-start gap-2 leading-relaxed">
                                <span className="text-[#B58927] font-bold">•</span>
                                <span>{idea}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {draft.mistakesToAvoid && draft.mistakesToAvoid.length > 0 && (
                        <div className="rounded-xl bg-[#FEF9EC] border border-[#D4AF37]/60 p-4 space-y-1.5 md:col-span-2">
                          <h3 className="text-xs font-bold text-[#0B2545] uppercase tracking-wide inline-flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-[#B58927]" />
                            <span>Mistakes to Avoid</span>
                          </h3>
                          <ul className="space-y-1 text-xs text-[#334155]">
                            {draft.mistakesToAvoid.map((m, i) => (
                              <li key={i} className="flex items-start gap-2 leading-relaxed">
                                <span className="text-[#B58927] font-bold">•</span>
                                <span>{m}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 4. Automatic Move Voice Coach */}
                  <MoveVoiceCoachBar
                    language={language}
                    onLanguageChange={(lang) => void setLanguage(lang)}
                    latestMoveTrigger={latestMoveTrigger}
                  />

                  {/* 5. Key Takeaways */}
                  {draft.takeaways.length > 0 && (
                    <div className="rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] p-4 space-y-2">
                      <h3 className="text-xs font-bold text-[#133C73] uppercase tracking-wide">
                        Final Lesson Takeaways
                      </h3>
                      <ul className="space-y-1.5 text-xs text-[#334155]">
                        {draft.takeaways.map((item, i) => (
                          <li key={i} className="flex items-start gap-2 leading-relaxed">
                            <span className="text-[#B58927] font-bold">•</span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* 6. Collapsible Extracted Source Text / Transcript */}
                  {draft.extractedText && (
                    <div className="rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] p-4">
                      <button
                        type="button"
                        onClick={() => setShowTranscript((prev) => !prev)}
                        className="w-full flex items-center justify-between text-xs font-bold text-[#133C73] uppercase tracking-wide"
                      >
                        <span>Extracted Source Transcript &amp; Notes</span>
                        {showTranscript ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                      {showTranscript && (
                        <div className="mt-3 max-h-60 overflow-y-auto p-3 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] text-xs text-[#334155] whitespace-pre-wrap leading-relaxed">
                          {draft.extractedText}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {activeTab === 'library' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-bold text-[#133C73] uppercase tracking-wide">
                      Core Interactive Modules
                    </h2>
                    <Link
                      to="/"
                      className="text-xs font-semibold text-[#1E40AF] hover:underline"
                    >
                      + Analyze New Content
                    </Link>
                  </div>

                  <div className="space-y-2">
                    {CURATED_LESSONS.map((mod) => (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => {
                          setSavedLessonMeta(null);
                          loadDraftIntoBoard(curatedToAnalyzedDraft(mod, language), 0);
                          setActiveTab('lesson');
                        }}
                        className={`w-full text-left p-3.5 rounded-xl border transition-colors ${
                          draft.id === mod.id
                            ? 'bg-[#0B2545] text-[#FFFFFF] border-[#D4AF37]'
                            : 'bg-[#F8FAFC] text-[#0B2545] border-[#CBD5E1] hover:border-[#1E40AF]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold">{mod.title}</span>
                          <BookOpen
                            className={`w-4 h-4 shrink-0 ${
                              draft.id === mod.id ? 'text-[#D4AF37]' : 'text-[#1E40AF]'
                            }`}
                          />
                        </div>
                        <p
                          className={`text-xs mt-1 capitalize ${
                            draft.id === mod.id ? 'text-[#CBD5E1]' : 'text-[#475569]'
                          }`}
                        >
                          {mod.category} · {mod.difficulty} · {mod.steps.length} sections
                        </p>
                      </button>
                    ))}
                  </div>

                  <div className="pt-3 border-t border-[#E2E8F0] space-y-2">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-bold text-[#133C73] uppercase tracking-wide">
                        Your Saved Analyses ({savedLessons.length})
                      </h2>
                      <Link
                        to="/dashboard"
                        className="text-xs font-medium text-[#1E40AF] hover:underline inline-flex items-center gap-1"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>Full Library</span>
                      </Link>
                    </div>

                    {!user ? (
                      <p className="text-xs text-[#475569]">
                        <Link to="/login" className="text-[#1E40AF] underline font-semibold">
                          Sign in
                        </Link>{' '}
                        to access your saved YouTube, PDF, and text analyses across sessions.
                      </p>
                    ) : savedLessons.length === 0 ? (
                      <p className="text-xs text-[#64748B]">
                        No saved analyses yet. Analyze any YouTube link, PDF, or text from the homepage to store it here.
                      </p>
                    ) : (
                      savedLessons.map((lesson) => (
                        <button
                          key={lesson.id}
                          type="button"
                          onClick={() => {
                            navigate(`/workspace?lessonId=${encodeURIComponent(lesson.id)}`);
                            setActiveTab('lesson');
                          }}
                          className="w-full text-left p-3 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] hover:border-[#1E40AF] transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#0B2545] truncate">
                              {lesson.title}
                            </span>
                            <span className="text-[11px] font-semibold uppercase text-[#B58927] shrink-0">
                              {lesson.sourceType}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#64748B] mt-1 tabular-nums">
                            {lesson.progressPercent}% complete
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
