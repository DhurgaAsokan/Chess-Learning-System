import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { Chess } from 'chess.js';

const require = createRequire(import.meta.url);
const stockfishModule = require('stockfish') as {
  findEngine: (flavor?: string) => string;
};

const ENGINE_PATH = stockfishModule.findEngine('lite-single');

export type BotDifficulty = 'beginner' | 'intermediate' | 'advanced' | 'master';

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

function validateFenOrThrow(fen: string): Chess {
  if (typeof fen !== 'string' || fen.length < 10 || fen.length > 120 || /[\r\n]/.test(fen)) {
    throw new Error('Invalid FEN format.');
  }
  try {
    return new Chess(fen);
  } catch {
    throw new Error('Illegal or malformed chess position (FEN).');
  }
}

function uciToSanList(fen: string, pvUci: string[]): string[] {
  const chess = new Chess(fen);
  const sans: string[] = [];
  for (const uci of pvUci.slice(0, 6)) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) break;
    try {
      const move = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci[4] as 'q' | 'r' | 'b' | 'n' | undefined,
      });
      if (!move) break;
      sans.push(move.san);
    } catch {
      break;
    }
  }
  return sans;
}

function cpToWinProbability(cp: number, mateIn: number | null): number {
  if (mateIn !== null) {
    return mateIn > 0 ? 99 : 1;
  }
  const clamped = Math.max(-1500, Math.min(1500, cp));
  const prob = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
  return Math.round(Math.max(1, Math.min(99, prob)));
}

async function runUciCommands(commands: string[], timeoutMs = 10000): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [ENGINE_PATH], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const lines: string[] = [];
    let buffer = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        reject(new Error('Stockfish engine timed out.'));
      }
    }, timeoutMs);

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.stdin.write('quit\n');
      } catch {
        // ignore
      }
      setTimeout(() => {
        if (!child.killed) child.kill('SIGKILL');
      }, 150);
      if (err) reject(err);
      else resolve(lines);
    };

    child.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop() ?? '';
      for (const line of parts) {
        const trimmed = line.trim();
        if (trimmed) {
          lines.push(trimmed);
          if (trimmed.startsWith('bestmove ')) {
            finish();
            return;
          }
        }
      }
    });

    child.stderr.on('data', () => {
      // Ignore non-fatal engine stderr
    });

    child.on('error', (err) => finish(err));
    child.on('exit', (code) => {
      if (!settled) {
        if (lines.some((l) => l.startsWith('bestmove '))) {
          finish();
        } else {
          finish(new Error(`Stockfish exited unexpectedly with code ${code ?? 'unknown'}.`));
        }
      }
    });

    for (const cmd of commands) {
      child.stdin.write(`${cmd}\n`);
    }
  });
}

function parseBestInfo(fen: string, lines: string[]): {
  bestMoveUci: string;
  cpFromSideToMove: number;
  mateFromSideToMove: number | null;
  pvUci: string[];
} {
  let bestMoveUci = '';
  let cp = 0;
  let mate: number | null = null;
  let pvUci: string[] = [];

  for (const line of lines) {
    if (line.startsWith('info ') && line.includes(' score ')) {
      const cpMatch = line.match(/score cp (-?\d+)/);
      const mateMatch = line.match(/score mate (-?\d+)/);
      if (cpMatch) {
        cp = Number.parseInt(cpMatch[1], 10);
        mate = null;
      } else if (mateMatch) {
        mate = Number.parseInt(mateMatch[1], 10);
        cp = mate > 0 ? 10000 : -10000;
      }
      const pvMatch = line.match(/ pv (.+)$/);
      if (pvMatch) {
        pvUci = pvMatch[1].trim().split(/\s+/);
      }
    } else if (line.startsWith('bestmove ')) {
      const parts = line.split(/\s+/);
      bestMoveUci = parts[1] ?? '';
    }
  }

  // Normalize score to White's perspective
  const turn = fen.split(' ')[1] === 'b' ? -1 : 1;
  return {
    bestMoveUci,
    cpFromSideToMove: cp * turn,
    mateFromSideToMove: mate === null ? null : mate * turn,
    pvUci,
  };
}

