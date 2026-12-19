import { GoogleGenAI } from '@google/genai';
import { Chess } from 'chess.js';
import { hashKey, TtlCache } from './analysisCache.ts';
import type { ExtractedSourceContent } from './contentExtractor.ts';
import { evaluatePosition, type GameAnalysisSummary } from './stockfishEngine.ts';

export type SupportedLanguage = 'en' | 'ta' | 'thanglish';
export type TtsVoiceName = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const lessonCache = new TtlCache<AnalyzedChessLesson>(150, 60 * 60 * 1000);
const narrationScriptCache = new TtlCache<string>(240, 60 * 60 * 1000);
const ttsAudioCache = new TtlCache<{ audioBase64: string; mimeType: string }>(
  180,
  45 * 60 * 1000,
);

export interface AnalyzedLessonStep {
  stepIndex: number;
  title: string;
  fen: string;
  bestMoveSan: string;
  timestamp: string;
  explanation: string;
  voiceScript: string;
}

export interface AnalyzedChessLesson {
  title: string;
  sourceType: 'youtube' | 'pdf' | 'text';
  sourceUrl: string;
  category: 'opening' | 'tactics' | 'endgame' | 'strategy' | 'youtube' | 'pdf' | 'text';
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  summary: string;
  extractedText: string;
  hasTranscript: boolean;
  hasChessMoves: boolean;
  initialFen: string;
  keyMoves: string[];
  concepts: string[];
  takeaways: string[];
  mainConcept?: string;
  advantagesDisadvantages?: string;
  tacticalIdeas?: string[];
  mistakesToAvoid?: string[];
  timestamps: string[];
  steps: AnalyzedLessonStep[];
  cached?: boolean;
  timingMs?: {
    extractMs: number;
    aiMs: number;
    totalMs: number;
  };
}

function parseJsonSafely<T>(raw: string): T {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      const slice = cleaned
        .slice(firstBrace, lastBrace + 1)
        .replace(/,\s*([}\]])/g, '$1')
        .replace(/[\u0000-\u0019]+/g, ' ');
      return JSON.parse(slice) as T;
    }
    throw new Error('AI returned malformed JSON.');
  }
}

async function createFastJsonInteraction(params: {
  input: string;
  systemInstruction: string;
  useUrlContext?: boolean;
  onChunk?: (chars: number) => void;
}): Promise<string> {
  const stream = await ai.interactions.create({
    model: 'gemini-3.5-flash-lite',
    input: params.input,
    system_instruction: `${params.systemInstruction} Output ONLY raw valid JSON starting with { and ending with }. Never wrap in markdown code fences.`,
    ...(params.useUrlContext ? { tools: [{ type: 'url_context' as const }] } : {}),
    generation_config: {
      thinking_level: 'minimal',
      max_output_tokens: 1800,
    },
    stream: true,
    store: false,
  });

  let text = '';
  let lastNotifiedAt = 0;
  for await (const event of stream) {
    if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
      text += event.delta.text;
      if (params.onChunk && text.length - lastNotifiedAt >= 280) {
        lastNotifiedAt = text.length;
        params.onChunk(text.length);
      }
    }
  }
  return text.trim();
}

let hydrogenRateLimitedUntil = 0;
let ttsLiteRateLimitedUntil = 0;
let ttsFlashRateLimitedUntil = 0;

export class TtsRateLimitError extends Error {
  spokenScript?: string;
  constructor(message: string, spokenScript?: string) {
    super(message);
    this.name = 'TtsRateLimitError';
    this.spokenScript = spokenScript;
  }
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('Rate limit');
}

