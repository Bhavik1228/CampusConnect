import { useEffect, useState, type FormEvent } from 'react';
import { Send, UserRound } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback';
import { requireSupabase } from '../lib/supabase';

type CorrectionField = 'name' | 'student_number' | 'email' | 'phone' | 'address' | 'date_of_birth' | 'class';
type Student = {
  id: string;
  student_number: string;
  first_name: string;
  last_name: string;
  email: string | null;
  date_of_birth: string | null;
  class_id: string | null;
  school_class: { name: string } | { name: string }[] | null;
};
type PrivateProfile = {
  phone: string | null;
  address: string | null;
  city: string | null;
  region: string | null;
  postal_code: string | null;
  country: string | null;
};
type CorrectionRequest = {
  id: string;
  field_name: CorrectionField;
  current_value: string | null;
  requested_value: string;
  reason: string;
  status: 'pending' | 'reviewed' | 'declined';
  created_at: string;
};

const correctionFields: { value: CorrectionField; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'student_number', label: 'Student ID' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
  { value: 'address', label: 'Address' },
  { value: 'date_of_birth', label: 'Date of birth' },
  { value: 'class', label: 'Class' },
];

function className(student: Student) {
  const schoolClass = Array.isArray(student.school_class) ? student.school_class[0] : student.school_class;
  return schoolClass?.name ?? 'Not assigned';
}

function formatValue(value: string | null | undefined) {
  return value?.trim() || 'Not provided';
}

