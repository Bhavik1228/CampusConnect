import { useState, type FormEvent } from 'react';
import { AlertTriangle, ArrowUpRight, Building2, LifeBuoy, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorState, LoadingState } from '../components/Feedback';
import { requireSupabase } from '../lib/supabase';

type SearchType = 'school' | 'support' | 'incident';
type SearchResult = {
  id: string;
  type: SearchType;
  title: string;
  detail: string;
  status: string;
  date: string;
  href: string;
};

function isSearchResult(value: unknown): value is SearchResult {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const result = value as Record<string, unknown>;
  return typeof result.id === 'string'
    && (result.type === 'school' || result.type === 'support' || result.type === 'incident')
    && typeof result.title === 'string'
    && typeof result.detail === 'string'
    && typeof result.status === 'string'
    && typeof result.date === 'string'
    && typeof result.href === 'string';
}

const typeLabels: Record<SearchType, string> = {
  school: 'School',
  support: 'Support request',
  incident: 'Incident',
};

const typeIcons = {
  school: Building2,
  support: LifeBuoy,
  incident: AlertTriangle,
};

function formatStatus(value: string) {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export function SystemOwnerSearchPage() {
  const [term, setTerm] = useState('');
  const [submittedTerm, setSubmittedTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | SearchType>('all');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const searchTerm = term.trim();
    if (searchTerm.length < 2) {
      setError('Enter at least two characters to search.');
      return;
    }

    setLoading(true);
    setError('');
    setSearched(true);
    setSubmittedTerm(searchTerm);
    try {
      const { data, error: searchError } = await requireSupabase().functions.invoke('system-owner-admin', {
        body: { action: 'global-search', searchTerm },
      });
      if (searchError) throw searchError;
      if (!Array.isArray(data?.results) || !data.results.every(isSearchResult)) {
        throw new Error('The system owner service returned invalid search results.');
      }
      setResults(data.results);
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : 'Could not search platform records.');
      setResults([]);
    } finally {
      setLoading(false);
    }
  }

  const filteredResults = typeFilter === 'all'
    ? results
    : results.filter((result) => result.type === typeFilter);
  const counts = {
    all: results.length,
    school: results.filter((result) => result.type === 'school').length,
    support: results.filter((result) => result.type === 'support').length,
    incident: results.filter((result) => result.type === 'incident').length,
  };

  return <main className="system-owner-page">
    <header className="system-owner-header">
      <div>
        <span className="eyebrow">Platform administration</span>
        <h1>Global search</h1>
        <p>Find schools, support requests, and platform incidents from one place.</p>
      </div>
    </header>

    <section className="content-card system-owner-panel system-owner-global-search">
      <form className="system-owner-global-search-form" onSubmit={(event) => void search(event)}>
        <label className="system-owner-global-search-input">
          <Search size={19} aria-hidden="true" />
          <span className="sr-only">Search platform records</span>
          <input
            id="system-owner-global-search-input"
            type="search"
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder="Search schools, support titles, incident titles…"
            minLength={2}
            maxLength={80}
            autoFocus
          />
        </label>
        <button className="button button-primary" type="submit" disabled={loading || term.trim().length < 2}>
          <Search size={16} />{loading ? 'Searching…' : 'Search'}
        </button>
      </form>
      <p className="system-owner-muted">Search matches record names and titles only. Results are limited to 8 per category.</p>
    </section>

    {error && <ErrorState message={error} />}
    {loading && <LoadingState label="Searching platform records…" />}

    {searched && !loading && !error && <>
      <section className="system-owner-search-results-heading">
        <div><h2>Results for “{submittedTerm}”</h2><p>{results.length.toLocaleString()} matching records</p></div>
        <label className="system-owner-search-type-filter">
          <span>Show</span>
          <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as 'all' | SearchType)}>
            <option value="all">All categories ({counts.all})</option>
            <option value="school">Schools ({counts.school})</option>
            <option value="support">Support requests ({counts.support})</option>
            <option value="incident">Incidents ({counts.incident})</option>
          </select>
        </label>
      </section>
      {filteredResults.length ? <section className="system-owner-global-search-results" aria-label="Search results">
        {filteredResults.map((result) => {
          const Icon = typeIcons[result.type];
          return <article className="content-card system-owner-global-search-result" key={`${result.type}:${result.id}`}>
            <span className={`system-owner-global-search-result-icon ${result.type}`}><Icon size={18} /></span>
            <div className="system-owner-global-search-result-copy">
              <span>{typeLabels[result.type]}</span>
              <h3>{result.title}</h3>
              <p>{result.detail}</p>
            </div>
            <div className="system-owner-global-search-result-meta">
              <span className={`system-owner-status ${result.status}`}>{formatStatus(result.status)}</span>
              <time dateTime={result.date}>{formatDate(result.date)}</time>
              <Link to={result.href} aria-label={`Open ${typeLabels[result.type]} list`}><ArrowUpRight size={17} /></Link>
            </div>
          </article>;
        })}
      </section> : <section className="content-card system-owner-panel system-owner-global-search-empty">
        <Search size={22} />
        <strong>{counts.all === 0 ? 'No matching records' : 'No results in this category'}</strong>
        <span>{counts.all === 0 ? 'Try another name or a shorter search phrase.' : 'Choose another category or view all results.'}</span>
      </section>}
    </>}

    {!searched && <section className="content-card system-owner-panel system-owner-global-search-empty">
      <Search size={22} />
      <strong>Search the platform</strong>
      <span>Search by school name, support request title, or incident title.</span>
    </section>}
  </main>;
}
