import { useState, type FormEvent } from 'react';
import {
  ArrowRight, BookOpenCheck, Building2, CalendarDays, Eye, EyeOff,
  GraduationCap, ShieldCheck, UsersRound,
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { usePlatformBranding } from '../contexts/PlatformBrandingContext';
import { getAuthErrorMessage } from '../lib/auth-errors';
import { requireSupabase } from '../lib/supabase';
import { isNewYearExperienceActive } from '../lib/new-year';
import './AuthScreen.css';

export function AuthScreen() {
  const { signIn, signUp, recoveryMode, finishPasswordRecovery } = useAuth();
  const { platformName, logoUrl } = usePlatformBranding();
  const location = useLocation();
  const newYearActive = isNewYearExperienceActive();
  const brandName = newYearActive ? 'Campus Connect 2027' : platformName;
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(() => {
    const state = location.state;
    return typeof state === 'object'
      && state !== null
      && 'passwordChangeComplete' in state
      && state.passwordChangeComplete === true
      ? 'Your password has been changed. Sign in with your new password to continue.'
      : '';
  });
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (recoveryMode) {
        const { error: updateError } = await requireSupabase().auth.updateUser({ password });
        if (updateError) throw updateError;
        const { error: setupError } = await requireSupabase().functions.invoke('system-owner-admin', {
          body: { action: 'complete-password-setup' },
        });
        if (setupError) throw setupError;
        finishPasswordRecovery();
        setMessage('Your password has been updated.');
      } else if (mode === 'login') {
        await signIn(email.trim(), password);
      } else {
        const hasSession = await signUp(name, email.trim(), password);
        if (!hasSession) setMessage('Check your email to confirm your account, then sign in to continue.');
      }
    } catch (submitError) {
      setError(getAuthErrorMessage(submitError));
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword() {
    setError('');
    setMessage('');
    if (!email.trim()) {
      setError('Enter your account email first.');
      return;
    }
    setBusy(true);
    try {
      const { error: resetError } = await requireSupabase().auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/login`,
      });
      if (resetError) throw resetError;
      setMessage('If this address has an account, a password reset link will be sent.');
    } catch (resetError) {
      setError(getAuthErrorMessage(resetError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="cc-auth">
      <aside className="cc-auth__intro">
        <Link className="cc-auth__brand" to="/" aria-label={`${brandName} home`}>
          <span className="cc-auth__brand-mark">
            {logoUrl ? <img src={logoUrl} alt="" /> : <BookOpenCheck size={20} />}
          </span>
          <span>{brandName}</span>
        </Link>

        <div className="cc-auth__story">
          <p className="cc-auth__eyebrow"><span />{newYearActive ? 'Campus Connect 2027 · A new standard' : 'Free to use · Built for schools'}</p>
          <h1>{newYearActive ? 'A new year. A new standard.' : 'Bring your school’s everyday work into focus.'}</h1>
          <p className="cc-auth__story-copy">
            Set up people, classes and attendance in one workspace, with access shaped around each school role.
          </p>

          <div className="cc-auth__workspace" data-ui="school-workspace">
            <div className="cc-auth__workspace-top">
              <span className="cc-auth__workspace-mark"><BookOpenCheck size={16} /></span>
              <span>{brandName}</span>
              <span className="cc-auth__workspace-context">School workspace</span>
            </div>
            <div className="cc-auth__workspace-body">
              <div className="cc-auth__workspace-heading">
                <span>Everyday essentials</span>
                <strong>A clear view of school work</strong>
              </div>
              <div className="cc-auth__feature-list">
                <div><GraduationCap size={17} /><span>Student records</span></div>
                <div><UsersRound size={17} /><span>Staff and teachers</span></div>
                <div><CalendarDays size={17} /><span>Classes and attendance</span></div>
              </div>
              <div className="cc-auth__access-note">
                <ShieldCheck size={17} />
                <span>School access follows each person’s role.</span>
              </div>
            </div>
          </div>
        </div>

        <p className="cc-auth__footnote">
          <Building2 size={15} />
          <span>One school workspace, organized around the people who use it.</span>
        </p>
      </aside>

      <section className="cc-auth__stage" aria-label="Account access">
        <div className="cc-auth__mobile-brand">
          <span className="cc-auth__brand-mark">
            {logoUrl ? <img src={logoUrl} alt="" /> : <BookOpenCheck size={20} />}
          </span>
          <span>{brandName}</span>
        </div>

        <form className="cc-auth__form" onSubmit={submit}>
          <div className="cc-auth__form-heading">
            <p className="cc-auth__eyebrow">
              <span />
              {recoveryMode ? 'Account recovery' : mode === 'login' ? 'Welcome back' : 'Start here'}
            </p>
            <h2>
              {recoveryMode
                ? 'Choose a new password'
                : mode === 'login'
                  ? 'Sign in to your workspace'
                  : 'Create your account'}
            </h2>
            <p>
              {recoveryMode
                ? 'Choose a new password to secure your account.'
                : mode === 'login'
                  ? 'Pick up where your school left off.'
                  : 'Create your account, then set up your school workspace.'}
            </p>
          </div>

          {!recoveryMode && mode === 'signup' && (
            <label className="cc-auth__field">
              <span>Full name</span>
              <input
                autoComplete="name"
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Your name"
              />
            </label>
          )}

          {!recoveryMode && (
            <label className="cc-auth__field">
              <span>Email address</span>
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@school.edu"
              />
            </label>
          )}

          <label className="cc-auth__field">
            <span>Password</span>
            <span className="cc-auth__password">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'login' && !recoveryMode ? 'current-password' : 'new-password'}
                minLength={8}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="At least 8 characters"
              />
              <button
                className="cc-auth__password-toggle"
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </span>
          </label>

          {!recoveryMode && mode === 'login' && (
            <button
              className="cc-auth__text-button cc-auth__forgot"
              type="button"
              onClick={() => void resetPassword()}
              disabled={busy}
            >
              Forgot password?
            </button>
          )}

          {error && <p className="cc-auth__feedback cc-auth__feedback--error" role="alert">{error}</p>}
          {message && <p className="cc-auth__feedback cc-auth__feedback--success" role="status">{message}</p>}

          <button className="cc-auth__submit" disabled={busy} type="submit">
            {busy
              ? 'Please wait…'
              : recoveryMode
                ? 'Update password'
                : mode === 'login'
                  ? 'Sign in'
                  : 'Create account'}
            {!busy && <ArrowRight size={17} />}
          </button>

          {!recoveryMode && (
            <p className="cc-auth__switch">
              {mode === 'login' ? 'New to Campus Connect?' : 'Already have an account?'}
              <button
                className="cc-auth__text-button"
                type="button"
                onClick={() => {
                  setMode(mode === 'login' ? 'signup' : 'login');
                  setError('');
                  setMessage('');
                }}
              >
                {mode === 'login' ? 'Create an account' : 'Sign in'}
              </button>
            </p>
          )}
        </form>
      </section>
    </main>
  );
}
