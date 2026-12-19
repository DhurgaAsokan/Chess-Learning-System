import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { VOICE_LANGUAGE_LABELS } from '../lib/i18n';
import type { SupportedLanguage } from '../types/chess';
import { KnightMark } from './Navbar';

export function Footer() {
  const { language, setLanguage } = useAuth();

  return (
    <footer className="bg-[#0B2545] text-[#CBD5E1] border-t border-[#133C73]">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-7 flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
        <div className="flex items-center gap-2.5">
          <KnightMark className="w-4 h-4 text-[#D4AF37] shrink-0" />
          <span className="text-[#FFFFFF] font-display font-bold text-sm">
            KnightMind <span className="text-[#D4AF37]">AI</span>
          </span>
          <span className="text-[#475569]" aria-hidden="true">·</span>
          <span className="text-xs text-[#CBD5E1]">
            AI Chess Academy with English, Tamil &amp; Thanglish Voice-Over
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs text-[#E2E8F0]">
          <Link to="/workspace" className="hover:text-[#D4AF37] transition-colors">
            Workspace
          </Link>
          <Link to="/play" className="hover:text-[#D4AF37] transition-colors">
            Play
          </Link>
          <Link to="/tutor" className="hover:text-[#D4AF37] transition-colors">
            AI Tutor
          </Link>
          <Link to="/performance" className="hover:text-[#D4AF37] transition-colors">
            Performance
          </Link>
          <Link to="/dashboard" className="hover:text-[#D4AF37] transition-colors">
            Library
          </Link>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label htmlFor="footer-lang" className="text-xs font-medium text-[#E2E8F0]">
            Voice:
          </label>
          <select
            id="footer-lang"
            value={language}
            onChange={(e) => void setLanguage(e.target.value as SupportedLanguage)}
            className="bg-[#133C73] text-[#FDE08D] text-xs font-semibold border border-[#D4AF37]/60 rounded-lg px-2.5 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            {(Object.keys(VOICE_LANGUAGE_LABELS) as SupportedLanguage[]).map((lang) => (
              <option key={lang} value={lang}>
                {VOICE_LANGUAGE_LABELS[lang]}
              </option>
            ))}
          </select>
        </div>
      </div>
    </footer>
  );
}
