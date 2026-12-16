import { useRef, type KeyboardEvent } from 'react';
import { BellRing, MailOpen, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ErrorState } from '../components/Feedback';
import { useSearchParams } from 'react-router-dom';
import { AnnouncementsPage } from './AnnouncementsPage';
import { FamilyCommunicationsPage } from './FamilyCommunicationsPage';
import { GuardianContactVerificationPage } from './GuardianContactVerificationPage';

type CommunicationsTab = 'announcements' | 'guardian-contacts' | 'family';

const tabs: Array<{
  id: CommunicationsTab;
  label: string;
  description: string;
  icon: typeof BellRing;
}> = [
  {
    id: 'announcements',
    label: 'Announcements',
    description: 'Publish school, class, staff, student, and parent updates, or manage drafts.',
    icon: BellRing,
  },
  {
    id: 'guardian-contacts',
    label: 'Guardian contacts',
    description: 'Review current contact details and record how each guardian contact was checked.',
    icon: ShieldCheck,
  },
  {
    id: 'family',
    label: 'Family notices',
    description: 'Send in-app notices to linked families and review delivery and read counts.',
    icon: MailOpen,
  },
];

function isCommunicationsTab(value: string | null): value is CommunicationsTab {
  return tabs.some((tab) => tab.id === value);
}

export function CommunicationsPage() {
  const { activeMembership } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const requestedTab = searchParams.get('tab');
  const activeTab = isCommunicationsTab(requestedTab) ? requestedTab : 'announcements';
  const activeTabDetails = tabs.find((tab) => tab.id === activeTab) ?? tabs[0];

  function selectTab(tab: CommunicationsTab) {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next);
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const nextIndex = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? tabs.length - 1
        : (currentIndex + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
    const nextTab = tabs[nextIndex];
    selectTab(nextTab.id);
    tabButtonRefs.current[nextIndex]?.focus();
  }

  if (activeMembership?.role !== 'school_admin') {
    return <div className="page-stack"><ErrorState message="Communications management is available to school administrators only." /></div>;
  }

  return <div className="page-stack communications-page">
    <header className="page-heading communications-heading">
      <div>
        <span className="eyebrow">{activeMembership.school.name} · School administration</span>
        <h1>Communications</h1>
        <p>Manage school announcements, verified guardian contacts, and notices for linked families.</p>
      </div>
    </header>

    <section className="communications-workspace content-card">
      <div className="communications-tabs" role="tablist" aria-label="Communications sections">
        {tabs.map((tab, index) => {
          const Icon = tab.icon;
          const selected = tab.id === activeTab;
          return <button
            key={tab.id}
            ref={(element) => { tabButtonRefs.current[index] = element; }}
            className={`communications-tab${selected ? ' active' : ''}`}
            id={`communications-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls="communications-tab-panel"
            tabIndex={selected ? 0 : -1}
            onClick={() => selectTab(tab.id)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
          >
            <Icon size={16} />
            <span>{tab.label}</span>
          </button>;
        })}
      </div>

      <div className="communications-tab-context">
        <div>
          <span className="eyebrow">School communications</span>
          <h2>{activeTabDetails.label}</h2>
          <p>{activeTabDetails.description}</p>
        </div>
      </div>

      <div
        className="communications-tab-panel"
        id="communications-tab-panel"
        role="tabpanel"
        aria-labelledby={`communications-tab-${activeTab}`}
        tabIndex={0}
      >
        {activeTab === 'announcements' && <AnnouncementsPage embedded />}
        {activeTab === 'guardian-contacts' && <GuardianContactVerificationPage embedded />}
        {activeTab === 'family' && <FamilyCommunicationsPage embedded />}
      </div>
    </section>
  </div>;
}
