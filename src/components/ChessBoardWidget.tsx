import React, { useMemo, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { ChessPieceSvg } from './ChessPieceSvg';

interface ChessBoardWidgetProps {
  fen: string;
  orientation?: 'w' | 'b';
  interactive?: boolean;
  allowedColor?: 'w' | 'b' | 'both';
  lastMove?: { from: string; to: string } | null;
  hintMove?: { from: string; to: string } | null;
  soundEnabled?: boolean;
  maxWidthClass?: string;
  onMove?: (move: {
    from: string;
    to: string;
    promotion?: string;
    san: string;
    fen: string;
    fenBefore: string;
  }) => void;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

function playMoveSound(isCapture: boolean) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isCapture ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isCapture ? 260 : 190, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(isCapture ? 110 : 85, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.095);
    setTimeout(() => void ctx.close(), 150);
  } catch {
    // Ignore audio context restrictions
  }
}

export function ChessBoardWidget({
  fen,
  orientation = 'w',
  interactive = true,
  allowedColor = 'both',
  lastMove = null,
  hintMove = null,
  soundEnabled = true,
  maxWidthClass = 'w-full',
  onMove,
}: ChessBoardWidgetProps) {
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{ from: Square; to: Square } | null>(null);

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const legalTargets = useMemo(() => {
    if (!selectedSquare) return new Map<string, boolean>();
    const moves = chess.moves({ square: selectedSquare, verbose: true });
    const map = new Map<string, boolean>();
    for (const m of moves) {
      map.set(m.to, Boolean(m.captured));
    }
    return map;
  }, [chess, selectedSquare]);

  const displayRanks = orientation === 'w' ? RANKS : [...RANKS].reverse();
  const displayFiles = orientation === 'w' ? FILES : [...FILES].reverse();

  const kingInCheckSquare = useMemo(() => {
    if (!chess.inCheck()) return null;
    const turn = chess.turn();
    const board = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (piece && piece.type === 'k' && piece.color === turn) {
          return `${FILES[c]}${8 - r}`;
        }
      }
    }
    return null;
  }, [chess]);

  const tryExecuteMove = (from: Square, to: Square, promotion?: 'q' | 'r' | 'b' | 'n') => {
    const candidateMoves = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
    if (candidateMoves.length === 0) return false;

    const needsPromotion = candidateMoves.some((m) => Boolean(m.promotion));
    if (needsPromotion && !promotion) {
      setPendingPromotion({ from, to });
      return true;
    }

    const fenBefore = chess.fen();
    const next = new Chess(fenBefore);
    const moveRes = next.move({ from, to, promotion });
    if (!moveRes) return false;

    if (soundEnabled) {
      playMoveSound(Boolean(moveRes.captured));
    }

    setSelectedSquare(null);
    setPendingPromotion(null);
    onMove?.({
      from: moveRes.from,
      to: moveRes.to,
      promotion: moveRes.promotion,
      san: moveRes.san,
      fen: next.fen(),
      fenBefore,
    });
    return true;
  };

  const handleSquareClick = (sq: Square) => {
    if (!interactive) return;
    if (allowedColor !== 'both' && chess.turn() !== allowedColor) return;

    if (selectedSquare) {
      if (selectedSquare === sq) {
        setSelectedSquare(null);
        return;
      }
      if (legalTargets.has(sq)) {
        tryExecuteMove(selectedSquare, sq);
        return;
      }
    }

    const piece = chess.get(sq);
    if (piece && piece.color === chess.turn() && (allowedColor === 'both' || piece.color === allowedColor)) {
      setSelectedSquare(sq);
    } else {
      setSelectedSquare(null);
    }
  };

  const hintArrowCoords = useMemo(() => {
    if (!hintMove || hintMove.from.length !== 2 || hintMove.to.length !== 2) return null;
    const toCoord = (sq: string) => {
      const fIdx = displayFiles.indexOf(sq[0]);
      const rIdx = displayRanks.indexOf(sq[1]);
      if (fIdx === -1 || rIdx === -1) return null;
      return { x: fIdx * 100 + 50, y: rIdx * 100 + 50 };
    };
    const start = toCoord(hintMove.from);
    const end = toCoord(hintMove.to);
    if (!start || !end) return null;
    return { start, end };
  }, [hintMove, displayFiles, displayRanks]);

  return (
    <div className={`relative mx-auto select-none aspect-square ${maxWidthClass}`}>
      <div className="relative aspect-square w-full h-full rounded-xl overflow-hidden border-[3px] border-[#0B2545] ring-2 ring-[#D4AF37] bg-[#FFFFFF] shadow-lg">
        <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
          {displayRanks.map((rank, rIdx) =>
            displayFiles.map((file, fIdx) => {
              const sq = `${file}${rank}` as Square;
              const isLight = (FILES.indexOf(file) + Number(rank)) % 2 === 1;
              const piece = chess.get(sq);
              const isSelected = selectedSquare === sq;
              const isLast = lastMove?.from === sq || lastMove?.to === sq;
              const isHint = hintMove?.from === sq || hintMove?.to === sq;
              const isCheck = kingInCheckSquare === sq;
              const isLegalTarget = legalTargets.has(sq);
              const isCaptureTarget = legalTargets.get(sq) === true;

              // Warm ivory & tournament royal blue squares with Gold selected/hint & Blue active-move cues
              let bgClass = isLight ? 'bg-[#F7F3E8]' : 'bg-[#1D3E6E]';
              if (isLast) {
                bgClass = isLight ? 'bg-[#DBEAFE] ring-1 ring-inset ring-[#2563EB]/45' : 'bg-[#2B5FA8]';
              }
              if (isHint) {
                bgClass = isLight ? 'bg-[#F6E5A7]' : 'bg-[#8D7126]';
              }
              if (isSelected) {
                bgClass = 'bg-[#D4AF37]';
              }
              if (isCheck) {
                bgClass = 'bg-[#B58927] ring-2 ring-inset ring-[#FFFFFF]';
              }

              return (
                <button
                  key={sq}
                  type="button"
                  onClick={() => handleSquareClick(sq)}
                  onDragOver={(e) => {
                    if (interactive) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (!interactive) return;
                    const fromSq = e.dataTransfer.getData('text/plain') as Square;
                    if (fromSq && fromSq !== sq) {
                      tryExecuteMove(fromSq, sq);
                    }
                  }}
                  aria-label={`Square ${sq}${piece ? ` ${piece.color === 'w' ? 'white' : 'black'} ${piece.type}` : ''}`}
                  className={`relative flex items-center justify-center transition-colors duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D4AF37] ${bgClass}`}
                >
                  {fIdx === 0 && (
                    <span
                      className={`absolute top-0.5 left-1 text-[10px] font-mono font-semibold leading-none ${
                        isLight ? 'text-[#0F2A52]' : 'text-[#FAF7EE]'
                      }`}
                    >
                      {rank}
                    </span>
                  )}
                  {rIdx === 7 && (
                    <span
                      className={`absolute bottom-0.5 right-1 text-[10px] font-mono font-semibold leading-none ${
                        isLight ? 'text-[#0F2A52]' : 'text-[#FAF7EE]'
                      }`}
                    >
                      {file}
                    </span>
                  )}

                  {isLegalTarget && !isCaptureTarget && (
                    <span className="w-3 h-3 rounded-full bg-[#D4AF37] ring-2 ring-[#0F2A52]/25 pointer-events-none" />
                  )}
                  {isLegalTarget && isCaptureTarget && (
                    <span className="absolute inset-1 rounded-full border-[3px] border-[#D4AF37] pointer-events-none" />
                  )}

                  {piece && (
                    <div
                      draggable={
                        interactive &&
                        piece.color === chess.turn() &&
                        (allowedColor === 'both' || piece.color === allowedColor)
                      }
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', sq);
                        setSelectedSquare(sq);
                      }}
                      className="w-[82%] h-[82%] cursor-pointer transition-transform duration-100 hover:scale-105"
                    >
                      <ChessPieceSvg type={piece.type} color={piece.color} />
                    </div>
                  )}
                </button>
              );
            }),
          )}
        </div>

        {hintArrowCoords && (
          <svg
            viewBox="0 0 800 800"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            <defs>
              <marker
                id="hint-arrowhead"
                markerWidth="4"
                markerHeight="4"
                refX="2.5"
                refY="2"
                orient="auto"
              >
                <polygon points="0 0, 4 2, 0 4" fill="#D4AF37" />
              </marker>
            </defs>
            <line
              x1={hintArrowCoords.start.x}
              y1={hintArrowCoords.start.y}
              x2={hintArrowCoords.end.x}
              y2={hintArrowCoords.end.y}
              stroke="#D4AF37"
              strokeWidth="14"
              strokeLinecap="round"
              strokeOpacity="0.92"
              markerEnd="url(#hint-arrowhead)"
            />
          </svg>
        )}

        {pendingPromotion && (
          <div className="absolute inset-0 bg-[#0F2A52]/65 backdrop-blur-xs flex items-center justify-center p-4 z-20">
            <div className="bg-[#FFFFFF] rounded-xl p-4 border-2 border-[#D4AF37] max-w-xs w-full text-center shadow-lg">
              <p className="text-sm font-semibold text-[#0F2A52] mb-3">Choose promotion piece</p>
              <div className="grid grid-cols-4 gap-2">
                {(['q', 'r', 'b', 'n'] as const).map((promo) => (
                  <button
                    key={promo}
                    type="button"
                    onClick={() => tryExecuteMove(pendingPromotion.from, pendingPromotion.to, promo)}
                    className="p-2 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#D4AF37] hover:bg-[#FBF5E2] transition-colors flex items-center justify-center aspect-square"
                    aria-label={`Promote to ${promo}`}
                  >
                    <ChessPieceSvg type={promo} color={chess.turn()} />
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setPendingPromotion(null)}
                className="mt-3 text-xs font-medium text-[#475569] hover:text-[#1E3A8A]"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
