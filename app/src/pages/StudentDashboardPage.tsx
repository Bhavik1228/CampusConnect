import { useEffect, useState } from 'react';
import {
  ArrowUpRight, Award, BellRing, CalendarClock, CalendarDays, ClipboardCheck,
  ClipboardList, MapPin, Megaphone,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorState, EmptyState, LoadingState } from '../components/Feedback';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';
import { resolveTimeZone } from '../lib/timezone';

type Relation<T> = T | T[] | null;
type Student = {
  id: string;
  student_number: string;
  first_name: string;
  last_name: string;
  email: string | null;
  class_id: string | null;
  school_class: Relation<{ name: string; calendar_id: string | null; academic_year_id: string | null }>;
};
type Lesson = {
  id: string;
  starts_at: string;
  ends_at: string;
  subject: Relation<{ name: string }>;
  teacher: Relation<{ first_name: string; last_name: string }>;
};
type TimetableOverride = {
  id: string;
  action: 'add' | 'replace' | 'cancel';
  original_entry_id: string | null;
  starts_at: string | null;
  ends_at: string | null;
  subject: Relation<{ name: string }>;
  teacher: Relation<{ first_name: string; last_name: string }>;
};
type Assignment = {
  id: string;
  title: string;
  due_at: string | null;
};
type Submission = {
  assignment_id: string;
  status: 'submitted' | 'late' | 'graded' | 'returned';
  marks: number | null;
  feedback: string | null;
};
type Announcement = { id: string; title: string; content: string; published_at: string };
type Result = {
  id: string;
  assessment_date: string;
  percentage: number;
  teacher_comment: string;
  assessment: Relation<{ title: string; subject: string }>;
};
type AttendanceEntry = { status: 'present' | 'absent' | 'late' | 'excused' };
type SchoolEvent = { id: string; title: string; starts_at: string; location: string | null };
type StudentHomeData = {
  student: Student;
  lessons: Lesson[];
  assignments: Assignment[];
  submissions: Submission[];
  announcements: Announcement[];
  results: Result[];
  attendance: AttendanceEntry[];
  events: SchoolEvent[];
};

function relation<T>(value: Relation<T> | undefined): T | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function schoolDate(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(date);
}

function schoolDayNumber(date: Date, timeZone: string) {
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone }).format(date);
  return ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].indexOf(day) + 1;
}

function getLoadErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null) {
    const message = 'message' in error && typeof error.message === 'string'
      ? error.message
      : '';
    const code = 'code' in error && typeof error.code === 'string'
      ? error.code
      : '';
    if (message) return code ? `${code}: ${message}` : message;
  }
  return 'Your school overview could not be loaded.';
}

