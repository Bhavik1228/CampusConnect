import { Link } from 'react-router-dom';
import { ArrowRight, ShieldCheck, Sparkles } from 'lucide-react';
import { isNewYearExperienceActive } from '../lib/new-year';
import './NewYearLaunchPage.css';

export function NewYearLaunchPage() {
  const active = isNewYearExperienceActive();
  return <main className="ny-launch">
    <nav><Link to="/">Campus Connect</Link><Link to="/login">Sign in <ArrowRight size={15} /></Link></nav>
    <section className="ny-launch__hero">
      <p><Sparkles size={15} /> Campus Connect 2027</p>
      <h1>A new year.<br /><span>A new standard.</span></h1>
      <p>One school workspace for clearer records, focused communication and a stronger year ahead.</p>
      <Link to="/login">Enter Campus Connect <ArrowRight size={17} /></Link>
      <div className="ny-launch__year" aria-hidden="true">2027</div>
    </section>
    <section className="ny-launch__features">
      <article><ShieldCheck /><h2>Protected by role</h2><p>School access follows membership and permissions.</p></article>
      <article><Sparkles /><h2>Seasonal by design</h2><p>The 2027 experience activates and expires automatically.</p></article>
      <article><span>01</span><h2>Built for the year ahead</h2><p>Use the existing workspace without fabricated data or exposed private records.</p></article>
    </section>
    {!active && <p className="ny-launch__expired">The seasonal 2027 experience is currently inactive. Existing Campus Connect functionality remains available.</p>}
  </main>;
}
