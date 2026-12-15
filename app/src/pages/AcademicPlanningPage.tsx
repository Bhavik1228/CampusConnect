import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle, Archive, ArrowRight, BookOpenCheck, CalendarRange, Check, ChevronDown,
  Copy, GraduationCap, Layers3, Plus, RefreshCw, Search, Settings2, Trash2, Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { EmptyState, ErrorState, LoadingState, SuccessMessage } from '../components/Feedback';
import { requireSupabase } from '../lib/supabase';

type PlanningTab = 'overview' | 'combinations' | 'rollover' | 'promotion';
type AcademicYear = { id: string; name: string; start_date: string; end_date: string; calendar_id: string; is_current: boolean };
type SchoolClass = { id: string; name: string; grade_level: string | null; grade_level_id: string | null; capacity: number | null; academic_year_id: string | null };
type Subject = { id: string; name: string; code: string | null };
type Combination = {
  id: string; name: string; description: string | null; grade_level: string | null;
  academic_year_id: string | null; selection_rule: 'all_required' | 'choose_one' | 'choose_many';
  minimum_selections: number; maximum_selections: number | null; status: 'active' | 'archived';
};
type CombinationOption = { combination_id: string; subject_id: string; is_required: boolean };
type Student = { id: string; student_number: string; first_name: string; last_name: string; class_id: string };
type Issue = { type: string; severity?: 'warning' | 'blocker'; class_id?: string; message: string };
type Summary = { academic_years: number; classes: number; active_students: number; active_combinations: number; unassigned_students: number; conflicts: number };
type RolloverPreview = {
  source_year_id: string; calendar_id: string; name: string; start_date: string; end_date: string;
  classes_to_copy: number; terms_to_copy: number; students_to_promote: number;
  conflicts: Issue[]; notes: string[];
};
type CombinationDraft = {
  id: string; name: string; description: string; yearId: string; gradeLevel: string;
  rule: Combination['selection_rule']; minimum: number; maximum: number; status: Combination['status'];
  options: Record<string, boolean>;
};

const tabs: { id: PlanningTab; label: string; icon: typeof CalendarRange }[] = [
  { id: 'overview', label: 'Overview', icon: Layers3 },
  { id: 'combinations', label: 'Subject combinations', icon: BookOpenCheck },
  { id: 'rollover', label: 'Year rollover', icon: CalendarRange },
  { id: 'promotion', label: 'Student promotion', icon: Users },
];

const emptyDraft: CombinationDraft = {
  id: '', name: '', description: '', yearId: '', gradeLevel: '', rule: 'choose_one',
  minimum: 1, maximum: 1, status: 'active', options: {},
};

function dateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
    .format(new Date(`${value}T12:00:00`));
}

