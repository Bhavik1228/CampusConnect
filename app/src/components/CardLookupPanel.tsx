import { useCallback, useEffect, useState } from 'react';
import { Check, Search, ShieldCheck } from 'lucide-react';
import { requireSupabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { ErrorState, LoadingState, SuccessMessage } from './Feedback';

type LookupRow = {
  card_id: string;
  card_type: 'student' | 'staff' | 'temporary_access';
  holder_type: 'student' | 'staff' | 'temporary';
  holder_id: string | null;
  holder_name: string;
  holder_identifier: string;
  holder_secondary: string;
  holder_role: string;
  temporary_organization: string;
  temporary_purpose: string;
  card_number: string;
  qr_token: string;
  barcode_value: string;
  status: string;
  expires_at: string | null;
  valid_from: string | null;
  valid_until: string | null;
  template_json: Record<string, unknown>;
  student_number: string | null;
  class_id: string | null;
  class_name: string | null;
  student_status: string | null;
  staff_employee_number: string | null;
  department_name: string | null;
  staff_status: string | null;
};

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export function CardLookupPanel({ initialLookup = '', autoLookup = false, showManual = true }: {
  initialLookup?: string;
  autoLookup?: boolean;
  showManual?: boolean;
}) {
  const { activeMembership } = useAuth();
  const schoolId = activeMembership?.school_id;
  const [value, setValue] = useState(initialLookup);
  const [row, setRow] = useState<LookupRow | null>(null);
  const [loading, setLoading] = useState(false);
  const [marking, setMarking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const lookup = useCallback(async (lookupValue: string) => {
    if (!schoolId || !lookupValue.trim()) return;
    setLoading(true);
    setError('');
    setNotice('');
    setRow(null);
    try {
      const { data, error: lookupError } = await requireSupabase().rpc('lookup_school_identity_card', {
        target_school: schoolId,
        lookup_value: lookupValue.trim(),
      });
      if (lookupError) throw lookupError;
      if (!Array.isArray(data) || data.length !== 1) {
        throw new Error('No active or inactive card matched this QR code or card number.');
      }
      setRow(data[0] as LookupRow);
    } catch (lookupError) {
      setError(errorMessage(lookupError, 'The card could not be looked up.'));
    } finally {
      setLoading(false);
    }
  }, [schoolId]);

  useEffect(() => {
    setValue(initialLookup);
    if (autoLookup && initialLookup) void lookup(initialLookup);
  }, [initialLookup, autoLookup, lookup]);

  async function markPresent() {
    if (!schoolId || !row || row.holder_type !== 'student') return;
    setMarking(true);
    setError('');
    setNotice('');
    try {
      const { data, error: attendanceError } = await requireSupabase().rpc('mark_school_identity_card_attendance', {
        target_school: schoolId,
        lookup_value: row.card_number,
      });
      if (attendanceError) throw attendanceError;
      if (!data || data.attendanceMarked !== true) throw new Error('Attendance was not marked.');
      setNotice(`${data.studentName ?? row.holder_name} was marked present for today.`);
    } catch (attendanceError) {
      setError(errorMessage(attendanceError, 'Attendance could not be marked.'));
    } finally {
      setMarking(false);
    }
  }

  return <div className="card-lookup-panel">
    {showManual && <form className="card-lookup-form" onSubmit={(event) => { event.preventDefault(); void lookup(value); }}>
      <label className="table-search"><Search size={15} /><input value={value} onChange={(event) => setValue(event.target.value)} placeholder="Card number, barcode value, or QR token" /></label>
      <button className="button button-primary" type="submit" disabled={loading || !value.trim()}><Search size={15} />Look up</button>
    </form>}
    {error && <ErrorState message={error} />}
    {notice && <SuccessMessage message={notice} />}
    {loading && <LoadingState label="Looking up card…" />}
    {row && <section className="card-lookup-result">
      <div className="card-lookup-heading">
        <div><span className="eyebrow">{row.card_type === 'temporary_access' ? 'Temporary access pass' : row.card_type === 'staff' ? 'Staff ID card' : 'Student ID card'}</span><h2>{row.holder_name}</h2></div>
        <span className={`card-status card-status-${row.status}`}><ShieldCheck size={14} />{row.status}</span>
      </div>
      <dl className="card-lookup-facts">
        <div><dt>Card number</dt><dd>{row.card_number}</dd></div>
        <div><dt>Identifier</dt><dd>{row.holder_identifier || '—'}</dd></div>
        {row.holder_type === 'student' && <>
          <div><dt>Student number</dt><dd>{row.student_number ?? '—'}</dd></div>
          <div><dt>Class</dt><dd>{row.class_name ?? 'Not assigned'}</dd></div>
          <div><dt>Status</dt><dd>{row.student_status ?? '—'}</dd></div>
        </>}
        {row.holder_type === 'staff' && <>
          <div><dt>Employee number</dt><dd>{row.staff_employee_number ?? '—'}</dd></div>
          <div><dt>Department</dt><dd>{row.department_name ?? '—'}</dd></div>
          <div><dt>Employment</dt><dd>{row.staff_status ?? '—'}</dd></div>
        </>}
        {row.holder_type === 'temporary' && <>
          <div><dt>Organization</dt><dd>{row.temporary_organization || '—'}</dd></div>
          <div><dt>Purpose</dt><dd>{row.temporary_purpose || '—'}</dd></div>
          <div><dt>Valid until</dt><dd>{row.valid_until ? new Date(row.valid_until).toLocaleString() : '—'}</dd></div>
        </>}
      </dl>
      {row.holder_type === 'student' && row.status === 'active' && <button className="button button-primary" type="button" disabled={marking} onClick={() => void markPresent()}><Check size={15} />{marking ? 'Marking present…' : 'Mark present for today'}</button>}
    </section>}
  </div>;
}