export async function evaluatePosition(fen: string, depth = 11): Promise<EngineEvaluation> {
  const chess = validateFenOrThrow(fen);
  const safeDepth = Math.max(2, Math.min(15, Math.floor(depth)));

  if (chess.isGameOver()) {
    const turn = chess.turn();
    const isCheckmate = chess.isCheckmate();
    const evaluationCp = isCheckmate ? (turn === 'w' ? -10000 : 10000) : 0;
    const mateIn = isCheckmate ? (turn === 'w' ? -1 : 1) : null;
    return {
      fen,
      bestMoveUci: '',
      bestMoveSan: '',
      from: '',
      to: '',
      evaluationCp,
      mateIn,
      pvLineSan: [],
      winProbability: cpToWinProbability(evaluationCp, mateIn),
    };
  }

  const lines = await runUciCommands([
    'uci',
    'isready',
    `position fen ${fen}`,
    `go depth ${safeDepth}`,
  ]);

  const parsed = parseBestInfo(fen, lines);
  const uci = parsed.bestMoveUci;
  if (!uci || uci === '(none)') {
    throw new Error('No legal moves found for the provided position.');
  }

  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci[4];
  const moveObj = chess.move({
    from,
    to,
    promotion: promotion as 'q' | 'r' | 'b' | 'n' | undefined,
  });

  return {
    fen,
    bestMoveUci: uci,
    bestMoveSan: moveObj?.san ?? uci,
    from,
    to,
    promotion,
    evaluationCp: parsed.cpFromSideToMove,
    mateIn: parsed.mateFromSideToMove,
    pvLineSan: uciToSanList(fen, parsed.pvUci),
    winProbability: cpToWinProbability(parsed.cpFromSideToMove, parsed.mateFromSideToMove),
  };
}

export async function getBotMove(
  fen: string,
  difficulty: BotDifficulty = 'intermediate',
): Promise<EngineEvaluation> {
  const chess = validateFenOrThrow(fen);
  if (chess.isGameOver()) {
    throw new Error('The game is already over.');
  }

  const profileMap: Record<BotDifficulty, { skill: number; depth: number }> = {
    beginner: { skill: 2, depth: 3 },
    intermediate: { skill: 8, depth: 6 },
    advanced: { skill: 14, depth: 10 },
    master: { skill: 20, depth: 13 },
  };
  const { skill, depth } = profileMap[difficulty] ?? profileMap.intermediate;

  const lines = await runUciCommands([
    'uci',
    `setoption name Skill Level value ${skill}`,
    'isready',
    `position fen ${fen}`,
    `go depth ${depth}`,
  ]);

  const parsed = parseBestInfo(fen, lines);
  const uci = parsed.bestMoveUci;
  if (!uci || uci === '(none)') {
    throw new Error('Engine could not find a legal move.');
  }

  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci[4];
  const moveObj = chess.move({
    from,
    to,
    promotion: promotion as 'q' | 'r' | 'b' | 'n' | undefined,
  });

  return {
    fen,
    bestMoveUci: uci,
    bestMoveSan: moveObj?.san ?? uci,
    from,
    to,
    promotion,
    evaluationCp: parsed.cpFromSideToMove,
    mateIn: parsed.mateFromSideToMove,
    pvLineSan: uciToSanList(fen, parsed.pvUci),
    winProbability: cpToWinProbability(parsed.cpFromSideToMove, parsed.mateFromSideToMove),
  };
}

function classifyCpLoss(cpLoss: number, isBestMove: boolean): MoveAnalysisItem['classification'] {
  if (isBestMove || cpLoss <= 18) return 'Best';
  if (cpLoss <= 55) return 'Good';
  if (cpLoss <= 120) return 'Inaccuracy';
  if (cpLoss <= 260) return 'Mistake';
  return 'Blunder';
}

function accuracyFromAvgLoss(avgLoss: number): number {
  const score = 103.1668 * Math.exp(-0.004354 * Math.max(0, avgLoss)) - 3.1669;
  return Math.round(Math.max(12, Math.min(100, score)));
}

