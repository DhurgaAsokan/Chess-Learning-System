import type { AnalyzedLessonDraft, SupportedLanguage } from '../types/chess';

export interface CuratedLessonModule {
  id: string;
  title: string;
  sourceType: 'curated';
  category: 'opening' | 'tactics' | 'endgame' | 'strategy';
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

export const CURATED_LESSONS: CuratedLessonModule[] = [
  {
    id: 'italian_opening_control',
    title: 'Italian Game: Center Control & Fast Castling',
    sourceType: 'curated',
    category: 'opening',
    difficulty: 'beginner',
    summary:
      'Master the classical Italian opening principles: claim the center with e4, develop knights before bishops, pressure the vulnerable f7 square with Bc4, and build a two-pawn center with c3 and d4.',
    extractedText:
      '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4. Classical Italian Game study focused on targeting f7, rapid castling, and establishing a two-pawn center.',
    initialFen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
    keyMoves: ['Bc4', 'c3', 'd4'],
    concepts: [
      'Targeting the vulnerable f7 square before Black castles',
      'Preparing a two-pawn center with c3 and d4',
      'Rapid kingside development and castling to connect rooks',
    ],
    mainConcept:
      'Control the center squares with pawns and active minor pieces while attacking f7 quickly.',
    advantagesDisadvantages:
      'White gains fast piece development and central pawn tension, though pushing d4 too early without c3 allows Black counterplay against e4.',
    tacticalIdeas: [
      'Sacrificing or pressurizing f7 when the Black king remains uncastled',
      'Attacking the c5 bishop with tempo after c3 and d4',
    ],
    mistakesToAvoid: [
      'Advancing d4 before supporting it with c3 or knight protection.',
      'Leaving the king in the center after opening the e-file.',
    ],
    takeaways: [
      'Develop knights and bishops toward central squares early.',
      'Support d4 with c3 before opening central files.',
      'Castle early to safeguard your king and activate the h1 rook.',
    ],
    timestamps: [],
    steps: [
      {
        stepIndex: 0,
        title: '1. Develop the King Bishop to c4',
        fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
        bestMoveSan: 'Bc4',
        timestamp: '',
        explanation:
          'Bishop to c4 aims directly at Black’s weakest early square near the king, f7, while clearing the back rank for kingside castling. Unlike Bb5, Bc4 keeps direct diagonal pressure on the kingside throughout the opening.',
        voiceScript:
          'Play Bishop to c4. This develops your bishop toward the center, aims at the vulnerable f7 pawn, and clears the path for kingside castling.',
      },
      {
        stepIndex: 1,
        title: '2. Prepare d4 with c3',
        fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
        bestMoveSan: 'c3',
        timestamp: '',
        explanation:
          'Playing c3 gives firm pawn support for an advance to d4. If Black captures on d4, White can recapture with the c3 pawn and maintain two strong central pawns side by side.',
        voiceScript:
          'Play c3 to prepare pushing your d-pawn to d4 with solid pawn support so you can keep a two-pawn center.',
      },
      {
        stepIndex: 2,
        title: '3. Strike the Center with d4',
        fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2P2N2/PP1P1PPP/RNBQK2R w KQkq - 1 5',
        bestMoveSan: 'd4',
        timestamp: '',
        explanation:
          'Advancing d4 immediately challenges Black’s e5 pawn and attacks the bishop on c5 with tempo. After exd4 and cxd4, White enjoys open diagonals for both bishops and active central space.',
        voiceScript:
          'Play d4! You strike the center right away and gain tempo by attacking the c5 bishop.',
      },
    ],
  },
  {
    id: 'knight_fork_tactics',
    title: 'Tactics Lab: Royal Knight Fork & Double Attack',
    sourceType: 'curated',
    category: 'tactics',
    difficulty: 'intermediate',
    summary:
      'Spot classic knight forks attacking the king and queen or rook simultaneously, and learn how temporary central captures create decisive double attacks.',
    extractedText:
      'Tactical study on Knight Forks (Nxc7+ forking e8 King and a8 Rook) and the center fork trick (Nxe5 followed by d4).',
    initialFen: 'r3k2r/ppp2ppp/2n5/3Np3/2B1P3/8/PPPP1PPP/R1BQK2R w KQkq - 0 8',
    keyMoves: ['Nxc7+', 'Nxe5'],
    concepts: [
      'Family and royal forks targeting an uncastled king',
      'Exploiting undefended corner rooks',
      'The classic center fork trick with Nxe5 and d4',
    ],
    mainConcept:
      'Use knights to attack two higher-value pieces simultaneously when opponents leave the king uncastled or pieces undefended.',
    advantagesDisadvantages:
      'Knights thrive in closed or tactical positions where opponents overlook L-shaped leaps, while trading off active knights neutralizes fork threats.',
    tacticalIdeas: [
      'Nxc7+ forks the uncastled e8 king and the a8 corner rook.',
      'Nxe5 followed by d4 wins back the knight with a central pawn fork.',
    ],
    mistakesToAvoid: [
      'Leaving the king on e8 with an opponent knight eyeing c7 or f7.',
      'Playing Nxe5 without checking whether the d4 pawn fork actually works.',
    ],
    takeaways: [
      'Always scan for checks that simultaneously attack a rook or queen.',
      'Castling early removes royal fork targets on c7 and f7.',
      'Temporary piece sacrifices often unlock a decisive pawn fork.',
    ],
    timestamps: [],
    steps: [
      {
        stepIndex: 0,
        title: '1. Deliver the Fork on c7',
        fen: 'r3k2r/ppp2ppp/2n5/3Np3/2B1P3/8/PPPP1PPP/R1BQK2R w KQkq - 0 8',
        bestMoveSan: 'Nxc7+',
        timestamp: '',
        explanation:
          'Knight takes c7 with check! Because the Black king is still uncastled on e8 and the rook sits on a8, the knight forks both high-value pieces simultaneously and forces material gain.',
        voiceScript:
          'Capture on c7 with check! The knight attacks both the Black king on e8 and the corner rook on a8.',
      },
      {
        stepIndex: 1,
        title: '2. Center Fork Trick Setup',
        fen: 'r1bqk2r/ppp2ppp/2n5/2b1p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 2 5',
        bestMoveSan: 'Nxe5',
        timestamp: '',
        explanation:
          'White captures on e5 as a tactical decoy. If Black recaptures with Knight takes e5, pushing d4 immediately forks the knight on e5 and the bishop on c5, recovering the piece with a better center.',
        voiceScript:
          'Play Knight takes e5, setting up the classic center fork trick with d4 on the very next move.',
      },
    ],
  },
  {
    id: 'lucena_rook_endgame',
    title: 'Endgame Essentials: King Activity & Passed Pawns',
    sourceType: 'curated',
    category: 'endgame',
    difficulty: 'intermediate',
    summary:
      'Convert extra pawns in the endgame by marching your king ahead of your passed pawn to seize opposition and escort the pawn to promotion.',
    extractedText:
      'King and pawn endgame principle: bring the king ahead of the passed d4 pawn with Ke3 to gain opposition and escort the pawn to promotion.',
    initialFen: '8/8/8/3k4/3P4/3K4/8/8 w - - 0 1',
    keyMoves: ['Ke3', 'Ke4'],
    concepts: [
      'King opposition in pawn endgames',
      'Leading with the king ahead of a passed pawn',
      'Capturing critical outflanking squares',
    ],
    takeaways: [
      'In endgames, the king transforms into an active attacking piece.',
      'Push your king in front of your passed pawn rather than pushing the pawn blindly.',
    ],
    timestamps: [],
    steps: [
      {
        stepIndex: 0,
        title: '1. Activate Your King Ahead of the Pawn',
        fen: '8/8/8/3k4/3P4/3K4/8/8 w - - 0 1',
        bestMoveSan: 'Ke3',
        timestamp: '',
        explanation:
          'In king and pawn endgames, pushing the pawn too early often allows the defender to blockade it. Stepping up with King to e3 maintains key outflanking options and fights for critical squares ahead of the d4 pawn.',
        voiceScript:
          'Move your King to e3 to stay flexible, outflank the defending king, and clear the path for your passed pawn.',
      },
    ],
  },
];

export function curatedToAnalyzedDraft(
  mod: CuratedLessonModule,
  language: SupportedLanguage = 'en',
): AnalyzedLessonDraft {
  return {
    id: mod.id,
    title: mod.title,
    sourceType: 'curated',
    sourceUrl: '',
    category: mod.category,
    difficulty: mod.difficulty,
    language,
    summary: mod.summary,
    extractedText: mod.extractedText,
    hasTranscript: true,
    hasChessMoves: true,
    initialFen: mod.initialFen,
    keyMoves: mod.keyMoves,
    concepts: mod.concepts,
    takeaways: mod.takeaways,
    mainConcept: mod.mainConcept,
    advantagesDisadvantages: mod.advantagesDisadvantages,
    tacticalIdeas: mod.tacticalIdeas,
    mistakesToAvoid: mod.mistakesToAvoid,
    timestamps: mod.timestamps,
    steps: mod.steps.map((s) => ({
      stepIndex: s.stepIndex,
      title: s.title,
      fen: s.fen,
      bestMoveSan: s.bestMoveSan,
      timestamp: s.timestamp,
      explanation: s.explanation,
      voiceScript: s.voiceScript,
    })),
  };
}
