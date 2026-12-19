import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  BookmarkItem,
  ChessGameRecord,
  ChessLesson,
  LessonStep,
  SupportedLanguage,
  TutorMessage,
  TutorSession,
  UserProfile,
} from '../types/chess';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

function safeDocId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${random}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export async function ensureUserProfile(
  user: User,
  overrideDisplayName?: string,
  preferredLanguage: SupportedLanguage = 'en',
): Promise<UserProfile> {
  const userRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'info');

  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      return {
        ...data,
        learningMinutes: data.learningMinutes ?? 0,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
  }

  const displayName = (overrideDisplayName || user.displayName || user.email?.split('@')[0] || 'Chess Learner')
    .trim()
    .slice(0, 80);
  const email = (user.email || `${user.uid}@knightmind.local`).trim().slice(0, 254);

  const profilePayload = {
    uid: user.uid,
    displayName,
    preferredLanguage,
    eloRating: 1100,
    lessonsCompleted: 0,
    gamesPlayed: 0,
    gamesWon: 0,
    streakDays: 1,
    learningMinutes: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(userRef, profilePayload);
    batch.set(privateRef, {
      uid: user.uid,
      email,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${user.uid}`);
  }

  return {
    uid: user.uid,
    displayName,
    preferredLanguage,
    eloRating: 1100,
    lessonsCompleted: 0,
    gamesPlayed: 0,
    gamesWon: 0,
    streakDays: 1,
    learningMinutes: 0,
  };
}

export async function registerWithEmail(
  fullName: string,
  email: string,
  password: string,
): Promise<User> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await updateProfile(cred.user, { displayName: fullName.trim().slice(0, 80) });
  try {
    await sendEmailVerification(cred.user);
  } catch {
    // Non-blocking verification email attempt
  }
  await ensureUserProfile(cred.user, fullName);
  return cred.user;
}

export async function loginWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  await ensureUserProfile(cred.user);
  return cred.user;
}

export async function loginWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  const cred = await signInWithPopup(auth, provider);
  await ensureUserProfile(cred.user);
  return cred.user;
}

export async function resetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

export async function updateUserPreferences(
  uid: string,
  data: { displayName: string; preferredLanguage: SupportedLanguage },
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: data.displayName.trim().slice(0, 80),
      preferredLanguage: data.preferredLanguage,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserStats(
  uid: string,
  nextStats: {
    eloRating: number;
    lessonsCompleted: number;
    gamesPlayed: number;
    gamesWon: number;
    streakDays: number;
    learningMinutes?: number;
  },
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      eloRating: Math.max(100, Math.min(3500, Math.round(nextStats.eloRating))),
      lessonsCompleted: Math.max(0, Math.round(nextStats.lessonsCompleted)),
      gamesPlayed: Math.max(0, Math.round(nextStats.gamesPlayed)),
      gamesWon: Math.max(0, Math.round(nextStats.gamesWon)),
      streakDays: Math.max(0, Math.round(nextStats.streakDays)),
      learningMinutes: Math.max(0, Math.round(nextStats.learningMinutes ?? 0)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveLessonWithSteps(
  uid: string,
  lesson: {
    title: string;
    sourceUrl: string;
    sourceType: ChessLesson['sourceType'];
    language: SupportedLanguage;
    category: ChessLesson['category'];
    difficulty: ChessLesson['difficulty'];
    summary: string;
    extractedText: string;
    initialFen: string;
    keyMoves: string[];
    concepts: string[];
    takeaways: string[];
    timestamps: string[];
    steps: Array<{
      stepIndex: number;
      title: string;
      fen: string;
      bestMoveSan: string;
      timestamp?: string;
      explanation: string;
      voiceScript: string;
    }>;
  },
): Promise<string> {
  const lessonId = safeDocId('lesson');
  const lessonRef = doc(db, 'lessons', lessonId);

  try {
    const batch = writeBatch(db);
    batch.set(lessonRef, {
      ownerId: uid,
      title: lesson.title.slice(0, 160),
      sourceUrl: lesson.sourceUrl.slice(0, 500),
      sourceType: lesson.sourceType,
      language: lesson.language,
      category: lesson.category,
      difficulty: lesson.difficulty,
      summary: lesson.summary.slice(0, 4000),
      extractedText: (lesson.extractedText || '').slice(0, 15000),
      initialFen: lesson.initialFen.slice(0, 120),
      keyMoves: (lesson.keyMoves || []).slice(0, 30).map((m) => m.slice(0, 24)),
      concepts: (lesson.concepts || []).slice(0, 12).map((c) => c.slice(0, 240)),
      takeaways: (lesson.takeaways || []).slice(0, 10).map((t) => t.slice(0, 300)),
      timestamps: (lesson.timestamps || []).slice(0, 20).map((t) => t.slice(0, 160)),
      completed: false,
      bookmarked: false,
      progressPercent: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const step of lesson.steps.slice(0, 25)) {
      const stepId = safeDocId(`step_${step.stepIndex}`);
      const stepRef = doc(db, 'lessons', lessonId, 'steps', stepId);
      batch.set(stepRef, {
        ownerId: uid,
        lessonId,
        stepIndex: step.stepIndex,
        title: step.title.slice(0, 140),
        fen: step.fen.slice(0, 120),
        bestMoveSan: (step.bestMoveSan || '').slice(0, 16),
        timestamp: (step.timestamp || '').slice(0, 24),
        explanation: step.explanation.slice(0, 3000),
        voiceScript: step.voiceScript.slice(0, 3000),
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return lessonId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `lessons/${lessonId}`);
  }
}

export async function fetchUserLessons(uid: string): Promise<ChessLesson[]> {
  const path = 'lessons';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const raw = d.data() as Partial<ChessLesson>;
      return {
        id: d.id,
        ownerId: raw.ownerId || uid,
        title: raw.title || 'Chess Lesson',
        sourceUrl: raw.sourceUrl || '',
        sourceType: raw.sourceType || (raw.category === 'youtube' ? 'youtube' : 'curated'),
        language: raw.language || 'en',
        category: raw.category || 'youtube',
        difficulty: raw.difficulty || 'intermediate',
        summary: raw.summary || '',
        extractedText: raw.extractedText || '',
        initialFen: raw.initialFen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        keyMoves: raw.keyMoves || [],
        concepts: raw.concepts || [],
        takeaways: raw.takeaways || [],
        timestamps: raw.timestamps || [],
        completed: Boolean(raw.completed),
        bookmarked: Boolean(raw.bookmarked),
        progressPercent: raw.progressPercent ?? 0,
        createdAt: raw.createdAt,
        updatedAt: raw.updatedAt,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchLessonById(lessonId: string): Promise<ChessLesson | null> {
  const path = `lessons/${lessonId}`;
  try {
    const snap = await getDoc(doc(db, 'lessons', lessonId));
    if (!snap.exists()) return null;
    const raw = snap.data() as Partial<ChessLesson>;
    return {
      id: snap.id,
      ownerId: raw.ownerId || '',
      title: raw.title || 'Chess Lesson',
      sourceUrl: raw.sourceUrl || '',
      sourceType: raw.sourceType || 'curated',
      language: raw.language || 'en',
      category: raw.category || 'youtube',
      difficulty: raw.difficulty || 'intermediate',
      summary: raw.summary || '',
      extractedText: raw.extractedText || '',
      initialFen: raw.initialFen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      keyMoves: raw.keyMoves || [],
      concepts: raw.concepts || [],
      takeaways: raw.takeaways || [],
      timestamps: raw.timestamps || [],
      completed: Boolean(raw.completed),
      bookmarked: Boolean(raw.bookmarked),
      progressPercent: raw.progressPercent ?? 0,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchLessonSteps(uid: string, lessonId: string): Promise<LessonStep[]> {
  const path = `lessons/${lessonId}/steps`;
  try {
    const q = query(
      collection(db, 'lessons', lessonId, 'steps'),
      where('ownerId', '==', uid),
      orderBy('stepIndex', 'asc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<LessonStep, 'id'>),
      timestamp: (d.data() as Partial<LessonStep>).timestamp || '',
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateLessonProgress(
  lessonId: string,
  progressPercent: number,
  completed: boolean,
): Promise<void> {
  const path = `lessons/${lessonId}`;
  try {
    await updateDoc(doc(db, 'lessons', lessonId), {
      progressPercent: Math.max(0, Math.min(100, Math.round(progressPercent))),
      completed,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleLessonBookmark(lessonId: string, bookmarked: boolean): Promise<void> {
  const path = `lessons/${lessonId}`;
  try {
    await updateDoc(doc(db, 'lessons', lessonId), {
      bookmarked,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteLesson(lessonId: string): Promise<void> {
  const path = `lessons/${lessonId}`;
  try {
    await deleteDoc(doc(db, 'lessons', lessonId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createBookmark(
  uid: string,
  item: {
    title: string;
    itemType: BookmarkItem['itemType'];
    referenceId: string;
    fen: string;
    note: string;
    language: SupportedLanguage;
  },
): Promise<string> {
  const bookmarkId = safeDocId('bm');
  const path = `bookmarks/${bookmarkId}`;
  try {
    await setDoc(doc(db, 'bookmarks', bookmarkId), {
      ownerId: uid,
      title: item.title.slice(0, 160),
      itemType: item.itemType,
      referenceId: item.referenceId.slice(0, 128),
      fen: item.fen.slice(0, 120),
      note: item.note.slice(0, 2000),
      language: item.language,
      createdAt: serverTimestamp(),
    });
    return bookmarkId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchUserBookmarks(uid: string): Promise<BookmarkItem[]> {
  const path = 'bookmarks';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BookmarkItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteBookmark(bookmarkId: string): Promise<void> {
  const path = `bookmarks/${bookmarkId}`;
  try {
    await deleteDoc(doc(db, 'bookmarks', bookmarkId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveCompletedGame(
  uid: string,
  game: Omit<ChessGameRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
): Promise<string> {
  const gameId = safeDocId('game');
  const path = `games/${gameId}`;
  try {
    await setDoc(doc(db, 'games', gameId), {
      ownerId: uid,
      opponentType: game.opponentType,
      opponentName: game.opponentName.slice(0, 80),
      difficulty: game.difficulty,
      playerColor: game.playerColor,
      status: game.status,
      result: game.result,
      resultReason: game.resultReason.slice(0, 120),
      pgn: game.pgn.slice(0, 16000),
      finalFen: game.finalFen.slice(0, 120),
      moveCount: Math.max(0, Math.round(game.moveCount)),
      accuracy: Math.max(0, Math.min(100, Math.round(game.accuracy))),
      blunders: Math.max(0, Math.round(game.blunders)),
      mistakes: Math.max(0, Math.round(game.mistakes)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return gameId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchUserGames(uid: string): Promise<ChessGameRecord[]> {
  const path = 'games';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChessGameRecord, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createTutorSessionWithFirstTurn(
  uid: string,
  params: {
    title: string;
    fen: string;
    language: SupportedLanguage;
    userQuestion: string;
    assistantAnswer: string;
    bestMove: string;
  },
): Promise<string> {
  const sessionId = safeDocId('tutor');
  const sessionRef = doc(db, 'tutorSessions', sessionId);
  const msg1Ref = doc(db, 'tutorSessions', sessionId, 'messages', safeDocId('msg_u'));
  const msg2Ref = doc(db, 'tutorSessions', sessionId, 'messages', safeDocId('msg_a'));

  try {
    const batch = writeBatch(db);
    batch.set(sessionRef, {
      ownerId: uid,
      title: params.title.slice(0, 140),
      fen: params.fen.slice(0, 120),
      language: params.language,
      lastMessage: params.assistantAnswer.slice(0, 500),
      messageCount: 2,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(msg1Ref, {
      ownerId: uid,
      sessionId,
      role: 'user',
      content: params.userQuestion.slice(0, 8000),
      fen: params.fen.slice(0, 120),
      bestMove: params.bestMove.slice(0, 16),
      language: params.language,
      createdAt: serverTimestamp(),
    });
    batch.set(msg2Ref, {
      ownerId: uid,
      sessionId,
      role: 'assistant',
      content: params.assistantAnswer.slice(0, 8000),
      fen: params.fen.slice(0, 120),
      bestMove: params.bestMove.slice(0, 16),
      language: params.language,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return sessionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tutorSessions/${sessionId}`);
  }
}

