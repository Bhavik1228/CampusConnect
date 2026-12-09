import { useEffect, useState } from 'react';
import {
  ArrowDown, ArrowRight, BookOpenCheck, Building2, CalendarDays, Check,
  ClipboardCheck, GraduationCap, LockKeyhole, Menu, Settings2, ShieldCheck,
  UsersRound, X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { usePlatformBranding } from '../contexts/PlatformBrandingContext';
import './LandingPage.css';

const navigation = [
  { href: '#available', label: 'School essentials' },
  { href: '#roles', label: 'School roles' },
  { href: '#availability', label: 'Current features' },
  { href: '#faq', label: 'Questions' },
];

const essentials = [
  {
    icon: Settings2,
    title: 'School settings',
    description: 'Set up core information and maintain your school workspace.',
  },
  {
    icon: GraduationCap,
    title: 'Student and staff records',
    description: 'Keep core student and staff directory information together.',
  },
  {
    icon: CalendarDays,
    title: 'Classes and subjects',
    description: 'Organize the classes, groups and subjects used at your school.',
  },
  {
    icon: ClipboardCheck,
    title: 'Attendance',
    description: 'Record attendance and review submitted school registers.',
  },
];

const roles = [
  {
    icon: Building2,
    title: 'School administrators',
    description: 'Set up the school and oversee its core records.',
  },
  {
    icon: UsersRound,
    title: 'Teachers',
    description: 'Use the school tools available for their assigned work.',
  },
  {
    icon: GraduationCap,
    title: 'Student and family access',
    description: 'See information permitted for their own account.',
  },
  {
    icon: ShieldCheck,
    title: 'Specialist workflows',
    description: 'Access workflows assigned to their responsibilities.',
  },
];

const questions = [
  {
    question: 'Campus Connect pricing',
    answer: 'Campus Connect is free to use.',
  },
  {
    question: 'Current school features',
    answer: 'The current app includes account and school setup, school settings, core student and staff directories, classes and subjects, a dashboard, and attendance recording.',
  },
  {
    question: 'School record access',
    answer: 'Access follows school membership and role. Database policies enforce those boundaries, rather than relying only on which menu items are visible.',
  },
  {
    question: 'Learning and communication workflows',
    answer: 'Not yet. Additional learning and communication workflows are still being built, so the page separates what is available now from what is in development.',
  },
];

function WorkspaceWindow({ platformName }: { platformName: string }) {
  return (
    <div className="cc-site__workspace-window app-frame" data-ui="school-workspace" aria-hidden="true">
      <div className="cc-site__workspace-topbar">
        <span className="cc-site__window-brand-mark"><BookOpenCheck size={17} /></span>
        <strong>{platformName}</strong>
        <span className="cc-site__workspace-context">School workspace</span>
        <span className="cc-site__window-status"><span /> Active workspace</span>
      </div>
      <div className="cc-site__workspace-layout">
        <aside className="cc-site__workspace-sidebar">
          <span className="cc-site__sidebar-label">Workspace</span>
          <span className="cc-site__sidebar-item is-active"><Building2 size={16} /><span>Overview</span></span>
          <span className="cc-site__sidebar-item"><GraduationCap size={16} /><span>Students</span></span>
          <span className="cc-site__sidebar-item"><UsersRound size={16} /><span>Staff & teachers</span></span>
          <span className="cc-site__sidebar-item"><CalendarDays size={16} /><span>Classes & subjects</span></span>
          <span className="cc-site__sidebar-item"><ClipboardCheck size={16} /><span>Attendance</span></span>
        </aside>
        <div className="cc-site__workspace-content">
          <div className="cc-site__workspace-heading">
            <div>
              <span>School workspace</span>
              <strong className="cc-site__workspace-title">Overview</strong>
            </div>
            <span className="cc-site__role-chip">School Admin</span>
          </div>
          <div className="cc-site__workspace-cards">
            <div className="cc-site__workspace-card">
              <span className="cc-site__workspace-card-icon"><GraduationCap size={17} /></span>
              <span>Students</span>
              <strong>Student records</strong>
            </div>
            <div className="cc-site__workspace-card">
              <span className="cc-site__workspace-card-icon"><UsersRound size={17} /></span>
              <span>Staff & teachers</span>
              <strong>Staff directory</strong>
            </div>
            <div className="cc-site__workspace-card">
              <span className="cc-site__workspace-card-icon"><CalendarDays size={17} /></span>
              <span>Classes</span>
              <strong>Academic groups</strong>
            </div>
          </div>
          <div className="cc-site__workspace-lower">
            <div className="cc-site__workspace-panel">
              <div className="cc-site__panel-heading">
                <strong>School structure</strong>
                <span>Core records</span>
              </div>
              <div className="cc-site__structure-row"><span className="cc-site__structure-dot" />Classes & subjects</div>
              <div className="cc-site__structure-row"><span className="cc-site__structure-dot is-soft" />School settings</div>
            </div>
            <div className="cc-site__workspace-panel">
              <div className="cc-site__panel-heading">
                <strong>Attendance</strong>
                <span>Daily register</span>
              </div>
              <div className="cc-site__attendance-states">
                <span>Present</span>
                <span>Absent</span>
                <span>Late</span>
                <span>Excused</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function AttendanceRegister() {
  return (
    <div className="cc-site__register-ui app-frame" data-ui="attendance-register">
      <div className="cc-site__register-heading">
        <div>
          <span>School workspace / Attendance</span>
          <strong>Daily register</strong>
        </div>
        <span className="cc-site__register-state">Record and review</span>
      </div>
      <div className="cc-site__register-body">
        <div>
          <span>Attendance records</span>
          <p>Use clear attendance statuses for each school session.</p>
        </div>
        <div className="cc-site__attendance-states">
          <span>Present</span>
          <span>Absent</span>
          <span>Late</span>
          <span>Excused</span>
        </div>
      </div>
    </div>
  );
}

function WorkspaceSetupFlow() {
  return (
    <div className="cc-site__start-flow" data-ui="workspace-setup">
      <span className="cc-site__start-flow-label">Getting started</span>
      <div className="cc-site__start-flow-row">
        <div><span>01</span><strong>Create an account</strong></div>
        <ArrowRight size={17} aria-hidden="true" />
        <div><span>02</span><strong>Set up your school</strong></div>
        <ArrowRight size={17} aria-hidden="true" />
        <div><span>03</span><strong>Open the workspace</strong></div>
      </div>
    </div>
  );
}

export function LandingPage() {
  const { user } = useAuth();
  const { platformName, logoUrl, maintenanceNotice } = usePlatformBranding();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState('');
  const workspacePath = user ? '/dashboard' : '/login';
  const workspaceLabel = user ? 'Open workspace' : 'Create your school';

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    const targets = navigation
      .map(({ href }) => document.querySelector<HTMLElement>(href))
      .filter((target): target is HTMLElement => target !== null);
    const observer = new IntersectionObserver((entries) => {
      const current = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (current) setActiveSection(current.target.id);
    }, { rootMargin: '-20% 0px -70% 0px', threshold: 0 });
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, []);

  function closeMobileMenu() {
    setMobileMenuOpen(false);
  }

  return (
    <>
      <a className="cc-site__skip" href="#main-content">Skip to content</a>
      <header className="cc-site__header">
        <div className="cc-site__header-inner cc-site__wrap wrap">
          <Link className="cc-site__brand" to="/" onClick={closeMobileMenu}>
            <span className="cc-site__brand-mark">
              {logoUrl ? <img src={logoUrl} alt="" /> : <BookOpenCheck size={19} />}
            </span>
            <span>{platformName}</span>
          </Link>
          <button
            className="cc-site__menu-toggle"
            type="button"
            onClick={() => setMobileMenuOpen((open) => !open)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            aria-controls="cc-site-navigation"
          >
            {mobileMenuOpen ? <X size={21} /> : <Menu size={21} />}
          </button>
          <nav
            className="cc-site__navigation"
            id="cc-site-navigation"
            data-open={mobileMenuOpen}
            aria-label="Main navigation"
          >
            {navigation.map(({ href, label }) => (
              <a
                key={href}
                href={href}
                onClick={closeMobileMenu}
                aria-current={activeSection === href.slice(1) ? 'location' : undefined}
              >
                {label}
              </a>
            ))}
            <div className="cc-site__mobile-actions">
              {!user && <Link className="cc-site__button cc-site__button--quiet" to="/login" onClick={closeMobileMenu}>Sign in</Link>}
              <Link className="cc-site__button cc-site__button--primary" to={workspacePath} onClick={closeMobileMenu}>
                {workspaceLabel}<ArrowRight size={16} />
              </Link>
            </div>
          </nav>
          <div className="cc-site__header-actions">
            {!user && <Link className="cc-site__sign-in" to="/login">Sign in</Link>}
            <Link className="cc-site__button cc-site__button--primary" to={workspacePath}>
              {workspaceLabel}<ArrowRight size={16} />
            </Link>
          </div>
        </div>
      </header>

      {maintenanceNotice && (
        <aside className="cc-site__maintenance" role="status">{maintenanceNotice}</aside>
      )}

      <main id="main-content">
        <section className="cc-site__hero" id="home" aria-labelledby="cc-site-title">
          <div className="cc-site__wrap wrap cc-site__hero-inner">
            <div className="cc-site__hero-copy">
              <p className="cc-site__eyebrow"><span />$0 to use</p>
              <h1 id="cc-site-title">School management software <span>for your school</span></h1>
              <p className="cc-site__hero-lead">
                Set up roles, people, student records, classes and attendance in one school-scoped workspace.
              </p>
              <div className="cc-site__hero-actions">
                <Link className="cc-site__button cc-site__button--primary cc-site__button--large" to={workspacePath}>
                  {workspaceLabel}<ArrowRight size={17} />
                </Link>
                <a className="cc-site__button cc-site__button--quiet cc-site__button--large" href="#available">
                  See what’s available
                </a>
              </div>
              <p className="cc-site__trust-points">School-scoped records <span aria-hidden="true">·</span> Role-based access</p>
            </div>
            <div className="cc-site__hero-visual">
              <WorkspaceWindow platformName={platformName} />
            </div>
          </div>
        </section>

        <section className="cc-site__section" id="available" aria-labelledby="cc-site-essentials-title">
          <div className="cc-site__wrap wrap">
            <header className="cc-site__section-heading">
              <h2 id="cc-site-essentials-title">School essentials</h2>
              <p className="cc-site__eyebrow">The everyday essentials</p>
              <p>Start with the practical tools schools need to organize core information and daily routines.</p>
            </header>
            <div className="cc-site__essentials-grid">
              {essentials.map(({ icon: Icon, title, description }) => (
                <article className="cc-site__essential-card" key={title}>
                  <span className="cc-site__icon-tile" aria-hidden="true"><Icon size={21} strokeWidth={1.8} /></span>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </article>
              ))}
            </div>
            <AttendanceRegister />
          </div>
        </section>

        <section className="cc-site__section cc-site__section--roles" id="roles" aria-labelledby="cc-site-roles-title">
          <div className="cc-site__wrap wrap">
            <header className="cc-site__section-heading">
              <h2 id="cc-site-roles-title">School roles</h2>
              <p className="cc-site__eyebrow">People & permissions</p>
              <p>Give each person a relevant view. School membership and role determine access, with database policies enforcing those boundaries.</p>
            </header>
            <div className="cc-site__roles-layout">
              <div className="cc-site__role-list">
                {roles.map(({ icon: Icon, title, description }) => (
                  <article className="cc-site__role-item" key={title}>
                    <span className="cc-site__role-icon" aria-hidden="true"><Icon size={18} /></span>
                    <div><h3>{title}</h3><p>{description}</p></div>
                  </article>
                ))}
              </div>
              <div className="cc-site__access-diagram" data-ui="school-access">
                <div className="cc-site__diagram-title"><LockKeyhole size={17} /><strong>School-scoped access</strong></div>
                <div className="cc-site__diagram-flow">
                  <div className="cc-site__diagram-node">
                    <Building2 size={18} />
                    <span><strong>School workspace</strong><small>School membership</small></span>
                  </div>
                  <ArrowDown className="cc-site__diagram-arrow" size={17} aria-hidden="true" />
                  <div className="cc-site__diagram-node">
                    <ShieldCheck size={18} />
                    <span><strong>Assigned role</strong><small>Approved permissions</small></span>
                  </div>
                  <ArrowDown className="cc-site__diagram-arrow" size={17} aria-hidden="true" />
                  <div className="cc-site__diagram-node cc-site__diagram-node--result">
                    <Check size={18} />
                    <span><strong>Permitted records</strong><small>Enforced in the database</small></span>
                  </div>
                </div>
                <p className="cc-site__diagram-note">Access is more than a hidden menu item.</p>
              </div>
            </div>
          </div>
        </section>

        <section className="cc-site__section cc-site__section--availability" id="availability" aria-labelledby="cc-site-availability-title">
          <div className="cc-site__wrap wrap">
            <header className="cc-site__section-heading">
              <h2 id="cc-site-availability-title">Current school features</h2>
              <p className="cc-site__eyebrow">Clear about what’s ready</p>
              <p>Start with core administration today. We won’t present work in progress as a finished feature.</p>
            </header>
            <div className="cc-site__availability-grid">
              <article className="cc-site__availability-card cc-site__availability-card--ready" data-ui="available-features">
                <div className="cc-site__availability-label"><span><Check size={15} /></span>Available today</div>
                <ul>
                  <li><Check size={16} />Account and school setup</li>
                  <li><Check size={16} />School settings and core directories</li>
                  <li><Check size={16} />Classes, subjects and attendance</li>
                  <li><Check size={16} />School dashboard</li>
                </ul>
              </article>
              <article className="cc-site__availability-card cc-site__availability-card--building" data-ui="work-in-progress">
                <div className="cc-site__availability-label"><span><Settings2 size={15} /></span>Still in development</div>
                <p>Additional learning and communication workflows are being built. Availability may depend on the school module and the person’s role.</p>
                <div className="cc-site__development-line" aria-hidden="true"><span /><span /><span /></div>
              </article>
            </div>
          </div>
        </section>

        <section className="cc-site__section cc-site__section--faq" id="faq" aria-labelledby="cc-site-faq-title">
          <div className="cc-site__wrap wrap cc-site__faq-layout">
            <header className="cc-site__section-heading">
              <h2 id="cc-site-faq-title">Campus Connect questions</h2>
              <p className="cc-site__eyebrow">Before you begin</p>
              <p>What to expect from Campus Connect today.</p>
            </header>
            <div className="cc-site__faq-list">
              {questions.map(({ question, answer }) => (
                <article className="cc-site__faq-item" key={question}>
                  <h3>{question}</h3>
                  <p>{answer}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

      </main>

      <footer className="cc-site__closing" id="start" aria-labelledby="cc-site-start-title">
        <div className="cc-site__wrap wrap cc-site__closing-inner">
          <div className="cc-site__closing-copy">
            <p className="cc-site__eyebrow"><span />$0 to use</p>
            <h2 id="cc-site-start-title">Create a school workspace</h2>
            <p>Bring your school’s core records and everyday administration into one place.</p>
            <Link className="cc-site__button cc-site__button--primary cc-site__button--large" to={workspacePath}>
              {workspaceLabel}<ArrowRight size={17} />
            </Link>
          </div>
          <WorkspaceSetupFlow />
        </div>
        <div className="cc-site__wrap wrap cc-site__closing-footer">
          <Link className="cc-site__brand" to="/">
            <span className="cc-site__brand-mark">
              {logoUrl ? <img src={logoUrl} alt="" /> : <BookOpenCheck size={18} />}
            </span>
            <span>{platformName}</span>
          </Link>
          <span>© {new Date().getFullYear()} {platformName}</span>
        </div>
      </footer>
    </>
  );
}
