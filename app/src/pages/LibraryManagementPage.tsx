import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Archive, BookCopy, Check, Download, Edit3, FileText, Plus, QrCode, RefreshCw,
  Search, Sparkles, Undo2, Users, X,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback';
import { requireSupabase } from '../lib/supabase';
import {
  downloadLibraryCheckoutSlip,
  downloadLibraryCirculationReport,
  downloadLibraryStickers,
} from '../lib/library-pdf';

type Tab = 'catalogue' | 'circulation' | 'requests' | 'reports';
type Book = {
  id: string; barcode: string; isbn: string | null; title: string; authors: string[];
  publisher: string | null; edition: string | null; publication_year: number | null;
  cover_url: string | null; description: string | null; total_copies: number;
  available_copies: number; archived_at: string | null;
};
type Student = { id: string; student_number: string; first_name: string; last_name: string; school_class: { name: string } | null };
type Checkout = {
  id: string; book_id: string; student_id: string; checked_out_at: string; due_at: string;
  returned_at: string | null; renewal_count: number; returned_condition: string | null;
  book: { title: string; barcode: string } | null;
  student: { student_number: string; first_name: string; last_name: string; school_class: { name: string } | null } | null;
};
type Request = {
  id: string; book_id: string; requester_name: string; requester_email: string | null;
  request_type: 'request' | 'preorder'; status: 'pending' | 'approved' | 'denied';
  note: string; decision_note: string; created_at: string;
  book: { title: string; barcode: string } | null;
};
type Summary = { total_titles: number; total_copies: number; available_copies: number; active_loans: number; overdue_loans: number; pending_requests: number };
type BookForm = {
  title: string; isbn: string; authors: string; publisher: string; edition: string;
  publication_year: string; cover_url: string; description: string; total_copies: string; available_copies: string;
};
type Slip = {
  code: string; book: Book; student: Student; schoolName: string; checkedOutAt: string; dueAt: string;
};

const emptyForm: BookForm = {
  title: '', isbn: '', authors: '', publisher: '', edition: '', publication_year: '',
  cover_url: '', description: '', total_copies: '1', available_copies: '1',
};

const tabs: { id: Tab; label: string }[] = [
  { id: 'catalogue', label: 'Catalogue' },
  { id: 'circulation', label: 'Circulation' },
  { id: 'requests', label: 'Requests' },
  { id: 'reports', label: 'Reports' },
];

function readableError(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function normalizeIsbn(value: string) {
  return value.replace(/[-\s]/g, '').toUpperCase();
}

function validIsbn(value: string) {
  return /^(?:\d{9}[\dX]|\d{13})$/.test(normalizeIsbn(value));
}

function accessCode() {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => alphabet[byte % alphabet.length]).join('');
}

function hashCode(code: string) {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))
    .then((digest) => Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(''));
}

function formatCode(value: string) {
  return value.replace(/[^A-Z0-9]/gi, '').toUpperCase().match(/.{1,4}/g)?.join('-') ?? '';
}

function extractCode(value: string) {
  const match = value.match(/CCLIB-RETURN:([A-Z0-9-]+)/i)?.[1];
  if (match) return match.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  try {
    const query = new URL(value).searchParams.get('access_code');
    if (query) return query.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  } catch {
    // The input is a printed code, not a URL.
  }
  return value.replace(/[^A-Z0-9]/gi, '').toUpperCase();
}

function dateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
}

function publicBookUrl(slug: string, barcode: string, publicLibrary: boolean) {
  return `${window.location.origin}${publicLibrary ? `/school/${encodeURIComponent(slug)}/library/${encodeURIComponent(barcode)}` : `/book/${encodeURIComponent(slug)}/${encodeURIComponent(barcode)}`}`;
}