async function runWithModelFallback<T>(
  primaryFn: (model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite') => Promise<T>,
): Promise<T> {
  if (Date.now() < hydrogenRateLimitedUntil) {
    return primaryFn('gemini-3.5-flash-lite');
  }
  try {
    return await primaryFn('gemini-4-hydrogen');
  } catch (err) {
    if (isRateLimitError(err)) {
      hydrogenRateLimitedUntil = Date.now() + 15 * 60 * 1000;
      return await primaryFn('gemini-3.5-flash-lite');
    }
    throw err;
  }
}

function validateExtractedMovesToSteps(
  detectedMoves: string[],
  rawSteps: Array<{
    title?: string;
    fen?: string;
    bestMoveSan?: string;
    timestamp?: string;
    explanation?: string;
    voiceScript?: string;
  }>,
): {
  hasChessMoves: boolean;
  initialFen: string;
  keyMoves: string[];
  steps: AnalyzedLessonStep[];
} {
  const startBoard = new Chess();

  const moveSequence: Array<{ fenBefore: string; san: string; moveLabel: string }> = [];
  if (detectedMoves.length >= 3) {
    const board = new Chess();
    for (let i = 0; i < Math.min(detectedMoves.length, 24); i++) {
      const fenBefore = board.fen();
      try {
        const moved = board.move(detectedMoves[i]);
        if (!moved) break;
        moveSequence.push({
          fenBefore,
          san: moved.san,
          moveLabel: `${Math.floor(i / 2) + 1}${moved.color === 'w' ? '.' : '...'} ${moved.san}`,
        });
      } catch {
        break;
      }
    }
  }

  // Keep analyzed sections focused and concise while preserving full detected key moves
  const totalSections = Math.min(6, Math.max(rawSteps.length, Math.min(moveSequence.length, 4)));
  const finalSteps: AnalyzedLessonStep[] = [];

  for (let i = 0; i < totalSections; i++) {
    const aiStep = rawSteps[i];
    const seqMatch = moveSequence[i];

    let stepFen = startBoard.fen();
    let bestMoveSan = '';

    if (seqMatch) {
      stepFen = seqMatch.fenBefore;
      bestMoveSan = seqMatch.san;
    } else if (aiStep?.fen && aiStep.fen.trim()) {
      try {
        const b = new Chess(aiStep.fen.trim());
        stepFen = b.fen();
        if (aiStep.bestMoveSan && aiStep.bestMoveSan.trim()) {
          const legal = b.moves({ verbose: true }).find((m) => m.san === aiStep.bestMoveSan?.trim());
          if (legal) bestMoveSan = legal.san;
        }
      } catch {
        stepFen =
          moveSequence.length > 0 ? moveSequence[moveSequence.length - 1].fenBefore : startBoard.fen();
      }
    } else if (moveSequence.length > 0) {
      stepFen = moveSequence[moveSequence.length - 1].fenBefore;
    }

    const explanation = (
      aiStep?.explanation?.trim() ||
      (seqMatch
        ? `Play ${seqMatch.moveLabel} as presented in the source material to advance the main idea.`
        : 'Study this chess principle from the analyzed source.')
    ).slice(0, 2900);

    const rawVoiceScript = aiStep?.voiceScript?.trim();
    const voiceScript = (
      rawVoiceScript && rawVoiceScript.length >= explanation.length
        ? rawVoiceScript
        : `${explanation}${
            bestMoveSan
              ? ` Notice how playing ${bestMoveSan} shapes the position, improves piece activity, and sets up your next plan.`
              : ' Focus on piece coordination, king safety, and central control as you apply this idea.'
          }`
    ).slice(0, 2900);

    finalSteps.push({
      stepIndex: finalSteps.length,
      title: (
        aiStep?.title?.trim() ||
        (seqMatch ? `Move ${seqMatch.moveLabel}` : `Section ${finalSteps.length + 1}`)
      ).slice(0, 140),
      fen: stepFen,
      bestMoveSan,
      timestamp: (aiStep?.timestamp || '').slice(0, 24),
      explanation,
      voiceScript,
    });
  }

  if (finalSteps.length === 0) {
    finalSteps.push({
      stepIndex: 0,
      title: 'Core Lesson Overview',
      fen: startBoard.fen(),
      bestMoveSan: '',
      timestamp: '',
      explanation:
        'Explore the concepts extracted from this source using the interactive chessboard.',
      voiceScript:
        'Explore the concepts extracted from this source using the interactive chessboard.',
    });
  }

  const keyMoves = Array.from(
    new Set([
      ...moveSequence.map((m) => m.san),
      ...finalSteps.map((s) => s.bestMoveSan).filter(Boolean),
    ]),
  ).slice(0, 30);

  return {
    hasChessMoves: keyMoves.length > 0,
    initialFen: finalSteps[0].fen,
    keyMoves,
    steps: finalSteps,
  };
}

export function hasCachedLessonAnalysis(cacheKey: string): boolean {
  return lessonCache.get(cacheKey) !== undefined;
}

function sampleSourceText(raw: string, maxChars = 8000): string {
  if (raw.length <= maxChars) return raw;
  const third = Math.floor(maxChars / 3);
  const midStart = Math.floor(raw.length / 2 - third / 2);
  return [
    raw.slice(0, third),
    '\n...[middle section]...\n',
    raw.slice(midStart, midStart + third),
    '\n...[ending section]...\n',
    raw.slice(raw.length - third),
  ].join('');
}

export async function analyzeExtractedChessContent(params: {
  source: ExtractedSourceContent;
  onProgress?: (info: { stage: 'analyzing' | 'structuring'; message: string }) => void;
}): Promise<AnalyzedChessLesson> {
  const { source, onProgress } = params;

  const { value, hit } = await lessonCache.getOrCompute(source.cacheKey, async () => {
    const truncatedSource = sampleSourceText(source.extractedText, 4800);
    const shouldUseUrlContext =
      source.sourceType === 'youtube' &&
      !source.hasTranscript &&
      Boolean(source.sourceUrl) &&
      source.title.startsWith('YouTube Chess Video');

    const buildPrompt = (withUrlContext: boolean) => `Analyze this ${source.sourceType.toUpperCase()} chess lesson and return ONLY valid JSON matching the exact schema below.

Title: "${source.title}"
${source.authorName ? `Instructor: ${source.authorName}` : ''}
${withUrlContext ? `Video URL: ${source.sourceUrl}` : ''}
Transcript Available: ${source.hasTranscript ? 'YES' : 'NO'}
Detected Moves: ${source.detectedMoves.length > 0 ? source.detectedMoves.join(', ') : 'NONE'}
Timestamps: ${source.timestamps.length > 0 ? source.timestamps.join(' | ') : 'NONE'}

SOURCE CONTENT:
"""
${truncatedSource}
"""

JSON SCHEMA:
{
  "title": "Clean lesson title in English",
  "difficulty": "beginner" | "intermediate" | "advanced",
  "summary": "2 concise, complete English sentences introducing the chess topic and overall lesson summary.",
  "mainConcept": "1-2 clear sentences stating the central concept taught in the source (leave \"\" if not applicable).",
  "concepts": ["Up to 4 important chess principles taught in the source (concise sentences or phrases)"],
  "advantagesDisadvantages": "Strategic advantages and disadvantages discussed in the source, if any (leave \"\" if not taught).",
  "tacticalIdeas": ["Up to 3 tactical ideas or key positional motifs actually taught in the source (empty [] if none)"],
  "mistakesToAvoid": ["Up to 3 common mistakes to avoid if taught in the source (empty [] if none)"],
  "takeaways": ["2 concise final lesson takeaway sentences grounded in the source."],
  "steps": [
    {
      "title": "Short clear move or section heading",
      "fen": "Valid FEN only if exact position is known, else \"\"",
      "bestMoveSan": "Move in SAN like Nf3 if taught here, else \"\"",
      "timestamp": "MM:SS if known, else \"\"",
      "explanation": "2 crisp sentences explaining the move and why the move is played.",
      "voiceScript": "3-4 clear spoken coaching sentences explaining what move is played, why it is played, and what threat or plan it creates."
    }
  ]
}

STRICT RULES:
- Return 3-5 focused "steps" covering the key moves/phases actually taught in the source.
- ONLY include fields like "advantagesDisadvantages", "tacticalIdeas", and "mistakesToAvoid" when actually supported by the source content; leave empty string or [] rather than inventing content.
- Keep "explanation" crisp for visual cards and make "voiceScript" complete, clear, and conversational for audio narration.
- Ground every move, timestamp, principle, and warning strictly in the actual source content.`;

    const systemInstruction =
      'You are KnightMind AI, a concise chess instructor. Output ONLY valid JSON with crisp, well-structured, complete English sentences grounded strictly in the provided source.';

    let rawJson = '';
    let streamedNotified = false;
    const notifyStream = () => {
      if (!streamedNotified && onProgress) {
        streamedNotified = true;
        onProgress({
          stage: 'structuring',
          message: 'Structuring full lesson sections and key concepts...',
        });
      }
    };

    if (shouldUseUrlContext) {
      try {
        rawJson = await createFastJsonInteraction({
          input: buildPrompt(true),
          systemInstruction,
          useUrlContext: true,
          onChunk: notifyStream,
        });
      } catch {
        rawJson = '';
      }
    }

    if (!rawJson) {
      rawJson = await createFastJsonInteraction({
        input: buildPrompt(false),
        systemInstruction,
        useUrlContext: false,
        onChunk: notifyStream,
      });
    }

    if (!rawJson) {
      throw new Error('AI analyzer returned an empty response.');
    }

    type ParsedLessonShape = {
      title?: string;
      difficulty?: 'beginner' | 'intermediate' | 'advanced';
      summary?: string;
      mainConcept?: string;
      concepts?: string[];
      advantagesDisadvantages?: string;
      tacticalIdeas?: string[];
      mistakesToAvoid?: string[];
      takeaways?: string[];
      steps?: Array<{
        title?: string;
        fen?: string;
        bestMoveSan?: string;
        timestamp?: string;
        explanation?: string;
        voiceScript?: string;
      }>;
    };

    let parsed: ParsedLessonShape;
    try {
      parsed = parseJsonSafely<ParsedLessonShape>(rawJson);
    } catch {
      // Deterministic schema-enforced fallback if fast stream produced invalid JSON
      const retry = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: buildPrompt(false),
        system_instruction: `${systemInstruction} Escape all double quotes inside text values.`,
        generation_config: { thinking_level: 'minimal', max_output_tokens: 4096 },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              difficulty: { type: 'string', enum: ['beginner', 'intermediate', 'advanced'] },
              summary: { type: 'string' },
              mainConcept: { type: 'string' },
              concepts: { type: 'array', items: { type: 'string' } },
              advantagesDisadvantages: { type: 'string' },
              tacticalIdeas: { type: 'array', items: { type: 'string' } },
              mistakesToAvoid: { type: 'array', items: { type: 'string' } },
              takeaways: { type: 'array', items: { type: 'string' } },
              steps: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    fen: { type: 'string' },
                    bestMoveSan: { type: 'string' },
                    timestamp: { type: 'string' },
                    explanation: { type: 'string' },
                  },
                  required: ['title', 'explanation'],
                },
              },
            },
            required: ['title', 'difficulty', 'summary', 'concepts', 'takeaways', 'steps'],
          },
        },
        store: false,
      });
      parsed = parseJsonSafely<ParsedLessonShape>(retry.output_text || '');
    }

    const validated = validateExtractedMovesToSteps(source.detectedMoves, parsed.steps ?? []);

    return {
      title: (parsed.title || source.title).slice(0, 160),
      sourceType: source.sourceType,
      sourceUrl: source.sourceUrl,
      category: source.sourceType,
      difficulty:
        parsed.difficulty === 'beginner' ||
        parsed.difficulty === 'intermediate' ||
        parsed.difficulty === 'advanced'
          ? parsed.difficulty
          : 'intermediate',
      summary: (parsed.summary || `Complete analysis of ${source.title}`).slice(0, 3900),
      mainConcept: (parsed.mainConcept ?? '').trim().slice(0, 1000) || undefined,
      advantagesDisadvantages:
        (parsed.advantagesDisadvantages ?? '').trim().slice(0, 1200) || undefined,
      tacticalIdeas: (parsed.tacticalIdeas ?? [])
        .map((t) => String(t).trim().slice(0, 300))
        .filter(Boolean)
        .slice(0, 6),
      mistakesToAvoid: (parsed.mistakesToAvoid ?? [])
        .map((m) => String(m).trim().slice(0, 300))
        .filter(Boolean)
        .slice(0, 6),
      extractedText: source.extractedText,
      hasTranscript: source.hasTranscript,
      hasChessMoves: validated.hasChessMoves,
      initialFen: validated.initialFen,
      keyMoves: validated.keyMoves,
      concepts: (parsed.concepts ?? []).slice(0, 12).map((c) => String(c).slice(0, 230)),
      takeaways: (parsed.takeaways ?? []).slice(0, 10).map((t) => String(t).slice(0, 290)),
      timestamps: source.timestamps.slice(0, 20),
      steps: validated.steps,
    } satisfies AnalyzedChessLesson;
  });

  return {
    ...value,
    cached: hit,
  };
}

