import { useEffect, useState } from 'react';
import { BookCopy } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { ErrorState, LoadingState } from '../components/Feedback';
import { requireSupabase } from '../lib/supabase';
import { StudentLibraryPage } from './StudentLibraryPage';
import { LibraryManagementPage } from './LibraryManagementPage';

type PublicBook = {
  barcode: string;
  isbn: string | null;
  title: string;
  authors: string[];
  publisher: string | null;
  edition: string | null;
  publication_year: number | null;
  cover_url: string | null;
  description: string | null;
  available_copies: number;
};

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export function LibraryPage() {
  const { activeMembership } = useAuth();
  return activeMembership?.role === 'student'
    ? <StudentLibraryPage />
    : <LibraryManagementPage />;
}

export function PublicLibraryBookPage({ websitePath = false }: { websitePath?: boolean }) {
  const { slug = '', barcode = '' } = useParams();
  const { user } = useAuth();
  const [result, setResult] = useState<{
    public_enabled: boolean;
    school_name: string;
    school_slug: string;
    book: PublicBook | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    async function loadBook() {
      setLoading(true);
      setError('');
      try {
        const { data, error: queryError } = await requireSupabase().rpc('lookup_public_library_book', {
          target_slug: slug,
          target_barcode: barcode,
        });
        if (queryError) throw queryError;
        if (active) setResult(data as typeof result);
      } catch (loadError) {
        if (active) setError(errorMessage(loadError, 'Could not load this book.'));
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadBook();
    return () => { active = false; };
  }, [slug, barcode]);

  async function requestBook() {
    setRequesting(true);
    setError('');
    setSuccess('');
    try {
      const { data, error: requestError } = await requireSupabase().rpc('request_public_library_book', {
        target_slug: slug,
        target_barcode: barcode,
        request_note: '',
      });
      if (requestError) throw requestError;
      const response = data as { request_type?: string } | null;
      setSuccess(response?.request_type === 'preorder'
        ? 'Your preorder was sent to the library for approval.'
        : 'Your request was sent to the library for approval.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Could not submit your request.'));
    } finally {
      setRequesting(false);
    }
  }

  if (loading) return <main className="public-library-page"><LoadingState label="Loading book information…" /></main>;
  const isPublic = result?.public_enabled === true;
  const book = isPublic ? result?.book : null;
  const loginUrl = `/login?redirect=${encodeURIComponent(window.location.pathname)}`;

  return <main className={`public-library-page${websitePath ? ' school-library-page' : ''}`}>
    <header className="public-library-header">
      <a className="public-library-brand" href="/"><span className="brand-mark"><BookCopy size={19} /></span>Campus Connect</a>
      <a className="button button-quiet" href={user ? '/dashboard' : loginUrl}>{user ? 'Open workspace' : 'Log in'}</a>
    </header>
    {error && <ErrorState message={error} />}
    {success && <p className="inline-success" role="status">{success}</p>}
    {!isPublic && <section className="public-library-notice"><span className="eyebrow">{result?.school_name || 'Campus Connect'}</span><h1>Please log in to Campus Connect</h1><p>This school has not enabled its public library catalogue. Sign in with an account connected to the school to view library information and place book requests.</p><a className="button button-primary" href={loginUrl}>Log in to Campus Connect</a></section>}
    {isPublic && !book && <section className="public-library-notice"><span className="eyebrow">{result?.school_name}</span><h1>Book not found</h1><p>This barcode does not match an active book in the school's public library catalogue.</p></section>}
    {book && <article className="public-library-book">
      <span className="eyebrow">{result?.school_name} · Library catalogue</span>
      <div className="public-library-book-layout">
        {book.cover_url ? <img src={book.cover_url} alt={`Cover of ${book.title}`} /> : <div className="public-library-cover-placeholder"><BookCopy size={48} /></div>}
        <div>
          <h1>{book.title}</h1>
          <p className="public-library-authors">{book.authors.join(', ') || 'Author not listed'}</p>
          <dl className="library-book-meta">
            {book.isbn && <><dt>ISBN</dt><dd>{book.isbn}</dd></>}
            {book.publisher && <><dt>Publisher</dt><dd>{book.publisher}</dd></>}
            {book.edition && <><dt>Edition</dt><dd>{book.edition}</dd></>}
            {book.publication_year && <><dt>Publication year</dt><dd>{book.publication_year}</dd></>}
            <dt>Availability</dt><dd>{book.available_copies > 0 ? `${book.available_copies} copies available` : 'Currently unavailable · preorder permitted'}</dd>
          </dl>
          {book.description && <p>{book.description}</p>}
          {user ? <button className="button button-primary" disabled={requesting || Boolean(success)} onClick={() => void requestBook()}>{requesting ? 'Submitting…' : book.available_copies > 0 ? 'Request this book' : 'Preorder this book'}</button> : <a className="button button-primary" href={loginUrl}>Log in to request or preorder</a>}
          <p className="public-library-auth-note">Requests are sent to the school library for approval. A submitted request is not a confirmed loan.</p>
        </div>
      </div>
    </article>}
  </main>;
}
