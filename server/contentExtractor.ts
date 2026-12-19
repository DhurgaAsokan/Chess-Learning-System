import { PDFParse } from 'pdf-parse';
import { YoutubeTranscript } from 'youtube-transcript';
import { Chess } from 'chess.js';
import { TtlCache, hashKey } from './analysisCache.ts';

export interface ExtractedSourceContent {
  sourceType: 'youtube' | 'pdf' | 'text';
  title: string;
  authorName?: string;
  sourceUrl: string;
  extractedText: string;
  timestamps: string[];
  hasTranscript: boolean;
  detectedMoves: string[];
  cacheKey: string;
}

const youtubeSourceCache = new TtlCache<ExtractedSourceContent>(150, 60 * 60 * 1000);

export function extractYoutubeVideoId(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Please enter a valid YouTube URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTP/HTTPS YouTube links are supported.');
  }

  const allowedHosts = new Set([
    'youtube.com',
    'www.youtube.com',
    'm.youtube.com',
    'youtu.be',
    'music.youtube.com',
  ]);
  const host = parsed.hostname.toLowerCase();
  if (!allowedHosts.has(host)) {
    throw new Error('Please enter a link from youtube.com or youtu.be.');
  }

  let videoId = '';
  if (host === 'youtu.be') {
    videoId = parsed.pathname.replace(/^\/+/, '').split('/')[0] ?? '';
  } else if (parsed.pathname.startsWith('/shorts/')) {
    videoId = parsed.pathname.replace('/shorts/', '').split('/')[0] ?? '';
  } else if (parsed.pathname.startsWith('/live/')) {
    videoId = parsed.pathname.replace('/live/', '').split('/')[0] ?? '';
  } else if (parsed.pathname.startsWith('/embed/')) {
    videoId = parsed.pathname.replace('/embed/', '').split('/')[0] ?? '';
  } else {
    videoId = parsed.searchParams.get('v') ?? '';
  }

  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    throw new Error('Could not find a valid 11-character YouTube video ID in that URL.');
  }

  return videoId;
}