function expandChessNotationForSpeech(input: string): string {
  return input
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_`#]+/g, '')
    .replace(/\b(\d+)\.\.\.\s*/g, 'move $1 for Black, ')
    .replace(/\b(\d+)\.\s*/g, 'move $1, ')
    .replace(/\bO-O-O([+#])?/g, (_, suf) =>
      `queenside castling${suf === '#' ? ' with checkmate' : suf === '+' ? ' with check' : ''}`,
    )
    .replace(/\bO-O([+#])?/g, (_, suf) =>
      `kingside castling${suf === '#' ? ' with checkmate' : suf === '+' ? ' with check' : ''}`,
    )
    .replace(/\b([a-h])x([a-h][1-8])(=[QRBN])?([+#])?/g, (_, file, sq, promo, suf) => {
      const promoMap: Record<string, string> = {
        '=Q': ' promoting to Queen',
        '=R': ' promoting to Rook',
        '=B': ' promoting to Bishop',
        '=N': ' promoting to Knight',
      };
      return `${file}-pawn takes ${sq}${promo ? promoMap[promo] || '' : ''}${
        suf === '#' ? ', checkmate' : suf === '+' ? ', check' : ''
      }`;
    })
    .replace(/\b([KQRBN])([a-h]?[1-8]?)(x?)([a-h][1-8])(=[QRBN])?([+#])?/g, (_, p, dis, cap, sq, promo, suf) => {
      const pieceWord: Record<string, string> = {
        K: 'King',
        Q: 'Queen',
        R: 'Rook',
        B: 'Bishop',
        N: 'Knight',
      };
      const promoMap: Record<string, string> = {
        '=Q': ' promoting to Queen',
        '=R': ' promoting to Rook',
        '=B': ' promoting to Bishop',
        '=N': ' promoting to Knight',
      };
      const parts = [
        pieceWord[p] || p,
        dis ? dis : '',
        cap ? 'takes' : 'to',
        sq,
        promo ? promoMap[promo] || '' : '',
        suf === '#' ? 'checkmate' : suf === '+' ? 'with check' : '',
      ].filter(Boolean);
      return parts.join(' ');
    })
    .replace(/\s+/g, ' ')
    .trim();
}

async function prepareVoiceNarrationScript(
  englishText: string,
  voiceLanguage: SupportedLanguage,
): Promise<string> {
  const cleaned = englishText.trim().slice(0, 3600);
  if (!cleaned) return '';

  const expanded = expandChessNotationForSpeech(cleaned);
  if (voiceLanguage === 'en') {
    return expanded;
  }

  const scriptKey = `${voiceLanguage}:${hashKey(expanded)}`;
  const { value } = await narrationScriptCache.getOrCompute(scriptKey, async () => {
    const targetInstruction =
      voiceLanguage === 'ta'
        ? `Rewrite the following English chess explanation into natural, clear spoken Tamil (தமிழ் script) for audio voice-over.
Rules:
- Sound like a friendly human Tamil chess coach speaking naturally.
- Keep chess piece names, squares, and key technical terms cleanly pronounced (e.g., "நைட் f3", "பிஷப் c4", "கிங்ஸைடு கேஸ்லிங்", "f7 சதுரம்", "செக்", "செக்மேட்", "ஃபோர்க்", "பின்").
- Preserve the complete meaning and all chess moves accurately.
- Output ONLY the spoken Tamil script text with no bullet points, markdown, or intro.`
        : `Rewrite the following English chess explanation into natural, conversational Thanglish (spoken Tamil written phonetically in clear English Latin letters) for voice-over narration.
Rules:
- Sound like a real Tamil chess coach speaking casually in fluent Thanglish (e.g., "Ippo White Bishop-a c4 square-ku kondu varanga. Idhunaala Black king pakkathula irukura weak f7 pawn mele direct-aa pressure varudhu, aprom kingside castling-kum vazhi open aagudhu.").
- Do NOT output Tamil Unicode characters; write strictly in readable English letters with clear syllable breaks so an English TTS voice pronounces Tamil words naturally and accurately.
- Preserve all chess moves, square names, and chess concepts (e.g., "Knight to f3", "Bishop to c4", "fork", "pin", "checkmate", "center control").
- Keep the complete meaning without skipping details.
- Output ONLY the spoken Thanglish text with no bullet points or markdown.`;

    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: `${targetInstruction}\n\nSOURCE TEXT:\n${expanded}`,
      generation_config: { thinking_level: 'minimal', max_output_tokens: 2048 },
      store: false,
    });

    return interaction.output_text?.trim() || expanded;
  });

  return value;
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

const PIECE_NAMES: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

export async function explainPlayerMove(params: {
  fenBefore: string;
  fenAfter: string;
  from: string;
  to: string;
  promotion?: string;
  actorLabel?: string;
  language: SupportedLanguage;
  voice?: TtsVoiceName;
  includeAudio?: boolean;
}): Promise<MoveExplainResult> {
  const boardBefore = new Chess(params.fenBefore);
  const moveRes = boardBefore.move({
    from: params.from,
    to: params.to,
    promotion: params.promotion as 'q' | 'r' | 'b' | 'n' | undefined,
  });
  if (!moveRes) {
    throw new Error('Illegal chess move.');
  }

  const verifiedAfter = boardBefore.fen();
  const [evalBefore, evalAfter] = await Promise.all([
    evaluatePosition(params.fenBefore, 7),
    evaluatePosition(verifiedAfter, 7),
  ]);

  const moverColor = moveRes.color;
  const cpLoss =
    moverColor === 'w'
      ? Math.max(0, evalBefore.evaluationCp - evalAfter.evaluationCp)
      : Math.max(0, evalAfter.evaluationCp - evalBefore.evaluationCp);

  let moveQuality: MoveExplainResult['moveQuality'] = 'Solid';
  if (boardBefore.isCheckmate()) {
    moveQuality = 'Checkmate';
  } else if (evalBefore.bestMoveSan === moveRes.san || cpLoss <= 20) {
    moveQuality = 'Strong';
  } else if (cpLoss <= 85) {
    moveQuality = 'Solid';
  } else if (cpLoss <= 180) {
    moveQuality = 'Inaccuracy';
  } else {
    moveQuality = 'Mistake';
  }

  const pieceName = PIECE_NAMES[moveRes.piece] || 'piece';
  const events: string[] = [];
  if (moveRes.captured) events.push(`captured a ${PIECE_NAMES[moveRes.captured] || 'piece'}`);
  if (moveRes.flags.includes('k') || moveRes.flags.includes('q')) {
    events.push('castled to safeguard the king');
  }
  if (moveRes.promotion) {
    events.push(`promoted to a ${PIECE_NAMES[moveRes.promotion] || 'queen'}`);
  }
  if (boardBefore.isCheckmate()) events.push('delivered checkmate');
  else if (boardBefore.inCheck()) events.push('gave check');

  const actor = params.actorLabel || 'You';
  const prompt = `Explain this exact chess move in 2 concise, clear English sentences.

Mover: ${actor} (${moverColor === 'w' ? 'White' : 'Black'})
Piece Moved: ${pieceName} from ${moveRes.from} to ${moveRes.to} (SAN: ${moveRes.san})
Special Events: ${events.length > 0 ? events.join(', ') : 'positional/tactical maneuver'}
Engine Assessment: ${moveQuality} (centipawn loss: ${cpLoss}; best move before was ${evalBefore.bestMoveSan}; resulting eval: ${
    evalAfter.mateIn !== null
      ? `Mate in ${Math.abs(evalAfter.mateIn)}`
      : `${(evalAfter.evaluationCp / 100).toFixed(2)}`
  })
Resulting FEN: ${verifiedAfter}

Rules:
- Respond in plain, natural English without markdown, bullet points, or emojis.
- Start directly by stating what ${actor.toLowerCase()} moved (e.g., "${actor} moved the ${pieceName} from ${moveRes.from} to ${moveRes.to}").
- Explain the strategic or tactical significance (captures, checks, checkmate, castling, promotion, center control, or why it loses an advantage if cpLoss > 120).`;

  const interaction = await ai.interactions.create({
    model: 'gemini-3.5-flash-lite',
    input: prompt,
    system_instruction:
      'You are KnightMind AI chess coach. Output plain, clear English coaching sentences with no markdown.',
    generation_config: { thinking_level: 'minimal' },
    store: false,
  });

  const explanation =
    interaction.output_text?.trim() ||
    `${actor} moved the ${pieceName} from ${moveRes.from} to ${moveRes.to} (${moveRes.san}).`;

  let audioBase64: string | undefined;
  let mimeType: string | undefined;

  if (params.includeAudio) {
    try {
      const tts = await Promise.race([
        generateSpeechAudio({
          text: explanation,
          language: params.language,
          voice: params.voice,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Inline move TTS timeout')), 9000),
        ),
      ]);
      audioBase64 = tts.audioBase64;
      mimeType = tts.mimeType;
    } catch {
      // Client cleanly falls back to browser speechSynthesis
    }
  }

  return {
    explanation,
    moveQuality,
    evalCp: evalAfter.evaluationCp,
    mateIn: evalAfter.mateIn,
    bestMoveSan: evalAfter.bestMoveSan,
    audioBase64,
    mimeType,
  };
}

export async function askChessTutor(params: {
  question: string;
  fen: string;
  pgn?: string;
  bestMoveSan: string;
  evalDisplay: string;
  pvLineSan: string[];
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<{ answer: string; voiceSummary: string }> {
  const historyText = (params.history ?? [])
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Student' : 'KnightMind AI'}: ${m.content}`)
    .join('\n');

  const prompt = `Current Chess Position (FEN): ${params.fen}
Recent Moves (PGN): ${params.pgn || 'Custom / Starting Position'}
Stockfish Engine Evaluation: ${params.evalDisplay}
Stockfish Top Move: ${params.bestMoveSan || 'N/A'}
Stockfish Continuation: ${params.pvLineSan.join(' ') || 'N/A'}

${historyText ? `Recent Conversation:\n${historyText}\n` : ''}
Student Question: ${params.question}

Return ONLY valid JSON with:
{
  "answer": "Clear, thorough English chess coaching answer referencing concrete squares, threats, plans, and Stockfish's top move (${params.bestMoveSan}).",
  "voiceSummary": "2-3 sentence spoken summary in English."
}`;

  const text = await runWithModelFallback(async (model) => {
    const interaction = await ai.interactions.create({
      model,
      input: prompt,
      system_instruction:
        'You are KnightMind AI, a precise English-written chess tutor. Output ONLY valid JSON grounded in the provided FEN, PGN, and Stockfish evaluation.',
      generation_config: {
        thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
        max_output_tokens: 2048,
      },
      response_format: { type: 'text', mime_type: 'application/json' },
      store: false,
    });
    return interaction.output_text?.trim() || '';
  });

  if (!text) {
    throw new Error('AI Chess Tutor did not return a response.');
  }

  const parsed = parseJsonSafely<{ answer?: string; voiceSummary?: string }>(text);
  return {
    answer: (parsed.answer ?? '').trim(),
    voiceSummary: (parsed.voiceSummary ?? parsed.answer ?? '').trim(),
  };
}

