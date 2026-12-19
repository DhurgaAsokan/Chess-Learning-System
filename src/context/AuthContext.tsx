import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, ensureUserProfile, updateUserPreferences } from '../lib/firebase';
import type { SupportedLanguage, UserProfile } from '../types/chess';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  language: SupportedLanguage;
  setLanguage: (lang: SupportedLanguage) => Promise<void>;
  refreshProfile: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [language, setLanguageState] = useState<SupportedLanguage>(() => {
    const saved = localStorage.getItem('knightmind_lang');
    return saved === 'ta' || saved === 'thanglish' || saved === 'en' ? saved : 'en';
  });

  const loadProfile = useCallback(async (firebaseUser: User) => {
    const prof = await ensureUserProfile(firebaseUser);
    setProfile(prof);
    if (prof.preferredLanguage) {
      setLanguageState(prof.preferredLanguage);
      localStorage.setItem('knightmind_lang', prof.preferredLanguage);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          await loadProfile(nextUser);
        } catch (err) {
          console.error('Failed to load profile:', err);
        }
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [loadProfile]);

  const setLanguage = useCallback(
    async (lang: SupportedLanguage) => {
      setLanguageState(lang);
      localStorage.setItem('knightmind_lang', lang);
      if (user && profile) {
        setProfile({ ...profile, preferredLanguage: lang });
        try {
          await updateUserPreferences(user.uid, {
            displayName: profile.displayName,
            preferredLanguage: lang,
          });
        } catch (err) {
          console.error('Language sync warning:', err);
        }
      }
    },
    [user, profile],
  );

  const refreshProfile = useCallback(async () => {
    if (user) {
      await loadProfile(user);
    }
  }, [user, loadProfile]);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        language,
        setLanguage,
        refreshProfile,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