async function loadTodayLessons(
  student: Student,
  schoolId: string,
  today: string,
  dayOfWeek: number,
) {
  if (!student.class_id) return [];
  const client = requireSupabase();
  const schoolClass = relation(student.school_class);
  let schedule: { id: string; calendar_id: string; academic_year_id: string | null; cycle_weeks: number } | null = null;
  let targetYearId = schoolClass?.academic_year_id ?? null;

  if (schoolClass?.calendar_id) {
    if (!targetYearId) {
      const { data: years, error: yearError } = await client.from('academic_years')
        .select('id,start_date,end_date,is_current')
        .eq('school_id', schoolId)
        .eq('calendar_id', schoolClass.calendar_id)
        .order('start_date', { ascending: false });
      if (yearError) throw yearError;
      const activeYear = (years ?? []).find((year) => year.start_date <= today && year.end_date >= today)
        ?? (years ?? []).find((year) => year.is_current);
      targetYearId = activeYear?.id ?? null;
    }

    let scheduleQuery = client.from('timetable_schedules')
      .select('id,calendar_id,academic_year_id,cycle_weeks')
      .eq('school_id', schoolId)
      .eq('calendar_id', schoolClass.calendar_id)
      .eq('status', 'published')
      .order('updated_at', { ascending: false })
      .limit(1);
    scheduleQuery = targetYearId
      ? scheduleQuery.eq('academic_year_id', targetYearId)
      : scheduleQuery.is('academic_year_id', null);
    const { data: scheduleRow, error: scheduleError } = await scheduleQuery.maybeSingle();
    if (scheduleError) throw scheduleError;
    schedule = scheduleRow;
  }

  if (!schedule) {
    const { data, error } = await client.from('timetable')
      .select('id,starts_at,ends_at,subject:subjects(name),teacher:teacher_profiles(first_name,last_name)')
      .eq('school_id', schoolId)
      .eq('class_id', student.class_id)
      .is('schedule_id', null)
      .eq('day_of_week', dayOfWeek)
      .eq('entry_type', 'lesson')
      .order('starts_at');
    if (error) throw error;
    return (data ?? []) as unknown as Lesson[];
  }

  let cycleWeek = 1;
  if (schedule.academic_year_id && schedule.cycle_weeks > 1) {
    const { data: week, error: weekError } = await client.from('academic_calendar_weeks')
      .select('cycle_week')
      .eq('school_id', schoolId)
      .eq('calendar_id', schedule.calendar_id)
      .eq('academic_year_id', schedule.academic_year_id)
      .lte('starts_on', today)
      .gte('ends_on', today)
      .maybeSingle();
    if (weekError) throw weekError;
    if (week) cycleWeek = week.cycle_week;
  }

  const { data, error } = await client.from('timetable')
    .select('id,starts_at,ends_at,subject:subjects(name),teacher:teacher_profiles(first_name,last_name)')
    .eq('school_id', schoolId)
    .eq('schedule_id', schedule.id)
    .eq('class_id', student.class_id)
    .eq('day_of_week', dayOfWeek)
    .eq('cycle_week', cycleWeek)
    .eq('entry_type', 'lesson')
    .order('starts_at');
  if (error) throw error;
  const { data: overrideRows, error: overrideError } = await client.from('timetable_date_overrides')
    .select('id,action,original_entry_id,starts_at,ends_at,subject:subjects(name),teacher:teacher_profiles(first_name,last_name)')
    .eq('school_id', schoolId).eq('schedule_id', schedule.id)
    .eq('event_date', today).eq('class_id', student.class_id)
    .eq('entry_type', 'lesson').order('starts_at');
  if (overrideError) throw overrideError;
  const overrides = (overrideRows ?? []) as unknown as TimetableOverride[];
  const replacedIds = new Set(overrides
    .filter((override) => override.action === 'cancel' || override.action === 'replace')
    .map((override) => override.original_entry_id)
    .filter((id): id is string => Boolean(id)));
  const currentLessons = ((data ?? []) as unknown as Lesson[]).filter((lesson) => !replacedIds.has(lesson.id));
  const changedLessons = overrides
    .filter((override): override is TimetableOverride & { starts_at: string; ends_at: string } =>
      override.action !== 'cancel' && Boolean(override.starts_at && override.ends_at))
    .map(({ id, starts_at, ends_at, subject, teacher }) => ({ id, starts_at, ends_at, subject, teacher }));
  return [...currentLessons, ...changedLessons].sort((left, right) => left.starts_at.localeCompare(right.starts_at));
}

