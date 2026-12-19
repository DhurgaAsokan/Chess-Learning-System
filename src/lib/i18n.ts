import type { SupportedLanguage } from '../types/chess';

// Language selection strictly governs AI Voice-Over / Audio Narration ONLY.
// Written UI menus, buttons, headings, dashboards, and lessons remain in English.
export const VOICE_LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  en: 'English Voice',
  ta: 'Tamil Voice (தமிழ்)',
  thanglish: 'Thanglish Voice',
};

export const LANGUAGE_LABELS = VOICE_LANGUAGE_LABELS;

export const UI_COPY = {
  heroHeading: 'Turn Any Chess Content Into an Interactive AI Lesson',
  heroDescription:
    'Paste a YouTube link, upload a PDF, or enter chess text. KnightMind AI extracts the actual content, explains every key concept in full, and pairs it with an interactive chessboard and multi-language voice coaching.',
  startLearning: 'Open Learning Workspace',
  exploreTutor: 'Open AI Chess Tutor',
  analyzerTitle: 'AI Chess Content Analyzer',
  youtubePlaceholder: 'Paste a YouTube chess link (e.g., https://youtube.com/watch?v=...)',
  pasteLink: 'Paste Link',
  analyzeButton: 'Analyze Content',
  playSubtitle:
    'Play against calibrated Stockfish levels, challenge a friend locally, or train in Practice Mode with voice coaching.',
  learnSubtitle:
    'Read complete structured lessons, inspect key chess moves and timestamps, and hear automatic voice explanations on the board.',
  tutorSubtitle:
    'Load any FEN position or PGN game, inspect Stockfish evaluations, and ask tactical or strategic questions.',
  performanceSubtitle:
    'Review your recorded match history, wins, learning time, rating progression, and Stockfish PGN accuracy.',
};