export async function explainGameAnalysis(params: {
  analysis: GameAnalysisSummary;
}): Promise<{ coachSummary: string; trainingFocus: string[]; voiceSummary: string }> {
  const momentsText = params.analysis.criticalMoments
    .map(
      (m) =>
        `Move ${m.moveNumber}${m.color === 'w' ? '.' : '...'} ${m.san} (${m.classification}, -${m.cpLoss} cp; best was ${m.bestMoveSan})`,
    )
    .join('\n');

  const prompt = `Summarize this Stockfish chess game analysis clearly in English for the player.
White Accuracy: ${params.analysis.whiteAccuracy}% (Blunders: ${params.analysis.whiteBlunders}, Mistakes: ${params.analysis.whiteMistakes}, Inaccuracies: ${params.analysis.whiteInaccuracies})
Black Accuracy: ${params.analysis.blackAccuracy}% (Blunders: ${params.analysis.blackBlunders}, Mistakes: ${params.analysis.blackMistakes}, Inaccuracies: ${params.analysis.blackInaccuracies})
Critical Turning Points:
${momentsText || 'Clean game with minimal tactical errors.'}

Return ONLY valid JSON:
{
  "coachSummary": "Detailed English summary of key mistakes and stronger alternatives.",
  "trainingFocus": ["3 concrete training priorities"],
  "voiceSummary": "2-3 sentence spoken summary in English."
}`;

  const text = await runWithModelFallback(async (model) => {
    const interaction = await ai.interactions.create({
      model,
      input: prompt,
      system_instruction:
        'You are KnightMind AI Game Analyst. Output ONLY valid JSON in English grounded strictly in the Stockfish metrics provided.',
      generation_config: {
        thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
        max_output_tokens: 2048,
      },
      response_format: { type: 'text', mime_type: 'application/json' },
      store: false,
    });
    return interaction.output_text?.trim() || '';
  });

  if (!text) {
    throw new Error('Failed to generate post-game coaching summary.');
  }
  const parsed = parseJsonSafely<{
    coachSummary?: string;
    trainingFocus?: string[];
    voiceSummary?: string;
  }>(text);
  return {
    coachSummary: parsed.coachSummary ?? '',
    trainingFocus: (parsed.trainingFocus ?? []).slice(0, 4),
    voiceSummary: parsed.voiceSummary ?? parsed.coachSummary ?? '',
  };
}

