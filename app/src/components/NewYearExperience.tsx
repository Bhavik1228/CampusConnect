import { useEffect, useState, type CSSProperties } from 'react';
import { Sparkles, X } from 'lucide-react';
import { isDecorativeMotionEnabled, isNewYearExperienceActive, isSeasonalThemeEnabled, setDecorativeMotionEnabled, setSeasonalThemeEnabled } from '../lib/new-year';
import { requireSupabase } from '../lib/supabase';
import './NewYearExperience.css';

export function NewYearThemeToggle() {
  const [enabled, setEnabled] = useState(isSeasonalThemeEnabled);
  useEffect(() => {
    document.documentElement.classList.toggle('new-year-theme', enabled);
  }, [enabled]);
  if (!isNewYearExperienceActive()) return null;
  function toggle() {
    const next = !enabled;
    setEnabled(next);
    setSeasonalThemeEnabled(next);
    document.documentElement.classList.toggle('new-year-theme', next);
  }
  return <button className="ny-toggle" type="button" onClick={toggle} aria-pressed={enabled}>
    <Sparkles size={15} /> 2027 theme {enabled ? 'on' : 'off'}
  </button>;
}

export function NewYearBanner({ compact = false }: { compact?: boolean }) {
  if (!isNewYearExperienceActive()) return null;
  return <section className={`ny-banner ${compact ? 'ny-banner--compact' : ''}`} aria-label="Campus Connect 2027">
    <div className="ny-banner__year" aria-hidden="true">2027</div>
    <div><strong>A new year. A new standard.</strong><span>Campus Connect 2027 is here — a brighter year of organized school work.</span></div>
  </section>;
}

export function NewYearNotificationBanner() {
  if (!isNewYearExperienceActive()) return null;
  return <div className="ny-notice" role="status"><Sparkles size={15} /> Campus Connect 2027 is active through 31 January 2027.</div>;
}

export function NewYearWelcome({ userId, schoolId, onClose }: { userId: string; schoolId?: string; onClose: () => void }) {
  const [confetti, setConfetti] = useState(false);
  const [welcomeBack, setWelcomeBack] = useState(false);
  const [principalWelcome, setPrincipalWelcome] = useState('');
  const key = `campus-connect-new-year-welcome:${userId}`;
  useEffect(() => {
    try {
      if (localStorage.getItem(key) === 'seen') onClose();
      else localStorage.setItem(key, 'seen');
    } catch {
      // A storage restriction must not block the workspace.
    }
  }, [key, onClose]);
  useEffect(() => {
    if (!schoolId) return;
    void requireSupabase().from('seasonal_settings').select('welcome_back_mode,principal_welcome').eq('school_id', schoolId).maybeSingle()
      .then(({ data }) => {
        setWelcomeBack(data?.welcome_back_mode === true);
        setPrincipalWelcome(data?.principal_welcome ?? '');
      });
  }, [schoolId]);
  if (!isNewYearExperienceActive()) return null;
  return <div className="ny-welcome" role="dialog" aria-modal="true" aria-labelledby="ny-welcome-title">
    {confetti && isDecorativeMotionEnabled() && <div className="ny-confetti" aria-hidden="true">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ '--i': i } as CSSProperties} />)}</div>}
    <div className="ny-welcome__card">
      <button className="ny-welcome__close" type="button" onClick={onClose} aria-label="Close"><X /></button>
      <p>Campus Connect 2027</p>
      <h2 id="ny-welcome-title">{welcomeBack ? <>Welcome back.<br />Ready for 2027.</> : <>A new year.<br />A new standard.</>}</h2>
      <p>{principalWelcome || (welcomeBack ? 'Welcome back to your school workspace. Continue with the records, routines and work that matter.' : 'Welcome to a focused year of clearer records, better communication and stronger school work.')}</p>
      <label className="ny-welcome__confetti"><input type="checkbox" checked={confetti} onChange={(e) => setConfetti(e.target.checked)} /> Optional first-login confetti</label>
      <button type="button" className="ny-welcome__continue" onClick={onClose}>Continue to workspace</button>
    </div>
  </div>;
}

export function NewYearLoading() {
  if (!isNewYearExperienceActive()) return null;
  return <div className="ny-loading" aria-label="Loading Campus Connect 2027"><span>2027</span><i /><i /><i /></div>;
}

export function NewYearMotionControl() {
  const [enabled, setEnabled] = useState(isDecorativeMotionEnabled);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!isNewYearExperienceActive()) return null;
  function toggle() {
    const next = !enabled;
    setEnabled(next);
    setDecorativeMotionEnabled(next);
  }
  return <button type="button" className="ny-toggle" onClick={toggle} aria-pressed={enabled} disabled={reducedMotion} title={reducedMotion ? 'Reduced motion is enabled on this device.' : undefined}>Celebration motion {reducedMotion ? 'off (reduced motion)' : enabled ? 'on' : 'off'}</button>;
}
