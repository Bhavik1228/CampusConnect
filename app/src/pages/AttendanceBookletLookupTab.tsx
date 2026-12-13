import { useState, type FormEvent } from 'react';
import { CalendarDays, QrCode, Search, Users } from 'lucide-react';
import QRCode from 'qrcode';
import { ErrorState, LoadingState } from '../components/Feedback';
import { buildAttendanceBookletMonths, formatAttendanceBookletId, parseAttendanceBookletId } from '../lib/attendance-booklets';
import { requireSupabase } from '../lib/supabase';

interface BookletDetail {
  id: string;
  school_id: string;
  class_id: string;
  academic_year_id: string;
  school_name: string;
  logo_path: string | null;
  primary_color: string | null;
  class_name: string;
  academic_year_name: string;
  academic_year_start_date: string;
  academic_year_end_date: string;
  form_tutor_name: string;
  generated_at: string;
}

interface BookletStudent {
  roster_order: number;
  student_id: string;
  first_name: string;
  last_name: string;
  student_number: string;
}

function isBookletDetail(value: unknown): value is BookletDetail {
  return Boolean(value && typeof value === 'object'
    && 'id' in value && typeof value.id === 'string'
    && 'school_id' in value && typeof value.school_id === 'string'
    && 'class_id' in value && typeof value.class_id === 'string'
    && 'academic_year_id' in value && typeof value.academic_year_id === 'string'
    && 'school_name' in value && typeof value.school_name === 'string'
    && 'logo_path' in value && (typeof value.logo_path === 'string' || value.logo_path === null)
    && 'primary_color' in value && (typeof value.primary_color === 'string' || value.primary_color === null)
    && 'class_name' in value && typeof value.class_name === 'string'
    && 'academic_year_name' in value && typeof value.academic_year_name === 'string'
    && 'academic_year_start_date' in value && typeof value.academic_year_start_date === 'string'
    && 'academic_year_end_date' in value && typeof value.academic_year_end_date === 'string'
    && 'form_tutor_name' in value && typeof value.form_tutor_name === 'string'
    && 'generated_at' in value && typeof value.generated_at === 'string');
}

function isBookletStudent(value: unknown): value is BookletStudent {
  return Boolean(value && typeof value === 'object'
    && 'roster_order' in value && typeof value.roster_order === 'number'
    && 'student_id' in value && typeof value.student_id === 'string'
    && 'first_name' in value && typeof value.first_name === 'string'
    && 'last_name' in value && typeof value.last_name === 'string'
    && 'student_number' in value && typeof value.student_number === 'string');
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(`${value}T00:00:00Z`));
}