export async function analyzeGameWithStockfish(pgn: string): Promise<GameAnalysisSummary> {
  if (typeof pgn !== 'string' || pgn.length < 2 || pgn.length > 16000) {
    throw new Error('Please provide a valid PGN with at least one move.');
  }

  const loader = new Chess();
  try {
    loader.loadPgn(pgn);
  } catch {
    throw new Error('Unable to parse PGN. Please verify standard chess notation.');
  }

  const history = loader.history({ verbose: true });
  if (history.length === 0) {
    throw new Error('The PGN contains no moves to analyze.');
  }

  const maxPlies = Math.min(history.length, 44);
  const replay = new Chess();
  const snapshots: Array<{
    ply: number;
    moveNumber: number;
    color: 'w' | 'b';
    san: string;
    uci: string;
    fenBefore: string;
    fenAfter: string;
  }> = [];

  for (let i = 0; i < maxPlies; i++) {
    const m = history[i];
    const fenBefore = replay.fen();
    const moveRes = replay.move(m.san);
    const fenAfter = replay.fen();
    snapshots.push({
      ply: i + 1,
      moveNumber: Math.floor(i / 2) + 1,
      color: m.color,
      san: moveRes.san,
      uci: `${moveRes.from}${moveRes.to}${moveRes.promotion ?? ''}`,
      fenBefore,
      fenAfter,
    });
  }

  // Evaluate unique positions concurrently with a bounded 4-worker pool
  const uniqueFens = Array.from(
    new Set([snapshots[0].fenBefore, ...snapshots.map((s) => s.fenAfter)]),
  );
  const evalCache = new Map<string, { cp: number; bestMoveUci: string }>();
  const concurrency = 4;
  let cursor = 0;

  async function worker() {
    while (cursor < uniqueFens.length) {
      const idx = cursor++;
      const fen = uniqueFens[idx];
      const chess = new Chess(fen);
      if (chess.isGameOver()) {
        const turn = chess.turn();
        const cp = chess.isCheckmate() ? (turn === 'w' ? -10000 : 10000) : 0;
        evalCache.set(fen, { cp, bestMoveUci: '' });
      } else {
        const lines = await runUciCommands(
          ['uci', 'isready', `position fen ${fen}`, 'go depth 8'],
          6000,
        );
        const parsed = parseBestInfo(fen, lines);
        evalCache.set(fen, {
          cp: Math.max(-1500, Math.min(1500, parsed.cpFromSideToMove)),
          bestMoveUci: parsed.bestMoveUci,
        });
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, uniqueFens.length) }, () => worker()));

  const moves: MoveAnalysisItem[] = [];
  let whiteLosses: number[] = [];
  let blackLosses: number[] = [];
  let whiteBlunders = 0;
  let whiteMistakes = 0;
  let whiteInaccuracies = 0;
  let blackBlunders = 0;
  let blackMistakes = 0;
  let blackInaccuracies = 0;

  for (const snap of snapshots) {
    const before = evalCache.get(snap.fenBefore) ?? { cp: 0, bestMoveUci: '' };
    const after = evalCache.get(snap.fenAfter) ?? { cp: 0, bestMoveUci: '' };

    const rawLoss =
      snap.color === 'w'
        ? Math.max(0, before.cp - after.cp)
        : Math.max(0, after.cp - before.cp);
    const cpLoss = Math.min(900, rawLoss);
    const isBest = before.bestMoveUci === snap.uci;
    const classification = classifyCpLoss(cpLoss, isBest);

    let bestMoveSan = snap.san;
    if (before.bestMoveUci && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(before.bestMoveUci)) {
      try {
        const tmp = new Chess(snap.fenBefore);
        const bm = tmp.move({
          from: before.bestMoveUci.slice(0, 2),
          to: before.bestMoveUci.slice(2, 4),
          promotion: before.bestMoveUci[4] as 'q' | 'r' | 'b' | 'n' | undefined,
        });
        if (bm) bestMoveSan = bm.san;
      } catch {
        // fallback
      }
    }

    if (snap.color === 'w') {
      whiteLosses.push(cpLoss);
      if (classification === 'Blunder') whiteBlunders++;
      else if (classification === 'Mistake') whiteMistakes++;
      else if (classification === 'Inaccuracy') whiteInaccuracies++;
    } else {
      blackLosses.push(cpLoss);
      if (classification === 'Blunder') blackBlunders++;
      else if (classification === 'Mistake') blackMistakes++;
      else if (classification === 'Inaccuracy') blackInaccuracies++;
    }

    moves.push({
      ply: snap.ply,
      moveNumber: snap.moveNumber,
      color: snap.color,
      san: snap.san,
      fenBefore: snap.fenBefore,
      fenAfter: snap.fenAfter,
      bestMoveSan,
      evalBeforeCp: before.cp,
      evalAfterCp: after.cp,
      cpLoss,
      classification,
    });
  }

  const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
  const criticalMoments = [...moves]
    .filter((m) => m.classification === 'Blunder' || m.classification === 'Mistake' || m.classification === 'Inaccuracy')
    .sort((a, b) => b.cpLoss - a.cpLoss)
    .slice(0, 5);

  return {
    totalPlies: history.length,
    analyzedPlies: moves.length,
    whiteAccuracy: accuracyFromAvgLoss(avg(whiteLosses)),
    blackAccuracy: accuracyFromAvgLoss(avg(blackLosses)),
    whiteBlunders,
    whiteMistakes,
    whiteInaccuracies,
    blackBlunders,
    blackMistakes,
    blackInaccuracies,
    moves,
    criticalMoments,
  };
}