export function LibraryManagementPage() {
  const { activeMembership, user } = useAuth();
  const schoolId = activeMembership?.school_id;
  const canManage = activeMembership?.role === 'school_admin'
    || activeMembership?.role === 'academic_coordinator'
    || activeMembership?.role === 'librarian';
  const [tab, setTab] = useState<Tab>('catalogue');
  const [books, setBooks] = useState<Book[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [checkouts, setCheckouts] = useState<Checkout[]>([]);
  const [requests, setRequests] = useState<Request[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [website, setWebsite] = useState<{ slug: string; enabled: boolean; public_library_enabled: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Book | null>(null);
  const [form, setForm] = useState<BookForm>(emptyForm);
  const [fetchingIsbn, setFetchingIsbn] = useState(false);
  const [checkoutBook, setCheckoutBook] = useState<Book | null>(null);
  const [checkoutStudentId, setCheckoutStudentId] = useState('');
  const [loanDays, setLoanDays] = useState(14);
  const [slip, setSlip] = useState<Slip | null>(null);
  const [returnCode, setReturnCode] = useState('');
  const [returnCondition, setReturnCondition] = useState<'good' | 'damaged' | 'lost'>('good');
  const [returnNotes, setReturnNotes] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scannerError, setScannerError] = useState('');
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [searchParams, setSearchParams] = useSearchParams();
  const videoRef = useRef<HTMLVideoElement>(null);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const [bookResult, studentResult, checkoutResult, requestResult, websiteResult, summaryResult] = await Promise.all([
        client.from('school_books').select('*').eq('school_id', schoolId).order('title'),
        client.from('students').select('id,student_number,first_name,last_name,school_class:school_classes(name)').eq('school_id', schoolId).eq('status', 'active').order('last_name').order('first_name'),
        client.from('library_checkouts').select('id,book_id,student_id,checked_out_at,due_at,returned_at,renewal_count,returned_condition,book:school_books(title,barcode),student:students(student_number,first_name,last_name,school_class:school_classes(name))').eq('school_id', schoolId).order('checked_out_at', { ascending: false }).limit(500),
        client.from('library_requests').select('id,book_id,requester_name,requester_email,request_type,status,note,decision_note,created_at,book:school_books(title,barcode)').eq('school_id', schoolId).order('created_at', { ascending: false }),
        client.rpc('get_school_library_publication_settings', { target_school: schoolId }),
        client.rpc('get_library_summary', { target_school: schoolId }),
      ]);
      const failed = [bookResult, studentResult, checkoutResult, requestResult, websiteResult, summaryResult].find((result) => result.error);
      if (failed?.error) throw failed.error;
      setBooks((bookResult.data ?? []) as Book[]);
      setStudents((studentResult.data ?? []) as unknown as Student[]);
      setCheckouts((checkoutResult.data ?? []) as unknown as Checkout[]);
      setRequests((requestResult.data ?? []) as unknown as Request[]);
      setWebsite(websiteResult.data as typeof website);
      setSummary(summaryResult.data as Summary);
    } catch (loadError) {
      setError(readableError(loadError, 'Could not load the library.'));
    } finally {
      setLoading(false);
    }
  }, [schoolId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (searchParams.get('command') === 'create' && canManage) {
      openCreate();
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        next.delete('command');
        return next;
      }, { replace: true });
    }
  }, [searchParams, canManage, setSearchParams]);

  useEffect(() => {
    if (!scanning) return;
    let active = true;
    let stream: MediaStream | null = null;
    let timer = 0;
    const Detector = (window as Window & { BarcodeDetector?: new (options: { formats: string[] }) => { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
    async function start() {
      try {
        if (!Detector) throw new Error('QR scanning is not supported by this browser. Enter the code instead.');
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access requires HTTPS. Enter the code instead.');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (!active) { stream.getTracks().forEach((track) => track.stop()); return; }
        const video = videoRef.current;
        if (!video) throw new Error('The scanner could not be initialized.');
        video.srcObject = stream;
        await video.play();
        const detector = new Detector({ formats: ['qr_code'] });
        const scan = async () => {
          if (!active) return;
          try {
            const result = await detector.detect(video);
            if (result[0]?.rawValue) {
              setReturnCode(formatCode(extractCode(result[0].rawValue)));
              setScanning(false);
              return;
            }
          } catch (scanError) {
            console.error('Library QR scan failed.', scanError);
          }
          timer = window.setTimeout(() => { void scan(); }, 350);
        };
        void scan();
      } catch (cameraError) {
        if (active) {
          setScannerError(readableError(cameraError, 'Could not start the scanner.'));
          setScanning(false);
        }
      }
    }
    void start();
    return () => {
      active = false;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [scanning]);

  const filteredBooks = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return books.filter((book) => {
      if (!showArchived && book.archived_at) return false;
      if (showArchived && !book.archived_at) return false;
      return !needle || [book.title, book.isbn, book.publisher, book.barcode, book.edition, ...book.authors].some((value) => value?.toLowerCase().includes(needle));
    });
  }, [books, query, showArchived]);

  const activeCheckouts = checkouts.filter((item) => !item.returned_at);
  const overdueCheckouts = activeCheckouts.filter((item) => new Date(item.due_at).getTime() < Date.now());
  const pendingRequests = requests.filter((item) => item.status === 'pending');

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setFormOpen(true);
  }

  function openEdit(book: Book) {
    setEditing(book);
    setForm({
      title: book.title,
      isbn: book.isbn ?? '',
      authors: book.authors.join(', '),
      publisher: book.publisher ?? '',
      edition: book.edition ?? '',
      publication_year: book.publication_year?.toString() ?? '',
      cover_url: book.cover_url ?? '',
      description: book.description ?? '',
      total_copies: String(book.total_copies),
      available_copies: String(book.available_copies),
    });
    setFormOpen(true);
  }

  async function fetchIsbn() {
    const isbn = normalizeIsbn(form.isbn);
    if (!validIsbn(isbn)) {
      setError('Enter a valid 10- or 13-character ISBN.');
      return;
    }
    setFetchingIsbn(true);
    setError('');
    try {
      const response = await fetch(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`);
      if (!response.ok) throw new Error(`Book lookup failed (${response.status}).`);
      const data = await response.json() as Record<string, { title?: string; authors?: { name?: string }[]; publishers?: { name?: string }[]; publish_date?: string; edition_name?: string; cover?: { large?: string; medium?: string }; notes?: string | { value?: string } }>;
      const details = data[`ISBN:${isbn}`];
      if (!details) throw new Error('No matching book was found.');
      setForm((current) => ({
        ...current,
        isbn,
        title: details.title ?? current.title,
        authors: details.authors?.map((author) => author.name).filter(Boolean).join(', ') || current.authors,
        publisher: details.publishers?.map((publisher) => publisher.name).filter(Boolean).join(', ') || current.publisher,
        edition: details.edition_name ?? current.edition,
        publication_year: details.publish_date?.match(/\b(?:1[0-9]{3}|20[0-9]{2}|21[0-9]{2})\b/)?.[0] ?? current.publication_year,
        cover_url: details.cover?.large ?? details.cover?.medium ?? `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg`,
        description: typeof details.notes === 'string' ? details.notes : details.notes?.value ?? current.description,
      }));
      setNotice('Book details fetched. Review them before saving.');
    } catch (lookupError) {
      setError(readableError(lookupError, 'Could not fetch book details.'));
    } finally {
      setFetchingIsbn(false);
    }
  }

  async function saveBook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schoolId) return;
    const total = Number(form.total_copies);
    const available = Number(form.available_copies);
    const isbn = normalizeIsbn(form.isbn);
    if (form.isbn && !validIsbn(isbn)) {
      setError('Enter a valid ISBN or leave it blank.');
      return;
    }
    if (!Number.isInteger(total) || !Number.isInteger(available) || total < 0 || available < 0 || available > total) {
      setError('Copy counts must be valid whole numbers and available copies cannot exceed total copies.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const { error: saveError } = await requireSupabase().rpc('save_library_book', {
        target_book: editing?.id ?? null,
        target_school: schoolId,
        target_barcode: editing?.barcode ?? `CC${crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`,
        target_isbn: isbn || null,
        target_title: form.title,
        target_authors: form.authors.split(',').map((item) => item.trim()).filter(Boolean),
        target_publisher: form.publisher,
        target_edition: form.edition,
        target_publication_year: form.publication_year ? Number(form.publication_year) : null,
        target_cover_url: form.cover_url,
        target_description: form.description,
        target_total_copies: total,
        target_available_copies: available,
      });
      if (saveError) throw saveError;
      setFormOpen(false);
      setNotice(editing ? 'Book details updated.' : 'Book added to the catalogue.');
      await load();
    } catch (saveError) {
      setError(readableError(saveError, 'Could not save this book.'));
    } finally {
      setSaving(false);
    }
  }

  async function archiveBook(book: Book) {
    if (!user || !schoolId) return;
    setSaving(true);
    setError('');
    try {
      const { error: archiveError } = await requireSupabase().from('school_books')
        .update({ archived_at: book.archived_at ? null : new Date().toISOString(), archived_by: book.archived_at ? null : user.id, updated_by: user.id })
        .eq('id', book.id).eq('school_id', schoolId);
      if (archiveError) throw archiveError;
      setNotice(book.archived_at ? 'Book restored.' : 'Book archived.');
      await load();
    } catch (archiveError) {
      setError(readableError(archiveError, 'Could not update this book.'));
    } finally {
      setSaving(false);
    }
  }

  async function checkoutBookAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!checkoutBook || !checkoutStudentId || !schoolId) return;
    const student = students.find((item) => item.id === checkoutStudentId);
    if (!student) { setError('Choose an active student.'); return; }
    setSaving(true);
    setError('');
    try {
      const code = accessCode();
      const { data, error: checkoutError } = await requireSupabase().rpc('checkout_library_book_v2', {
        target_book: checkoutBook.id,
        target_student: student.id,
        requested_code_hash: await hashCode(code),
        loan_days: loanDays,
      });
      if (checkoutError) throw checkoutError;
      const result = data as { checkout_id?: string; checked_out_at?: string; due_at?: string };
      if (!result?.checkout_id) throw new Error('The checkout was recorded without a reference.');
      const nextSlip: Slip = {
        code, book: checkoutBook, student,
        schoolName: activeMembership?.school.name ?? 'School',
        checkedOutAt: result.checked_out_at ?? new Date().toISOString(),
        dueAt: result.due_at ?? new Date(Date.now() + loanDays * 86_400_000).toISOString(),
      };
      setSlip(nextSlip);
      setCheckoutBook(null);
      setNotice('Book checked out. Download and print the return slip now.');
      await load();
      await downloadLibraryCheckoutSlip({
        code,
        schoolName: nextSlip.schoolName,
        book: nextSlip.book,
        studentName: `${student.first_name} ${student.last_name}`,
        studentNumber: student.student_number,
        checkedOutAt: nextSlip.checkedOutAt,
        dueAt: nextSlip.dueAt,
      });
    } catch (checkoutError) {
      setError(readableError(checkoutError, 'Could not check out this book.'));
    } finally {
      setSaving(false);
    }
  }

  async function processReturn() {
    const code = extractCode(returnCode);
    if (code.length !== 16) { setError('Enter the 16-character return code.'); return; }
    setSaving(true);
    setError('');
    try {
      const { data, error: returnError } = await requireSupabase().rpc('return_library_book_v2', {
        return_code: code,
        returned_condition: returnCondition,
        return_notes: returnNotes,
      });
      if (returnError) throw returnError;
      const result = data as { book_title?: string };
      setReturnCode('');
      setReturnNotes('');
      setNotice(`Return processed${result?.book_title ? `: ${result.book_title}` : ''}.`);
      await load();
    } catch (returnError) {
      setError(readableError(returnError, 'Could not process this return.'));
    } finally {
      setSaving(false);
    }
  }

  async function renewLoan(checkout: Checkout) {
    setSaving(true);
    setError('');
    try {
      const { error: renewError } = await requireSupabase().rpc('renew_library_book', { target_checkout: checkout.id });
      if (renewError) throw renewError;
      setNotice('Loan renewed.');
      await load();
    } catch (renewError) {
      setError(readableError(renewError, 'Could not renew this loan.'));
    } finally {
      setSaving(false);
    }
  }

  async function reviewRequest(request: Request, decision: 'approved' | 'denied') {
    setSaving(true);
    setError('');
    try {
      const { error: reviewError } = await requireSupabase().rpc('review_library_request', {
        target_request: request.id,
        decision,
        decision_message: decisionNotes[request.id] ?? '',
      });
      if (reviewError) throw reviewError;
      setNotice(`Request ${decision}.`);
      await load();
    } catch (reviewError) {
      setError(readableError(reviewError, 'Could not review this request.'));
    } finally {
      setSaving(false);
    }
  }

  async function exportStickers(targetBooks: Book[]) {
    if (!website || !targetBooks.length) return;
    setSaving(true);
    setError('');
    try {
      await downloadLibraryStickers(
        activeMembership?.school.name ?? 'School',
        (barcode) => publicBookUrl(website.slug, barcode, website.enabled && website.public_library_enabled),
        targetBooks.filter((book) => !book.archived_at),
      );
      setNotice('Print-ready sticker PDF downloaded.');
    } catch (pdfError) {
      setError(readableError(pdfError, 'Could not create the sticker PDF.'));
    } finally {
      setSaving(false);
    }
  }

  function exportCirculation() {
    downloadLibraryCirculationReport(
      activeMembership?.school.name ?? 'School',
      checkouts.map((item) => ({
        book: item.book?.title ?? 'Unknown',
        borrower: item.student ? `${item.student.first_name} ${item.student.last_name}` : 'Unknown',
        checkedOutAt: dateLabel(item.checked_out_at),
        dueAt: dateLabel(item.due_at),
        status: item.returned_at ? `Returned · ${item.returned_condition ?? 'good'}` : new Date(item.due_at).getTime() < Date.now() ? 'Overdue' : 'On loan',
      })),
    );
    setNotice('Circulation report downloaded.');
  }

  if (!schoolId) return <ErrorState message="Select a school before opening the library." />;
  if (!canManage) return <ErrorState message="Only library staff can manage the library catalogue." />;

  return (
    <div className="page-stack library-management-page">
      <header className="page-heading library-management-heading">
        <div><span className="eyebrow">{activeMembership?.school.name}</span><h1>Library</h1><p>Catalogue, circulation, requests, and print-ready library documents in one workspace.</p></div>
        <div className="library-management-actions"><button className="button button-quiet" type="button" onClick={() => void load()} disabled={loading}><RefreshCw size={15} />Refresh</button><button className="button button-primary" type="button" onClick={openCreate}><Plus size={16} />Add book</button></div>
      </header>
      {error && <ErrorState message={error} />}
      {notice && <p className="library-success" role="status"><Check size={15} />{notice}</p>}
      <section className="library-summary-grid">
        <article><span><BookCopy size={18} /></span><div><small>Active titles</small><strong>{summary?.total_titles ?? 0}</strong></div></article>
        <article><span><Archive size={18} /></span><div><small>Copies available</small><strong>{summary?.available_copies ?? 0}<em> / {summary?.total_copies ?? 0}</em></strong></div></article>
        <article><span><Users size={18} /></span><div><small>Active loans</small><strong>{summary?.active_loans ?? 0}</strong></div></article>
        <article><span><FileText size={18} /></span><div><small>Overdue / requests</small><strong>{summary?.overdue_loans ?? overdueCheckouts.length}<em> / {summary?.pending_requests ?? pendingRequests.length}</em></strong></div></article>
      </section>
      <nav className="library-management-tabs" aria-label="Library sections">{tabs.map((item) => <button type="button" key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)}>{item.label}{item.id === 'requests' && pendingRequests.length > 0 && <span>{pendingRequests.length}</span>}</button>)}</nav>
      {loading ? <LoadingState label="Loading library…" /> : (
        <>
          {tab === 'catalogue' && <section className="library-panel">
            <div className="library-panel-heading"><div><span className="eyebrow">Catalogue</span><h2>Books and copies</h2></div><div><button className="button button-quiet" type="button" disabled={saving || !filteredBooks.length} onClick={() => void exportStickers(filteredBooks)}><Download size={15} />Sticker PDF</button><button className="button button-quiet" type="button" disabled={saving || !selected.length} onClick={() => void exportStickers(books.filter((book) => selected.includes(book.id)))}><Download size={15} />Selected ({selected.length})</button></div></div>
            <div className="library-catalogue-toolbar"><label className="library-management-search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search title, author, ISBN or barcode" /></label><label className="library-archive-toggle"><input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />Show archived</label></div>
            {filteredBooks.length === 0 ? <EmptyState title="No books found" detail="Add a book or adjust your search." /> : <div className="library-management-grid">{filteredBooks.map((book) => <article className={`library-management-card${book.archived_at ? ' archived' : ''}`} key={book.id}>
              <input type="checkbox" checked={selected.includes(book.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, book.id] : current.filter((id) => id !== book.id))} aria-label={`Select ${book.title}`} />
              {book.cover_url ? <img src={book.cover_url} alt={`Cover of ${book.title}`} /> : <span className="library-cover-fallback"><BookCopy size={28} /></span>}
              <div><div className="library-card-title"><h3>{book.title}</h3>{book.archived_at && <span>Archived</span>}</div><p>{book.authors.join(', ') || 'Author not listed'}</p><dl><div><dt>Available</dt><dd>{book.available_copies} / {book.total_copies}</dd></div><div><dt>Barcode</dt><dd>{book.barcode}</dd></div>{book.isbn && <div><dt>ISBN</dt><dd>{book.isbn}</dd></div>}</dl><div className="library-card-actions">{!book.archived_at && <><button type="button" onClick={() => openEdit(book)}><Edit3 size={14} />Edit</button><button type="button" disabled={book.available_copies < 1} onClick={() => { setCheckoutBook(book); setCheckoutStudentId(''); }}><BookCopy size={14} />Check out</button></>}<button type="button" onClick={() => void archiveBook(book)}><Archive size={14} />{book.archived_at ? 'Restore' : 'Archive'}</button></div></div>
            </article>)}</div>}
          </section>}

          {tab === 'circulation' && <div className="library-circulation-grid">
            <section className="library-panel"><div className="library-panel-heading"><div><span className="eyebrow">Returns</span><h2>Process a return</h2></div><span className="library-count">{activeCheckouts.length} active</span></div><div className="library-return-form"><label className="field"><span>Return access code</span><input value={returnCode} onChange={(event) => setReturnCode(event.target.value)} placeholder="ABCD-EFGH-JKLM-NPQR" maxLength={23} /></label><button className="button button-quiet" type="button" onClick={() => { setScannerError(''); setScanning(true); }}><QrCode size={15} />Scan</button></div><div className="library-return-details"><label className="field"><span>Condition</span><select value={returnCondition} onChange={(event) => setReturnCondition(event.target.value as typeof returnCondition)}><option value="good">Good</option><option value="damaged">Damaged</option><option value="lost">Lost</option></select></label><label className="field"><span>Notes</span><input value={returnNotes} onChange={(event) => setReturnNotes(event.target.value)} placeholder="Optional" /></label></div><button className="button button-primary" type="button" disabled={saving || extractCode(returnCode).length !== 16} onClick={() => void processReturn()}><Undo2 size={15} />Process return</button>{scannerError && <ErrorState message={scannerError} />}{scanning && <div className="library-scanner"><video ref={videoRef} muted playsInline /><p>Point the camera at the return slip.</p><button type="button" onClick={() => setScanning(false)}>Cancel</button></div>}{slip && <div className="library-slip-ready"><div><strong>Return slip ready</strong><span>{slip.book.title} · {slip.student.first_name} {slip.student.last_name}</span><code>{formatCode(slip.code)}</code></div><button className="button button-primary" type="button" onClick={() => void downloadLibraryCheckoutSlip({ code: slip.code, schoolName: slip.schoolName, book: slip.book, studentName: `${slip.student.first_name} ${slip.student.last_name}`, studentNumber: slip.student.student_number, checkedOutAt: slip.checkedOutAt, dueAt: slip.dueAt })}><Download size={15} />Download slip</button></div>}</section>
            <section className="library-panel"><div className="library-panel-heading"><div><span className="eyebrow">Active loans</span><h2>Current circulation</h2></div><span className="library-count">{activeCheckouts.length}</span></div><div className="library-loan-list">{activeCheckouts.map((item) => <article key={item.id} className={new Date(item.due_at).getTime() < Date.now() ? 'overdue' : ''}><div><strong>{item.book?.title ?? 'Book unavailable'}</strong><span>{item.student ? `${item.student.first_name} ${item.student.last_name} · ${item.student.student_number}` : 'Student unavailable'}</span><small>Due {dateLabel(item.due_at)} · {item.renewal_count} renewal{item.renewal_count === 1 ? '' : 's'}</small></div><span className="library-loan-status">{new Date(item.due_at).getTime() < Date.now() ? 'Overdue' : 'On loan'}</span><button type="button" disabled={saving} onClick={() => void renewLoan(item)}>Renew</button></article>)}</div></section>
          </div>}

          {tab === 'requests' && <section className="library-panel"><div className="library-panel-heading"><div><span className="eyebrow">Library desk</span><h2>Requests and preorders</h2></div><span className="library-count">{pendingRequests.length} pending</span></div>{requests.length === 0 ? <EmptyState title="No requests" detail="Book requests will appear here." /> : <div className="library-request-grid">{requests.map((request) => <article key={request.id}><div className="library-request-head"><div><strong>{request.book?.title ?? 'Book unavailable'}</strong><span>{request.requester_name || request.requester_email || 'School member'} · {dateLabel(request.created_at)}</span></div><span className={`library-request-status ${request.status}`}>{request.request_type} · {request.status}</span></div>{request.note && <p>{request.note}</p>}{request.status === 'pending' ? <><label className="field"><span>Decision note</span><input value={decisionNotes[request.id] ?? ''} onChange={(event) => setDecisionNotes((current) => ({ ...current, [request.id]: event.target.value }))} /></label><div><button className="button button-primary" type="button" disabled={saving} onClick={() => void reviewRequest(request, 'approved')}><Check size={14} />Approve</button><button className="button button-quiet" type="button" disabled={saving} onClick={() => void reviewRequest(request, 'denied')}><X size={14} />Deny</button></div></> : request.decision_note && <p className="library-decision-note">{request.decision_note}</p>}</article>)}</div>}</section>}

          {tab === 'reports' && <div className="library-report-grid"><section className="library-panel"><div className="library-panel-heading"><div><span className="eyebrow">Documents</span><h2>Library reports</h2></div></div><div className="library-report-card"><span><FileText size={22} /></span><div><strong>Circulation report</strong><p>All active and historical loans, due dates, renewals, and return conditions.</p></div><button className="button button-primary" type="button" onClick={exportCirculation}><Download size={15} />Download PDF</button></div><div className="library-report-card"><span><QrCode size={22} /></span><div><strong>Book sticker sheet</strong><p>Print-ready QR barcode labels for the active catalogue.</p></div><button className="button button-primary" type="button" disabled={saving} onClick={() => void exportStickers(filteredBooks)}><Download size={15} />Download PDF</button></div></section><section className="library-panel"><div className="library-panel-heading"><div><span className="eyebrow">History</span><h2>Recent returns</h2></div></div><div className="library-return-history">{checkouts.filter((item) => item.returned_at).slice(0, 20).map((item) => <article key={item.id}><div><strong>{item.book?.title ?? 'Book unavailable'}</strong><span>{item.student ? `${item.student.first_name} ${item.student.last_name}` : 'Student unavailable'}</span></div><small>{dateLabel(item.returned_at!)} · {item.returned_condition ?? 'good'}</small></article>)}</div></section></div>}
        </>
      )}

      {formOpen && <div className="library-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setFormOpen(false); }}><section className="library-book-dialog" role="dialog" aria-modal="true" aria-labelledby="library-book-title"><div className="library-panel-heading"><div><span className="eyebrow">Catalogue record</span><h2 id="library-book-title">{editing ? 'Edit book' : 'Add book'}</h2></div><button className="icon-button" type="button" onClick={() => setFormOpen(false)} aria-label="Close"><X size={18} /></button></div><form className="library-book-form" onSubmit={saveBook}><div className="library-isbn-row"><label className="field"><span>ISBN</span><input value={form.isbn} maxLength={17} onChange={(event) => setForm({ ...form, isbn: event.target.value })} placeholder="ISBN-10 or ISBN-13" /></label><button className="button button-quiet" type="button" disabled={fetchingIsbn} onClick={() => void fetchIsbn()}><Sparkles size={14} />{fetchingIsbn ? 'Looking up…' : 'Fetch details'}</button></div><label className="field"><span>Title</span><input required maxLength={240} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label><label className="field"><span>Authors <small>Separate with commas</small></span><input value={form.authors} onChange={(event) => setForm({ ...form, authors: event.target.value })} /></label><div className="library-form-grid"><label className="field"><span>Publisher</span><input value={form.publisher} onChange={(event) => setForm({ ...form, publisher: event.target.value })} /></label><label className="field"><span>Edition</span><input value={form.edition} onChange={(event) => setForm({ ...form, edition: event.target.value })} /></label><label className="field"><span>Publication year</span><input type="number" min={1000} max={2200} value={form.publication_year} onChange={(event) => setForm({ ...form, publication_year: event.target.value })} /></label><label className="field"><span>Cover URL</span><input type="url" value={form.cover_url} onChange={(event) => setForm({ ...form, cover_url: event.target.value })} /></label><label className="field"><span>Total copies</span><input required type="number" min={0} value={form.total_copies} onChange={(event) => setForm({ ...form, total_copies: event.target.value })} /></label><label className="field"><span>Available copies</span><input required type="number" min={0} value={form.available_copies} onChange={(event) => setForm({ ...form, available_copies: event.target.value })} /></label></div><label className="field"><span>Description</span><textarea value={form.description} maxLength={2000} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label><div className="library-form-actions"><button className="button button-quiet" type="button" onClick={() => setFormOpen(false)}>Cancel</button><button className="button button-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Add book'}</button></div></form></section></div>}

      {checkoutBook && <div className="library-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setCheckoutBook(null); }}><section className="library-checkout-dialog" role="dialog" aria-modal="true" aria-labelledby="checkout-title"><div className="library-panel-heading"><div><span className="eyebrow">Create loan</span><h2 id="checkout-title">{checkoutBook.title}</h2></div><button className="icon-button" type="button" onClick={() => setCheckoutBook(null)}><X size={18} /></button></div><form className="library-book-form" onSubmit={checkoutBookAction}><label className="field"><span>Student</span><select required value={checkoutStudentId} onChange={(event) => setCheckoutStudentId(event.target.value)}><option value="">Choose a student</option>{students.map((student) => <option key={student.id} value={student.id}>{student.first_name} {student.last_name} · {student.student_number}</option>)}</select></label><label className="field"><span>Loan duration</span><select value={loanDays} onChange={(event) => setLoanDays(Number(event.target.value))}><option value={7}>7 days</option><option value={14}>14 days</option><option value={21}>21 days</option><option value={30}>30 days</option></select></label><div className="library-form-actions"><button className="button button-quiet" type="button" onClick={() => setCheckoutBook(null)}>Cancel</button><button className="button button-primary" type="submit" disabled={saving}>{saving ? 'Checking out…' : 'Check out book'}</button></div></form></section></div>}
    </div>
  );
}