export function AttendanceBookletLookupTab() {
  const [bookletIdInput, setBookletIdInput] = useState('');
  const [booklet, setBooklet] = useState<BookletDetail | null>(null);
  const [students, setStudents] = useState<BookletStudent[]>([]);
  const [qrData, setQrData] = useState('');
  const [attendanceUrl, setAttendanceUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function findBooklet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setBooklet(null);
    setStudents([]);
    setQrData('');
    setAttendanceUrl('');
    const parsedId = parseAttendanceBookletId(bookletIdInput);
    if (!parsedId) {
      setError('Enter the complete booklet ID printed on its cover (for example, AB- followed by 32 characters).');
      return;
    }

    setLoading(true);
    try {
      const client = requireSupabase();
      const { data: bookletData, error: bookletError } = await client.from('attendance_booklets')
        .select('id,school_id,class_id,academic_year_id,school_name,logo_path,primary_color,class_name,academic_year_name,academic_year_start_date,academic_year_end_date,form_tutor_name,generated_at')
        .eq('id', parsedId).maybeSingle();
      if (bookletError) throw bookletError;
      if (!bookletData) throw new Error('No attendance booklet was found for that ID in your school.');
      if (!isBookletDetail(bookletData)) throw new Error('The saved booklet details are incomplete.');

      const { data: studentData, error: studentError } = await client.from('attendance_booklet_students')
        .select('roster_order,student_id,first_name,last_name,student_number')
        .eq('school_id', bookletData.school_id).eq('booklet_id', bookletData.id).order('roster_order');
      if (studentError) throw studentError;
      const roster = (studentData ?? []) as BookletStudent[];
      if (!roster.every(isBookletStudent)) throw new Error('The saved student roster is incomplete.');

      const scanUrl = new URL('/attendance', window.location.origin);
      scanUrl.searchParams.set('class', bookletData.class_id);
      const qr = await QRCode.toDataURL(scanUrl.toString(), { errorCorrectionLevel: 'Q', margin: 1, width: 360 });
      setBooklet(bookletData);
      setStudents(roster);
      setQrData(qr);
      setAttendanceUrl(scanUrl.toString());
    } catch (lookupError) {
      setError(lookupError instanceof Error ? lookupError.message : 'Could not retrieve this attendance booklet.');
    } finally {
      setLoading(false);
    }
  }

  const months = booklet
    ? buildAttendanceBookletMonths(booklet.academic_year_start_date, booklet.academic_year_end_date)
    : [];

  return (
    <section className="attendance-booklet-lookup">
      <header className="attendance-booklets-intro">
        <div>
          <span className="eyebrow">Booklet archive</span>
          <h2>Find an attendance booklet</h2>
          <p>Enter the unique ID from a booklet cover to retrieve the saved cover details, roster, monthly sheets, and QR destination.</p>
        </div>
      </header>
      <form className="content-card attendance-booklet-search" onSubmit={(event) => void findBooklet(event)}>
        <label htmlFor="attendance-booklet-id">Attendance Book ID</label>
        <div>
          <input
            id="attendance-booklet-id"
            autoComplete="off"
            spellCheck={false}
            value={bookletIdInput}
            onChange={(event) => setBookletIdInput(event.target.value)}
            placeholder="AB-00000000000000000000000000000000"
            maxLength={40}
            required
          />
          <button type="submit" className="button button-primary" disabled={loading}>
            <Search size={15} />{loading ? 'Searching…' : 'Find booklet'}
          </button>
        </div>
      </form>
      {error && <ErrorState message={error} />}
      {loading && <LoadingState label="Retrieving the saved booklet snapshot…" />}
      {booklet && !loading && <>
        <article className="content-card attendance-booklet-archive-cover">
          {booklet.logo_path
            ? <img src={booklet.logo_path} alt={`${booklet.school_name} logo`} />
            : <span className="attendance-booklet-archive-mark">{booklet.school_name.slice(0, 1)}</span>}
          <div className="attendance-booklet-archive-school">
            <span className="eyebrow">Attendance booklet</span>
            <h2>{booklet.school_name}</h2>
            <p>{booklet.class_name} · {booklet.academic_year_name}</p>
          </div>
          <span className="attendance-booklet-id">{formatAttendanceBookletId(booklet.id)}</span>
          <dl>
            <div><dt>Form tutor</dt><dd>{booklet.form_tutor_name}</dd></div>
            <div><dt>Academic year dates</dt><dd>{formatDate(booklet.academic_year_start_date)} – {formatDate(booklet.academic_year_end_date)}</dd></div>
            <div><dt>Generated</dt><dd>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(booklet.generated_at))}</dd></div>
            <div><dt>Students in snapshot</dt><dd>{students.length}</dd></div>
          </dl>
        </article>

        <section className="content-card attendance-booklet-archive-roster">
          <div className="attendance-booklet-archive-heading"><div><span className="eyebrow"><Users size={14} /> Saved roster</span><h3>Students included in this booklet</h3></div><strong>{students.length}</strong></div>
          {students.length ? <div className="table-scroll"><table><thead><tr><th>No.</th><th>Student</th><th>Student ID</th></tr></thead><tbody>{students.map((student) => <tr key={student.student_id}><td>{student.roster_order}</td><td>{student.first_name} {student.last_name}</td><td>{student.student_number}</td></tr>)}</tbody></table></div>
            : <p className="attendance-booklet-archive-empty">This booklet has no saved roster.</p>}
        </section>

        <div className="attendance-booklet-archive-months">
          {months.map((month) => {
            const title = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
              .format(new Date(Date.UTC(month.year, month.month, 1)));
            return <section className="content-card attendance-booklet-month-card" key={`${month.year}-${month.month}`}>
              <header><span><CalendarDays size={15} />{title}</span><small>{students.length} students</small></header>
              <div className="table-scroll">
                <table className="attendance-booklet-month-grid">
                  <thead><tr><th>No.</th><th>Student</th><th>Student ID</th>{month.days.map(({ date, inYear }) => {
                    const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
                    const classes = [
                      weekend ? 'attendance-booklet-weekend' : '',
                      inYear ? '' : 'attendance-booklet-offyear',
                    ].filter(Boolean).join(' ');
                    return <th className={classes} key={date.toISOString()}><strong>{String(date.getUTCDate()).padStart(2, '0')}</strong><small>{['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'][date.getUTCDay()]}</small></th>;
                  })}</tr></thead>
                  <tbody>{students.map((student) => <tr key={student.student_id}>
                    <td>{student.roster_order}</td><td>{student.first_name} {student.last_name}</td><td>{student.student_number}</td>
                    {month.days.map(({ date, inYear }) => {
                      const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
                      const classes = [
                        weekend ? 'attendance-booklet-weekend' : '',
                        inYear ? '' : 'attendance-booklet-offyear',
                      ].filter(Boolean).join(' ');
                      return <td className={classes} key={`${student.student_id}-${date.toISOString()}`} aria-label={`${student.first_name} ${student.last_name}, ${formatDate(date.toISOString().slice(0, 10))}`} />;
                    })}
                  </tr>)}</tbody>
                </table>
              </div>
            </section>;
          })}
        </div>

        <section className="content-card attendance-booklet-archive-qr">
          <div><span className="eyebrow"><QrCode size={14} /> Back cover QR</span><h3>Attendance register destination</h3><p>Scanning opens this class’s live register. A school account is required to continue.</p><a href={attendanceUrl} target="_blank" rel="noreferrer">{attendanceUrl}</a></div>
          <img src={qrData} alt={`QR code for the ${booklet.class_name} attendance register`} />
        </section>
      </>}
    </section>
  );
}