export function AcademicPlanningPage() {
  const { activeMembership } = useAuth();
  const schoolId = activeMembership?.school_id;
  const canManage = activeMembership?.role === 'school_admin'
    || activeMembership?.role === 'system_admin'
    || activeMembership?.role === 'academic_coordinator';
  const [tab, setTab] = useState<PlanningTab>('overview');
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [combinations, setCombinations] = useState<Combination[]>([]);
  const [options, setOptions] = useState<CombinationOption[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedYear, setSelectedYear] = useState('');
  const [conflicts, setConflicts] = useState<Issue[]>([]);
  const [conflictsLoading, setConflictsLoading] = useState(false);

  const [draft, setDraft] = useState<CombinationDraft>(emptyDraft);
  const [combinationQuery, setCombinationQuery] = useState('');
  const [combinationStatus, setCombinationStatus] = useState<'active' | 'archived' | 'all'>('active');
  const [editorOpen, setEditorOpen] = useState(false);

  const [sourceYear, setSourceYear] = useState('');
  const [nextName, setNextName] = useState('');
  const [nextStart, setNextStart] = useState('');
  const [nextEnd, setNextEnd] = useState('');
  const [rolloverPreview, setRolloverPreview] = useState<RolloverPreview | null>(null);
  const [createdYearId, setCreatedYearId] = useState('');

  const [promotionSource, setPromotionSource] = useState('');
  const [promotionTarget, setPromotionTarget] = useState('');
  const [roster, setRoster] = useState<Student[]>([]);
  const [allocations, setAllocations] = useState<Record<string, string>>({});
  const [allocationPreview, setAllocationPreview] = useState<{ student_count: number; conflicts: Issue[] } | null>(null);
  const [rosterLoading, setRosterLoading] = useState(false);

  const load = useCallback(async () => {
    if (!schoolId || !canManage) return;
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const [yearResult, classResult, subjectResult, combinationResult, optionResult, summaryResult] = await Promise.all([
        client.from('academic_years').select('id,name,start_date,end_date,calendar_id,is_current').eq('school_id', schoolId).order('start_date', { ascending: false }),
        client.from('school_classes').select('id,name,grade_level,grade_level_id,capacity,academic_year_id').eq('school_id', schoolId).order('name'),
        client.from('subjects').select('id,name,code').eq('school_id', schoolId).eq('status', 'active').order('name'),
        client.from('academic_subject_combinations').select('id,name,description,grade_level,academic_year_id,selection_rule,minimum_selections,maximum_selections,status').eq('school_id', schoolId).order('name'),
        client.from('academic_subject_combination_options').select('combination_id,subject_id,is_required').eq('school_id', schoolId),
        client.rpc('get_academic_planning_summary', { target_school: schoolId, target_year: null }),
      ]);
      for (const result of [yearResult, classResult, subjectResult, combinationResult, optionResult, summaryResult]) {
        if (result.error) throw result.error;
      }
      const loadedYears = (yearResult.data ?? []) as AcademicYear[];
      setYears(loadedYears);
      setClasses((classResult.data ?? []) as SchoolClass[]);
      setSubjects((subjectResult.data ?? []) as Subject[]);
      setCombinations((combinationResult.data ?? []) as Combination[]);
      setOptions((optionResult.data ?? []) as CombinationOption[]);
      setSummary(summaryResult.data as Summary);
      setSourceYear((current) => current || loadedYears.find((year) => year.is_current)?.id || loadedYears[0]?.id || '');
      setSelectedYear((current) => current || loadedYears.find((year) => year.is_current)?.id || loadedYears[0]?.id || '');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load academic planning data.');
    } finally {
      setLoading(false);
    }
  }, [canManage, schoolId]);

  useEffect(() => { void load(); }, [load, refreshKey]);

  useEffect(() => {
    if (!schoolId) return;
    let active = true;
    setConflictsLoading(true);
    void (async () => {
      try {
        const { data, error: queryError } = await requireSupabase().rpc('get_academic_structure_conflicts', {
          target_school: schoolId,
          target_year: selectedYear || null,
        });
        if (queryError) throw queryError;
        if (active) setConflicts((data ?? []) as Issue[]);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not check academic structure.');
      } finally {
        if (active) setConflictsLoading(false);
      }
    })();
    return () => { active = false; };
  }, [schoolId, selectedYear, refreshKey]);

  useEffect(() => {
    if (!schoolId) return;
    let active = true;
    void (async () => {
      try {
        const { data, error: summaryError } = await requireSupabase().rpc('get_academic_planning_summary', {
          target_school: schoolId,
          target_year: selectedYear || null,
        });
        if (summaryError) throw summaryError;
        if (active) setSummary(data as Summary);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not refresh the planning summary.');
      }
    })();
    return () => { active = false; };
  }, [schoolId, selectedYear, refreshKey]);

  const sourceClasses = useMemo(() => classes.filter((item) => item.academic_year_id === promotionSource), [classes, promotionSource]);
  const targetClasses = useMemo(() => classes.filter((item) => item.academic_year_id === promotionTarget), [classes, promotionTarget]);

  useEffect(() => {
    setRoster([]);
    setAllocations({});
    setAllocationPreview(null);
    if (!schoolId || !promotionSource || !sourceClasses.length) return;
    let active = true;
    void (async () => {
      setRosterLoading(true);
      try {
        const ids = sourceClasses.map((item) => item.id);
        const all: Student[] = [];
        for (let offset = 0; ; offset += 500) {
          const { data, error: queryError } = await requireSupabase().from('students')
            .select('id,student_number,first_name,last_name,class_id')
            .eq('school_id', schoolId).eq('status', 'active').in('class_id', ids)
            .is('merged_into_student_id', null).order('last_name').range(offset, offset + 499);
          if (queryError) throw queryError;
          const batch = (data ?? []) as Student[];
          all.push(...batch);
          if (batch.length < 500) break;
        }
        if (active) {
          setRoster(all);
          setAllocations(Object.fromEntries(all.map((student) => {
            const oldClass = sourceClasses.find((item) => item.id === student.class_id);
            const matching = targetClasses.find((item) => item.grade_level_id && item.grade_level_id === oldClass?.grade_level_id)
              ?? targetClasses.find((item) => item.name === oldClass?.name);
            return [student.id, matching?.id ?? ''];
          })));
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load students for promotion.');
      } finally {
        if (active) setRosterLoading(false);
      }
    })();
    return () => { active = false; };
  }, [promotionSource, sourceClasses, schoolId, targetClasses]);

  const filteredCombinations = useMemo(() => {
    const needle = combinationQuery.trim().toLowerCase();
    return combinations.filter((item) => {
      const subjectNames = options.filter((option) => option.combination_id === item.id)
        .map((option) => subjects.find((subject) => subject.id === option.subject_id)?.name ?? '')
        .join(' ');
      return (combinationStatus === 'all' || item.status === combinationStatus)
        && `${item.name} ${item.description ?? ''} ${item.grade_level ?? ''} ${subjectNames}`.toLowerCase().includes(needle);
    });
  }, [combinations, options, subjects, combinationQuery, combinationStatus]);

  const currentYear = years.find((year) => year.is_current);
  const selectedYearRecord = years.find((year) => year.id === selectedYear);
  const selectedYearClasses = classes.filter((item) => item.academic_year_id === selectedYear);
  const selectedYearCombinations = combinations.filter((item) => item.status === 'active'
    && (item.academic_year_id === selectedYear || item.academic_year_id === null));

  function openCreate() {
    setDraft({ ...emptyDraft, yearId: selectedYear });
    setEditorOpen(true);
  }

  function openEdit(item: Combination) {
    setDraft({
      id: item.id,
      name: item.name,
      description: item.description ?? '',
      yearId: item.academic_year_id ?? '',
      gradeLevel: item.grade_level ?? '',
      rule: item.selection_rule,
      minimum: item.minimum_selections,
      maximum: item.maximum_selections ?? 0,
      status: item.status,
      options: Object.fromEntries(options.filter((option) => option.combination_id === item.id)
        .map((option) => [option.subject_id, option.is_required])),
    });
    setEditorOpen(true);
  }

  function toggleOption(subjectId: string) {
    setDraft((current) => {
      const next = { ...current.options };
      if (subjectId in next) delete next[subjectId];
      else next[subjectId] = current.rule === 'all_required';
      return { ...current, options: next };
    });
  }

  async function saveCombination(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schoolId) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const payload = Object.entries(draft.options).map(([subject_id, is_required]) => ({ subject_id, is_required }));
      const { error: saveError } = await requireSupabase().rpc('save_academic_subject_combination_v2', {
        target_school: schoolId,
        target_combination: draft.id || null,
        combination_name: draft.name,
        combination_description: draft.description,
        target_academic_year: draft.yearId || null,
        target_grade_level: draft.gradeLevel,
        target_selection_rule: draft.rule,
        target_minimum: draft.rule === 'choose_one' ? 1 : draft.minimum,
        target_maximum: draft.rule === 'choose_one' ? 1 : draft.maximum || null,
        target_status: draft.status,
        target_options: payload,
      });
      if (saveError) throw saveError;
      setEditorOpen(false);
      setSuccess(draft.id ? 'Subject combination updated.' : 'Subject combination created.');
      setRefreshKey((current) => current + 1);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save the subject combination.');
    } finally {
      setSaving(false);
    }
  }

  async function duplicateCombination(item: Combination) {
    if (!schoolId) return;
    const name = window.prompt('Name for the copied combination', `${item.name} copy`);
    if (!name?.trim()) return;
    setSaving(true);
    setError('');
    try {
      const { error: duplicateError } = await requireSupabase().rpc('duplicate_academic_subject_combination', {
        target_school: schoolId, target_combination: item.id, new_name: name.trim(),
      });
      if (duplicateError) throw duplicateError;
      setSuccess(`Created "${name.trim()}".`);
      setRefreshKey((current) => current + 1);
    } catch (duplicateError) {
      setError(duplicateError instanceof Error ? duplicateError.message : 'Could not duplicate the combination.');
    } finally {
      setSaving(false);
    }
  }

  async function archiveCombination(item: Combination) {
    if (!schoolId) return;
    setSaving(true);
    setError('');
    try {
      const payload = options.filter((option) => option.combination_id === item.id)
        .map((option) => ({ subject_id: option.subject_id, is_required: option.is_required }));
      const { error: archiveError } = await requireSupabase().rpc('save_academic_subject_combination_v2', {
        target_school: schoolId,
        target_combination: item.id,
        combination_name: item.name,
        combination_description: item.description ?? '',
        target_academic_year: item.academic_year_id,
        target_grade_level: item.grade_level ?? '',
        target_selection_rule: item.selection_rule,
        target_minimum: item.minimum_selections,
        target_maximum: item.maximum_selections,
        target_status: 'archived',
        target_options: payload,
      });
      if (archiveError) throw archiveError;
      setSuccess(`"${item.name}" was archived.`);
      setRefreshKey((current) => current + 1);
    } catch (archiveError) {
      setError(archiveError instanceof Error ? archiveError.message : 'Could not archive the combination.');
    } finally {
      setSaving(false);
    }
  }

  async function deleteCombination(item: Combination) {
    if (!schoolId || !window.confirm(`Delete "${item.name}"? This cannot be undone.`)) return;
    setSaving(true);
    setError('');
    try {
      const { error: deleteError } = await requireSupabase().rpc('delete_academic_subject_combination', {
        target_school: schoolId, target_combination: item.id,
      });
      if (deleteError) throw deleteError;
      setSuccess(`"${item.name}" was deleted.`);
      setRefreshKey((current) => current + 1);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Could not delete the combination.');
    } finally {
      setSaving(false);
    }
  }

  async function setCurrentYear(yearId: string) {
    if (!schoolId) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { error: updateError } = await requireSupabase().rpc('set_current_academic_year', { target_year: yearId });
      if (updateError) throw updateError;
      setSuccess(`${years.find((year) => year.id === yearId)?.name ?? 'Academic year'} is now current.`);
      setRefreshKey((current) => current + 1);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Could not set the current academic year.');
    } finally {
      setSaving(false);
    }
  }

  async function simulateRollover() {
    if (!schoolId || !sourceYear) return;
    setSaving(true);
    setError('');
    try {
      const { data, error: previewError } = await requireSupabase().rpc('simulate_academic_year_rollover', {
        target_school: schoolId, source_year: sourceYear, next_name: nextName.trim(),
        next_start: nextStart, next_end: nextEnd,
      });
      if (previewError) throw previewError;
      setRolloverPreview(data as RolloverPreview);
    } catch (previewError) {
      setError(previewError instanceof Error ? previewError.message : 'Could not simulate rollover.');
    } finally {
      setSaving(false);
    }
  }

  async function applyRollover() {
    if (!schoolId || !rolloverPreview || rolloverPreview.conflicts.length) return;
    setSaving(true);
    setError('');
    try {
      const { data, error: applyError } = await requireSupabase().rpc('apply_academic_year_rollover', {
        target_school: schoolId, source_year: sourceYear, next_name: nextName.trim(),
        next_start: nextStart, next_end: nextEnd,
      });
      if (applyError) throw applyError;
      setCreatedYearId(data as string);
      setPromotionTarget(data as string);
      setSuccess(`${nextName.trim()} was created with classes, terms, assignments, and subject combinations.`);
      setRolloverPreview(null);
      setRefreshKey((current) => current + 1);
    } catch (applyError) {
      setError(applyError instanceof Error ? applyError.message : 'Could not apply rollover.');
    } finally {
      setSaving(false);
    }
  }

  function allocationPayload() {
    return roster.flatMap((student) => allocations[student.id]
      ? [{ student_id: student.id, class_id: allocations[student.id] }]
      : []);
  }

  async function previewAllocations() {
    if (!schoolId || !promotionSource || !promotionTarget) return;
    setSaving(true);
    setError('');
    try {
      const { data, error: previewError } = await requireSupabase().rpc('preview_student_class_allocations', {
        target_school: schoolId, source_year: promotionSource,
        destination_year: promotionTarget, allocations: allocationPayload(),
      });
      if (previewError) throw previewError;
      setAllocationPreview(data as { student_count: number; conflicts: Issue[] });
    } catch (previewError) {
      setError(previewError instanceof Error ? previewError.message : 'Could not validate allocations.');
    } finally {
      setSaving(false);
    }
  }

  async function applyAllocations() {
    if (!schoolId || !allocationPreview || allocationPreview.conflicts.length) return;
    setSaving(true);
    setError('');
    try {
      const { data, error: applyError } = await requireSupabase().rpc('apply_student_class_allocations', {
        target_school: schoolId, source_year: promotionSource,
        destination_year: promotionTarget, allocations: allocationPayload(),
      });
      if (applyError) throw applyError;
      setSuccess(`${data as number} student allocations applied.`);
      setAllocationPreview(null);
      setRefreshKey((current) => current + 1);
    } catch (applyError) {
      setError(applyError instanceof Error ? applyError.message : 'Could not apply allocations.');
    } finally {
      setSaving(false);
    }
  }

  const selectedSubjectCount = Object.keys(draft.options).length;
  const combinationValid = draft.name.trim().length >= 2 && selectedSubjectCount > 0
    && (draft.rule !== 'choose_many'
      || (draft.minimum <= selectedSubjectCount && (!draft.maximum || (draft.maximum >= draft.minimum && draft.maximum <= selectedSubjectCount))));

  if (!schoolId) return <ErrorState message="Select a school before opening academic planning." />;
  if (!canManage) return <ErrorState message="Only school administrators and academic coordinators can manage academic planning." />;

  return (
    <div className="page-stack academic-planning-page">
      <header className="page-heading academic-planning-heading">
        <div><span className="eyebrow">{activeMembership?.school.name}</span><h1>Academic planning</h1><p>Shape the next academic year, define subject pathways, and move students with confidence.</p></div>
        <button className="button button-quiet" type="button" onClick={() => setRefreshKey((value) => value + 1)} disabled={loading}><RefreshCw size={15} />Refresh</button>
      </header>

      {error && <ErrorState message={error} />}
      {success && <SuccessMessage message={success} />}

      <nav className="academic-planning-tabs" aria-label="Academic planning sections">
        {tabs.map((item) => {
          const Icon = item.icon;
          return <button type="button" key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)}><Icon size={16} />{item.label}</button>;
        })}
      </nav>

      {loading ? <LoadingState label="Loading academic planning…" /> : (
        <>
          {tab === 'overview' && (
            <div className="academic-planning-overview">
              <section className="academic-year-hero">
                <div>
                  <span className="eyebrow">Current academic year</span>
                  <h2>{currentYear?.name ?? 'No current year'}</h2>
                  <p>{currentYear ? `${dateLabel(currentYear.start_date)} – ${dateLabel(currentYear.end_date)}` : 'Set a current year in Academic calendar.'}</p>
                </div>
                <div className="academic-year-hero-actions">
                  <button className="button button-primary" type="button" onClick={() => setTab('rollover')}><CalendarRange size={16} />Plan next year</button>
                  <button className="button button-quiet" type="button" onClick={() => setTab('combinations')}><Plus size={16} />Add combination</button>
                </div>
              </section>

              <section className="academic-planning-metrics" aria-label="Planning metrics">
                <article><span><CalendarRange size={18} /></span><div><small>Academic years</small><strong>{summary?.academic_years ?? years.length}</strong></div></article>
                <article><span><GraduationCap size={18} /></span><div><small>Classes</small><strong>{summary?.classes ?? classes.length}</strong></div></article>
                <article><span><Users size={18} /></span><div><small>Active students</small><strong>{summary?.active_students ?? 0}</strong></div></article>
                <article><span><BookOpenCheck size={18} /></span><div><small>Active combinations</small><strong>{summary?.active_combinations ?? 0}</strong></div></article>
              </section>

              <div className="academic-overview-grid">
                <section className="academic-panel">
                  <div className="academic-panel-heading"><div><span className="eyebrow">Year readiness</span><h2>{selectedYearRecord?.name ?? 'Select a year'}</h2></div><div className="academic-year-selector"><label><span>Academic year</span><select value={selectedYear} onChange={(event) => setSelectedYear(event.target.value)}>{years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}</select></label>{selectedYearRecord && !selectedYearRecord.is_current && <button className="button button-quiet" type="button" onClick={() => void setCurrentYear(selectedYearRecord.id)} disabled={saving}>Set current</button>}</div></div>
                  <div className="academic-readiness-grid">
                    <div><span>Classes</span><strong>{selectedYearClasses.length}</strong><small>{selectedYearClasses.filter((item) => item.capacity).length} with capacity limits</small></div>
                    <div><span>Subject pathways</span><strong>{selectedYearCombinations.length}</strong><small>{selectedYearCombinations.filter((item) => item.grade_level).length} grade-specific</small></div>
                    <div><span>Unassigned students</span><strong>{summary?.unassigned_students ?? 0}</strong><small>Across the school</small></div>
                  </div>
                  <div className={`academic-health ${conflicts.length ? 'has-issues' : ''}`}>
                    {conflictsLoading ? <span>Checking structure…</span> : conflicts.length
                      ? <><AlertTriangle size={18} /><span><strong>{conflicts.length} structure issue{conflicts.length === 1 ? '' : 's'}</strong><small>Review conflicts before publishing the year.</small></span><button type="button" onClick={() => setTab('overview')}>Review</button></>
                      : <><Check size={18} /><span><strong>Structure looks ready</strong><small>No class capacity or subject allocation conflicts.</small></span></>}
                  </div>
                </section>

                <section className="academic-panel">
                  <div className="academic-panel-heading"><div><span className="eyebrow">Next actions</span><h2>Planning checklist</h2></div></div>
                  <div className="academic-checklist">
                    <button type="button" onClick={() => setTab('combinations')}><span>1</span><div><strong>Define subject pathways</strong><small>Required subjects and optional choices</small></div><ArrowRight size={16} /></button>
                    <button type="button" onClick={() => setTab('rollover')}><span>2</span><div><strong>Create the next year</strong><small>Copy classes, terms, and assignments</small></div><ArrowRight size={16} /></button>
                    <button type="button" onClick={() => setTab('promotion')}><span>3</span><div><strong>Allocate students</strong><small>Review capacity before applying</small></div><ArrowRight size={16} /></button>
                  </div>
                </section>
              </div>

              <section className="academic-panel">
                <div className="academic-panel-heading"><div><span className="eyebrow">Validation</span><h2>Academic structure conflicts</h2></div><span className={`academic-count ${conflicts.length ? 'warning' : ''}`}>{conflicts.length}</span></div>
                {conflictsLoading ? <LoadingState label="Checking academic structure…" /> : conflicts.length
                  ? <div className="academic-conflict-list">{conflicts.map((issue, index) => <article key={`${issue.type}-${issue.class_id ?? index}`}><AlertTriangle size={16} /><span><strong>{issue.type.replace(/_/g, ' ')}</strong><small>{issue.message}</small></span><em>{issue.severity ?? 'warning'}</em></article>)}</div>
                  : <div className="academic-empty-success"><Check size={18} /><div><strong>No conflicts found</strong><span>Class capacities and required subject coverage are aligned.</span></div></div>}
              </section>
            </div>
          )}

          {tab === 'combinations' && (
            <section className="academic-panel academic-combinations-panel">
              <div className="academic-panel-heading academic-combinations-heading">
                <div><span className="eyebrow">Curriculum pathways</span><h2>Subject combinations</h2><p>Define what students must take and what they can choose.</p></div>
                <button className="button button-primary" type="button" onClick={openCreate}><Plus size={16} />New combination</button>
              </div>
              <div className="academic-list-toolbar">
                <label className="academic-search"><Search size={16} /><input value={combinationQuery} onChange={(event) => setCombinationQuery(event.target.value)} placeholder="Search combinations or subjects" /></label>
                <label><span>Status</span><select value={combinationStatus} onChange={(event) => setCombinationStatus(event.target.value as typeof combinationStatus)}><option value="active">Active</option><option value="archived">Archived</option><option value="all">All statuses</option></select></label>
              </div>
              {filteredCombinations.length === 0 ? <EmptyState title="No combinations found" detail="Create a subject combination to define a curriculum pathway." /> : (
                <div className="academic-combination-grid">
                  {filteredCombinations.map((item) => {
                    const itemOptions = options.filter((option) => option.combination_id === item.id);
                    const year = years.find((candidate) => candidate.id === item.academic_year_id);
                    return <article className="academic-combination-card" key={item.id}>
                      <div className="academic-combination-card-head"><span className={`academic-status ${item.status}`}>{item.status}</span><div><button className="icon-button" type="button" onClick={() => void duplicateCombination(item)} aria-label={`Duplicate ${item.name}`}><Copy size={15} /></button><button className="icon-button" type="button" onClick={() => openEdit(item)} aria-label={`Edit ${item.name}`}><Settings2 size={15} /></button></div></div>
                      <h3>{item.name}</h3>
                      <p>{item.description || 'No description added.'}</p>
                      <div className="academic-combination-facts"><span>{item.grade_level || 'All grades'}</span><span>{year?.name ?? 'All years'}</span><span>{item.selection_rule.replace(/_/g, ' ')}</span></div>
                      <div className="academic-combination-subjects">{itemOptions.slice(0, 5).map((option) => <span key={option.subject_id}>{subjects.find((subject) => subject.id === option.subject_id)?.name ?? 'Subject'}{option.is_required ? ' · required' : ''}</span>)}
                        {itemOptions.length > 5 && <span>+{itemOptions.length - 5} more</span>}
                      </div>
                      <footer><span>{itemOptions.length} subjects</span>{item.status === 'active' ? <button type="button" onClick={() => void archiveCombination(item)} disabled={saving}><Archive size={14} />Archive</button> : <button type="button" className="danger" onClick={() => void deleteCombination(item)} disabled={saving}><Trash2 size={14} />Delete</button>}</footer>
                    </article>;
                  })}
                </div>
              )}
            </section>
          )}

          {tab === 'rollover' && (
            <div className="academic-workflow-grid">
              <section className="academic-panel">
                <div className="academic-panel-heading"><div><span className="eyebrow">Year setup</span><h2>Create the next academic year</h2><p>Preview every change before the year is created.</p></div></div>
                <div className="academic-form-grid">
                  <label className="field"><span>Copy from</span><select value={sourceYear} onChange={(event) => { setSourceYear(event.target.value); setRolloverPreview(null); }}><option value="">Select source year</option>{years.map((year) => <option key={year.id} value={year.id}>{year.name}{year.is_current ? ' · Current' : ''}</option>)}</select></label>
                  <label className="field"><span>New year name</span><input value={nextName} maxLength={100} onChange={(event) => { setNextName(event.target.value); setRolloverPreview(null); }} placeholder="e.g. 2027–2028" /></label>
                  <label className="field"><span>Start date</span><input type="date" value={nextStart} onChange={(event) => { setNextStart(event.target.value); setRolloverPreview(null); }} /></label>
                  <label className="field"><span>End date</span><input type="date" value={nextEnd} onChange={(event) => { setNextEnd(event.target.value); setRolloverPreview(null); }} /></label>
                </div>
                <button className="button button-primary" type="button" onClick={() => void simulateRollover()} disabled={saving || !sourceYear || !nextName.trim() || !nextStart || !nextEnd}><CalendarRange size={16} />Preview rollover</button>
              </section>
              <aside className="academic-panel academic-rollover-summary">
                <span className="eyebrow">What will be copied</span>
                <div><Check size={16} /><span><strong>Classes and structure</strong><small>Grades, rooms, capacity, and academic-year links</small></span></div>
                <div><Check size={16} /><span><strong>Academic assignments</strong><small>Class subjects and teacher assignments</small></span></div>
                <div><Check size={16} /><span><strong>Terms and pathways</strong><small>Term dates and active subject combinations</small></span></div>
                <div><AlertTriangle size={16} /><span><strong>Students stay in place</strong><small>Promotion is a separate, reviewed step</small></span></div>
              </aside>
              {rolloverPreview && <section className="academic-panel academic-preview-wide">
                <div className="academic-panel-heading"><div><span className="eyebrow">Rollover preview</span><h2>{rolloverPreview.name}</h2></div><span className={`academic-count ${rolloverPreview.conflicts.length ? 'warning' : ''}`}>{rolloverPreview.conflicts.length} issues</span></div>
                <div className="academic-preview-metrics"><span><strong>{rolloverPreview.classes_to_copy}</strong>classes</span><span><strong>{rolloverPreview.terms_to_copy}</strong>terms</span><span><strong>{rolloverPreview.students_to_promote}</strong>students to allocate</span></div>
                {rolloverPreview.conflicts.length ? <div className="academic-conflict-list">{rolloverPreview.conflicts.map((issue, index) => <article key={`${issue.type}-${index}`}><AlertTriangle size={16} /><span><strong>{issue.type.replace(/_/g, ' ')}</strong><small>{issue.message}</small></span></article>)}</div> : <div className="academic-empty-success"><Check size={18} /><div><strong>Ready to create</strong><span>No rollover conflicts were detected.</span></div></div>}
                <button className="button button-primary" type="button" onClick={() => void applyRollover()} disabled={saving || rolloverPreview.conflicts.length > 0}>Create academic year</button>
              </section>}
            </div>
          )}

          {tab === 'promotion' && (
            <div className="academic-workflow-grid">
              <section className="academic-panel academic-promotion-settings">
                <div className="academic-panel-heading"><div><span className="eyebrow">Student movement</span><h2>Promotion and class allocation</h2><p>Review every destination before changing a student’s class.</p></div></div>
                <div className="academic-form-grid">
                  <label className="field"><span>From academic year</span><select value={promotionSource} onChange={(event) => setPromotionSource(event.target.value)}><option value="">Select source year</option>{years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}</select></label>
                  <label className="field"><span>To academic year</span><select value={promotionTarget} onChange={(event) => { setPromotionTarget(event.target.value); setAllocationPreview(null); }}><option value="">Select target year</option>{years.map((year) => <option key={year.id} value={year.id}>{year.name}{createdYearId === year.id ? ' · Newly created' : ''}</option>)}</select></label>
                </div>
                {promotionSource && promotionTarget && <div className="academic-promotion-summary"><span><strong>{roster.length}</strong>active students</span><span><strong>{targetClasses.length}</strong>destination classes</span><span><strong>{Object.values(allocations).filter(Boolean).length}</strong>allocated</span></div>}
              </section>
              {rosterLoading ? <LoadingState label="Loading active students…" /> : promotionSource && promotionTarget ? roster.length ? (
                <section className="academic-panel academic-roster-panel">
                  <div className="academic-panel-heading"><div><span className="eyebrow">Allocation review</span><h2>Student destinations</h2></div><span className="academic-count">{roster.length}</span></div>
                  <div className="academic-roster-list">{roster.map((student) => <label key={student.id}>
                    <span><strong>{student.first_name} {student.last_name}</strong><small>{student.student_number} · from {sourceClasses.find((item) => item.id === student.class_id)?.name ?? 'unassigned'}</small></span>
                    <select aria-label={`Destination for ${student.first_name} ${student.last_name}`} value={allocations[student.id] ?? ''} onChange={(event) => { setAllocations((current) => ({ ...current, [student.id]: event.target.value })); setAllocationPreview(null); }}>
                      <option value="">Do not allocate</option>{targetClasses.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}{schoolClass.capacity ? ` · ${schoolClass.capacity} capacity` : ''}</option>)}
                    </select>
                  </label>)}</div>
                  <div className="academic-form-actions"><button className="button button-quiet" type="button" onClick={() => void previewAllocations()} disabled={saving || !targetClasses.length}>Validate allocations</button>{allocationPreview && <button className="button button-primary" type="button" onClick={() => void applyAllocations()} disabled={saving || allocationPreview.conflicts.length > 0}><Users size={15} />Apply {allocationPreview.student_count}</button>}</div>
                  {allocationPreview && (allocationPreview.conflicts.length ? <div className="academic-conflict-list">{allocationPreview.conflicts.map((issue, index) => <article key={`${issue.type}-${index}`}><AlertTriangle size={16} /><span><strong>{issue.type.replace(/_/g, ' ')}</strong><small>{issue.message}</small></span></article>)}</div> : <div className="academic-empty-success"><Check size={18} /><div><strong>Allocations validated</strong><span>No capacity or roster conflicts were found.</span></div></div>)}
                </section>
              ) : <section className="academic-panel"><EmptyState title="No active students to promote" detail="The selected source year has no active student roster." /></section> : <section className="academic-panel"><EmptyState title="Choose two academic years" detail="Select a source year and destination year to review student allocations." /></section>}
            </div>
          )}
        </>
      )}

      {editorOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setEditorOpen(false); }}>
        <section className="modal-card academic-combination-modal" role="dialog" aria-modal="true" aria-labelledby="combination-modal-title">
          <div className="modal-heading"><div><span className="eyebrow">{draft.id ? 'Update pathway' : 'Create pathway'}</span><h2 id="combination-modal-title">{draft.id ? 'Edit subject combination' : 'New subject combination'}</h2></div><button className="icon-button" type="button" onClick={() => setEditorOpen(false)} disabled={saving} aria-label="Close dialog"><ChevronDown size={18} /></button></div>
          <form className="academic-combination-editor" onSubmit={saveCombination}>
            <div className="form-row"><label className="field"><span>Combination name</span><input required maxLength={120} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="e.g. Senior science pathway" /></label><label className="field"><span>Grade level</span><input maxLength={60} value={draft.gradeLevel} onChange={(event) => setDraft({ ...draft, gradeLevel: event.target.value })} placeholder="e.g. Grade 10" /></label></div>
            <label className="field"><span>Description</span><textarea maxLength={500} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="Explain the purpose of this subject pathway." /></label>
            <div className="form-row"><label className="field"><span>Academic year</span><select value={draft.yearId} onChange={(event) => setDraft({ ...draft, yearId: event.target.value })}><option value="">All years</option>{years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}</select></label><label className="field"><span>Status</span><select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as Combination['status'] })}><option value="active">Active</option><option value="archived">Archived</option></select></label></div>
            <label className="field"><span>Selection rule</span><select value={draft.rule} onChange={(event) => { const rule = event.target.value as Combination['selection_rule']; setDraft({ ...draft, rule, minimum: rule === 'choose_one' ? 1 : draft.minimum, maximum: rule === 'choose_one' ? 1 : draft.maximum }); }}><option value="all_required">All listed subjects required</option><option value="choose_one">Choose exactly one</option><option value="choose_many">Choose a number of subjects</option></select></label>
            {draft.rule === 'choose_many' && <div className="form-row"><label className="field"><span>Minimum choices</span><input type="number" min={0} max={100} value={draft.minimum} onChange={(event) => setDraft({ ...draft, minimum: Number(event.target.value) })} /></label><label className="field"><span>Maximum choices</span><input type="number" min={1} max={100} value={draft.maximum || ''} onChange={(event) => setDraft({ ...draft, maximum: Number(event.target.value) })} /></label></div>}
            <fieldset className="academic-subject-picker"><legend>Subjects <span>{selectedSubjectCount} selected</span></legend><p>Choose the subjects available in this pathway.</p><div>{subjects.map((subject) => <label key={subject.id}><input type="checkbox" checked={subject.id in draft.options} onChange={() => toggleOption(subject.id)} /><span><strong>{subject.name}</strong><small>{subject.code || 'No code'}</small></span>{subject.id in draft.options && draft.rule !== 'all_required' && <label className="academic-required-option"><input type="checkbox" checked={draft.options[subject.id]} onChange={(event) => setDraft({ ...draft, options: { ...draft.options, [subject.id]: event.target.checked } })} />Required</label>}</label>)}</div></fieldset>
            <div className="modal-actions"><button className="button button-quiet" type="button" onClick={() => setEditorOpen(false)} disabled={saving}>Cancel</button><button className="button button-primary" type="submit" disabled={saving || !combinationValid}>{saving ? 'Saving…' : draft.id ? 'Save changes' : 'Create combination'}</button></div>
          </form>
        </section>
      </div>}
    </div>
  );
}