export function StudentDashboardPage() {
  const { activeMembership, user } = useAuth();
  const [data, setData] = useState<StudentHomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const schoolId = activeMembership?.school_id;
  const userId = user?.id;
  const timeZone = resolveTimeZone(activeMembership?.school.timezone);

  useEffect(() => {
    if (!schoolId || !userId) return;
    const currentSchoolId = schoolId;
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const client = requireSupabase();
        const { data: studentRow, error: studentError } = await client.from('students')
          .select('id,student_number,first_name,last_name,email,class_id,school_class:school_classes(name,calendar_id,academic_year_id)')
          .eq('school_id', schoolId)
          .eq('profile_id', userId)
          .maybeSingle();
        if (studentError) throw studentError;
        if (!studentRow) throw new Error('Your student profile is not linked to this account. Ask the school administrator for help.');
        const student = studentRow as unknown as Student;
        const now = new Date();
        const today = schoolDate(now, timeZone);
        const dayOfWeek = schoolDayNumber(now, timeZone);
        const [
          lessons,
          assignmentResult,
          submissionResult,
          announcementResult,
          resultResult,
          attendanceResult,
          eventResult,
        ] = await Promise.all([
          loadTodayLessons(student, currentSchoolId, today, dayOfWeek),
          student.class_id
            ? client.from('assignments').select('id,title,due_at')
              .eq('school_id', schoolId).eq('class_id', student.class_id)
              .eq('status', 'published').gte('due_at', now.toISOString())
              .order('due_at').limit(4)
            : Promise.resolve({ data: [], error: null }),
          client.from('assignment_submissions').select('assignment_id,status,marks,feedback')
            .eq('school_id', schoolId).eq('student_id', student.id),
          client.from('announcements').select('id,title,content,published_at')
            .eq('school_id', schoolId).not('published_at', 'is', null)
            .order('published_at', { ascending: false }).limit(4),
          client.from('learning_assessment_results')
            .select('id,assessment_date,percentage,teacher_comment,assessment:learning_assessments(title,subject)')
            .eq('school_id', schoolId).eq('student_id', student.id).eq('status', 'published')
            .order('assessment_date', { ascending: false }).limit(3),
          client.from('attendance_records').select('status')
            .eq('school_id', schoolId).eq('student_id', student.id)
            .order('created_at', { ascending: false }).limit(100),
          client.from('events').select('id,title,starts_at,location')
            .eq('school_id', schoolId).in('audience', ['school', 'students'])
            .gte('starts_at', now.toISOString()).order('starts_at').limit(4),
        ]);
        const failed = [
          assignmentResult.error, submissionResult.error, announcementResult.error,
          resultResult.error, attendanceResult.error, eventResult.error,
        ].find(Boolean);
        if (failed) throw failed;
        if (active) {
          setData({
            student,
            lessons,
            assignments: (assignmentResult.data ?? []) as Assignment[],
            submissions: (submissionResult.data ?? []) as Submission[],
            announcements: (announcementResult.data ?? []) as Announcement[],
            results: (resultResult.data ?? []) as unknown as Result[],
            attendance: (attendanceResult.data ?? []) as AttendanceEntry[],
            events: (eventResult.data ?? []) as SchoolEvent[],
          });
        }
      } catch (loadError) {
        console.error('Student school overview failed to load.', loadError);
        if (active) setError(getLoadErrorMessage(loadError));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [schoolId, timeZone, userId]);

  const attendance = data?.attendance ?? [];
  const countedAttendance = attendance.filter((record) => record.status !== 'excused');
  const attendedCount = countedAttendance.filter((record) => record.status === 'present' || record.status === 'late').length;
  const attendancePercent = countedAttendance.length
    ? Math.round((attendedCount / countedAttendance.length) * 100)
    : null;
  const attendanceLabel = attendancePercent === null
    ? 'No attendance records yet'
    : `${attendancePercent}% · ${attendedCount} of ${countedAttendance.length} sessions`;
  const studentClass = data ? relation(data.student.school_class)?.name ?? 'Class not assigned' : '';

  return <div className="page-stack student-dashboard">
    <header className="page-heading dashboard-page-heading">
      <div>
        <span className="eyebrow">{activeMembership?.school.name}</span>
        <h1>{data ? `Good day, ${data.student.first_name}` : 'Your school overview'}</h1>
        <p>{data ? `${studentClass} · Student ID ${data.student.student_number}` : 'Your learning and school information for today.'}</p>
      </div>
      <span className="date-chip"><CalendarDays size={16} />{new Intl.DateTimeFormat(undefined, {
        weekday: 'long', month: 'short', day: 'numeric', timeZone,
      }).format(new Date())}</span>
    </header>
    {error && <ErrorState message={error} />}
    {loading ? <LoadingState label="Loading your school overview…" /> : data && <>
      <section className="stat-grid" aria-label="Your school overview">
        <Link className="stat-card stat-card-link" to="/attendance">
          <div className="stat-card-top"><span>Attendance</span><span className="stat-icon green"><ClipboardCheck size={19} /></span></div>
          <strong>{attendancePercent === null ? '—' : `${attendancePercent}%`}</strong>
          <span className="stat-caption">{attendanceLabel}</span>
          <span className="stat-card-action">View history <ArrowUpRight size={14} /></span>
        </Link>
        <Link className="stat-card stat-card-link" to="/assignments">
          <div className="stat-card-top"><span>Upcoming assignments</span><span className="stat-icon blue"><ClipboardList size={19} /></span></div>
          <strong>{data.assignments.length}</strong>
          <span className="stat-caption">Published work for your class</span>
          <span className="stat-card-action">View assignments <ArrowUpRight size={14} /></span>
        </Link>
        <Link className="stat-card stat-card-link" to="/grades-results">
          <div className="stat-card-top"><span>Published results</span><span className="stat-icon purple"><Award size={19} /></span></div>
          <strong>{data.results.length}</strong>
          <span className="stat-caption">Your latest published results</span>
          <span className="stat-card-action">View results <ArrowUpRight size={14} /></span>
        </Link>
      </section>

      <section className="dashboard-grid student-dashboard-main">
        <article className="content-card timetable-panel">
          <div className="section-heading">
            <div><span className="eyebrow">Today · {new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone }).format(new Date())}</span><h2>My timetable</h2></div>
            <CalendarClock size={19} className="muted-icon" />
          </div>
          {data.lessons.length ? <div className="timetable-agenda">{data.lessons.map((lesson) => {
            const subject = relation(lesson.subject)?.name ?? 'Lesson';
            const teacher = relation(lesson.teacher);
            return <div className="agenda-row" key={lesson.id}>
              <div className="agenda-time"><strong>{lesson.starts_at.slice(0, 5)}</strong><span>{lesson.ends_at.slice(0, 5)}</span></div>
              <span className="agenda-marker marker-lesson" />
              <div className="agenda-details"><strong>{subject}</strong><span>{teacher ? `${teacher.first_name} ${teacher.last_name}` : 'Teacher to be announced'}</span></div>
            </div>;
          })}</div> : <EmptyState title="No lessons scheduled today" detail="Check your weekly timetable for upcoming lessons." />}
          <Link className="dashboard-calendar-link" to="/timetable">Open weekly timetable <ArrowUpRight size={13} /></Link>
        </article>

        <article className="content-card timetable-panel">
          <div className="section-heading">
            <div><span className="eyebrow">Due next</span><h2>Assignments</h2></div>
            <ClipboardList size={19} className="muted-icon" />
          </div>
          {data.assignments.length ? <div className="upcoming-list">{data.assignments.map((assignment) => {
            const submission = data.submissions.find((item) => item.assignment_id === assignment.id);
            return <div className="upcoming-row" key={assignment.id}>
              <span className="upcoming-day">{submission ? submission.status.replace('_', ' ') : 'To do'}</span>
              <div><strong>{assignment.title}</strong><small>{assignment.due_at ? new Intl.DateTimeFormat(undefined, {
                dateStyle: 'medium', timeStyle: 'short', timeZone,
              }).format(new Date(assignment.due_at)) : 'No due date'}</small></div>
              {submission?.status === 'graded' && submission.marks !== null && <strong>{submission.marks}</strong>}
            </div>;
          })}</div> : <EmptyState title="You're up to date" detail="New published assignments will appear here." />}
          <Link className="dashboard-calendar-link" to="/assignments">Open assignments <ArrowUpRight size={13} /></Link>
        </article>
      </section>

      <section className="dashboard-grid student-dashboard-main">
        <article className="content-card timetable-panel">
          <div className="section-heading">
            <div><span className="eyebrow">For your class</span><h2>Announcements</h2></div>
            <Megaphone size={19} className="muted-icon" />
          </div>
          {data.announcements.length ? <div className="upcoming-list">{data.announcements.map((announcement) => (
            <div className="upcoming-row student-announcement-row" key={announcement.id}>
              <span className="upcoming-day"><BellRing size={14} /></span>
              <div><strong>{announcement.title}</strong><small>{announcement.content}</small><small>{new Intl.DateTimeFormat(undefined, {
                dateStyle: 'medium', timeZone,
              }).format(new Date(announcement.published_at))}</small></div>
            </div>
          ))}</div> : <EmptyState title="No recent announcements" detail="Announcements shared with you will appear here." />}
          <Link className="dashboard-calendar-link" to="/announcements">Read announcements <ArrowUpRight size={13} /></Link>
        </article>

        <article className="content-card timetable-panel">
          <div className="section-heading">
            <div><span className="eyebrow">Released by your teachers</span><h2>Recent results</h2></div>
            <Award size={19} className="muted-icon" />
          </div>
          {data.results.length ? <div className="upcoming-list">{data.results.map((result) => {
            const assessment = relation(result.assessment);
            return <div className="upcoming-row" key={result.id}>
              <span className="upcoming-day">{new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone })
                .format(new Date(`${result.assessment_date}T12:00:00`))}</span>
              <div><strong>{assessment?.title ?? 'Assessment'}</strong><small>{assessment?.subject ?? 'Published result'}</small>
                {result.teacher_comment && <small>{result.teacher_comment}</small>}</div>
              <strong>{Number(result.percentage).toFixed(0)}%</strong>
            </div>;
          })}</div> : <EmptyState title="No published results yet" detail="Results and feedback will appear here after your teacher publishes them." />}
          <Link className="dashboard-calendar-link" to="/grades-results">Open results <ArrowUpRight size={13} /></Link>
        </article>
      </section>

      <section className="content-card timetable-panel">
        <div className="section-heading">
          <div><span className="eyebrow">Coming up</span><h2>School events</h2></div>
          <CalendarDays size={19} className="muted-icon" />
        </div>
        {data.events.length ? <div className="upcoming-list">{data.events.map((event) => (
          <div className="upcoming-row" key={event.id}>
            <span className="upcoming-day">{new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone })
              .format(new Date(event.starts_at))}</span>
            <div><strong>{event.title}</strong><small>{new Intl.DateTimeFormat(undefined, {
              dateStyle: 'medium', timeStyle: 'short', timeZone,
            }).format(new Date(event.starts_at))}</small></div>
            {event.location && <span className="agenda-room"><MapPin size={13} />{event.location}</span>}
          </div>
        ))}</div> : <EmptyState title="No upcoming events" detail="Published school events will appear here." />}
      </section>

      <Link className="dashboard-calendar-link" to="/my-profile">View my profile <ArrowUpRight size={13} /></Link>
    </>}
  </div>;
}
