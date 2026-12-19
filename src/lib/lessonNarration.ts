import type { VoiceSegment } from '../components/VoicePlayer';
import type { AnalyzedLessonDraft, ChessLesson, LessonStep } from '../types/chess';

function cleanSpokenSentence(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`#|>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function ensureSentenceEnding(text: string): string {
  const cleaned = cleanSpokenSentence(text);
  if (!cleaned) return '';
  return /[.!?]$/.test(cleaned) ? cleaned : `${cleaned}.`;
}

function dedupeNormalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Builds ordered VoiceSegments for any generated or curated chess lesson.
 * Follows the exact logical narration sequence:
 * 1. Lesson title
 * 2. Short introduction
 * 3. Main concept being taught
 * 4. Important chess principles
 * 5. Explanation of each important chess move
 * 6. Why the move is played
 * 7. Strategic advantages and disadvantages
 * 8. Tactical ideas and important positions
 * 9. Mistakes to avoid
 * 10. Final lesson summary
 * Only includes sections that actually exist in the lesson.
 */
export function buildOrderedLessonNarration(
  lesson: Pick<
    AnalyzedLessonDraft | ChessLesson,
    | 'title'
    | 'summary'
    | 'mainConcept'
    | 'concepts'
    | 'advantagesDisadvantages'
    | 'tacticalIdeas'
    | 'mistakesToAvoid'
    | 'takeaways'
  > & {
    steps?: Array<
      Pick<LessonStep, 'stepIndex' | 'title' | 'bestMoveSan' | 'explanation' | 'voiceScript'>
    >;
  },
): VoiceSegment[] {
  const segments: VoiceSegment[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (title: string, rawLines: string[], stepIndex?: number) => {
    const validLines = rawLines
      .map(ensureSentenceEnding)
      .filter((line) => {
        if (!line) return false;
        const norm = dedupeNormalize(line);
        if (!norm || seenKeys.has(norm)) return false;
        seenKeys.add(norm);
        return true;
      });
    if (validLines.length === 0) return;
    segments.push({
      title,
      text: validLines.join(' '),
      ...(typeof stepIndex === 'number' ? { stepIndex } : {}),
    });
  };

  // 1 & 2. Lesson title + Short introduction
  const introLines: string[] = [];
  if (lesson.title?.trim()) {
    introLines.push(`Lesson: ${cleanSpokenSentence(lesson.title)}`);
  }
  if (lesson.summary?.trim()) {
    introLines.push(lesson.summary);
  }
  pushUnique('Lesson Title & Introduction', introLines);

  // 3 & 4. Main concept + Important chess principles
  const conceptLines: string[] = [];
  if (lesson.mainConcept?.trim()) {
    conceptLines.push(`Main concept: ${cleanSpokenSentence(lesson.mainConcept)}`);
  }
  const principles = (lesson.concepts ?? []).map(cleanSpokenSentence).filter(Boolean);
  if (principles.length > 0) {
    conceptLines.push(
      `Important chess principles: ${principles.map(ensureSentenceEnding).join(' ')}`,
    );
  }
  pushUnique('Main Concept & Principles', conceptLines);

  // 5 & 6. Each important chess move + Why the move is played (board-synced)
  const steps = lesson.steps ?? [];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const stepLines: string[] = [];
    const stepTitle = cleanSpokenSentence(step.title || `Move ${i + 1}`);
    const moveSan = cleanSpokenSentence(step.bestMoveSan || '');

    if (stepTitle) {
      stepLines.push(
        moveSan && !stepTitle.includes(moveSan)
          ? `${stepTitle}, playing ${moveSan}`
          : stepTitle,
      );
    } else if (moveSan) {
      stepLines.push(`Important move ${i + 1}: ${moveSan}`);
    }

    const body = cleanSpokenSentence(step.voiceScript || '');
    const fallbackExplanation = cleanSpokenSentence(step.explanation || '');

    if (body) {
      stepLines.push(body);
      if (
        fallbackExplanation &&
        !dedupeNormalize(body).includes(dedupeNormalize(fallbackExplanation).slice(0, 32))
      ) {
        stepLines.push(fallbackExplanation);
      }
    } else if (fallbackExplanation) {
      stepLines.push(fallbackExplanation);
    }

    pushUnique(
      moveSan ? `Move: ${moveSan} — ${stepTitle}` : stepTitle,
      stepLines,
      step.stepIndex ?? i,
    );
  }

  // 7. Strategic advantages and disadvantages (only if present)
  if (lesson.advantagesDisadvantages?.trim()) {
    pushUnique('Strategic Advantages & Disadvantages', [
      `Strategic advantages and disadvantages: ${cleanSpokenSentence(lesson.advantagesDisadvantages)}`,
    ]);
  }

  // 8. Tactical ideas and important positions (only if present)
  const tactical = (lesson.tacticalIdeas ?? []).map(cleanSpokenSentence).filter(Boolean);
  if (tactical.length > 0) {
    pushUnique('Tactical Ideas & Key Positions', [
      `Tactical ideas and key positions: ${tactical.map(ensureSentenceEnding).join(' ')}`,
    ]);
  }

  // 9. Mistakes to avoid (only if present)
  const mistakes = (lesson.mistakesToAvoid ?? []).map(cleanSpokenSentence).filter(Boolean);
  if (mistakes.length > 0) {
    pushUnique('Mistakes to Avoid', [
      `Mistakes to avoid: ${mistakes.map(ensureSentenceEnding).join(' ')}`,
    ]);
  }

  // 10. Final lesson summary (takeaways)
  const takeaways = (lesson.takeaways ?? []).map(cleanSpokenSentence).filter(Boolean);
  if (takeaways.length > 0) {
    pushUnique('Final Lesson Summary', [
      `Final lesson summary: ${takeaways.map(ensureSentenceEnding).join(' ')}`,
    ]);
  }

  return segments;
}
