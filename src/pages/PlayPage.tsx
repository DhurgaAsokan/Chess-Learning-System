import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Chess } from 'chess.js';
import {
  Compass,
  Cpu,
  Flag,
  FlipVertical2,
  Lightbulb,
  MessageSquare,
  RotateCcw,
  Undo2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ChessBoardWidget } from '../components/ChessBoardWidget';
import { MoveVoiceCoachBar, type MoveTriggerPayload } from '../components/MoveVoiceCoachBar';
import { useAuth } from '../context/AuthContext';
import { apiEvaluatePosition, apiGetBotMove } from '../lib/api';
import { saveCompletedGame, updateUserStats } from '../lib/firebase';
import { UI_COPY } from '../lib/i18n';
import type { BotDifficulty } from '../types/chess';

type PlayMode = 'ai' | 'friend' | 'practice';

export function PlayPage() {
  const { user, profile, language, setLanguage, refreshProfile } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<PlayMode>('ai');
  const [difficulty, setDifficulty] = useState<BotDifficulty>('intermediate');
  const [playerColor, setPlayerColor] = useState<'w' | 'b'>('w');
  const [orientation, setOrientation] = useState<'w' | 'b'>('w');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [showPracticeHint, setShowPracticeHint] = useState(false);
  const [practiceHintMove, setPracticeHintMove] = useState<{ from: string; to: string; san: string } | null>(null);

  const [fen, setFen] = useState<string>(new Chess().fen());
  const [pgn, setPgn] = useState<string>('');
  const [movesSan, setMovesSan] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [botThinking, setBotThinking] = useState(false);
  const [engineEvalText, setEngineEvalText] = useState<string>('0.00');
  const [gameOverState, setGameOverState] = useState<{
    result: 'win' | 'loss' | 'draw';
    reason: string;
  } | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [latestMoveTrigger, setLatestMoveTrigger] = useState<MoveTriggerPayload | null>(null);

  const savedFlagRef = useRef(false);

  const chess = useMemo(() => {
    try {
      const c = new Chess();
      if (pgn.trim()) {
        c.loadPgn(pgn);
      } else {
        c.load(fen);
      }
      return c;
    } catch {
      return new Chess();
    }
  }, [fen, pgn]);

  const startNewGame = (nextColor: 'w' | 'b' = playerColor, nextMode: PlayMode = mode) => {
    const fresh = new Chess();
    setFen(fresh.fen());
    setPgn('');
    setMovesSan([]);
    setLastMove(null);
    setGameOverState(null);
    setSavedNotice(null);
    setError(null);
    setEngineEvalText('0.00');
    setPracticeHintMove(null);
    setLatestMoveTrigger(null);
    setOrientation(nextColor);
    savedFlagRef.current = false;

    if ((nextMode === 'ai' || nextMode === 'practice') && nextColor === 'b') {
      void triggerBotReply(fresh.fen(), fresh.pgn(), [], nextMode);
    }
  };

  useEffect(() => {
    if (!showPracticeHint || gameOverState) {
      setPracticeHintMove(null);
      return;
    }
    let cancelled = false;
    void apiEvaluatePosition(fen, 10)
      .then((ev) => {
        if (cancelled) return;
        setPracticeHintMove(ev.from && ev.to ? { from: ev.from, to: ev.to, san: ev.bestMoveSan } : null);
        setEngineEvalText(
          ev.mateIn !== null
            ? `M${Math.abs(ev.mateIn)}`
            : `${ev.evaluationCp >= 0 ? '+' : ''}${(ev.evaluationCp / 100).toFixed(2)}`,
        );
      })
      .catch(() => {
        // ignore
      });
    return () => {
      cancelled = true;
    };
  }, [fen, showPracticeHint, gameOverState]);

  const finalizeGame = async (
    result: 'win' | 'loss' | 'draw',
    reason: string,
    finalPgn: string,
    finalFen: string,
    moveTotal: number,
  ) => {
    setGameOverState({ result, reason });
    if (mode === 'practice' || !user || savedFlagRef.current) return;
    savedFlagRef.current = true;
    try {
      await saveCompletedGame(user.uid, {
        opponentType: mode === 'ai' ? 'ai' : 'friend',
        opponentName: mode === 'ai' ? `Stockfish (${difficulty})` : 'Local Friend',
        difficulty: mode === 'ai' ? difficulty : 'local',
        playerColor,
        status: 'completed',
        result,
        resultReason: reason,
        pgn: finalPgn,
        finalFen,
        moveCount: moveTotal,
        accuracy: result === 'win' ? 84 : result === 'draw' ? 76 : 68,
        blunders: 0,
        mistakes: 0,
      });

      if (profile) {
        const delta = result === 'win' ? 14 : result === 'loss' ? -8 : 2;
        await updateUserStats(user.uid, {
          eloRating: Math.max(400, profile.eloRating + delta),
          lessonsCompleted: profile.lessonsCompleted,
          gamesPlayed: profile.gamesPlayed + 1,
          gamesWon: profile.gamesWon + (result === 'win' ? 1 : 0),
          streakDays: profile.streakDays,
          learningMinutes: profile.learningMinutes ?? 0,
        });
        await refreshProfile();
      }
      setSavedNotice('Game saved to your Performance & Dashboard history.');
    } catch (err) {
      console.error('Failed to save completed game:', err);
    }
  };

  const evaluateGameEnd = (board: Chess): { result: 'win' | 'loss' | 'draw'; reason: string } | null => {
    if (!board.isGameOver()) return null;
    if (board.isCheckmate()) {
      const loser = board.turn();
      const winner = loser === 'w' ? 'b' : 'w';
      if (mode === 'friend') {
        return {
          result: 'win',
          reason: `Checkmate — ${winner === 'w' ? 'White' : 'Black'} wins`,
        };
      }
      return {
        result: winner === playerColor ? 'win' : 'loss',
        reason: winner === playerColor ? 'Checkmate! You defeated Stockfish.' : 'Checkmate by Stockfish.',
      };
    }
    if (board.isStalemate()) return { result: 'draw', reason: 'Draw by stalemate' };
    if (board.isThreefoldRepetition()) return { result: 'draw', reason: 'Draw by threefold repetition' };
    if (board.isInsufficientMaterial()) return { result: 'draw', reason: 'Draw by insufficient material' };
    return { result: 'draw', reason: 'Game drawn' };
  };

  const triggerBotReply = async (
    currentFen: string,
    currentPgn: string,
    currentSans: string[],
    activeMode: PlayMode = mode,
  ) => {
    setBotThinking(true);
    setError(null);
    try {
      const reply = await apiGetBotMove(currentFen, activeMode === 'practice' ? 'beginner' : difficulty);
      const nextBoard = new Chess();
      if (currentPgn.trim()) nextBoard.loadPgn(currentPgn);
      else nextBoard.load(currentFen);

      const fenBeforeBot = nextBoard.fen();
      const moveRes = nextBoard.move({
        from: reply.from,
        to: reply.to,
        promotion: reply.promotion as 'q' | 'r' | 'b' | 'n' | undefined,
      });

      if (moveRes) {
        const nextSans = [...currentSans, moveRes.san];
        const nextPgn = nextBoard.pgn();
        const nextFen = nextBoard.fen();
        setMovesSan(nextSans);
        setPgn(nextPgn);
        setFen(nextFen);
        setLastMove({ from: moveRes.from, to: moveRes.to });

        if (reply.mateIn !== null) {
          setEngineEvalText(`M${Math.abs(reply.mateIn)}`);
        } else {
          const val = (reply.evaluationCp / 100).toFixed(2);
          setEngineEvalText(reply.evaluationCp >= 0 ? `+${val}` : val);
        }

        setLatestMoveTrigger({
          fenBefore: fenBeforeBot,
          fenAfter: nextFen,
          from: moveRes.from,
          to: moveRes.to,
          promotion: moveRes.promotion,
          actorLabel: 'Stockfish',
        });

        const ended = evaluateGameEnd(nextBoard);
        if (ended) {
          await finalizeGame(ended.result, ended.reason, nextPgn, nextFen, nextSans.length);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Stockfish move failed.');
    } finally {
      setBotThinking(false);
    }
  };

  const handlePlayerMove = async (move: {
    from: string;
    to: string;
    promotion?: string;
    san: string;
    fenBefore: string;
  }) => {
    if (gameOverState || botThinking) return;
    setError(null);

    const nextBoard = new Chess();
    if (pgn.trim()) nextBoard.loadPgn(pgn);
    else nextBoard.load(fen);

    const fenBefore = nextBoard.fen();
    const res = nextBoard.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion as 'q' | 'r' | 'b' | 'n' | undefined,
    });
    if (!res) return;

    const nextSans = [...movesSan, res.san];
    const nextPgn = nextBoard.pgn();
    const nextFen = nextBoard.fen();
    setMovesSan(nextSans);
    setPgn(nextPgn);
    setFen(nextFen);
    setLastMove({ from: res.from, to: res.to });

    setLatestMoveTrigger({
      fenBefore,
      fenAfter: nextFen,
      from: res.from,
      to: res.to,
      promotion: res.promotion,
      actorLabel: mode === 'friend' ? (res.color === 'w' ? 'White' : 'Black') : 'You',
    });

    const ended = evaluateGameEnd(nextBoard);
    if (ended) {
      await finalizeGame(ended.result, ended.reason, nextPgn, nextFen, nextSans.length);
      return;
    }

    if (mode === 'ai' || mode === 'practice') {
      await triggerBotReply(nextFen, nextPgn, nextSans, mode);
    }
  };

  const handleUndo = () => {
    if (botThinking || gameOverState || movesSan.length === 0) return;
    const stepsBack = (mode === 'ai' || mode === 'practice') && movesSan.length >= 2 ? 2 : 1;
    const nextSans = movesSan.slice(0, movesSan.length - stepsBack);
    const replay = new Chess();
    for (const san of nextSans) {
      replay.move(san);
    }
    setMovesSan(nextSans);
    setPgn(replay.pgn());
    setFen(replay.fen());
    setLastMove(null);
    setPracticeHintMove(null);
    setLatestMoveTrigger(null);
  };

  const handleResign = async () => {
    if (gameOverState || movesSan.length === 0) return;
    await finalizeGame(
      'loss',
      mode === 'ai' ? 'Resigned against Stockfish' : 'Game resigned',
      pgn,
      fen,
      movesSan.length,
    );
  };

  useEffect(() => {
    setOrientation(playerColor);
  }, [playerColor]);

  const movePairs = useMemo(() => {
    const pairs: Array<{ num: number; white: string; black?: string }> = [];
    for (let i = 0; i < movesSan.length; i += 2) {
      pairs.push({
        num: Math.floor(i / 2) + 1,
        white: movesSan[i],
        black: movesSan[i + 1],
      });
    }
    return pairs;
  }, [movesSan]);

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-7 text-[#0B2545]">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0B2545]">
            Play &amp; Practice Chess
          </h1>
          <p className="text-sm text-[#475569] mt-1">
            {UI_COPY.playSubtitle}
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F8FAFC] rounded-lg border border-[#CBD5E1] self-start">
          <button
            type="button"
            onClick={() => {
              setMode('ai');
              setShowPracticeHint(false);
              startNewGame(playerColor, 'ai');
            }}
            className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'ai' ? 'bg-[#0B2545] text-[#FFFFFF]' : 'text-[#475569] hover:text-[#0B2545]'
            }`}
          >
            <Cpu className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Play vs AI</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('friend');
              setShowPracticeHint(false);
              startNewGame('w', 'friend');
            }}
            className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'friend'
                ? 'bg-[#0B2545] text-[#FFFFFF]'
                : 'text-[#475569] hover:text-[#0B2545]'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Play vs Friend</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('practice');
              setShowPracticeHint(true);
              startNewGame(playerColor, 'practice');
            }}
            className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'practice'
                ? 'bg-[#0B2545] text-[#FFFFFF]'
                : 'text-[#475569] hover:text-[#0B2545]'
            }`}
          >
            <Compass className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Practice Mode</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start text-[#0B2545]">
        {/* Chessboard Column */}
        <div className="lg:col-span-7 bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-3">
            <div className="text-sm font-bold text-[#0B2545]">
              {mode === 'ai'
                ? `Stockfish (${difficulty})`
                : mode === 'practice'
                  ? 'Practice Mode (Guided Stockfish)'
                  : 'Pass & Play Friend Match'}
            </div>
            <div className="flex items-center gap-2 text-xs font-mono font-semibold text-[#475569] tabular-nums">
              <span className="text-[#0B2545]">
                {chess.turn() === 'w' ? 'White' : 'Black'} to move
              </span>
              {(mode === 'ai' || mode === 'practice') && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#1E40AF]">Eval {engineEvalText}</span>
                </>
              )}
            </div>
          </div>

          <div className="max-w-[500px] mx-auto">
            <ChessBoardWidget
              fen={fen}
              orientation={orientation}
              interactive={!gameOverState && !botThinking}
              allowedColor={mode === 'friend' ? 'both' : playerColor}
              lastMove={lastMove}
              hintMove={showPracticeHint ? practiceHintMove : null}
              soundEnabled={soundEnabled}
              onMove={(m) => void handlePlayerMove(m)}
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#F8FAFC] border border-[#CBD5E1] text-[#0B2545] rounded-lg hover:border-[#1E40AF]"
              >
                <FlipVertical2 className="w-3.5 h-3.5" />
                <span>Flip Board</span>
              </button>
              <button
                type="button"
                onClick={handleUndo}
                disabled={movesSan.length === 0 || Boolean(gameOverState) || botThinking}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#F8FAFC] border border-[#CBD5E1] text-[#0B2545] rounded-lg hover:border-[#1E40AF] disabled:opacity-40"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Undo</span>
              </button>
              <button
                type="button"
                onClick={() => setSoundEnabled((s) => !s)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#F8FAFC] border border-[#CBD5E1] text-[#0B2545] rounded-lg hover:border-[#1E40AF]"
              >
                {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-[#B58927]" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span>{soundEnabled ? 'SFX On' : 'SFX Off'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowPracticeHint((h) => !h)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                  showPracticeHint
                    ? 'bg-[#D4AF37] text-[#0B2545] border-[#B58927]'
                    : 'bg-[#EFF6FF] border-[#BFDBFE] text-[#133C73] hover:bg-[#D4AF37] hover:text-[#0B2545] hover:border-[#B58927]'
                }`}
              >
                <Lightbulb className="w-3.5 h-3.5" />
                <span>{showPracticeHint && practiceHintMove ? `Best: ${practiceHintMove.san}` : 'Hint'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {!gameOverState && movesSan.length > 0 && mode !== 'practice' && (
                <button
                  type="button"
                  onClick={() => void handleResign()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-[#CBD5E1] bg-[#F8FAFC] text-[#475569] rounded-lg hover:border-[#0B2545] hover:text-[#0B2545]"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>Resign</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => startNewGame(playerColor, mode)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#D4AF37] text-[#0B2545] border border-[#B58927] rounded-lg hover:bg-[#E2C258]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restart</span>
              </button>
            </div>
          </div>

          {error && <p className="mt-3 text-xs font-medium text-[#B91C1C]">{error}</p>}
        </div>

        {/* Settings, Automatic Voice Commentary & Move History Column */}
        <div className="lg:col-span-5 space-y-5">
          <MoveVoiceCoachBar
            language={language}
            onLanguageChange={(lang) => void setLanguage(lang)}
            latestMoveTrigger={latestMoveTrigger}
          />

          {(mode === 'ai' || mode === 'practice') && (
            <div className="bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl p-5 space-y-4 shadow-sm">
              <h2 className="font-display text-base font-bold text-[#0B2545]">
                Match Setup
              </h2>

              {mode === 'ai' && (
                <div>
                  <label className="block text-xs font-bold text-[#133C73] mb-2">
                    Stockfish Strength
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(['beginner', 'intermediate', 'advanced', 'master'] as BotDifficulty[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setDifficulty(lvl)}
                        className={`px-3 py-2 text-xs font-semibold rounded-lg border capitalize transition-colors ${
                          difficulty === lvl
                            ? 'bg-[#0B2545] text-[#FFFFFF] border-[#D4AF37]'
                            : 'bg-[#F8FAFC] text-[#475569] border-[#CBD5E1] hover:border-[#1E40AF]'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#133C73] mb-2">
                  Play As
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPlayerColor('w');
                      startNewGame('w', mode);
                    }}
                    className={`py-2 text-xs font-semibold rounded-lg border transition-colors ${
                      playerColor === 'w'
                        ? 'bg-[#0B2545] text-[#FFFFFF] border-[#D4AF37]'
                        : 'bg-[#F8FAFC] text-[#475569] border-[#CBD5E1]'
                    }`}
                  >
                    White (First Move)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPlayerColor('b');
                      startNewGame('b', mode);
                    }}
                    className={`py-2 text-xs font-semibold rounded-lg border transition-colors ${
                      playerColor === 'b'
                        ? 'bg-[#0B2545] text-[#FFFFFF] border-[#D4AF37]'
                        : 'bg-[#F8FAFC] text-[#475569] border-[#CBD5E1]'
                    }`}
                  >
                    Black
                  </button>
                </div>
              </div>
            </div>
          )}

          {gameOverState && (
            <div className="bg-[#0B2545] border-2 border-[#D4AF37] rounded-2xl p-5 shadow-md text-white">
              <h3 className="font-display text-lg font-bold text-[#F3D27A]">
                {gameOverState.reason}
              </h3>
              {savedNotice && <p className="text-xs text-[#E2E8F0] mt-1">{savedNotice}</p>}
              <div className="mt-4 flex flex-wrap gap-2.5">
                {pgn && (
                  <button
                    type="button"
                    onClick={() => navigate(`/performance?pgn=${encodeURIComponent(pgn)}`)}
                    className="px-4 py-2 bg-[#D4AF37] text-[#0B2545] text-xs font-bold rounded-lg hover:bg-[#E2C258]"
                  >
                    Analyze with Stockfish
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => startNewGame(playerColor, mode)}
                  className="px-4 py-2 border border-[#2B5288] bg-[#133C73] text-[#FFFFFF] text-xs font-semibold rounded-lg hover:border-[#D4AF37]"
                >
                  Play Again
                </button>
              </div>
            </div>
          )}

          <div className="bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-base font-bold text-[#0B2545]">
                Move History
              </h2>
              <button
                type="button"
                onClick={() => navigate(`/tutor?fen=${encodeURIComponent(fen)}`)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E40AF] hover:underline"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[#B58927]" />
                <span>Open in AI Tutor</span>
              </button>
            </div>

            {movePairs.length === 0 ? (
              <p className="text-xs text-[#64748B] py-6 text-center">
                Make a move on the board to begin the match.
              </p>
            ) : (
              <div className="max-h-60 overflow-y-auto border border-[#E2E8F0] rounded-lg divide-y divide-[#E2E8F0] bg-[#F8FAFC]">
                {movePairs.map((pair) => (
                  <div
                    key={pair.num}
                    className="grid grid-cols-12 px-3 py-2 text-xs font-mono tabular-nums"
                  >
                    <span className="col-span-2 text-[#B58927] font-bold">{pair.num}.</span>
                    <span className="col-span-5 font-bold text-[#0B2545]">{pair.white}</span>
                    <span className="col-span-5 text-[#475569]">{pair.black || ''}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
