import { useEffect, useState, type FormEvent } from 'react';
import { Sparkles } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';
import { NewYearBanner, NewYearMotionControl, NewYearThemeToggle } from '../components/NewYearExperience';
import { isNewYearExperienceActive } from '../lib/new-year';
import './NewYearExperiencePage.css';

type Message = { id?: string; kind: string; audience: string; title: string; body: string };
type Card = { id?: string; name: string; greeting: string; recipient_type: string };
const emailTemplates = [
  { title: 'New Year welcome', body: 'Happy New Year from {{school_name}}. We look forward to a focused, successful year of learning and school work.' },
  { title: 'Principal New Year message', body: 'Dear school community, as we begin 2027, thank you for your commitment. May the year ahead bring clarity, progress and shared achievement.' },
];

export function NewYearExperiencePage() {
  const { user, activeMembership } = useAuth();
  const schoolId = activeMembership?.school_id;
  const [message, setMessage] = useState<Message>({ kind: 'welcome', audience: 'all', title: '', body: '' });
  const [card, setCard] = useState<Card>({ name: '', greeting: '', recipient_type: 'all' });
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const [principal, setPrincipal] = useState('');
  const [activation, setActivation] = useState('2026-12-29T00:00');
  const [expiration, setExpiration] = useState('2027-02-01T00:00');
  const [welcomeBackMode, setWelcomeBackMode] = useState(false);

  useEffect(() => {
    if (!schoolId) return;
    void requireSupabase().from('seasonal_settings')    .select('principal_welcome,activation_at,expiration_at,welcome_back_mode').eq('school_id', schoolId).maybeSingle()
      .then(({ data }) => {
        if (data) {
          setPrincipal(data.principal_welcome ?? '');
          if (data.activation_at) setActivation(data.activation_at.slice(0, 16));
          if (data.expiration_at) setExpiration(data.expiration_at.slice(0, 16));
          setWelcomeBackMode(data.welcome_back_mode === true);
        }
      });
  }, [schoolId]);

  async function saveSettings(event: FormEvent) {
    event.preventDefault();
    if (!schoolId) return;
    setError('');
    const activationAt = new Date(activation).toISOString();
    const expirationAt = new Date(expiration).toISOString();
    if (expirationAt <= activationAt) { setError('Expiration must be after activation.'); return; }
    const now = Date.now();
    const { error: queryError } = await requireSupabase().from('seasonal_settings').upsert({
      school_id: schoolId,
      enabled: isNewYearExperienceActive() && now >= Date.parse(activationAt) && now < Date.parse(expirationAt),
      activation_at: activationAt,
      expiration_at: expirationAt, principal_welcome: principal, theme_enabled: true, animations_enabled: true,
      welcome_back_mode: welcomeBackMode,
    }, { onConflict: 'school_id' });
    if (queryError) setError(queryError.message); else setSaved('Seasonal settings saved.');
  }

  async function saveMessage(event: FormEvent) {
    event.preventDefault();
    if (!schoolId || !user) return;
    const { error: queryError } = await requireSupabase().from('seasonal_messages').insert({
      school_id: schoolId, kind: message.kind, audience: message.audience, title: message.title,
      body: message.body, created_by: user.id,
    });
    if (queryError) setError(queryError.message); else { setSaved('Message saved.'); setMessage({ kind: 'welcome', audience: 'all', title: '', body: '' }); }
  }

  async function saveCard(event: FormEvent) {
    event.preventDefault();
    if (!schoolId || !user) return;
    const { error: queryError } = await requireSupabase().from('seasonal_cards').insert({
      school_id: schoolId, name: card.name, greeting: card.greeting, recipient_type: card.recipient_type, created_by: user.id,
    });
    if (queryError) setError(queryError.message); else { setSaved('Greeting card saved.'); setCard({ name: '', greeting: '', recipient_type: 'all' }); }
  }

  async function publishAnnouncement(audience: 'parents' | 'students' | 'staff') {
    if (!schoolId || !user) return;
    const title = audience === 'parents' ? 'A New Year welcome for families' : audience === 'students' ? 'A New Year welcome for students' : 'A New Year welcome for staff';
    const body = principal || `Happy New Year from ${activeMembership?.school.name ?? 'your school'}. We look forward to a focused and successful 2027.`;
    const { error: queryError } = await requireSupabase().from('announcements').insert({
      school_id: schoolId, author_id: user.id, title, content: body, audience,
      published_at: new Date().toISOString(),
    });
    if (queryError) setError(queryError.message); else setSaved(`${audience} announcement published.`);
  }

  return <main className="ny-admin page-content">
    <NewYearBanner />
    <header><p><Sparkles size={15} /> Campus Connect 2027</p><h1>New Year experience</h1><p>Customise seasonal messages and greeting cards. Existing school data is never fabricated.</p></header>
    {saved && <div className="ny-admin__saved" role="status">{saved}</div>}
    {error && <div className="ny-admin__error" role="alert">{error}</div>}
    <section><h2>Activation and appearance</h2><form onSubmit={saveSettings}>
      <label>Activation (UTC)<input type="datetime-local" value={activation} onChange={(e) => setActivation(e.target.value)} required /></label>
      <label>Expiration (UTC)<input type="datetime-local" value={expiration} onChange={(e) => setExpiration(e.target.value)} required /></label>
      <label>Principal welcome message<textarea value={principal} onChange={(e) => setPrincipal(e.target.value)} maxLength={2000} /></label>
      <label><input type="checkbox" checked={welcomeBackMode} onChange={(e) => setWelcomeBackMode(e.target.checked)} /> Welcome Back Mode — show a welcome-back first-login experience</label>
      <div className="ny-admin__controls"><NewYearThemeToggle /><NewYearMotionControl /></div>
      <button type="submit">Save seasonal settings</button>
    </form></section>
    <section><h2>Customisable New Year message</h2><form onSubmit={saveMessage}>
      <select value={message.kind} onChange={(e) => setMessage({ ...message, kind: e.target.value })}><option value="welcome">Welcome</option><option value="principal">Principal</option><option value="parent">Parent</option><option value="student">Student</option><option value="staff">Staff</option><option value="email">Email template</option></select>
      <select value={message.audience} onChange={(e) => setMessage({ ...message, audience: e.target.value })}><option value="all">All</option><option value="principal">Principal</option><option value="parent">Parents</option><option value="student">Students</option><option value="staff">Staff</option><option value="email">Email</option></select>
      <input placeholder="Title" value={message.title} onChange={(e) => setMessage({ ...message, title: e.target.value })} required />
      <textarea placeholder="Message" value={message.body} onChange={(e) => setMessage({ ...message, body: e.target.value })} required />
      <button type="submit">Save message</button>
    </form></section>
    <section><h2>New Year email templates</h2>{emailTemplates.map((template) => <article key={template.title}><h3>{template.title}</h3><p>{template.body}</p><button type="button" onClick={() => setMessage({ kind: 'email', audience: 'email', title: template.title, body: template.body })}>Use template</button></article>)}</section>
    <section><h2>Digital greeting card</h2><form onSubmit={saveCard}>
      <input placeholder="Card name" value={card.name} onChange={(e) => setCard({ ...card, name: e.target.value })} required />
      <select value={card.recipient_type} onChange={(e) => setCard({ ...card, recipient_type: e.target.value })}><option value="all">All</option><option value="parent">Parents</option><option value="student">Students</option><option value="staff">Staff</option></select>
      <textarea placeholder="Greeting" value={card.greeting} onChange={(e) => setCard({ ...card, greeting: e.target.value })} required />
      <button type="submit">Save greeting card</button>
    </form></section>
    <section><h2>New Year announcements</h2><p>Publish a school announcement for each audience using the principal welcome message or a safe default.</p><div className="ny-admin__buttons"><button type="button" onClick={() => publishAnnouncement('parents')}>Publish to parents</button><button type="button" onClick={() => publishAnnouncement('students')}>Publish to students</button><button type="button" onClick={() => publishAnnouncement('staff')}>Publish to staff</button></div></section>
  </main>;
}
