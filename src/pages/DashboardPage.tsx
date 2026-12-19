import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  Check,
  FileText,
  FolderOpen,
  Loader2,
  MessageSquare,
  Search,
  Swords,
  Trash2,
  Youtube,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  deleteBookmark,
  deleteLesson,
  fetchTutorSessions,
  fetchUserBookmarks,
  fetchUserGames,
  fetchUserLessons,
  toggleLessonBookmark,
  updateUserPreferences,
} from '../lib/firebase';
import { VOICE_LANGUAGE_LABELS } from '../lib/i18n';
import type {
  BookmarkItem,
  ChessGameRecord,
  ChessLesson,
  SupportedLanguage,
  TutorSession,
} from '../types/chess';

type LibraryFilter = 'all' | 'youtube' | 'pdf' | 'text' | 'bookmarked' | 'tutor';

export function DashboardPage() {
  const { user, profile, authReady, language, setLanguage, refreshProfile } = useAuth();

  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);

  const [lessons, setLessons] = useState<ChessLesson[]>([]);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [games, setGames] = useState<ChessGameRecord[]>([]);
  const [tutorSessions, setTutorSessions] = useState<TutorSession[]>([]);
  const [loading, setLoading] = useState(false);

  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (profile?.displayName) {
      setDisplayName(profile.displayName);
    }
  }, [profile?.displayName]);

  const loadDashboardData = useCallback(async () => {
    if (!authReady || !user) return;
    setLoading(true);
    try {
      const [l, b, g, t] = await Promise.all([
        fetchUserLessons(user.uid),
        fetchUserBookmarks(user.uid),
        fetchUserGames(user.uid),
        fetchTutorSessions(user.uid),
      ]);
      setLessons(l);
      setBookmarks(b);
      setGames(g);
      setTutorSessions(t);
    } catch (err) {
      console.error('Dashboard load failed:', err);
    } finally {
      setLoading(false);
    }
  }, [authReady, user]);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !displayName.trim()) return;
    setSavingProfile(true);
    setProfileSaved(false);
    try {
      await updateUserPreferences(user.uid, {
        displayName: displayName.trim(),
        preferredLanguage: language,
      });
      await refreshProfile();
      setProfileSaved(true);
    } catch (err) {
      console.error('Profile update failed:', err);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDeleteBookmark = async (id: string) => {
    try {
      await deleteBookmark(id);
      setBookmarks((prev) => prev.filter((b) => b.id !== id));
    } catch (err) {
      console.error('Failed to delete bookmark:', err);
    }
  };

  const handleToggleLessonBookmark = async (lesson: ChessLesson) => {
    try {
      const next = !lesson.bookmarked;
      await toggleLessonBookmark(lesson.id, next);
      setLessons((prev) => prev.map((l) => (l.id === lesson.id ? { ...l, bookmarked: next } : l)));
    } catch (err) {
      console.error('Failed to update bookmark:', err);
    }
  };

  const handleDeleteLesson = async (lessonId: string) => {
    try {
      await deleteLesson(lessonId);
      setLessons((prev) => prev.filter((l) => l.id !== lessonId));
    } catch (err) {
      console.error('Failed to delete lesson:', err);
    }
  };

  const filteredLessons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return lessons.filter((l) => {
      if (libraryFilter === 'youtube' && l.sourceType !== 'youtube') return false;
      if (libraryFilter === 'pdf' && l.sourceType !== 'pdf') return false;
      if (libraryFilter === 'text' && l.sourceType !== 'text') return false;
      if (libraryFilter === 'bookmarked' && !l.bookmarked) return false;
      if (q && !l.title.toLowerCase().includes(q) && !l.summary.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [lessons, libraryFilter, searchQuery]);

  if (!authReady) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-[#1E40AF]" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16">
        <div className="bg-[#FFFFFF] text-[#0B2545] border border-[#CBD5E1] rounded-2xl p-7 text-center shadow-sm">
          <h1 className="font-display text-2xl font-bold text-[#0B2545] mb-2">
            KnightMind AI Library
          </h1>
          <p className="text-sm text-[#475569] mb-6">
            Sign in to save analyzed lessons, reopen past sessions, and track your chess progress.
          </p>
          <div className="flex justify-center gap-3">
            <Link
              to="/login?redirect=/dashboard"
              className="px-5 py-2.5 bg-[#0B2545] text-[#FFFFFF] text-sm font-bold rounded-lg hover:bg-[#133C73]"
            >
              Login
            </Link>
            <Link
              to="/register?redirect=/dashboard"
              className="px-5 py-2.5 border border-[#CBD5E1] bg-[#F8FAFC] text-[#0B2545] text-sm font-semibold rounded-lg hover:border-[#1E40AF]"
            >
              Create Account
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const winRate =
    profile && profile.gamesPlayed > 0
      ? Math.round((profile.gamesWon / profile.gamesPlayed) * 100)
      : 0;
  const continueLesson = lessons.find((l) => !l.completed) ?? lessons[0] ?? null;

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-7 space-y-6 text-[#0B2545]">
      {/* Header & Profile Settings */}
      <div className="bg-[#0B2545] text-[#FFFFFF] border border-[#133C73] rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-md">
        <div>
          <p className="text-xs font-semibold text-[#F3D27A] mb-1">
            Personal Learning Hub &amp; Library
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#FFFFFF]">
            Welcome, {profile?.displayName || user.displayName || 'Chess Learner'}
          </h1>
          <p className="text-xs text-[#CBD5E1] mt-1">
            {user.email}
            {loading ? ' · Syncing records...' : ''}
          </p>
        </div>

        <form onSubmit={(e) => void handleSaveProfile(e)} className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="dash-name" className="block text-xs font-semibold text-[#E2E8F0] mb-1">
              Display Name
            </label>
            <input
              id="dash-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="px-3 py-2 text-xs border border-[#2B5288] rounded-lg bg-[#071A33] text-[#FFFFFF] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
          <div>
            <label htmlFor="dash-lang" className="block text-xs font-semibold text-[#E2E8F0] mb-1">
              Voice-Over Audio Language
            </label>
            <select
              id="dash-lang"
              value={language}
              onChange={(e) => void setLanguage(e.target.value as SupportedLanguage)}
              className="px-3 py-2 text-xs border border-[#D4AF37]/70 rounded-lg bg-[#071A33] text-[#F3D27A] font-medium focus:outline-none focus:border-[#D4AF37]"
            >
              {(Object.keys(VOICE_LANGUAGE_LABELS) as SupportedLanguage[]).map((lang) => (
                <option key={lang} value={lang}>
                  {VOICE_LANGUAGE_LABELS[lang]}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#D4AF37] text-[#0B2545] text-xs font-bold rounded-lg hover:bg-[#E2C258]"
          >
            {profileSaved && <Check className="w-3.5 h-3.5" />}
            <span>{savingProfile ? 'Saving...' : 'Save Preferences'}</span>
          </button>
        </form>
      </div>

      {/* KPI Summary & Continue Learning */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-[#FFFFFF] border border-[#CBD5E1] rounded-xl p-4 shadow-sm">
          <p className="text-xs font-semibold text-[#475569]">Estimated Rating</p>
          <p className="text-2xl font-display font-bold text-[#B58927] mt-1 tabular-nums">
            {profile?.eloRating ?? 1100}
          </p>
        </div>
        <div className="bg-[#FFFFFF] border border-[#CBD5E1] rounded-xl p-4 shadow-sm">
          <p className="text-xs font-semibold text-[#475569]">Lessons Completed</p>
          <p className="text-2xl font-display font-bold text-[#0B2545] mt-1 tabular-nums">
            {profile?.lessonsCompleted ?? 0}
          </p>
        </div>
        <div className="bg-[#FFFFFF] border border-[#CBD5E1] rounded-xl p-4 shadow-sm">
          <p className="text-xs font-semibold text-[#475569]">Learning Time</p>
          <p className="text-2xl font-display font-bold text-[#0B2545] mt-1 tabular-nums">
            {profile?.learningMinutes ?? 0} min
          </p>
        </div>
        <div className="bg-[#FFFFFF] border border-[#CBD5E1] rounded-xl p-4 shadow-sm">
          <p className="text-xs font-semibold text-[#475569]">Games &amp; Win Rate</p>
          <p className="text-2xl font-display font-bold text-[#1E40AF] mt-1 tabular-nums">
            {profile?.gamesPlayed ?? 0} · {winRate}%
          </p>
        </div>
        <div className="col-span-2 lg:col-span-1 bg-[#EFF6FF] border border-[#D4AF37] rounded-xl p-4 flex flex-col justify-between shadow-sm">
          <p className="text-xs font-bold text-[#133C73]">Continue Learning</p>
          {continueLesson ? (
            <Link
              to={`/workspace?lessonId=${encodeURIComponent(continueLesson.id)}`}
              className="mt-1 text-xs font-bold text-[#0B2545] hover:text-[#1E40AF] inline-flex items-center justify-between gap-2"
            >
              <span className="truncate">{continueLesson.title}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0 text-[#B58927]" />
            </Link>
          ) : (
            <Link
              to="/"
              className="mt-1 text-xs font-bold text-[#0B2545] hover:text-[#1E40AF] inline-flex items-center gap-1"
            >
              <span>Analyze Content</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#B58927]" />
            </Link>
          )}
        </div>
      </section>

      {/* Chess Library (YouTube / PDF / Text / Bookmarks / Tutor Sessions) */}
      <section className="bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl p-5 sm:p-6 space-y-4 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-5 h-5 text-[#B58927]" />
            <h2 className="font-display text-lg font-bold text-[#0B2545]">
              Analyzed Lesson &amp; Session Library
            </h2>
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search saved lessons..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] text-[#0B2545] placeholder:text-[#64748B] focus:outline-none focus:border-[#1E40AF]"
            />
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All Lessons (${lessons.length})` },
              {
                id: 'youtube',
                label: `YouTube (${lessons.filter((l) => l.sourceType === 'youtube').length})`,
              },
              {
                id: 'pdf',
                label: `PDF (${lessons.filter((l) => l.sourceType === 'pdf').length})`,
              },
              {
                id: 'text',
                label: `Text (${lessons.filter((l) => l.sourceType === 'text').length})`,
              },
              {
                id: 'bookmarked',
                label: `Bookmarked (${lessons.filter((l) => l.bookmarked).length})`,
              },
              {
                id: 'tutor',
                label: `Tutor Sessions (${tutorSessions.length})`,
              },
            ] as Array<{ id: LibraryFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setLibraryFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                libraryFilter === tab.id
                  ? 'bg-[#0B2545] text-[#FFFFFF] border-[#D4AF37]'
                  : 'bg-[#F8FAFC] text-[#475569] border-[#CBD5E1] hover:border-[#1E40AF]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {libraryFilter === 'tutor' ? (
          tutorSessions.length === 0 ? (
            <p className="text-xs text-[#475569] py-6">
              No saved AI Tutor threads yet. Ask a question on the{' '}
              <Link to="/tutor" className="text-[#1E40AF] underline font-semibold">
                AI Chess Tutor
              </Link>{' '}
              page to save a coaching session.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {tutorSessions.map((s) => (
                <div
                  key={s.id}
                  className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#1E40AF] mb-1">
                      <MessageSquare className="w-3.5 h-3.5 text-[#B58927]" />
                      <span>{s.messageCount} messages</span>
                    </div>
                    <p className="text-sm font-bold text-[#0B2545] line-clamp-2">{s.title}</p>
                    <p className="text-xs text-[#475569] line-clamp-2 mt-1">{s.lastMessage}</p>
                  </div>
                  <Link
                    to={`/tutor?sessionId=${encodeURIComponent(s.id)}`}
                    className="text-xs font-semibold text-[#1E40AF] hover:underline inline-flex items-center gap-1"
                  >
                    <span>Reopen Coaching Thread</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              ))}
            </div>
          )
        ) : filteredLessons.length === 0 ? (
          <div className="text-center py-8 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl">
            <p className="text-xs text-[#475569] mb-3">
              No lessons match this filter yet.
            </p>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B2545] text-[#FFFFFF] text-xs font-bold rounded-lg hover:bg-[#133C73]"
            >
              <span>Analyze YouTube, PDF, or Text</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#D4AF37]" />
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredLessons.map((l) => (
              <div
                key={l.id}
                className="p-4 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] hover:border-[#D4AF37] transition-colors flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase text-[#1E40AF]">
                      {l.sourceType === 'youtube' ? (
                        <Youtube className="w-3.5 h-3.5 text-[#B58927]" />
                      ) : l.sourceType === 'pdf' ? (
                        <FileText className="w-3.5 h-3.5 text-[#B58927]" />
                      ) : (
                        <BookOpen className="w-3.5 h-3.5 text-[#B58927]" />
                      )}
                      {l.sourceType}
                    </span>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleToggleLessonBookmark(l)}
                        aria-label="Toggle lesson bookmark"
                        className={`p-1 rounded ${
                          l.bookmarked ? 'text-[#B58927]' : 'text-[#64748B] hover:text-[#0B2545]'
                        }`}
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteLesson(l.id)}
                        aria-label={`Delete ${l.title}`}
                        className="p-1 text-[#64748B] hover:text-[#B91C1C]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <h3 className="text-sm font-bold text-[#0B2545] line-clamp-2">{l.title}</h3>
                  <p className="text-xs text-[#475569] line-clamp-2 mt-1">{l.summary}</p>
                </div>

                <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-between text-xs">
                  <span className="text-[#64748B] tabular-nums">{l.progressPercent}% complete</span>
                  <Link
                    to={`/workspace?lessonId=${encodeURIComponent(l.id)}`}
                    className="font-semibold text-[#1E40AF] hover:underline inline-flex items-center gap-1"
                  >
                    <span>Reopen in Workspace</span>
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Bookmarked Positions & Recent Matches */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Bookmark className="w-4 h-4 text-[#B58927]" />
              <h2 className="font-display text-base font-bold text-[#0B2545]">
                Bookmarked Board Positions ({bookmarks.length})
              </h2>
            </div>
          </div>

          {bookmarks.length === 0 ? (
            <p className="text-xs text-[#64748B] py-4">
              Bookmark key positions from Workspace or AI Chess Tutor to review them here.
            </p>
          ) : (
            <div className="space-y-3">
              {bookmarks.slice(0, 6).map((b) => (
                <div
                  key={b.id}
                  className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0B2545] truncate">{b.title}</p>
                    <p className="text-xs text-[#475569] mt-1 line-clamp-2">{b.note}</p>
                    <Link
                      to={`/tutor?fen=${encodeURIComponent(b.fen)}`}
                      className="inline-flex items-center gap-1 mt-2 text-xs font-semibold text-[#1E40AF] hover:underline"
                    >
                      <span>Open Position in Tutor</span>
                      <ArrowRight className="w-3 h-3" />
                    </Link>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteBookmark(b.id)}
                    aria-label={`Remove bookmark ${b.title}`}
                    className="p-1.5 text-[#64748B] hover:text-[#B91C1C]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-6 bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Swords className="w-4 h-4 text-[#B58927]" />
              <h2 className="font-display text-base font-bold text-[#0B2545]">
                Recent Chess Games ({games.length})
              </h2>
            </div>
            <Link to="/play" className="text-xs font-semibold text-[#1E40AF] hover:underline">
              Play New Match →
            </Link>
          </div>

          {games.length === 0 ? (
            <p className="text-xs text-[#64748B] py-4">
              Complete a game against Stockfish or a friend to track your match history.
            </p>
          ) : (
            <div className="space-y-3">
              {games.slice(0, 6).map((g) => (
                <div
                  key={g.id}
                  className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-bold text-[#0B2545]">{g.opponentName}</p>
                    <p className="text-xs text-[#475569] mt-0.5 capitalize tabular-nums">
                      {g.result} · {g.moveCount} moves · {g.accuracy}% accuracy
                    </p>
                  </div>
                  <Link
                    to={`/performance?pgn=${encodeURIComponent(g.pgn)}`}
                    className="text-xs font-semibold text-[#1E40AF] hover:underline shrink-0"
                  >
                    Analyze →
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
