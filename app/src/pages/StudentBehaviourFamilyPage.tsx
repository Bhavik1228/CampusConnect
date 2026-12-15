import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Award, Check, Download, MessageSquareText, RefreshCw, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback';
import { requireSupabase } from '../lib/supabase';
import { downloadBehaviourReportPdf } from '../lib/behaviour-pdf';

type Student = { student_id: string; student_number: string; first_name: string; last_name: string; class_name: string };
type BehaviourRecord = {
  id: string; student_id: string; student_name: string; student_number: string; class_name: string;
  school_name: string; behaviour_type_name: string; category: 'positive' | 'negative';
  occurred_at: string; location: string; description: string; actions_taken: string; action_name: string | null;
  status: string; severity: string; context: string; student_perspective: string; points_awarded: number | null;
  reported_by_name: string; review_note: string;
};
type Meeting = { id: string; title: string; agenda: string; scheduled_at: string; location: string };
type Response = { meeting_id: string; response: string; response_note: string };
type Plan = { id: string; title: string; guardian_goals: string; review_due_at: string | null };
type AwardRecord = { id: string; title: string; description: string; award_type: 'badge' | 'certificate'; created_at: string };

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function when(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export function StudentBehaviourFamilyPage() {
  const { activeMembership, user } = useAuth();
  const schoolId = activeMembership?.school_id;
  const profileId = user?.id;
  const role = activeMembership?.role;
  const [students, setStudents] = useState<Student[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [records, setRecords] = useState<BehaviourRecord[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [responses, setResponses] = useState<Response[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [awards, setAwards] = useState<AwardRecord[]>([]);
  const [correctionRecord, setCorrectionRecord] = useState('');
  const [correctionText, setCorrectionText] = useState('');
  const [responseNotes, setResponseNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    if (!schoolId || !profileId || (role !== 'parent' && role !== 'student')) return;
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const { data: family, error: familyError } = await client.rpc('list_student_behaviour_family', { target_school: schoolId });
      if (familyError) throw familyError;
      const nextStudents = (family ?? []) as Student[];
      setStudents(nextStudents);
      const nextId = nextStudents.some((student) => student.student_id === selectedStudentId)
        ? selectedStudentId
        : nextStudents[0]?.student_id ?? '';
      setSelectedStudentId(nextId);
      if (!nextId) {
        setRecords([]); setMeetings([]); setPlans([]); setAwards([]); setResponses([]);
        return;
      }
      const [recordResult, meetingResult, planResult, awardResult, responseResult] = await Promise.all([
        client.from('student_behaviour_records').select('id,student_id,student_name,student_number,class_name,school_name,behaviour_type_name,category,occurred_at,location,description,actions_taken,action_name,status,severity,context,student_perspective,points_awarded,reported_by_name,review_note').eq('school_id', schoolId).eq('student_id', nextId).in('status', ['published', 'resolved', 'closed']).eq('guardian_visible', true).order('occurred_at', { ascending: false }).limit(200),
        client.from('student_behaviour_meetings').select('id,title,agenda,scheduled_at,location').eq('school_id', schoolId).eq('student_id', nextId).eq('status', 'scheduled').order('scheduled_at'),
        client.from('student_behaviour_support_plans').select('id,title,guardian_goals,review_due_at').eq('school_id', schoolId).eq('student_id', nextId).eq('status', 'active').eq('guardian_visible', true),
        client.from('student_behaviour_awards').select('id,title,description,award_type,created_at').eq('school_id', schoolId).eq('student_id', nextId).eq('status', 'approved').eq('guardian_visible', true).order('created_at', { ascending: false }),
        client.from('student_behaviour_meeting_responses').select('meeting_id,response,response_note').eq('school_id', schoolId).eq('profile_id', profileId),
      ]);
      const failed = [recordResult, meetingResult, planResult, awardResult, responseResult].find((result) => result.error);
      if (failed?.error) throw failed.error;
      setRecords((recordResult.data ?? []) as BehaviourRecord[]);
      setMeetings((meetingResult.data ?? []) as Meeting[]);
      setPlans((planResult.data ?? []) as Plan[]);
      setAwards((awardResult.data ?? []) as AwardRecord[]);
      setResponses((responseResult.data ?? []) as Response[]);
    } catch (loadError) {
      setError(messageOf(loadError, 'Could not load your behaviour overview.'));
    } finally {
      setLoading(false);
    }
  }, [profileId, role, schoolId, selectedStudentId]);

  useEffect(() => { void load(); }, [load]);

  async function saveCorrection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!correctionRecord || !correctionText.trim()) return;
    setSaving(true);
    setError('');
    try {
      const { error: requestError } = await requireSupabase().rpc('create_student_behaviour_correction_request', {
        target_record: correctionRecord,
        target_text: correctionText,
      });
      if (requestError) throw requestError;
      setCorrectionRecord('');
      setCorrectionText('');
      setNotice('Correction request sent to authorized school staff.');
    } catch (requestError) {
      setError(messageOf(requestError, 'Could not submit the correction request.'));
    } finally {
      setSaving(false);
    }
  }

  async function updateMeeting(meetingId: string, response: Response['response']) {
    if (!schoolId || !profileId) return;
    setSaving(true);
    setError('');
    try {
      const { error: updateError } = await requireSupabase().from('student_behaviour_meeting_responses')
        .update({ response, response_note: responseNotes[meetingId]?.trim() ?? '', responded_at: new Date().toISOString() })
        .eq('school_id', schoolId).eq('meeting_id', meetingId).eq('profile_id', profileId);
      if (updateError) throw updateError;
      setNotice('Meeting response sent.');
      await load();
    } catch (updateError) {
      setError(messageOf(updateError, 'Could not send the meeting response.'));
    } finally {
      setSaving(false);
    }
  }

  async function downloadReport(record: BehaviourRecord) {
    setSaving(true);
    setError('');
    try {
      await downloadBehaviourReportPdf(record, {
        parentCopy: true,
        reportUrl: `${window.location.origin}/behaviour/report/${record.id}`,
        schoolName: record.school_name || activeMembership?.school.name || 'School',
      });
      setNotice('Family report PDF downloaded.');
    } catch (downloadError) {
      setError(messageOf(downloadError, 'Could not create the PDF.'));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingState label="Loading your behaviour overview…" />;

  return (
    <div className="page-stack family-behaviour-page">
      <header className="page-heading family-behaviour-heading"><div><span className="eyebrow">{activeMembership?.school.name}</span><h1>{role === 'parent' ? 'My child’s behaviour' : 'My behaviour'}</h1><p>Approved updates, support goals, meetings, and achievements in your portal.</p></div><button className="button button-quiet" type="button" onClick={() => void load()}><RefreshCw size={15} />Refresh</button></header>
      {error && <ErrorState message={error} />}
      {notice && <p className="family-behaviour-notice" role="status"><Check size={15} />{notice}</p>}
      {students.length > 1 && <label className="family-behaviour-child"><span>Student</span><select value={selectedStudentId} onChange={(event) => setSelectedStudentId(event.target.value)}>{students.map((student) => <option key={student.student_id} value={student.student_id}>{student.first_name} {student.last_name} · {student.student_number}</option>)}</select></label>}
      {!students.length ? <EmptyState title="No linked student" detail="A student profile has not been linked to this account." /> : (
        <>
          <section className="family-behaviour-summary"><article><span><Award size={18} /></span><div><small>Approved records</small><strong>{records.length}</strong></div></article><article><span><MessageSquareText size={18} /></span><div><small>Meetings</small><strong>{meetings.length}</strong></div></article><article><span><ShieldCheck size={18} /></span><div><small>Support plans</small><strong>{plans.length}</strong></div></article></section>
          {meetings.length > 0 && <section className="family-behaviour-panel"><div className="family-behaviour-panel-heading"><div><span className="eyebrow">Meeting invitations</span><h2>Respond to the school</h2></div></div>{meetings.map((meeting) => <article className="family-meeting-card" key={meeting.id}><div><strong>{meeting.title}</strong><p>{when(meeting.scheduled_at)}{meeting.location ? ` · ${meeting.location}` : ''}</p>{meeting.agenda && <small>{meeting.agenda}</small>}</div><label><span>Response note</span><input value={responseNotes[meeting.id] ?? ''} onChange={(event) => setResponseNotes((current) => ({ ...current, [meeting.id]: event.target.value }))} /></label><div><button className="button button-primary" type="button" disabled={saving} onClick={() => void updateMeeting(meeting.id, 'accepted')}>Accept</button><button className="button button-quiet" type="button" disabled={saving} onClick={() => void updateMeeting(meeting.id, 'request_change')}>Request change</button><button className="button button-quiet" type="button" disabled={saving} onClick={() => void updateMeeting(meeting.id, 'declined')}>Decline</button></div><small>Current response: {responses.find((item) => item.meeting_id === meeting.id)?.response ?? 'pending'}</small></article>)}</section>}
          {plans.length > 0 && <section className="family-behaviour-panel"><div className="family-behaviour-panel-heading"><div><span className="eyebrow">Support</span><h2>Shared goals</h2></div></div>{plans.map((plan) => <article className="family-plan-card" key={plan.id}><strong>{plan.title}</strong><p>{plan.guardian_goals}</p>{plan.review_due_at && <small>Review due {when(plan.review_due_at)}</small>}</article>)}</section>}
          {awards.length > 0 && <section className="family-behaviour-panel"><div className="family-behaviour-panel-heading"><div><span className="eyebrow">Achievements</span><h2>Recognition</h2></div></div>{awards.map((award) => <article className="family-award-card" key={award.id}><span><Award size={20} /></span><div><strong>{award.title}</strong><p>{award.description}</p><small>{when(award.created_at)}</small></div></article>)}</section>}
          <section className="family-behaviour-panel"><div className="family-behaviour-panel-heading"><div><span className="eyebrow">Approved updates</span><h2>Behaviour records</h2></div></div>{records.length ? <div className="family-record-list">{records.map((record) => <article key={record.id}><span className={record.category}>{record.category === 'positive' ? <Award size={17} /> : <ShieldCheck size={17} />}</span><div><strong>{record.behaviour_type_name}</strong><p>{record.description}</p><small>{when(record.occurred_at)} · {record.status}{record.points_awarded !== null ? ` · ${record.points_awarded} points` : ''}</small>{record.actions_taken && <p><b>School response:</b> {record.actions_taken}</p>}{record.action_name && <p><b>Next step:</b> {record.action_name}</p>}</div><div><a className="button button-quiet" href={`/behaviour/report/${record.id}`}>Open</a><button className="button button-quiet" type="button" onClick={() => void downloadReport(record)}><Download size={14} />PDF</button><button className="button button-quiet" type="button" onClick={() => { setCorrectionRecord(record.id); setCorrectionText(''); }}>Request correction</button></div></article>)}</div> : <EmptyState title="No approved records" detail="Approved updates will appear here." />}</section>
          {correctionRecord && <form className="family-behaviour-panel family-correction-form" onSubmit={saveCorrection}><div><span className="eyebrow">Feedback</span><h2>Request a correction</h2><p>Explain what you believe is inaccurate. Authorized school staff will review it.</p></div><label><span>Correction request</span><textarea required minLength={5} maxLength={2000} value={correctionText} onChange={(event) => setCorrectionText(event.target.value)} /></label><div><button className="button button-primary" type="submit" disabled={saving}>Send request</button><button className="button button-quiet" type="button" onClick={() => setCorrectionRecord('')}>Cancel</button></div></form>}
        </>
      )}
    </div>
  );
}
