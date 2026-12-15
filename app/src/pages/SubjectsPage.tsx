import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Archive, BookOpen, Check, ChevronRight, GraduationCap, Pencil, Plus, Search, Users, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback';
import type { Subject } from '../types/database';

type Department = { id: string; name: string };
type SchoolClass = { id: string; name: string; grade_level: string | null };
type Teacher = { id: string; first_name: string; last_name: string; status: string };
type Assignment = { subject_id: string; class_id?: string; teacher_id?: string };
type SubjectStatus = 'active' | 'archived';
type SubjectDraft = {
  name: string;
  code: string;
  description: string;
  department_id: string;
  status: SubjectStatus;
  class_ids: string[];
  teacher_ids: string[];
};

const emptyDraft: SubjectDraft = {
  name: '',
  code: '',
  description: '',
  department_id: '',
  status: 'active',
  class_ids: [],
  teacher_ids: [],
};

function subjectInitials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
}

export function SubjectsPage() {
  const { activeMembership, user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [classAssignments, setClassAssignments] = useState<Assignment[]>([]);
  const [teacherAssignments, setTeacherAssignments] = useState<Assignment[]>([]);
  const [isHeadOfDepartment, setIsHeadOfDepartment] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [query, setQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SubjectStatus>('active');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [draft, setDraft] = useState<SubjectDraft>(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');

  const role = activeMembership?.role;
  const canManage = role === 'school_admin' || role === 'system_admin' || role === 'academic_coordinator';
  const canManageSubjects = canManage || isHeadOfDepartment;

  const loadSubjects = useCallback(async () => {
    if (!activeMembership) return;
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const schoolId = activeMembership.school_id;
      const [subjectResult, departmentResult, classResult, teacherResult, classAssignmentResult, teacherAssignmentResult] = await Promise.all([
        client.from('subjects').select('id,school_id,name,code,description,department_id,status,created_at').eq('school_id', schoolId).order('name'),
        client.from('school_departments').select('id,name').eq('school_id', schoolId).order('name'),
        client.from('school_classes').select('id,name,grade_level').eq('school_id', schoolId).order('name'),
        client.from('teacher_profiles').select('id,first_name,last_name,status').eq('school_id', schoolId).order('last_name'),
        client.from('class_subjects').select('subject_id,class_id').eq('school_id', schoolId),
        client.from('teacher_subjects').select('subject_id,teacher_id').eq('school_id', schoolId),
      ]);
      const failed = [subjectResult, departmentResult, classResult, teacherResult, classAssignmentResult, teacherAssignmentResult].find((result) => result.error);
      if (failed?.error) throw failed.error;

      const loadedSubjects = (subjectResult.data ?? []) as Subject[];
      const loadedDepartments = (departmentResult.data ?? []) as Department[];
      setSubjects(loadedSubjects);
      setDepartments(loadedDepartments);
      setClasses((classResult.data ?? []) as SchoolClass[]);
      setTeachers((teacherResult.data ?? []) as Teacher[]);
      setClassAssignments((classAssignmentResult.data ?? []) as Assignment[]);
      setTeacherAssignments((teacherAssignmentResult.data ?? []) as Assignment[]);

      if (role === 'teacher' && user?.id) {
        const { data: teacherRows, error: teacherError } = await client.from('teacher_profiles').select('id').eq('school_id', schoolId).eq('profile_id', user.id);
        if (teacherError) throw teacherError;
        const teacherIds = (teacherRows ?? []).map((teacher) => teacher.id);
        if (!teacherIds.length) {
          setIsHeadOfDepartment(false);
          setDepartments([]);
        } else {
          const { data: responsibilityRows, error: responsibilityError } = await client.from('teacher_responsibilities')
            .select('department_id').eq('school_id', schoolId).eq('responsibility_type', 'head_of_department').in('teacher_id', teacherIds);
          if (responsibilityError) throw responsibilityError;
          const ownedDepartmentIds = new Set((responsibilityRows ?? []).flatMap((item) => item.department_id ? [item.department_id] : []));
          setIsHeadOfDepartment(ownedDepartmentIds.size > 0);
          setDepartments(loadedDepartments.filter((department) => ownedDepartmentIds.has(department.id)));
        }
      } else {
        setIsHeadOfDepartment(false);
      }
      setSelectedId((current) => current && loadedSubjects.some((subject) => subject.id === current)
        ? current
        : loadedSubjects.find((subject) => subject.status === 'active')?.id ?? loadedSubjects[0]?.id ?? '');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load subjects.');
    } finally {
      setLoading(false);
    }
  }, [activeMembership, role, user?.id]);

  useEffect(() => { void loadSubjects(); }, [loadSubjects]);

  useEffect(() => {
    const recordId = searchParams.get('commandRecord');
    if (recordId && subjects.some((subject) => subject.id === recordId)) setSelectedId(recordId);
    if (searchParams.get('command') === 'create' && canManageSubjects) {
      openCreate();
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        next.delete('command');
        return next;
      }, { replace: true });
    }
  }, [searchParams, subjects, canManageSubjects, setSearchParams]);

  const filteredSubjects = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return subjects.filter((subject) => {
      const departmentName = departments.find((department) => department.id === subject.department_id)?.name ?? '';
      const matchesText = `${subject.name} ${subject.code ?? ''} ${subject.description ?? ''} ${departmentName}`.toLowerCase().includes(needle);
      const matchesDepartment = departmentFilter === 'all' || subject.department_id === departmentFilter;
      const matchesStatus = statusFilter === 'all' || subject.status === statusFilter;
      return matchesText && matchesDepartment && matchesStatus;
    });
  }, [subjects, departments, query, departmentFilter, statusFilter]);

  const selectedSubject = subjects.find((subject) => subject.id === selectedId) ?? null;
  const activeCount = subjects.filter((subject) => subject.status === 'active').length;
  const activeSubjectIds = new Set(subjects.filter((subject) => subject.status === 'active').map((subject) => subject.id));
  const assignedClassCount = new Set(classAssignments.filter((assignment) => activeSubjectIds.has(assignment.subject_id)).map((assignment) => assignment.class_id)).size;
  const assignedTeacherCount = new Set(teacherAssignments.filter((assignment) => activeSubjectIds.has(assignment.subject_id)).map((assignment) => assignment.teacher_id)).size;

  function openCreate() {
    setEditingSubject(null);
    setDraft({ ...emptyDraft, department_id: departments[0]?.id ?? '' });
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(subject: Subject) {
    setEditingSubject(subject);
    setDraft({
      name: subject.name,
      code: subject.code ?? '',
      description: subject.description ?? '',
      department_id: subject.department_id ?? '',
      status: subject.status,
      class_ids: classAssignments.filter((assignment) => assignment.subject_id === subject.id).map((assignment) => assignment.class_id ?? ''),
      teacher_ids: teacherAssignments.filter((assignment) => assignment.subject_id === subject.id).map((assignment) => assignment.teacher_id ?? ''),
    });
    setFormError('');
    setModalOpen(true);
  }

  function toggleDraftList(field: 'class_ids' | 'teacher_ids', id: string) {
    setDraft((current) => ({
      ...current,
      [field]: current[field].includes(id) ? current[field].filter((item) => item !== id) : [...current[field], id],
    }));
  }

  async function saveSubject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeMembership) return;
    setSaving(true);
    setFormError('');
    setNotice('');
    try {
      const { data, error: saveError } = await requireSupabase().rpc('save_subject_workspace', {
        target_subject: editingSubject?.id ?? null,
        target_school: activeMembership.school_id,
        target_name: draft.name,
        target_code: draft.code,
        target_description: draft.description,
        target_department: draft.department_id || null,
        target_status: draft.status,
        target_classes: draft.class_ids,
        target_teachers: draft.teacher_ids,
      }).single();
      if (saveError) throw saveError;
      if (!data) throw new Error('The subject was saved but no record was returned.');
      setModalOpen(false);
      setNotice(editingSubject ? 'Subject details and assignments updated.' : 'Subject created and ready to use.');
      await loadSubjects();
    } catch (saveError) {
      setFormError(saveError instanceof Error ? saveError.message : 'Could not save the subject.');
    } finally {
      setSaving(false);
    }
  }

  async function archiveSubject(subject: Subject) {
    if (!activeMembership || !canManage) return;
    setNotice('');
    setError('');
    try {
      const { error: archiveError } = await requireSupabase().rpc('save_subject_workspace', {
        target_subject: subject.id,
        target_school: activeMembership.school_id,
        target_name: subject.name,
        target_code: subject.code ?? '',
        target_description: subject.description ?? '',
        target_department: subject.department_id ?? null,
        target_status: 'archived',
        target_classes: classAssignments.filter((assignment) => assignment.subject_id === subject.id).map((assignment) => assignment.class_id ?? ''),
        target_teachers: teacherAssignments.filter((assignment) => assignment.subject_id === subject.id).map((assignment) => assignment.teacher_id ?? ''),
      });
      if (archiveError) throw archiveError;
      setNotice(`${subject.name} was archived.`);
      await loadSubjects();
    } catch (archiveError) {
      setError(archiveError instanceof Error ? archiveError.message : 'Could not archive the subject.');
    }
  }

  const subjectClasses = (subjectId: string) => classAssignments
    .filter((assignment) => assignment.subject_id === subjectId)
    .map((assignment) => classes.find((schoolClass) => schoolClass.id === assignment.class_id))
    .filter((schoolClass): schoolClass is SchoolClass => Boolean(schoolClass));
  const subjectTeachers = (subjectId: string) => teacherAssignments
    .filter((assignment) => assignment.subject_id === subjectId)
    .map((assignment) => teachers.find((teacher) => teacher.id === assignment.teacher_id))
    .filter((teacher): teacher is Teacher => Boolean(teacher));

  return (
    <div className="page-stack subjects-page">
      <header className="page-heading subjects-heading">
        <div>
          <span className="eyebrow">{activeMembership?.school.name}</span>
          <h1>Subjects</h1>
          <p>Build your curriculum catalogue and control which classes and teachers use each subject.</p>
        </div>
        {canManageSubjects && <button className="button button-primary" type="button" onClick={openCreate}><Plus size={17} />Add subject</button>}
      </header>

      {notice && <p className="inline-success subjects-notice" role="status"><Check size={15} />{notice}</p>}
      {error && <ErrorState message={error} />}

      <section className="subjects-stat-grid" aria-label="Subjects overview">
        <article className="subjects-stat-card"><span className="subjects-stat-icon"><BookOpen size={19} /></span><div><small>Active subjects</small><strong>{activeCount}</strong></div></article>
        <article className="subjects-stat-card"><span className="subjects-stat-icon"><GraduationCap size={19} /></span><div><small>Class coverage</small><strong>{assignedClassCount}<em> / {classes.length}</em></strong></div></article>
        <article className="subjects-stat-card"><span className="subjects-stat-icon"><Users size={19} /></span><div><small>Assigned teachers</small><strong>{assignedTeacherCount}<em> / {teachers.length}</em></strong></div></article>
      </section>

      <section className="subjects-workspace">
        <div className="subjects-list-panel">
          <div className="subjects-toolbar">
            <label className="subjects-search"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search subjects, codes or departments" aria-label="Search subjects" /></label>
            <div className="subjects-filter-row">
              <label><span>Department</span><select value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)}><option value="all">All departments</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
              <label><span>Status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as 'all' | SubjectStatus)}><option value="active">Active</option><option value="archived">Archived</option><option value="all">All statuses</option></select></label>
            </div>
          </div>
          {loading ? <LoadingState label="Loading subjects…" /> : filteredSubjects.length === 0 ? <EmptyState title={query || departmentFilter !== 'all' ? 'No subjects match' : 'No subjects yet'} detail={canManageSubjects ? 'Create a subject to define its curriculum coverage.' : 'Subjects added by your school will appear here.'} /> : (
            <div className="subjects-list" role="list">
              {filteredSubjects.map((subject) => {
                const department = departments.find((item) => item.id === subject.department_id);
                const subjectClassCount = subjectClasses(subject.id).length;
                const subjectTeacherCount = subjectTeachers(subject.id).length;
                return (
                  <button className={`subjects-list-item${selectedId === subject.id ? ' selected' : ''}`} type="button" key={subject.id} onClick={() => setSelectedId(subject.id)} role="listitem">
                    <span className={`subjects-avatar subjects-avatar-${(subject.code?.charCodeAt(0) ?? 0) % 4}`}>{subjectInitials(subject.name)}</span>
                    <span className="subjects-list-copy"><strong>{subject.name}</strong><small>{subject.code || 'No code'} · {department?.name || 'Unassigned department'}</small><span><em>{subjectClassCount} classes</em><em>{subjectTeacherCount} teachers</em></span></span>
                    <span className={`status-pill ${subject.status === 'active' ? 'status-active' : 'status-muted'}`}>{subject.status}</span>
                    <ChevronRight size={16} />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <aside className="subjects-detail-panel" aria-label="Selected subject details">
          {!selectedSubject ? <EmptyState title="Choose a subject" detail="Select a subject to review its curriculum coverage." /> : (
            <>
              <div className="subjects-detail-head">
                <span className={`subjects-avatar subjects-avatar-large subjects-avatar-${(selectedSubject.code?.charCodeAt(0) ?? 0) % 4}`}>{subjectInitials(selectedSubject.name)}</span>
                <div><span className={`status-pill ${selectedSubject.status === 'active' ? 'status-active' : 'status-muted'}`}>{selectedSubject.status}</span><h2>{selectedSubject.name}</h2><p>{selectedSubject.code || 'No subject code'}</p></div>
              </div>
              {selectedSubject.description && <p className="subjects-description">{selectedSubject.description}</p>}
              <dl className="subjects-meta">
                <div><dt>Department</dt><dd>{departments.find((department) => department.id === selectedSubject.department_id)?.name ?? 'Not assigned'}</dd></div>
                <div><dt>Created</dt><dd>{new Date(selectedSubject.created_at).toLocaleDateString()}</dd></div>
              </dl>
              <div className="subjects-coverage">
                <div className="subjects-section-heading"><h3>Classes</h3><span>{subjectClasses(selectedSubject.id).length}</span></div>
                {subjectClasses(selectedSubject.id).length ? <div className="subjects-chip-list">{subjectClasses(selectedSubject.id).map((schoolClass) => <span key={schoolClass.id}>{schoolClass.name}</span>)}</div> : <p>No classes assigned yet.</p>}
              </div>
              <div className="subjects-coverage">
                <div className="subjects-section-heading"><h3>Teachers</h3><span>{subjectTeachers(selectedSubject.id).length}</span></div>
                {subjectTeachers(selectedSubject.id).length ? <div className="subjects-teacher-list">{subjectTeachers(selectedSubject.id).map((teacher) => <span key={teacher.id}><b>{teacher.first_name.slice(0, 1)}{teacher.last_name.slice(0, 1)}</b>{teacher.first_name} {teacher.last_name}</span>)}</div> : <p>No teachers assigned yet.</p>}
              </div>
              {canManageSubjects && <div className="subjects-detail-actions">
                <button className="button button-primary" type="button" onClick={() => openEdit(selectedSubject)}><Pencil size={15} />Edit subject</button>
                {canManage && selectedSubject.status === 'active' && <button className="button button-quiet" type="button" onClick={() => void archiveSubject(selectedSubject)}><Archive size={15} />Archive</button>}
              </div>}
            </>
          )}
        </aside>
      </section>

      {modalOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setModalOpen(false); }}>
        <section className="modal-card subjects-modal" role="dialog" aria-modal="true" aria-labelledby="subject-modal-title">
          <div className="modal-heading"><div><span className="eyebrow">{editingSubject ? 'Update catalogue record' : 'Create catalogue record'}</span><h2 id="subject-modal-title">{editingSubject ? 'Edit subject' : 'Add subject'}</h2></div><button className="icon-button" type="button" onClick={() => setModalOpen(false)} disabled={saving} aria-label="Close dialog"><X size={19} /></button></div>
          <form className="modal-form subjects-form" onSubmit={saveSubject}>
            <div className="form-row">
              <label className="field"><span>Subject name</span><input required minLength={2} maxLength={100} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="e.g. Mathematics" /></label>
              <label className="field"><span>Subject code</span><input maxLength={20} value={draft.code} onChange={(event) => setDraft({ ...draft, code: event.target.value })} placeholder="MATH" /></label>
            </div>
            <label className="field"><span>Description <small>(optional)</small></span><textarea maxLength={500} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="Describe the scope and outcomes of this subject." /></label>
            <div className="form-row">
              <label className="field"><span>Department</span><select value={draft.department_id} onChange={(event) => setDraft({ ...draft, department_id: event.target.value })}><option value="">Not assigned</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
              <label className="field"><span>Status</span><select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as SubjectStatus })}><option value="active">Active</option>{canManage && <option value="archived">Archived</option>}</select></label>
            </div>
            <fieldset className="subjects-assignment-fieldset">
              <legend>Class coverage</legend>
              <p>Choose every class where this subject is offered.</p>
              <div className="subjects-checkbox-grid">{classes.map((schoolClass) => <label key={schoolClass.id}><input type="checkbox" checked={draft.class_ids.includes(schoolClass.id)} onChange={() => toggleDraftList('class_ids', schoolClass.id)} /><span>{schoolClass.name}<small>{schoolClass.grade_level || 'Grade not set'}</small></span></label>)}</div>
            </fieldset>
            <fieldset className="subjects-assignment-fieldset">
              <legend>Teachers</legend>
              <p>Choose teachers qualified to teach this subject.</p>
              <div className="subjects-checkbox-grid">{teachers.map((teacher) => <label key={teacher.id}><input type="checkbox" checked={draft.teacher_ids.includes(teacher.id)} onChange={() => toggleDraftList('teacher_ids', teacher.id)} /><span>{teacher.first_name} {teacher.last_name}<small>{teacher.status}</small></span></label>)}</div>
            </fieldset>
            {formError && <ErrorState message={formError} />}
            <div className="modal-actions"><button className="button button-quiet" type="button" onClick={() => setModalOpen(false)} disabled={saving}>Cancel</button><button className="button button-primary" type="submit" disabled={saving || draft.name.trim().length < 2}>{saving ? 'Saving…' : editingSubject ? 'Save changes' : 'Create subject'}</button></div>
          </form>
        </section>
      </div>}
    </div>
  );
}