export async function appendTutorTurn(
  uid: string,
  sessionId: string,
  params: {
    fen: string;
    language: SupportedLanguage;
    userQuestion: string;
    assistantAnswer: string;
    bestMove: string;
    nextMessageCount: number;
  },
): Promise<void> {
  const sessionRef = doc(db, 'tutorSessions', sessionId);
  const msg1Ref = doc(db, 'tutorSessions', sessionId, 'messages', safeDocId('msg_u'));
  const msg2Ref = doc(db, 'tutorSessions', sessionId, 'messages', safeDocId('msg_a'));

  try {
    const batch = writeBatch(db);
    batch.update(sessionRef, {
      fen: params.fen.slice(0, 120),
      language: params.language,
      lastMessage: params.assistantAnswer.slice(0, 500),
      messageCount: params.nextMessageCount,
      updatedAt: serverTimestamp(),
    });
    batch.set(msg1Ref, {
      ownerId: uid,
      sessionId,
      role: 'user',
      content: params.userQuestion.slice(0, 8000),
      fen: params.fen.slice(0, 120),
      bestMove: params.bestMove.slice(0, 16),
      language: params.language,
      createdAt: serverTimestamp(),
    });
    batch.set(msg2Ref, {
      ownerId: uid,
      sessionId,
      role: 'assistant',
      content: params.assistantAnswer.slice(0, 8000),
      fen: params.fen.slice(0, 120),
      bestMove: params.bestMove.slice(0, 16),
      language: params.language,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tutorSessions/${sessionId}`);
  }
}

export async function fetchTutorSessions(uid: string): Promise<TutorSession[]> {
  const path = 'tutorSessions';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(20),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TutorSession, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchTutorMessages(uid: string, sessionId: string): Promise<TutorMessage[]> {
  const path = `tutorSessions/${sessionId}/messages`;
  try {
    const q = query(
      collection(db, 'tutorSessions', sessionId, 'messages'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'asc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TutorMessage, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
