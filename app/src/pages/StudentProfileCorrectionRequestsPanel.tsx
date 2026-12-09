import { useCallback, useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';

type CorrectionRequest = {
  id: string;
  student_id: string;
  field_name: string;
  current_value: string | null;
  requested_value: string;
  reason: string;
  created_at: string;
  student: { first_name: string; last_name: string; student_number: string }
    | { first_name: string; last_name: string; student_number: string }[]
    | null;
};

function studentRelation(value: CorrectionRequest['student']) {
  return Array.isArray(value) ? value[0] ?? null : value;
}

export function StudentProfileCorrectionRequestsPanel() {
  const { activeMembership, user } = useAuth();
  const schoolId = activeMembership?.role === 'school_admin' ? activeMembership.school_id : null;
  const [requests, setRequests] = useState<CorrectionRequest[]>([]);
  const [loading, setLoading] = useState(Boolean(schoolId));
  const [savingId, setSavingId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    setError('');
    try {
      const { data, error: queryError } = await requireSupabase().from('student_profile_correction_requests')
        .select('id,student_id,field_name,current_value,requested_value,reason,created_at,student:students(first_name,last_name,student_number)')
        .eq('school_id', schoolId).eq('status', 'pending')
        .order('created_at', { ascending: true }).limit(100);
      if (queryError) throw queryError;
      setRequests((data ?? []) as unknown as CorrectionRequest[]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Profile correction requests could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [schoolId]);

  useEffect(() => { void load(); }, [load]);

  async function review(request: CorrectionRequest, status: 'reviewed' | 'declined') {
    if (!schoolId || !user) return;
    setSavingId(request.id);
    setError('');
    setNotice('');
    try {
      const { data, error: updateError } = await requireSupabase().from('student_profile_correction_requests')
        .update({ status, reviewed_by: user.id, reviewed_at: new Date().toISOString() })
        .eq('school_id', schoolId).eq('id', request.id).eq('status', 'pending')
        .select('id').maybeSingle();
      if (updateError) throw updateError;
      if (!data) throw new Error('This request was already reviewed or is no longer available.');
      setRequests((current) => current.filter((item) => item.id !== request.id));
      setNotice(status === 'reviewed'
        ? 'Request marked as reviewed. Update the official student record separately if the correction is approved.'
        : 'Correction request declined.');
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'The correction request could not be reviewed.');
    } finally {
      setSavingId('');
    }
  }

  if (!schoolId) return null;

  return <section className="content-card" aria-label="Student profile correction requests">
    <div className="section-heading">
      <div><span className="eyebrow">Student requests</span><h2>Profile correction requests</h2></div>
      <button className="button button-quiet" type="button" onClick={() => void load()} disabled={loading}>Refresh</button>
    </div>
    {error && <ErrorState message={error} />}
    {notice && <p className="inline-success" role="status">{notice}</p>}
    {loading ? <LoadingState label="Loading profile correction requests…" /> : requests.length ? (
      <>
      <p className="panel-footnote">Review these requests and update the official student record through the student profile before marking an approved correction as reviewed.</p>
      <div className="table-scroll"><table>
        <thead><tr><th>Student</th><th>Information</th><th>Current</th><th>Requested</th><th>Reason</th><th>Submitted</th><th>Review</th></tr></thead>
        <tbody>{requests.map((request) => {
          const student = studentRelation(request.student);
          return <tr key={request.id}>
            <td><strong>{student ? `${student.first_name} ${student.last_name}` : 'Student'}</strong><br /><small>{student?.student_number ?? request.student_id}</small></td>
            <td>{request.field_name.replaceAll('_', ' ')}</td>
            <td>{request.current_value || 'Not provided'}</td>
            <td>{request.requested_value}</td>
            <td>{request.reason}</td>
            <td>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(request.created_at))}</td>
            <td><div className="action-row">
              <button className="button button-primary" type="button" onClick={() => void review(request, 'reviewed')} disabled={savingId === request.id} aria-label={`Mark request from ${student?.first_name ?? 'student'} as reviewed`}><Check size={14} />Mark reviewed</button>
              <button className="button button-quiet" type="button" onClick={() => void review(request, 'declined')} disabled={savingId === request.id} aria-label={`Decline request from ${student?.first_name ?? 'student'}`}><X size={14} />Decline</button>
            </div></td>
          </tr>;
        })}</tbody>
      </table></div>
      </>
    ) : <EmptyState title="No pending correction requests" detail="Student requests will appear here for review." />}
  </section>;
}
