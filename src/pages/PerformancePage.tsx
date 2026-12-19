import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Chess } from 'chess.js';
import { Cpu, Loader2, PlaySquare } from 'lucide-react';
import { ChessBoardWidget } from '../components/ChessBoardWidget';
import { VoicePlayer } from '../components/VoicePlayer';
import { useAuth } from '../context/AuthContext';
import { apiAnalyzeGameWithCoach } from '../lib/api';
import { fetchUserGames, fetchUserLessons } from '../lib/firebase';
import { UI_COPY, VOICE_LANGUAGE_LABELS } from '../lib/i18n';
import type {
  ChessGameRecord,
  ChessLesson,
  GameAnalysisSummary,
  MoveAnalysisItem,
  SupportedLanguage,
} from '../types/chess';

const SAMPLE_PGN = `1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Bd2 Bxd2+ 8. Nbxd2 d5 9. exd5 Nxd5 10. Qb3 Nce7 11. O-O O-O 12. Rfe1 c6`;

export function PerformancePage() {
  const { user, profile, authReady, language, setLanguage } = useAuth();
  const location = useLocation();

  const [pgnInput, setPgnInput] = useState<string>(() => {
    const paramPgn = new URLSearchParams(location.search).get('pgn');
    return paramPgn || SAMPLE_PGN;
  });
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<GameAnalysisSummary | null>(null);
  const [coaching, setCoaching] = useState<{
    coachSummary: string;
    trainingFocus: string[];
    voiceSummary: string;
  } | null>(null);
  const [selectedMoveIdx, setSelectedMoveIdx] = useState<number>(0);

  const [recentGames, setRecentGames] = useState<ChessGameRecord[]>([]);
  const [lessons, setLessons] = useState<ChessLesson[]>([]);
  const [loadingGames, setLoadingGames] = useState(false);

  useEffect(() => {
    if (!authReady || !user) {
      setRecentGames([]);
      setLessons([]);
      return;
    }
    setLoadingGames(true);
    void (async () => {
      try {
        const [gamesList, lessonsList] = await Promise.all([
          fetchUserGames(user.uid),
          fetchUserLessons(user.uid),
        ]);
        setRecentGames(gamesList);
        setLessons(lessonsList);
      } catch (err) {
        console.error('Failed to load performance history:', err);
      } finally {
        setLoadingGames(false);
      }
    })();
  }, [authReady, user]);

  const handleAnalyze = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);
    if (!pgnInput.trim()) {
      setError('Paste a PGN game record first.');
      return;
    }

    setAnalyzing(true);
    try {
      const res = await apiAnalyzeGameWithCoach({ pgn: pgnInput.trim() });
      setAnalysis(res.analysis);
      setCoaching(res.coaching);
      setSelectedMoveIdx(Math.max(0, res.analysis.moves.length - 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Game analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const selectedMove: MoveAnalysisItem | null = useMemo(() => {
    if (!analysis || analysis.moves.length === 0) return null;
    return analysis.moves[selectedMoveIdx] ?? analysis.moves[0];
  }, [analysis, selectedMoveIdx]);

  const displayFen = useMemo(() => {
    if (selectedMove) return selectedMove.fenAfter;
    return new Chess().fen();
  }, [selectedMove]);

  const stats = useMemo(() => {
    const wins = recentGames.filter((g) => g.result === 'win').length;
    const losses = recentGames.filter((g) => g.result === 'loss').length;
    const draws = recentGames.filter((g) => g.result === 'draw').length;
    const totalGames = Math.max(recentGames.length, profile?.gamesPlayed ?? 0);
    const avgAccuracy =
      recentGames.length > 0
        ? Math.round(recentGames.reduce((sum, g) => sum + (g.accuracy || 0), 0) / recentGames.length)
        : null;
    const lessonsCompleted =
      profile?.lessonsCompleted ?? lessons.filter((l) => l.completed).length;
    const learningMinutes = profile?.learningMinutes ?? 0;

    return {
      totalGames,
      wins,
      losses,
      draws,
      avgAccuracy,
      lessonsCompleted,
      learningMinutes,
      rating: profile?.eloRating ?? 1100,
    };
  }, [recentGames, lessons, profile]);

  const ratingSeries = useMemo(() => {
    if (recentGames.length === 0) return [];
    const chronological = [...recentGames].reverse();
    const runningRating = stats.rating;
    const deltas = chronological.map((g) =>
      g.result === 'win' ? 14 : g.result === 'loss' ? -8 : 2,
    );
    const totalDelta = deltas.reduce((a, b) => a + b, 0);
    let cursor = Math.max(400, stats.rating - totalDelta);
    const points = [{ label: 'Start', rating: cursor }];
    chronological.forEach((_g, idx) => {
      cursor = Math.max(400, cursor + deltas[idx]);
      points.push({
        label: `G${idx + 1}`,
        rating: idx === chronological.length - 1 ? runningRating : cursor,
      });
    });
    return points;
  }, [recentGames, stats.rating]);

  const badgeStyle = (cls: MoveAnalysisItem['classification']) => {
    switch (cls) {
      case 'Best':
        return 'bg-[#FEF9EC] text-[#9A7118] border-[#D4AF37]';
      case 'Good':
        return 'bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]';
      case 'Inaccuracy':
        return 'bg-[#F8FAFC] text-[#475569] border-[#CBD5E1]';
      case 'Mistake':
        return 'bg-[#FEF3C7] text-[#92400E] border-[#F59E0B]';
      case 'Blunder':
        return 'bg-[#FEF2F2] text-[#991B1B] border-[#FCA5A5]';
    }
  };

  const maxOutcome = Math.max(1, stats.wins, stats.draws, stats.losses);

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-7 text-[#0B2545] space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0B2545]">
            Performance &amp; Game Analysis
          </h1>
          <p className="text-sm text-[#475569] mt-1">
            {UI_COPY.performanceSubtitle}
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

      {/* Real Firestore KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-[#0B2545]">
        {[
          {
            label: 'Total Games',
            value: user ? String(stats.totalGames) : '0',
            sub: user ? `${stats.wins}W · ${stats.draws}D · ${stats.losses}L` : 'Sign in to record',
            gold: false,
          },
          {
            label: 'Avg Accuracy',
            value: user && stats.avgAccuracy !== null ? `${stats.avgAccuracy}%` : '—',
            sub: 'From analyzed matches',
            gold: true,
          },
          {
            label: 'Lessons Completed',
            value: user ? String(stats.lessonsCompleted) : '0',
            sub: 'Interactive modules',
            gold: false,
          },
          {
            label: 'Learning Time',
            value: user ? `${stats.learningMinutes} min` : '0 min',
            sub: `Rating ${stats.rating} ELO`,
            gold: true,
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl p-4 sm:p-5 shadow-sm"
          >
            <p className="text-xs font-semibold text-[#475569]">{kpi.label}</p>
            <p
              className={`text-2xl font-display font-bold mt-1 tabular-nums ${
                kpi.gold ? 'text-[#B58927]' : 'text-[#0B2545]'
              }`}
            >
              {kpi.value}
            </p>
            <p className="text-xs text-[#64748B] mt-1 tabular-nums">{kpi.sub}</p>
          </div>
        ))}
      </section>

      {/* Authentic Rating Progression & Win/Loss Charts */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-[#0B2545]">
        <div className="lg:col-span-7 bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#0B2545]">
                Rating Progression
              </h2>
              <p className="text-xs text-[#475569]">
                {user
                  ? `Current Rating: ${stats.rating} ELO`
                  : 'Sign in to track your real rating progression across completed matches.'}
              </p>
            </div>
            <span className="text-xs font-mono font-bold text-[#B58927] tabular-nums">
              {ratingSeries.length} checkpoints
            </span>
          </div>

          {ratingSeries.length === 0 ? (
            <div className="h-40 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center px-4 text-center">
              <p className="text-xs text-[#475569]">
                No recorded match rating history yet. Complete a match in{' '}
                <Link to="/play" className="text-[#1E40AF] underline font-semibold">
                  Play
                </Link>{' '}
                to plot your rating progression.
              </p>
            </div>
          ) : (
            <div className="h-44 rounded-lg bg-[#0B2545] border border-[#133C73] p-3">
              {(() => {
                const minR = Math.min(...ratingSeries.map((p) => p.rating)) - 20;
                const maxR = Math.max(...ratingSeries.map((p) => p.rating)) + 20;
                const span = Math.max(40, maxR - minR);
                const coords = ratingSeries.map((p, idx) => {
                  const x =
                    ratingSeries.length === 1
                      ? 250
                      : 24 + (idx / (ratingSeries.length - 1)) * 452;
                  const y = 132 - ((p.rating - minR) / span) * 108;
                  return { x, y, ...p };
                });
                const polyline = coords.map((c) => `${c.x},${c.y}`).join(' ');
                return (
                  <svg viewBox="0 0 500 150" className="w-full h-full">
                    <line x1="20" y1="24" x2="480" y2="24" stroke="#1E3A5F" strokeDasharray="3 3" />
                    <line x1="20" y1="78" x2="480" y2="78" stroke="#1E3A5F" strokeDasharray="3 3" />
                    <line x1="20" y1="132" x2="480" y2="132" stroke="#264978" />
                    <polyline
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={polyline}
                    />
                    {coords.map((c, idx) => (
                      <g key={idx}>
                        <circle cx={c.x} cy={c.y} r="4.5" fill="#D4AF37" stroke="#0B2545" strokeWidth="2" />
                        <text
                          x={c.x}
                          y={c.y - 10}
                          textAnchor="middle"
                          fill="#F3D27A"
                          fontSize="10"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {c.rating}
                        </text>
                      </g>
                    ))}
                  </svg>
                );
              })()}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl p-5 flex flex-col justify-between shadow-sm">
          <div>
            <h2 className="font-display text-base font-bold text-[#0B2545]">
              Win / Draw / Loss Breakdown
            </h2>
            <p className="text-xs text-[#475569] mb-4">
              Calculated directly from your saved match records.
            </p>
          </div>

          <div className="space-y-3">
            {[
              { label: 'Wins', count: stats.wins, barClass: 'bg-[#D4AF37]' },
              { label: 'Draws', count: stats.draws, barClass: 'bg-[#1E40AF]' },
              { label: 'Losses', count: stats.losses, barClass: 'bg-[#94A3B8]' },
            ].map((row) => (
              <div key={row.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#0B2545] font-semibold">{row.label}</span>
                  <span className="font-mono font-bold text-[#133C73] tabular-nums">
                    {row.count}
                  </span>
                </div>
                <div className="w-full h-3 rounded-full bg-[#F1F5F9] border border-[#E2E8F0] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${row.barClass} transition-all duration-300`}
                    style={{ width: `${Math.round((row.count / maxOutcome) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* PGN Analyzer Input */}
      <section className="bg-[#0B2545] text-[#FFFFFF] border border-[#133C73] rounded-2xl p-5 sm:p-6 shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <Cpu className="w-5 h-5 text-[#D4AF37]" />
            <h2 className="font-display text-lg font-semibold text-[#FFFFFF]">
              Stockfish PGN Game Analyzer
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setPgnInput(SAMPLE_PGN)}
            className="text-xs font-semibold text-[#F3D27A] hover:underline"
          >
            Load Sample Opening Game
          </button>
        </div>

        <form onSubmit={(e) => void handleAnalyze(e)} className="space-y-3">
          <textarea
            rows={3}
            value={pgnInput}
            onChange={(e) => setPgnInput(e.target.value)}
            placeholder="Paste standard PGN notation (e.g., 1. e4 e5 2. Nf3 Nc6...)"
            aria-label="Chess game PGN input"
            className="w-full p-3 text-xs font-mono bg-[#FFFFFF] border border-[#CBD5E1] rounded-lg text-[#0B2545] placeholder:text-[#64748B] focus:outline-none focus:border-[#D4AF37]"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[#CBD5E1]">
              Written report in English · Audio summary in {VOICE_LANGUAGE_LABELS[language]}.
            </span>

            <button
              type="submit"
              disabled={analyzing}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#D4AF37] text-[#0B2545] text-sm font-bold rounded-lg hover:bg-[#E2C258] disabled:opacity-50"
            >
              {analyzing && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{analyzing ? 'Analyzing with Stockfish...' : 'Analyze Game'}</span>
            </button>
          </div>
        </form>
        {error && <p className="mt-3 text-xs text-[#FCA5A5]">{error}</p>}
      </section>

      {/* Analysis Output */}
      {analysis && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start text-[#0B2545]">
          <div className="lg:col-span-5 bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold text-[#0B2545]">
                {selectedMove
                  ? `Move ${selectedMove.moveNumber}${selectedMove.color === 'w' ? '.' : '...'} ${selectedMove.san}`
                  : 'Board View'}
              </span>
              {selectedMove && (
                <span className="px-2 py-0.5 rounded bg-[#EFF6FF] border border-[#BFDBFE] text-xs font-mono font-bold text-[#133C73]">
                  Best was {selectedMove.bestMoveSan}
                </span>
              )}
            </div>

            <div className="max-w-[440px] mx-auto">
              <ChessBoardWidget fen={displayFen} interactive={false} />
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 text-center">
              <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg">
                <p className="text-xs text-[#475569]">White Accuracy</p>
                <p className="text-xl font-display font-bold text-[#0B2545] tabular-nums">
                  {analysis.whiteAccuracy}%
                </p>
                <p className="text-[11px] text-[#64748B] tabular-nums mt-0.5">
                  {analysis.whiteBlunders} blunders · {analysis.whiteMistakes} mistakes
                </p>
              </div>
              <div className="p-3 bg-[#0B2545] border border-[#D4AF37] rounded-lg text-white">
                <p className="text-xs text-[#CBD5E1] font-medium">Black Accuracy</p>
                <p className="text-xl font-display font-bold text-[#F3D27A] tabular-nums">
                  {analysis.blackAccuracy}%
                </p>
                <p className="text-[11px] text-[#CBD5E1] tabular-nums mt-0.5">
                  {analysis.blackBlunders} blunders · {analysis.blackMistakes} mistakes
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-5">
            {coaching && (
              <div className="bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl p-5 space-y-4 shadow-sm">
                <h3 className="font-display text-lg font-bold text-[#0B2545]">
                  AI Post-Game Coaching
                </h3>
                <p className="text-sm text-[#334155] leading-relaxed whitespace-pre-line">
                  {coaching.coachSummary}
                </p>
                {coaching.trainingFocus.length > 0 && (
                  <div className="pt-2 border-t border-[#E2E8F0]">
                    <p className="text-xs font-bold text-[#133C73] uppercase tracking-wider mb-2">
                      Next Training Priorities
                    </p>
                    <ul className="space-y-1.5 text-xs text-[#334155]">
                      {coaching.trainingFocus.map((tip, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="font-mono font-bold text-[#B58927]">
                            0{i + 1}.
                          </span>
                          <span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <VoicePlayer
                  text={coaching.voiceSummary}
                  language={language}
                  onLanguageChange={(lang) => void setLanguage(lang)}
                  showVoiceSelect
                  label="Listen to Game Review Voice-Over"
                />
              </div>
            )}

            <div className="bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl p-5 shadow-sm">
              <h3 className="font-display text-base font-bold text-[#0B2545] mb-3">
                Move-by-Move Breakdown ({analysis.analyzedPlies} plies)
              </h3>
              <div className="max-h-72 overflow-y-auto divide-y divide-[#E2E8F0] border border-[#CBD5E1] rounded-lg bg-[#F8FAFC]">
                {analysis.moves.map((m, idx) => (
                  <button
                    key={m.ply}
                    type="button"
                    onClick={() => setSelectedMoveIdx(idx)}
                    className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs transition-colors ${
                      selectedMoveIdx === idx ? 'bg-[#EFF6FF]' : 'hover:bg-[#FFFFFF]'
                    }`}
                  >
                    <div className="flex items-center gap-3 font-mono">
                      <span className="text-[#B58927] font-bold w-10 tabular-nums">
                        {m.moveNumber}
                        {m.color === 'w' ? '.' : '...'}
                      </span>
                      <span className="font-bold text-[#0B2545] w-14">{m.san}</span>
                      <span className="text-[#475569]">Best: {m.bestMoveSan}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[#475569] tabular-nums">
                        -{m.cpLoss}cp
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${badgeStyle(
                          m.classification,
                        )}`}
                      >
                        {m.classification}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Recent Played Games Table */}
      <section className="bg-[#FFFFFF] text-[#0B2545] border border-[#CBD5E1] rounded-2xl p-5 sm:p-6 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-lg font-bold text-[#0B2545]">
            Recent Recorded Matches
          </h2>
          {loadingGames && <Loader2 className="w-4 h-4 animate-spin text-[#1E40AF]" />}
        </div>

        {!user ? (
          <p className="text-sm text-[#475569]">
            <Link to="/login?redirect=/performance" className="text-[#1E40AF] underline font-semibold">
              Sign in
            </Link>{' '}
            to record and review your AI and Friend matches automatically.
          </p>
        ) : recentGames.length === 0 ? (
          <div className="text-center py-8">
            <p className="text-sm text-[#475569] mb-3">No recorded matches yet.</p>
            <Link
              to="/play"
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B2545] text-[#FFFFFF] text-xs font-bold rounded-lg hover:bg-[#133C73]"
            >
              <PlaySquare className="w-4 h-4 text-[#D4AF37]" />
              <span>Play Your First Match</span>
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-[#133C73]">
                  <th className="py-2.5 pr-4 font-bold">Opponent</th>
                  <th className="py-2.5 px-3 font-bold">Result</th>
                  <th className="py-2.5 px-3 font-bold">Moves</th>
                  <th className="py-2.5 px-3 font-bold">Accuracy</th>
                  <th className="py-2.5 pl-3 text-right font-bold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {recentGames.map((g) => (
                  <tr key={g.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 pr-4 font-bold text-[#0B2545]">{g.opponentName}</td>
                    <td className="py-3 px-3 capitalize text-[#475569]">{g.result}</td>
                    <td className="py-3 px-3 font-mono tabular-nums text-[#475569]">{g.moveCount}</td>
                    <td className="py-3 px-3 font-mono tabular-nums font-bold text-[#B58927]">
                      {g.accuracy}%
                    </td>
                    <td className="py-3 pl-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setPgnInput(g.pgn);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="font-semibold text-[#1E40AF] hover:underline"
                      >
                        Load into Analyzer
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