function formatSecondsTimestamp(msOrSeconds: number): string {
  const totalSec = msOrSeconds > 10000 ? Math.floor(msOrSeconds / 1000) : Math.floor(msOrSeconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function cleanCaptionText(raw: string): string {
  return raw
    .replace(/\[(Music|Applause|Laughter|Cheering|Silence|Sound)\]/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function mergeTranscriptSegments(
  items: Array<{ time: string; text: string }>,
): Array<{ time: string; text: string }> {
  if (items.length === 0) return [];
  const merged: Array<{ time: string; text: string }> = [];
  let bucketTime = items[0].time;
  let bucketWords: string[] = [];
  let lastSnippet = '';

  for (const entry of items) {
    const cleaned = cleanCaptionText(entry.text);
    if (!cleaned || cleaned.toLowerCase() === lastSnippet.toLowerCase()) continue;
    lastSnippet = cleaned;
    bucketWords.push(cleaned);

    if (bucketWords.join(' ').length >= 220) {
      merged.push({ time: bucketTime, text: bucketWords.join(' ') });
      bucketTime = entry.time;
      bucketWords = [];
    }
  }

  if (bucketWords.length > 0) {
    merged.push({ time: bucketTime, text: bucketWords.join(' ') });
  }
  return merged;
}

function detectChessMovesInText(text: string): string[] {
  try {
    const pgnCandidate = text.match(/1\.\s*[A-Za-z0-9+#=-]+[\s\S]{0,8000}/)?.[0];
    if (pgnCandidate) {
      const loader = new Chess();
      loader.loadPgn(pgnCandidate);
      const history = loader.history();
      if (history.length >= 2) {
        return history.slice(0, 30);
      }
    }
  } catch {
    // Fallback to sequential token validation from starting board
  }

  const tokens = text.match(/\b([KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|O-O-O|O-O)\b/g);
  if (!tokens || tokens.length === 0) return [];

  const board = new Chess();
  const validSeq: string[] = [];
  for (const tok of tokens) {
    try {
      const m = board.move(tok);
      if (m) {
        validSeq.push(m.san);
        if (validSeq.length >= 30) break;
      }
    } catch {
      // Ignore non-sequential square mentions in prose
    }
  }
  return validSeq.length >= 3 ? validSeq : [];
}

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchOembedMetadata(canonicalUrl: string): Promise<{ title: string; authorName: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 900);
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
    const resp = await fetch(oembedUrl, { signal: controller.signal });
    if (!resp.ok) return { title: '', authorName: '' };
    const data = (await resp.json()) as { title?: string; author_name?: string };
    return {
      title: data.title?.trim() || '',
      authorName: data.author_name?.trim() || '',
    };
  } catch {
    return { title: '', authorName: '' };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTranscriptFast(videoId: string): Promise<Array<{ time: string; text: string }>> {
  const items = await withTimeout(
    YoutubeTranscript.fetchTranscript(videoId).catch(() => []),
    600,
    [],
  );
  const cleaned = items
    .map((item) => ({
      time: formatSecondsTimestamp(item.offset),
      text: cleanCaptionText(item.text),
    }))
    .filter((item) => item.text.length > 0);
  return mergeTranscriptSegments(cleaned);
}

export async function extractYoutubeContent(rawUrl: string): Promise<ExtractedSourceContent> {
  const videoId = extractYoutubeVideoId(rawUrl);
  const cacheKey = `yt:${videoId}`;

  const { value } = await youtubeSourceCache.getOrCompute(cacheKey, async () => {
    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;

    // Run metadata + transcript extraction concurrently
    const [meta, transcriptLines] = await Promise.all([
      fetchOembedMetadata(canonicalUrl),
      fetchTranscriptFast(videoId),
    ]);

    const title = meta.title || `YouTube Chess Video (${videoId})`;
    const authorName = meta.authorName;
    const hasTranscript = transcriptLines.length > 0;

    const timestamps: string[] = [];
    if (hasTranscript) {
      const stepSize = Math.max(1, Math.floor(transcriptLines.length / 10));
      for (let i = 0; i < transcriptLines.length && timestamps.length < 12; i += stepSize) {
        const entry = transcriptLines[i];
        timestamps.push(`[${entry.time}] ${entry.text.slice(0, 100)}`);
      }
    }

    const fullTranscriptText = hasTranscript
      ? transcriptLines.map((l) => `[${l.time}] ${l.text}`).join('\n')
      : `Video Title: ${title}${authorName ? `\nChannel: ${authorName}` : ''}\nURL: ${canonicalUrl}`;

    const detectedMoves = detectChessMovesInText(
      hasTranscript ? `${title}\n${fullTranscriptText}` : title,
    );

    return {
      sourceType: 'youtube' as const,
      title: title.slice(0, 160),
      authorName: authorName || undefined,
      sourceUrl: canonicalUrl,
      extractedText: fullTranscriptText.slice(0, 18000),
      timestamps,
      hasTranscript,
      detectedMoves,
      cacheKey,
    };
  });

  return value;
}

export async function extractPdfContent(params: {
  fileName: string;
  base64Data: string;
}): Promise<ExtractedSourceContent> {
  const cleanBase64 = params.base64Data.replace(/^data:application\/pdf;base64,/, '').trim();
  if (!cleanBase64) {
    throw new Error('Uploaded PDF file is empty.');
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.byteLength > 10 * 1024 * 1024) {
    throw new Error('PDF file exceeds the 10 MB size limit.');
  }

  if (buffer.subarray(0, 5).toString('utf8') !== '%PDF-') {
    throw new Error('Invalid file format. Please upload a valid PDF document.');
  }

  const parser = new PDFParse({ data: buffer });
  let text = '';
  try {
    const result = await parser.getText();
    text = (result.text ?? '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  } finally {
    await parser.destroy().catch(() => {});
  }

  if (!text) {
    throw new Error('No extractable text was found in this PDF. It may be an image-only scan.');
  }

  const safeTitle = params.fileName.replace(/\.pdf$/i, '').trim() || 'Uploaded Chess PDF';
  const detectedMoves = detectChessMovesInText(text);

  return {
    sourceType: 'pdf',
    title: safeTitle.slice(0, 160),
    sourceUrl: '',
    extractedText: text.slice(0, 18000),
    timestamps: [],
    hasTranscript: true,
    detectedMoves,
    cacheKey: `pdf:${hashKey(cleanBase64.slice(0, 4096) + ':' + safeTitle)}`,
  };
}

export function extractTextContent(params: {
  rawText: string;
  title?: string;
}): ExtractedSourceContent {
  const cleaned = params.rawText.trim();
  if (cleaned.length < 10) {
    throw new Error('Please enter at least 10 characters of chess text, transcript, or PGN.');
  }

  const firstLine = cleaned.split(/\r?\n/)[0]?.trim() || '';
  const derivedTitle =
    params.title?.trim() ||
    (firstLine.length >= 4 && firstLine.length <= 90 ? firstLine : 'Chess Text Analysis');

  const timestampMatches = cleaned.match(/\[?\b\d{1,2}:\d{2}\b\]?[^\n]{0,80}/g) ?? [];
  const detectedMoves = detectChessMovesInText(cleaned);

  return {
    sourceType: 'text',
    title: derivedTitle.slice(0, 160),
    sourceUrl: '',
    extractedText: cleaned.slice(0, 18000),
    timestamps: timestampMatches.slice(0, 12).map((t) => t.trim().slice(0, 140)),
    hasTranscript: true,
    detectedMoves,
    cacheKey: `txt:${hashKey(derivedTitle + ':' + cleaned)}`,
  };
}