export async function generateSpeechAudio(params: {
  text: string;
  language: SupportedLanguage;
  voice?: TtsVoiceName;
}): Promise<{ audioBase64: string; mimeType: string }> {
  const rawText = params.text.trim().slice(0, 3800);
  if (!rawText) {
    throw new Error('Text for voice generation cannot be empty.');
  }

  const allowedVoices: TtsVoiceName[] = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];
  const selectedVoice: TtsVoiceName =
    params.voice && allowedVoices.includes(params.voice) ? params.voice : 'Kore';

  const audioCacheKey = `${params.language}:${selectedVoice}:${hashKey(rawText)}`;

  const { value } = await ttsAudioCache.getOrCompute(audioCacheKey, async () => {
    const spokenScript = await prepareVoiceNarrationScript(rawText, params.language);

    const languageCode = params.language === 'ta' ? 'ta-IN' : 'en-US';
    const styleHint =
      params.language === 'ta'
        ? 'Warm, articulate Tamil chess instructor speaking naturally with clear pronunciation of chess squares and moves'
        : params.language === 'thanglish'
          ? 'Natural, friendly Chennai chess coach speaking fluent conversational Thanglish (Tamil words in English phonetics mixed cleanly with English chess terms) at a comfortable teaching pace'
          : 'Clear, encouraging, articulate chess instructor';

    const callTtsModel = async (
      model: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts',
    ) => {
      const interaction = await Promise.race([
        audioAi.interactions.create({
          model,
          input: [
            {
              type: 'text',
              text: spokenScript,
              annotations: [
                {
                  type: 'speech_metadata',
                  style: styleHint,
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [
              {
                language: languageCode,
                voice: selectedVoice,
              },
            ],
          },
          store: false,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('429 TTS request timed out during rate limit retry')), 9000),
        ),
      ]);

      const audio = interaction.output_audio;
      if (!audio?.data) {
        throw new Error('Voice generation model did not return audio data.');
      }
      return {
        audioBase64: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
      };
    };

    const callFlashOrThrow = async () => {
      if (Date.now() < ttsFlashRateLimitedUntil) {
        throw new TtsRateLimitError('AI voice service is temporarily rate-limited.', spokenScript);
      }
      try {
        return await callTtsModel('gemini-3.8-flash-tts');
      } catch (err) {
        if (isRateLimitError(err)) {
          ttsFlashRateLimitedUntil = Date.now() + 15 * 60 * 1000;
          throw new TtsRateLimitError(
            err instanceof Error ? err.message : 'AI voice rate limit reached.',
            spokenScript,
          );
        }
        throw err;
      }
    };

    if (Date.now() < ttsLiteRateLimitedUntil) {
      return callFlashOrThrow();
    }

    try {
      return await callTtsModel('gemini-3.8-flash-lite-tts');
    } catch (err) {
      if (isRateLimitError(err)) {
        ttsLiteRateLimitedUntil = Date.now() + 15 * 60 * 1000;
        return callFlashOrThrow();
      }
      throw err;
    }
  });

  return value;
}