export function StudentProfilePage() {
  const { activeMembership, user } = useAuth();
  const schoolId = activeMembership?.school_id;
  const userId = user?.id;
  const [student, setStudent] = useState<Student | null>(null);
  const [privateProfile, setPrivateProfile] = useState<PrivateProfile | null>(null);
  const [requests, setRequests] = useState<CorrectionRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [fieldName, setFieldName] = useState<CorrectionField>('name');
  const [requestedValue, setRequestedValue] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!schoolId || !userId) return;
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const client = requireSupabase();
        const { data: studentData, error: studentError } = await client.from('students')
          .select('id,student_number,first_name,last_name,email,date_of_birth,class_id,school_class:school_classes(name)')
          .eq('school_id', schoolId)
          .eq('profile_id', userId)
          .maybeSingle();
        if (studentError) throw studentError;
        if (!studentData) throw new Error('Your student profile is not linked to this account. Ask the school administrator for help.');
        const currentStudent = studentData as unknown as Student;
        const [profileResult, requestResult] = await Promise.all([
          client.from('student_private_profiles')
            .select('phone,address,city,region,postal_code,country')
            .eq('school_id', schoolId).eq('student_id', currentStudent.id).maybeSingle(),
          client.from('student_profile_correction_requests')
            .select('id,field_name,current_value,requested_value,reason,status,created_at')
            .eq('school_id', schoolId).eq('student_id', currentStudent.id)
            .order('created_at', { ascending: false }).limit(20),
        ]);
        if (profileResult.error) throw profileResult.error;
        if (requestResult.error) throw requestResult.error;
        if (active) {
          setStudent(currentStudent);
          setPrivateProfile(profileResult.data as PrivateProfile | null);
          setRequests((requestResult.data ?? []) as CorrectionRequest[]);
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Your profile could not be loaded.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [schoolId, userId]);

  function currentValueFor(field: CorrectionField) {
    if (!student) return '';
    switch (field) {
      case 'name': return `${student.first_name} ${student.last_name}`;
      case 'student_number': return student.student_number;
      case 'email': return student.email ?? '';
      case 'phone': return privateProfile?.phone ?? '';
      case 'address':
        return [
          privateProfile?.address, privateProfile?.city, privateProfile?.region,
          privateProfile?.postal_code, privateProfile?.country,
        ].filter(Boolean).join(', ');
      case 'date_of_birth': return student.date_of_birth ?? '';
      case 'class': return className(student);
    }
  }

  async function submitCorrection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!student || !schoolId || !requestedValue.trim() || !reason.trim()) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { error: insertError } = await requireSupabase().from('student_profile_correction_requests').insert({
        school_id: schoolId,
        student_id: student.id,
        field_name: fieldName,
        current_value: currentValueFor(fieldName) || null,
        requested_value: requestedValue.trim(),
        reason: reason.trim(),
      });
      if (insertError) throw insertError;
      const { data, error: requestError } = await requireSupabase().from('student_profile_correction_requests')
        .select('id,field_name,current_value,requested_value,reason,status,created_at')
        .eq('school_id', schoolId).eq('student_id', student.id)
        .order('created_at', { ascending: false }).limit(20);
      if (requestError) throw requestError;
      setRequests((data ?? []) as CorrectionRequest[]);
      setRequestedValue('');
      setReason('');
      setNotice('Your correction request was sent to the school administrator.');
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Your correction request could not be submitted.');
    } finally {
      setSaving(false);
    }
  }

  return <div className="page-stack">
    <header className="page-heading">
      <div><span className="eyebrow">{activeMembership?.school.name}</span><h1>My profile</h1><p>Review your approved school details and ask the school to correct anything that is wrong.</p></div>
      <span className="date-chip"><UserRound size={16} />Student account</span>
    </header>
    {error && <ErrorState message={error} />}
    {notice && <p className="inline-success" role="status">{notice}</p>}
    {loading ? <LoadingState label="Loading your profile…" /> : student && <>
      <section className="content-card">
        <div className="student-detail-heading">
          <span className="avatar">{student.first_name.slice(0, 1)}{student.last_name.slice(0, 1)}</span>
          <div><span className="eyebrow">Official student record</span><h2>{student.first_name} {student.last_name}</h2><p>{student.student_number} · {className(student)}</p></div>
        </div>
        <dl className="student-profile-grid">
          <dt>School</dt><dd>{activeMembership?.school.name ?? '—'}</dd>
          <dt>Student ID</dt><dd>{student.student_number}</dd>
          <dt>Class</dt><dd>{className(student)}</dd>
          <dt>Email</dt><dd>{formatValue(student.email)}</dd>
          <dt>Phone</dt><dd>{formatValue(privateProfile?.phone)}</dd>
          <dt>Date of birth</dt><dd>{formatValue(student.date_of_birth)}</dd>
          <dt>Address</dt><dd>{formatValue([
            privateProfile?.address, privateProfile?.city, privateProfile?.region,
            privateProfile?.postal_code, privateProfile?.country,
          ].filter(Boolean).join(', '))}</dd>
        </dl>
        <p className="panel-footnote">Official school records are read-only here. Linked guardian details are not enabled for student access.</p>
      </section>

      <section className="content-card">
        <div className="section-heading"><div><span className="eyebrow">Student support</span><h2>Request a profile correction</h2></div></div>
        <form className="settings-fields settings-fields-spaced" onSubmit={(event) => void submitCorrection(event)}>
          <label className="field"><span>Information to correct</span>
            <select value={fieldName} onChange={(event) => setFieldName(event.target.value as CorrectionField)}>
              {correctionFields.map((field) => <option value={field.value} key={field.value}>{field.label}</option>)}
            </select>
          </label>
          <label className="field"><span>Current information</span><input value={currentValueFor(fieldName)} readOnly /></label>
          <label className="field"><span>Correct information</span><textarea required minLength={1} maxLength={2000} rows={2} value={requestedValue} onChange={(event) => setRequestedValue(event.target.value)} /></label>
          <label className="field"><span>Why should this be changed?</span><textarea required minLength={1} maxLength={1000} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
          <button className="button button-primary" type="submit" disabled={saving}>{saving ? 'Sending…' : <><Send size={15} /> Send correction request</>}</button>
        </form>
      </section>

      <section className="content-card">
        <div className="section-heading"><div><span className="eyebrow">Request history</span><h2>Profile correction requests</h2></div></div>
        {requests.length ? <div className="support-ticket-list">{requests.map((request) => (
          <article className="support-ticket" key={request.id}>
            <div className="support-ticket-heading">
              <div><span className="support-ticket-category">{correctionFields.find((field) => field.value === request.field_name)?.label ?? request.field_name}</span>
                <h3>{request.requested_value}</h3>
                <small>Submitted {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(request.created_at))}</small>
              </div>
              <span className={`support-ticket-status ${request.status === 'reviewed' ? 'resolved' : request.status === 'declined' ? 'closed' : 'new'}`}>{request.status}</span>
            </div>
            <p>{request.reason}</p>
          </article>
        ))}</div> : <EmptyState title="No correction requests yet" detail="Requests you send will appear here with their review status." />}
      </section>
    </>}
  </div>;
}
