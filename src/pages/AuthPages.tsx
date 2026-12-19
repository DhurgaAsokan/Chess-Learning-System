import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { KnightMark } from '../components/Navbar';
import {
  loginWithEmail,
  loginWithGoogle,
  registerWithEmail,
  resetPassword,
} from '../lib/firebase';

function formatAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication > Sign-in method). You can enable it there or sign in immediately with Google below.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists. Please log in instead.';
  }
  if (
    raw.includes('auth/invalid-credential') ||
    raw.includes('auth/wrong-password') ||
    raw.includes('auth/user-not-found')
  ) {
    return 'Invalid email or password. Please check your credentials and try again.';
  }
  if (raw.includes('auth/weak-password')) {
    return 'Password should be at least 6 characters long.';
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in popup was closed before finishing.';
  }
  return raw;
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = new URLSearchParams(location.search).get('redirect') || '/dashboard';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [forgotMode, setForgotMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!email.trim() || !password) {
      setError('Please enter both your email and password.');
      return;
    }
    setLoading(true);
    try {
      await loginWithEmail(email, password);
      navigate(redirectTo);
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!email.trim()) {
      setError('Enter your account email to receive a password reset link.');
      return;
    }
    setLoading(true);
    try {
      await resetPassword(email);
      setNotice('Password reset email sent. Check your inbox to set a new password.');
      setForgotMode(false);
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      await loginWithGoogle();
      navigate(redirectTo);
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-140px)] flex items-center justify-center px-4 py-12 bg-[#F8FAFC]">
      <div className="w-full max-w-md bg-[#FFFFFF] text-[#0B2545] border border-[#CBD5E1] rounded-2xl p-6 sm:p-8 shadow-md">
        <div className="mb-6">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-[#1E40AF] mb-1.5">
            <KnightMark className="w-3.5 h-3.5 text-[#B58927]" />
            <span>KnightMind AI Account</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-[#0B2545]">
            {forgotMode ? 'Reset your password' : 'Welcome back to KnightMind AI'}
          </h1>
          <p className="text-sm text-[#475569] mt-1">
            {forgotMode
              ? 'Enter your email address and we will send you a password reset link.'
              : 'Sign in to save analyzed YouTube, PDF, and Text lessons to your Library.'}
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-[#FEF2F2] border border-[#FCA5A5] text-xs text-[#991B1B] leading-relaxed">
            {error}
          </div>
        )}
        {notice && (
          <div className="mb-4 p-3 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-xs text-[#133C73] leading-relaxed">
            {notice}
          </div>
        )}

        {forgotMode ? (
          <form onSubmit={handleForgotPassword} className="space-y-4">
            <div>
              <label htmlFor="reset-email" className="block text-xs font-semibold text-[#0B2545] mb-1.5">
                Email
              </label>
              <input
                id="reset-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0B2545] placeholder:text-[#64748B] focus:outline-none focus:border-[#1E40AF] focus:bg-[#FFFFFF]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 bg-[#0B2545] text-[#FFFFFF] text-sm font-bold rounded-lg hover:bg-[#133C73] disabled:opacity-50 transition-colors"
            >
              {loading ? 'Sending...' : 'Send Reset Link'}
            </button>

            <button
              type="button"
              onClick={() => setForgotMode(false)}
              className="w-full text-xs font-semibold text-[#475569] hover:text-[#1E40AF]"
            >
              Back to Login
            </button>
          </form>
        ) : (
          <>
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="login-email" className="block text-xs font-semibold text-[#0B2545] mb-1.5">
                  Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0B2545] placeholder:text-[#64748B] focus:outline-none focus:border-[#1E40AF] focus:bg-[#FFFFFF]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="login-password" className="block text-xs font-semibold text-[#0B2545]">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setForgotMode(true)}
                    className="text-xs font-semibold text-[#1E40AF] hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <input
                  id="login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0B2545] placeholder:text-[#64748B] focus:outline-none focus:border-[#1E40AF] focus:bg-[#FFFFFF]"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#0B2545] text-[#FFFFFF] text-sm font-bold rounded-lg hover:bg-[#133C73] disabled:opacity-50 transition-colors"
              >
                {loading ? 'Signing in...' : 'Login'}
              </button>
            </form>

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-[#E2E8F0]" />
              <span className="text-xs text-[#64748B]">or</span>
              <div className="h-px flex-1 bg-[#E2E8F0]" />
            </div>

            <button
              type="button"
              onClick={() => void handleGoogle()}
              disabled={loading}
              className="w-full py-2.5 px-4 border border-[#CBD5E1] bg-[#F8FAFC] text-[#0B2545] text-sm font-semibold rounded-lg hover:border-[#D4AF37] hover:bg-[#FEF9EC] disabled:opacity-50 transition-colors"
            >
              Continue with Google
            </button>

            <p className="mt-6 text-center text-xs text-[#475569]">
              New to KnightMind AI?{' '}
              <Link
                to={`/register${location.search}`}
                className="font-bold text-[#1E40AF] underline"
              >
                Create an account
              </Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = new URLSearchParams(location.search).get('redirect') || '/dashboard';

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!fullName.trim()) {
      setError('Please enter your full name.');
      return;
    }
    if (!email.trim()) {
      setError('Please enter your email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Password and Confirm password do not match.');
      return;
    }

    setLoading(true);
    try {
      await registerWithEmail(fullName, email, password);
      navigate(redirectTo);
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setLoading(true);
    try {
      await loginWithGoogle();
      navigate(redirectTo);
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-140px)] flex items-center justify-center px-4 py-12 bg-[#F8FAFC]">
      <div className="w-full max-w-md bg-[#FFFFFF] text-[#0B2545] border border-[#CBD5E1] rounded-2xl p-6 sm:p-8 shadow-md">
        <div className="mb-6">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-[#1E40AF] mb-1.5">
            <KnightMark className="w-3.5 h-3.5 text-[#B58927]" />
            <span>KnightMind AI Account</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-[#0B2545]">
            Create your KnightMind AI account
          </h1>
          <p className="text-sm text-[#475569] mt-1">
            Save analyzed YouTube, PDF, and Text lessons, track game accuracy, and train with voice coaching.
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-[#FEF2F2] border border-[#FCA5A5] text-xs text-[#991B1B] leading-relaxed">
            {error}
          </div>
        )}

        <form onSubmit={handleRegister} className="space-y-4">
          <div>
            <label htmlFor="reg-name" className="block text-xs font-semibold text-[#0B2545] mb-1.5">
              Full name
            </label>
            <input
              id="reg-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g., Arjun Ramesh"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0B2545] placeholder:text-[#64748B] focus:outline-none focus:border-[#1E40AF] focus:bg-[#FFFFFF]"
            />
          </div>

          <div>
            <label htmlFor="reg-email" className="block text-xs font-semibold text-[#0B2545] mb-1.5">
              Email
            </label>
            <input
              id="reg-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0B2545] placeholder:text-[#64748B] focus:outline-none focus:border-[#1E40AF] focus:bg-[#FFFFFF]"
            />
          </div>

          <div>
            <label htmlFor="reg-pass" className="block text-xs font-semibold text-[#0B2545] mb-1.5">
              Password
            </label>
            <input
              id="reg-pass"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0B2545] placeholder:text-[#64748B] focus:outline-none focus:border-[#1E40AF] focus:bg-[#FFFFFF]"
            />
          </div>

          <div>
            <label htmlFor="reg-confirm" className="block text-xs font-semibold text-[#0B2545] mb-1.5">
              Confirm password
            </label>
            <input
              id="reg-confirm"
              type="password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter your password"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0B2545] placeholder:text-[#64748B] focus:outline-none focus:border-[#1E40AF] focus:bg-[#FFFFFF]"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-[#0B2545] text-[#FFFFFF] text-sm font-bold rounded-lg hover:bg-[#133C73] disabled:opacity-50 transition-colors"
          >
            {loading ? 'Creating account...' : 'Create account'}
          </button>
        </form>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-[#E2E8F0]" />
          <span className="text-xs text-[#64748B]">or</span>
          <div className="h-px flex-1 bg-[#E2E8F0]" />
        </div>

        <button
          type="button"
          onClick={() => void handleGoogle()}
          disabled={loading}
          className="w-full py-2.5 px-4 border border-[#CBD5E1] bg-[#F8FAFC] text-[#0B2545] text-sm font-semibold rounded-lg hover:border-[#D4AF37] hover:bg-[#FEF9EC] disabled:opacity-50 transition-colors"
        >
          Sign up with Google
        </button>

        <p className="mt-6 text-center text-xs text-[#475569]">
          Already have an account?{' '}
          <Link
            to={`/login${location.search}`}
            className="font-bold text-[#1E40AF] underline"
          >
            Login here
          </Link>
        </p>
      </div>
    </div>
  );
}
