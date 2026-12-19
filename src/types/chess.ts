export type SupportedLanguage = 'en' | 'ta' | 'thanglish';
export type TtsVoiceName = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export type BotDifficulty = 'beginner' | 'intermediate' | 'advanced' | 'master';

export interface UserProfile {
  uid: string;
  displayName: string;
  preferredLanguage: SupportedLanguage;
  eloRating: number;
  lessonsCompleted: number;
  gamesPlayed: number;
  gamesWon: number;
  streakDays: number;
  learningMinutes?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChessLesson {
  id: string;
  ownerId: string;
  title: string;
  sourceUrl: string;
  sourceType: 'youtube' | 'pdf' | 'text' | 'curated';
  language: SupportedLanguage;
  category: 'opening' | 'tactics' | 'endgame' | 'strategy' | 'youtube' | 'pdf' | 'text';
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  summary: string;
  extractedText: string;
  initialFen: string;
  keyMoves: string[];
  concepts: string[];
  takeaways: string[];
  mainConcept?: string;
  advantagesDisadvantages?: string;
  tacticalIdeas?: string[];
  mistakesToAvoid?: string[];
  timestamps: string[];
  completed: boolean;
  bookmarked: boolean;
  progressPercent: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LessonStep {
  id: string;
  ownerId: string;
  lessonId: string;
  stepIndex: number;
  title: string;
  fen: string;
  bestMoveSan: string;
  timestamp: string;
  explanation: string;
  voiceScript: string;
  createdAt?: unknown;
}

export interface AnalyzedLessonDraft {
  id?: string;
  title: string;
  sourceType: 'youtube' | 'pdf' | 'text' | 'curated';
  sourceUrl: string;
  category: ChessLesson['category'];
  difficulty: ChessLesson['difficulty'];
  language?: SupportedLanguage;
  summary: string;
  extractedText: string;
  hasTranscript?: boolean;
  hasChessMoves?: boolean;
  cached?: boolean;
  timingMs?: {
    extractMs: number;
    aiMs: number;
    totalMs: number;
  };
  initialFen: string;
  keyMoves: string[];
  concepts: string[];
  takeaways: string[];
  mainConcept?: string;
  advantagesDisadvantages?: string;
  tacticalIdeas?: string[];
  mistakesToAvoid?: string[];
  timestamps: string[];
  steps: Array<{
    stepIndex: number;
    title: string;
    fen: string;
    bestMoveSan: string;
    timestamp: string;
    explanation: string;
    voiceScript: string;
  }>;
}

export interface MoveExplainResult {
  explanation: string;
  moveQuality: 'Strong' | 'Solid' | 'Inaccuracy' | 'Mistake' | 'Checkmate';
  evalCp: number;
  mateIn: number | null;
  bestMoveSan: string;
  audioBase64?: string;
  mimeType?: string;
}

export interface BookmarkItem {
  id: string;
  ownerId: string;
  title: string;
  itemType: 'lesson' | 'position' | 'tutor_note';
  referenceId: string;
  fen: string;
  note: string;
  language: SupportedLanguage;
  createdAt?: unknown;
}

export interface ChessGameRecord {
  id: string;
  ownerId: string;
  opponentType: 'ai' | 'friend';
  opponentName: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced' | 'master' | 'local';
  playerColor: 'w' | 'b';
  status: 'active' | 'completed';
  result: 'win' | 'loss' | 'draw' | 'ongoing';
  resultReason: string;
  pgn: string;
  finalFen: string;
  moveCount: number;
  accuracy: number;
  blunders: number;
  mistakes: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TutorSession {
  id: string;
  ownerId: string;
  title: string;
  fen: string;
  language: SupportedLanguage;
  lastMessage: string;
  messageCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TutorMessage {
  id: string;
  ownerId: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  fen: string;
  bestMove: string;
  language: SupportedLanguage;
  createdAt?: unknown;
}

export interface EngineEvaluation {
  fen: string;
  bestMoveUci: string;
  bestMoveSan: string;
  from: string;
  to: string;
  promotion?: string;
  evaluationCp: number;
  mateIn: number | null;
  pvLineSan: string[];
  winProbability: number;
}

export interface MoveAnalysisItem {
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  fenBefore: string;
  fenAfter: string;
  bestMoveSan: string;
  evalBeforeCp: number;
  evalAfterCp: number;
  cpLoss: number;
  classification: 'Best' | 'Good' | 'Inaccuracy' | 'Mistake' | 'Blunder';
}

export interface GameAnalysisSummary {
  totalPlies: number;
  analyzedPlies: number;
  whiteAccuracy: number;
  blackAccuracy: number;
  whiteBlunders: number;
  whiteMistakes: number;
  whiteInaccuracies: number;
  blackBlunders: number;
  blackMistakes: number;
  blackInaccuracies: number;
  moves: MoveAnalysisItem[];
  criticalMoments: MoveAnalysisItem[];
}
