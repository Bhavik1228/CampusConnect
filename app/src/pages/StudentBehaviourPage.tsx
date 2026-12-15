import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import {
  AlertCircle, Award, Check, Download, FileText, Plus, RefreshCw, Search, ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback';
import { requireSupabase } from '../lib/supabase';
import { downloadBehaviourReportPdf, type BehaviourPdfRecord } from '../lib/behaviour-pdf';

type Tab = 'overview' | 'records' | 'review' | 'settings';
type Category = 'positive' | 'negative';
type BehaviourStudent = { id: string; student_number: string; first_name: string; last_name: string; class_name: string };
type BehaviourType = { id: string; name: string; category: Category; description: string; points: number | null; active: boolean };
type BehaviourAction = { id: string; name: string; description: string; active: boolean };
type BehaviourRecord = BehaviourPdfRecord & {
  id: string; student_id: string; behaviour_type_id: string; action_id: string | null;
  guardian_visible: boolean; confidential: boolean; created_at: string; updated_at: string;
};
type Summary = { total_records: number; positive_records: number; open_reviews: number; published_records: number; open_followups: number; active_support_plans: number };

const tabs: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'records', label: 'Records' },
  { id: 'review', label: 'Review queue' },
  { id: 'settings', label: 'Types & actions' },
];

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function localDateTime(value = new Date()) {
  return new Date(value.getTime() - value.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function displayDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function reportUrl(id: string) {
  return `${window.location.origin}/behaviour/report/${id}`;
}

export function StudentBehaviourPage() {
  const { activeMembership } = useAuth();
  const { recordId } = useParams<{ recordId: string }>();
  const schoolId = activeMembership?.school_id;
  const role = activeMembership?.role;
  const canUse = ['school_admin', 'academic_coordinator', 'teacher', 'librarian', 'secretary', 'hr_staff_administrator', 'safeguarding_officer'].includes(role ?? '');
  const canConfigure = role === 'school_admin';
  const canReview = ['school_admin', 'academic_coordinator', 'safeguarding_officer'].includes(role ?? '');
  const [tab, setTab] = useState<Tab>('overview');
  const [students, setStudents] = useState<BehaviourStudent[]>([]);
  const [types, setTypes] = useState<BehaviourType[]>([]);
  const [actions, setActions] = useState<BehaviourAction[]>([]);
  const [records, setRecords] = useState<BehaviourRecord[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [sharedRecord, setSharedRecord] = useState<BehaviourRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | Category>('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedRecord, setSelectedRecord] = useState<BehaviourRecord | null>(null);
  const [reviewNote, setReviewNote] = useState('');

  const [studentId, setStudentId] = useState('');
  const [typeId, setTypeId] = useState('');
  const [actionId, setActionId] = useState('');
  const [occurredAt, setOccurredAt] = useState(localDateTime());
  const [location, setLocation] = useState('');
  const [context, setContext] = useState('');
  const [description, setDescription] = useState('');
  const [actionsTaken, setActionsTaken] = useState('');
  const [studentPerspective, setStudentPerspective] = useState('');
  const [severity, setSeverity] = useState<'minor' | 'moderate' | 'serious'>('minor');
  const [confidential, setConfidential] = useState(false);

  const [optionKind, setOptionKind] = useState<'type' | 'action'>('type');
  const [optionName, setOptionName] = useState('');
  const [optionDescription, setOptionDescription] = useState('');
  const [optionCategory, setOptionCategory] = useState<Category>('positive');
  const [optionPoints, setOptionPoints] = useState('');
  const [optionActive, setOptionActive] = useState(true);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      if (recordId) {
        const { data, error: recordError } = await client.from('student_behaviour_records')
          .select('id,school_id,student_id,student_name,student_number,class_name,school_name,behaviour_type_id,behaviour_type_name,category,points_awarded,action_id,action_name,reported_by,reported_by_name,occurred_at,location,description,actions_taken,status,severity,context,student_perspective,guardian_visible,confidential,review_note,created_at,updated_at')
          .eq('id', recordId).maybeSingle();
        if (recordError) throw recordError;
        if (!data) throw new Error('This behaviour report is unavailable.');
        setSharedRecord(data as BehaviourRecord);
        return;
      }
      if (!canUse) throw new Error('Your role cannot access behaviour management.');
      const [studentResult, typeResult, actionResult, recordResult, summaryResult] = await Promise.all([
        client.rpc('list_student_behaviour_students', { target_school: schoolId }),
        client.from('student_behaviour_types').select('id,name,category,description,points,active').eq('school_id', schoolId).order('name'),
        client.from('student_behaviour_actions').select('id,name,description,active').eq('school_id', schoolId).order('name'),
        client.from('student_behaviour_records').select('id,student_id,student_name,student_number,class_name,school_name,behaviour_type_id,behaviour_type_name,category,points_awarded,action_id,action_name,reported_by,reported_by_name,occurred_at,location,description,actions_taken,status,severity,context,student_perspective,guardian_visible,confidential,review_note,created_at,updated_at').eq('school_id', schoolId).order('occurred_at', { ascending: false }).limit(500),
        client.rpc('get_student_behaviour_summary', { target_school: schoolId }),
      ]);
      const failed = [studentResult, typeResult, actionResult, recordResult, summaryResult].find((result) => result.error);
      if (failed?.error) throw failed.error;
      const nextStudents = (studentResult.data ?? []) as BehaviourStudent[];
      const nextTypes = (typeResult.data ?? []) as BehaviourType[];
      setStudents(nextStudents);
      setTypes(nextTypes);
      setActions((actionResult.data ?? []) as BehaviourAction[]);
      setRecords((recordResult.data ?? []) as BehaviourRecord[]);
      setSummary(summaryResult.data as Summary);
      setStudentId((current) => current || nextStudents[0]?.id || '');
      setTypeId((current) => current || nextTypes.find((item) => item.active)?.id || '');
    } catch (loadError) {
      setError(messageOf(loadError, 'Could not load behaviour records.'));
    } finally {
      setLoading(false);
    }
  }, [canUse, recordId, schoolId]);

  useEffect(() => { void load(); }, [load]);

  const activeTypes = types.filter((item) => item.active);
  const activeActions = actions.filter((item) => item.active);
  const filteredRecords = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return records.filter((record) =>
      (categoryFilter === 'all' || record.category === categoryFilter)
      && (statusFilter === 'all' || record.status === statusFilter)
      && (!needle || `${record.student_name} ${record.student_number} ${record.behaviour_type_name} ${record.description} ${record.location}`.toLowerCase().includes(needle)));
  }, [records, query, categoryFilter, statusFilter]);
  const reviewRecords = filteredRecords.filter((record) => ['submitted', 'under_review', 'returned'].includes(record.status));

  async function saveRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schoolId) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { data, error: saveError } = await requireSupabase().rpc('create_student_behaviour_record', {
        target_school: schoolId,
        target_student: studentId,
        target_behaviour_type: typeId,
        target_action: actionId || null,
        target_occurred_at: new Date(occurredAt).toISOString(),
        target_location: location,
        target_description: description,
        target_actions_taken: actionsTaken,
        involved_student_ids: [],
        target_severity: severity,
        target_context: context,
        target_student_perspective: studentPerspective,
        target_confidential: confidential,
      });
      if (saveError) throw saveError;
      if (typeof data !== 'string') throw new Error('The behaviour record was saved without a reference.');
      setLocation('');
      setContext('');
      setDescription('');
      setActionsTaken('');
      setStudentPerspective('');
      setActionId('');
      setConfidential(false);
      setOccurredAt(localDateTime());
      setNotice('Behaviour record saved and submitted for review.');
      await load();
    } catch (saveError) {
      setError(messageOf(saveError, 'Could not save the behaviour record.'));
    } finally {
      setSaving(false);
    }
  }

  async function reviewRecord(record: BehaviourRecord, decision: 'under_review' | 'published' | 'returned' | 'resolved' | 'closed') {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { error: reviewError } = await requireSupabase().rpc('review_student_behaviour_record', {
        target_record: record.id,
        target_decision: decision,
        target_note: reviewNote,
        target_guardian_visible: decision === 'published' || decision === 'resolved',
      });
      if (reviewError) throw reviewError;
      setSelectedRecord(null);
      setReviewNote('');
      setNotice(`Record marked ${decision.replaceAll('_', ' ')}.`);
      await load();
    } catch (reviewError) {
      setError(messageOf(reviewError, 'Could not update the record.'));
    } finally {
      setSaving(false);
    }
  }

  async function saveOption(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schoolId) return;
    const points = optionKind === 'type' && optionPoints ? Number(optionPoints) : null;
    setSaving(true);
    setError('');
    try {
      const { error: saveError } = await requireSupabase().rpc('save_student_behaviour_option', {
        target_school: schoolId,
        target_kind: optionKind,
        target_id: null,
        target_name: optionName,
        target_category: optionKind === 'type' ? optionCategory : 'positive',
        target_description: optionDescription,
        target_points: points,
        target_active: optionActive,
      });
      if (saveError) throw saveError;
      setOptionName('');
      setOptionDescription('');
      setOptionPoints('');
      setNotice(`${optionKind === 'type' ? 'Behaviour type' : 'Follow-up action'} added.`);
      await load();
    } catch (saveError) {
      setError(messageOf(saveError, 'Could not save the behaviour option.'));
    } finally {
      setSaving(false);
    }
  }

  async function toggleOption(kind: 'type' | 'action', item: BehaviourType | BehaviourAction) {
    if (!schoolId) return;
    setSaving(true);
    setError('');
    try {
      const { error: updateError } = await requireSupabase().rpc('save_student_behaviour_option', {
        target_school: schoolId,
        target_kind: kind,
        target_id: item.id,
        target_name: item.name,
        target_category: kind === 'type' ? (item as BehaviourType).category : 'positive',
        target_description: item.description,
        target_points: kind === 'type' ? (item as BehaviourType).points : null,
        target_active: !item.active,
      });
      if (updateError) throw updateError;
      setNotice(`${item.name} ${item.active ? 'archived' : 'reactivated'}.`);
      await load();
    } catch (updateError) {
      setError(messageOf(updateError, 'Could not update this option.'));
    } finally {
      setSaving(false);
    }
  }

  async function downloadRecord(record: BehaviourRecord, parentCopy: boolean) {
    setSaving(true);
    setError('');
    try {
      await downloadBehaviourReportPdf(record, {
        parentCopy,
        reportUrl: reportUrl(record.id),
        schoolName: record.school_name || activeMembership?.school.name || 'School',
      });
      setNotice(`${parentCopy ? 'Family-safe' : 'Staff'} PDF downloaded.`);
    } catch (downloadError) {
      setError(messageOf(downloadError, 'Could not create the PDF.'));
    } finally {
      setSaving(false);
    }
  }

  if (!schoolId) return <ErrorState message="Select a school before opening behaviour management." />;
  if (recordId && loading) return <LoadingState label="Loading behaviour report…" />;
  if (recordId && sharedRecord) {
    return <div className="page-stack behaviour-report-page">
      <header className="page-heading"><div><span className="eyebrow">Protected student record</span><h1>Behaviour report</h1><p>{sharedRecord.school_name}</p></div>{['published', 'resolved', 'closed'].includes(sharedRecord.status) && sharedRecord.guardian_visible && !sharedRecord.confidential && <button className="button button-primary" type="button" onClick={() => void downloadRecord(sharedRecord, true)}><Download size={15} />Download PDF</button>}</header>
      {error && <ErrorState message={error} />}
      <article className="behaviour-report-card">
        <div className={`behaviour-report-category ${sharedRecord.category}`}>{sharedRecord.category === 'positive' ? <Award size={18} /> : <AlertCircle size={18} />}{sharedRecord.category === 'positive' ? 'Positive behaviour' : 'Behaviour concern'}</div>
        <h2>{sharedRecord.behaviour_type_name}</h2>
        <div className="behaviour-report-facts"><span><small>Student</small><strong>{sharedRecord.student_name}</strong></span><span><small>Student ID</small><strong>{sharedRecord.student_number}</strong></span><span><small>Class</small><strong>{sharedRecord.class_name || 'Not assigned'}</strong></span><span><small>When</small><strong>{displayDate(sharedRecord.occurred_at)}</strong></span><span><small>Status</small><strong>{sharedRecord.status.replaceAll('_', ' ')}</strong></span><span><small>Severity</small><strong>{sharedRecord.severity}</strong></span></div>
        <section><h3>What happened</h3><p>{sharedRecord.description}</p></section>
        {sharedRecord.student_perspective && <section><h3>Student perspective</h3><p>{sharedRecord.student_perspective}</p></section>}
        <section><h3>Actions taken</h3><p>{sharedRecord.actions_taken || 'No immediate action recorded.'}</p></section>
        <section><h3>Follow-up</h3><p>{sharedRecord.action_name || 'No follow-up selected.'}</p></section>
        <p className="behaviour-report-security"><ShieldCheck size={15} />This report is restricted to linked family members and authorized school staff.</p>
      </article>
    </div>;
  }
  if (!canUse) return <ErrorState message="Your role cannot access behaviour management." />;

  return (
    <div className="page-stack behaviour-module">
      <header className="page-heading behaviour-module-heading"><div><span className="eyebrow">{activeMembership?.school.name}</span><h1>Behaviour management</h1><p>Record, review, and share factual student wellbeing information without email delivery.</p></div><button className="button button-quiet" type="button" onClick={() => void load()} disabled={loading}><RefreshCw size={15} />Refresh</button></header>
      {error && <ErrorState message={error} />}
      {notice && <p className="behaviour-module-notice" role="status"><Check size={15} />{notice}</p>}
      <nav className="behaviour-module-tabs" aria-label="Behaviour sections">{tabs.filter((item) => item.id !== 'settings' || canConfigure).map((item) => <button type="button" key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)}>{item.label}{item.id === 'review' && summary?.open_reviews ? <span>{summary.open_reviews}</span> : null}</button>)}</nav>
      {loading ? <LoadingState label="Loading behaviour management…" /> : (
        <>
          {tab === 'overview' && <div className="behaviour-overview">
            <section className="behaviour-hero"><div><span className="eyebrow">Wellbeing workspace</span><h2>{summary?.positive_records ?? 0} positive records</h2><p>Keep recognition and concerns factual, timely, and visible to the right people.</p></div><button className="button button-primary" type="button" onClick={() => setTab('records')}><Plus size={16} />Add record</button></section>
            <section className="behaviour-summary-grid"><article><span><FileText size={18} /></span><div><small>Total records</small><strong>{summary?.total_records ?? 0}</strong></div></article><article><span><Award size={18} /></span><div><small>Positive</small><strong>{summary?.positive_records ?? 0}</strong></div></article><article><span><AlertCircle size={18} /></span><div><small>Awaiting review</small><strong>{summary?.open_reviews ?? 0}</strong></div></article><article><span><ShieldCheck size={18} /></span><div><small>Published</small><strong>{summary?.published_records ?? 0}</strong></div></article></section>
            <div className="behaviour-overview-grid"><section className="behaviour-panel"><div className="behaviour-panel-heading"><div><span className="eyebrow">Next steps</span><h2>Work queue</h2></div></div><button type="button" onClick={() => setTab('review')}><span>{summary?.open_reviews ?? 0}</span><div><strong>Records to review</strong><small>Publish, return, or resolve submitted reports.</small></div></button><button type="button" onClick={() => setTab('records')}><span>{summary?.open_followups ?? 0}</span><div><strong>Open follow-ups</strong><small>Track actions and support work.</small></div></button><button type="button" onClick={() => setTab('records')}><span>{summary?.active_support_plans ?? 0}</span><div><strong>Active support plans</strong><small>Monitor agreed goals and review dates.</small></div></button></section><section className="behaviour-panel"><div className="behaviour-panel-heading"><div><span className="eyebrow">Recent activity</span><h2>Latest reports</h2></div></div>{records.slice(0, 5).map((record) => <article className="behaviour-recent-row" key={record.id}><span className={record.category}>{record.category === 'positive' ? <Award size={15} /> : <AlertCircle size={15} />}</span><div><strong>{record.student_name}</strong><small>{record.behaviour_type_name} · {displayDate(record.occurred_at)}</small></div><b>{record.status.replaceAll('_', ' ')}</b></article>)}</section></div>
          </div>}

          {tab === 'records' && <div className="behaviour-records-layout">
            <section className="behaviour-panel"><div className="behaviour-panel-heading"><div><span className="eyebrow">New report</span><h2>Record behaviour</h2></div></div><form className="behaviour-record-form" onSubmit={saveRecord}><div className="behaviour-form-grid"><label className="field"><span>Student</span><select required value={studentId} onChange={(event) => setStudentId(event.target.value)}>{students.map((student) => <option key={student.id} value={student.id}>{student.first_name} {student.last_name} · {student.student_number}</option>)}</select></label><label className="field"><span>Behaviour type</span><select required value={typeId} onChange={(event) => setTypeId(event.target.value)}>{activeTypes.map((item) => <option key={item.id} value={item.id}>{item.category === 'positive' ? 'Positive' : 'Concern'} · {item.name}</option>)}</select></label><label className="field"><span>Date and time</span><input required type="datetime-local" value={occurredAt} onChange={(event) => setOccurredAt(event.target.value)} /></label><label className="field"><span>Severity</span><select value={severity} onChange={(event) => setSeverity(event.target.value as typeof severity)}><option value="minor">Minor</option><option value="moderate">Moderate</option><option value="serious">Serious</option></select></label><label className="field"><span>Location</span><input maxLength={200} value={location} onChange={(event) => setLocation(event.target.value)} /></label><label className="field"><span>Context</span><input maxLength={200} value={context} onChange={(event) => setContext(event.target.value)} /></label><label className="field behaviour-wide"><span>What happened</span><textarea required minLength={3} maxLength={5000} value={description} onChange={(event) => setDescription(event.target.value)} /></label><label className="field"><span>Actions taken</span><textarea maxLength={3000} value={actionsTaken} onChange={(event) => setActionsTaken(event.target.value)} /></label><label className="field"><span>Student perspective</span><textarea maxLength={3000} value={studentPerspective} onChange={(event) => setStudentPerspective(event.target.value)} /></label><label className="field behaviour-wide"><span>Follow-up action</span><select value={actionId} onChange={(event) => setActionId(event.target.value)}><option value="">No follow-up selected</option>{activeActions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div><label className="behaviour-confidential"><input type="checkbox" checked={confidential} onChange={(event) => setConfidential(event.target.checked)} />Restrict this report to authorized school staff</label><button className="button button-primary" type="submit" disabled={saving || !studentId || !typeId}>{saving ? 'Saving…' : 'Submit behaviour report'}</button></form></section>
            <section className="behaviour-panel"><div className="behaviour-panel-heading"><div><span className="eyebrow">Records</span><h2>Recent reports</h2></div><span className="behaviour-count">{filteredRecords.length}</span></div><div className="behaviour-record-toolbar"><label><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search reports" /></label><select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value as typeof categoryFilter)}><option value="all">All categories</option><option value="positive">Positive</option><option value="negative">Concerns</option></select><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="submitted">Submitted</option><option value="under_review">Under review</option><option value="published">Published</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></div><div className="behaviour-record-list">{filteredRecords.slice(0, 30).map((record) => <article key={record.id}><span className={record.category}>{record.category === 'positive' ? <Award size={16} /> : <AlertCircle size={16} />}</span><div><strong>{record.student_name}</strong><small>{record.behaviour_type_name} · {displayDate(record.occurred_at)}</small></div><b>{record.status.replaceAll('_', ' ')}</b><button type="button" onClick={() => setSelectedRecord(record)}>Open</button></article>)}</div></section>
          </div>}

          {tab === 'review' && canReview && <section className="behaviour-panel"><div className="behaviour-panel-heading"><div><span className="eyebrow">Review queue</span><h2>Submitted reports</h2></div><span className="behaviour-count">{reviewRecords.length}</span></div>{reviewRecords.length ? <div className="behaviour-review-list">{reviewRecords.map((record) => <article key={record.id}><div className={record.category}>{record.category === 'positive' ? <Award size={18} /> : <AlertCircle size={18} />}</div><div><strong>{record.student_name} · {record.behaviour_type_name}</strong><p>{record.description}</p><small>{displayDate(record.occurred_at)} · {record.severity} · {record.status.replaceAll('_', ' ')}</small></div><button type="button" onClick={() => setSelectedRecord(record)}>Review</button></article>)}</div> : <EmptyState title="No reports await review" detail="Submitted reports will appear here." />}</section>}

          {tab === 'settings' && canConfigure && <div className="behaviour-settings-layout"><section className="behaviour-panel"><div className="behaviour-panel-heading"><div><span className="eyebrow">Configuration</span><h2>Add a behaviour option</h2></div></div><form className="behaviour-option-form" onSubmit={saveOption}><label className="field"><span>Option type</span><select value={optionKind} onChange={(event) => setOptionKind(event.target.value as typeof optionKind)}><option value="type">Behaviour type</option><option value="action">Follow-up action</option></select></label><label className="field"><span>Name</span><input required minLength={2} maxLength={100} value={optionName} onChange={(event) => setOptionName(event.target.value)} /></label>{optionKind === 'type' && <><label className="field"><span>Category</span><select value={optionCategory} onChange={(event) => setOptionCategory(event.target.value as Category)}><option value="positive">Positive</option><option value="negative">Concern</option></select></label><label className="field"><span>Points</span><input type="number" min={optionCategory === 'positive' ? 0 : -1000} max={optionCategory === 'positive' ? 1000 : 0} value={optionPoints} onChange={(event) => setOptionPoints(event.target.value)} /></label></>}<label className="field"><span>Description</span><textarea maxLength={500} value={optionDescription} onChange={(event) => setOptionDescription(event.target.value)} /></label><label className="behaviour-confidential"><input type="checkbox" checked={optionActive} onChange={(event) => setOptionActive(event.target.checked)} />Active</label><button className="button button-primary" type="submit" disabled={saving}>Add option</button></form></section><section className="behaviour-panel"><div className="behaviour-panel-heading"><div><span className="eyebrow">Options</span><h2>Behaviour types</h2></div><SlidersHorizontal size={17} /></div><div className="behaviour-option-list">{types.map((item) => <article key={item.id}><span className={item.category}>{item.category}</span><div><strong>{item.name}</strong><small>{item.points !== null ? `${item.points > 0 ? '+' : ''}${item.points} points` : 'No points'}</small></div><button type="button" disabled={saving} onClick={() => void toggleOption('type', item)}>{item.active ? 'Archive' : 'Reactivate'}</button></article>)}</div><div className="behaviour-panel-heading behaviour-options-heading"><div><span className="eyebrow">Options</span><h2>Follow-up actions</h2></div></div><div className="behaviour-option-list">{actions.map((item) => <article key={item.id}><span className="neutral">Action</span><div><strong>{item.name}</strong><small>{item.description || 'No description'}</small></div><button type="button" disabled={saving} onClick={() => void toggleOption('action', item)}>{item.active ? 'Archive' : 'Reactivate'}</button></article>)}</div></section></div>}
        </>
      )}

      {selectedRecord && <div className="behaviour-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setSelectedRecord(null); }}><section className="behaviour-detail-modal" role="dialog" aria-modal="true"><div className="behaviour-panel-heading"><div><span className="eyebrow">Record detail</span><h2>{selectedRecord.student_name}</h2></div><button className="icon-button" type="button" onClick={() => setSelectedRecord(null)}>×</button></div><p>{selectedRecord.description}</p><div className="behaviour-detail-facts"><span><small>Type</small><strong>{selectedRecord.behaviour_type_name}</strong></span><span><small>When</small><strong>{displayDate(selectedRecord.occurred_at)}</strong></span><span><small>Severity</small><strong>{selectedRecord.severity}</strong></span></div><div className="behaviour-modal-actions"><button className="button button-quiet" type="button" onClick={() => void downloadRecord(selectedRecord, false)}><Download size={14} />Staff PDF</button>{['published', 'resolved', 'closed'].includes(selectedRecord.status) && selectedRecord.guardian_visible && !selectedRecord.confidential && <button className="button button-quiet" type="button" onClick={() => void downloadRecord(selectedRecord, true)}><Download size={14} />Family PDF</button>}</div>{canReview && ['submitted', 'under_review', 'returned'].includes(selectedRecord.status) && <div className="behaviour-review-actions"><label className="field"><span>Review note</span><textarea value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} /></label><button className="button button-quiet" type="button" disabled={saving} onClick={() => void reviewRecord(selectedRecord, 'under_review')}>Mark under review</button><button className="button button-quiet" type="button" disabled={saving} onClick={() => void reviewRecord(selectedRecord, 'returned')}>Return</button><button className="button button-primary" type="button" disabled={saving} onClick={() => void reviewRecord(selectedRecord, 'published')}>Publish</button></div>}</section></div>}
    </div>
  );
}
