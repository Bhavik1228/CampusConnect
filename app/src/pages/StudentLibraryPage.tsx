import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookCopy, Search } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';

type Relation<T> = T | T[] | null;
type Book = {
  id: string;
  title: string;
  authors: string[];
  publisher: string | null;
  publication_year: number | null;
  cover_url: string | null;
  description: string | null;
  available_copies: number;
};
type Checkout = {
  id: string;
  checked_out_at: string;
  returned_at: string | null;
  book: Relation<Pick<Book, 'title' | 'authors' | 'cover_url'>>;
};
type LibraryRequest = {
  id: string;
  book_id: string;
  request_type: 'request' | 'preorder';
  status: 'pending' | 'approved' | 'denied';
  decision_note: string;
  created_at: string;
  book: Relation<{ title: string }>;
};

function first<T>(value: Relation<T>) {
  return Array.isArray(value) ? value[0] ?? null : value;
}

function readableError(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    const code = 'code' in error && typeof error.code === 'string' ? `${error.code}: ` : '';
    return `${code}${error.message}`;
  }
  return 'Your library could not be loaded. Please try again.';
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
}

export function StudentLibraryPage() {
  const { activeMembership, user } = useAuth();
  const schoolId = activeMembership?.school_id;
  const userId = user?.id;
  const [books, setBooks] = useState<Book[]>([]);
  const [checkouts, setCheckouts] = useState<Checkout[]>([]);
  const [requests, setRequests] = useState<LibraryRequest[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingBookId, setSavingBookId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    if (!schoolId || !userId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const { data: student, error: studentError } = await client.from('students')
        .select('id')
        .eq('school_id', schoolId)
        .eq('profile_id', userId)
        .maybeSingle();
      if (studentError) throw studentError;
      if (!student) throw new Error('Your student record is not linked to this account. Ask your school for help.');

      const [bookResult, checkoutResult, requestResult] = await Promise.all([
        client.from('school_books')
          .select('id,title,authors,publisher,publication_year,cover_url,description,available_copies')
          .eq('school_id', schoolId)
          .is('archived_at', null)
          .order('title'),
        client.from('library_checkouts')
          .select('id,checked_out_at,returned_at,book:school_books(title,authors,cover_url)')
          .eq('school_id', schoolId)
          .eq('student_id', student.id)
          .order('checked_out_at', { ascending: false }),
        client.from('library_requests')
          .select('id,book_id,request_type,status,decision_note,created_at,book:school_books(title)')
          .eq('school_id', schoolId)
          .eq('requester_id', userId)
          .order('created_at', { ascending: false }),
      ]);
      if (bookResult.error) throw bookResult.error;
      if (checkoutResult.error) throw checkoutResult.error;
      if (requestResult.error) throw requestResult.error;
      setBooks((bookResult.data ?? []) as Book[]);
      setCheckouts((checkoutResult.data ?? []) as unknown as Checkout[]);
      setRequests((requestResult.data ?? []) as unknown as LibraryRequest[]);
    } catch (loadError) {
      console.error('Student library failed to load.', loadError);
      setError(readableError(loadError));
    } finally {
      setLoading(false);
    }
  }, [schoolId, userId]);

  useEffect(() => { void load(); }, [load]);

  const filteredBooks = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return books.filter((book) => !needle || [book.title, book.publisher ?? '', ...book.authors]
      .join(' ')
      .toLocaleLowerCase()
      .includes(needle));
  }, [books, search]);

  async function requestBook(book: Book) {
    setSavingBookId(book.id);
    setError('');
    setNotice('');
    try {
      const { data, error: requestError } = await requireSupabase().rpc('request_school_library_book', {
        target_book: book.id,
        request_note: '',
      });
      if (requestError) throw requestError;
      const request = data as { request_type?: string } | null;
      setNotice(request?.request_type === 'preorder'
        ? `Your preorder for “${book.title}” was sent to the library.`
        : `Your request for “${book.title}” was sent to the library.`);
      await load();
    } catch (requestError) {
      setError(readableError(requestError));
    } finally {
      setSavingBookId('');
    }
  }

  const pendingBookIds = new Set(requests.filter((request) => request.status === 'pending').map((request) => request.book_id));
  const currentLoans = checkouts.filter((checkout) => !checkout.returned_at);

  return <div className="page-stack">
    <header className="page-heading">
      <div>
        <span className="eyebrow">{activeMembership?.school.name}</span>
        <h1>My library</h1>
        <p>Find a book, request or preorder it, and keep track of your loans.</p>
      </div>
    </header>
    {error && <ErrorState message={error} />}
    {notice && <p className="inline-success" role="status">{notice}</p>}
    {loading ? <LoadingState label="Loading your library…" /> : <>
      <section className="content-card library-own-requests">
        <div className="section-heading">
          <div><span className="eyebrow">Your loans</span><h2>Books you have borrowed</h2></div>
          <span className="table-count">{currentLoans.length} current</span>
        </div>
        {currentLoans.length === 0
          ? <p>You have no books checked out right now.</p>
          : currentLoans.map((checkout) => {
            const book = first(checkout.book);
            return <article className="library-request-row" key={checkout.id}>
              <div>
                <strong>{book?.title ?? 'Book record unavailable'}</strong>
                <small>Checked out {formatDate(checkout.checked_out_at)} · Return date not set by the library</small>
              </div>
              <span className="library-request-status pending">On loan</span>
            </article>;
          })}
      </section>

      <section className="content-card">
        <div className="section-heading">
          <div><span className="eyebrow">Your activity</span><h2>Book requests</h2></div>
          <span className="table-count">{requests.length} total</span>
        </div>
        {requests.length === 0
          ? <p>You have not requested a book yet. Browse the catalogue below to get started.</p>
          : requests.map((request) => <article className="library-request-row" key={request.id}>
            <div>
              <strong>{first(request.book)?.title ?? 'Book record unavailable'}</strong>
              <small>{request.request_type === 'preorder' ? 'Preorder' : 'Request'} · {formatDate(request.created_at)}</small>
              {request.decision_note && <p>{request.decision_note}</p>}
            </div>
            <span className={`library-request-status ${request.status}`}>{request.status}</span>
          </article>)}
      </section>

      <section className="library-catalogue">
        <div className="section-heading">
          <div><span className="eyebrow">School catalogue</span><h2>Find your next book</h2></div>
          <span className="table-count">{filteredBooks.length} books</span>
        </div>
        <label className="library-search">
          <Search size={16} />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search titles, authors, or publishers" aria-label="Search books" />
        </label>
        {filteredBooks.length === 0
          ? <EmptyState title={books.length ? 'No matching books' : 'No books listed yet'} detail={books.length ? 'Try another title or author.' : 'The school library catalogue is empty right now.'} />
          : <div className="library-book-grid">{filteredBooks.map((book) => <article className="library-book-card" key={book.id}>
            {book.cover_url
              ? <img className="library-book-cover" src={book.cover_url} alt={`Cover of ${book.title}`} loading="lazy" />
              : <div className="library-book-cover library-cover-placeholder"><BookCopy size={28} /></div>}
            <div className="library-book-main">
              <h3>{book.title}</h3>
              <p className="library-book-authors">{book.authors.join(', ') || 'Author not listed'}</p>
              {book.publisher && <p>{book.publisher}{book.publication_year ? ` · ${book.publication_year}` : ''}</p>}
              {book.description && <p className="library-book-description">{book.description}</p>}
              <p>{book.available_copies > 0 ? `${book.available_copies} available` : 'No copies available right now'}</p>
              <div className="library-book-actions">
                <button
                  className="button button-primary"
                  disabled={savingBookId === book.id || pendingBookIds.has(book.id)}
                  onClick={() => void requestBook(book)}
                >
                  {savingBookId === book.id
                    ? 'Sending request…'
                    : pendingBookIds.has(book.id)
                      ? 'Request pending'
                      : book.available_copies > 0 ? 'Request this book' : 'Preorder this book'}
                </button>
              </div>
            </div>
          </article>)}</div>}
      </section>
    </>}
  </div>;
}
