import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, CalendarDays, Clock3 } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';
import { resolveTimeZone } from '../lib/timezone';

type Relation<T> = T | T[] | null;
type Student = {
  id: string;
  class_id: string | null;
  school_class: Relation<{ name: string; calendar_id: string | null; academic_year_id: string | null }>;
};
type Lesson = {
  id: string;
  day_of_week: number;
  starts_at: string;
  ends_at: string;
  room: string | null;
  subject: Relation<{ name: string }>;
  teacher: Relation<{ first_name: string; last_name: string }>;
};
type TimetableChange = {
  id: string;
  event_date: string;
  action: 'add' | 'replace' | 'cancel';
  starts_at: string | null;
  ends_at: string | null;
  room: string | null;
  label: string | null;
  subject: Relation<{ name: string }>;
  teacher: Relation<{ first_name: string; last_name: string }>;
};

function relation<T>(value: Relation<T> | undefined): T | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function schoolDate(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(date);
}

function weekDates(today: string, offset: number) {
  const date = new Date(`${today}T12:00:00Z`);
  const day = date.getUTCDay();
  date.setUTCDate(date.getUTCDate() - ((day + 6) % 7) + offset * 7);
  return Array.from({ length: 7 }, (_, index) => {
    const current = new Date(date);
    current.setUTCDate(date.getUTCDate() + index);
    return current.toISOString().slice(0, 10);
  });
}

function formatTime(value: string) {
  const [hours, minutes] = value.split(':').map(Number);
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
    .format(new Date(2000, 0, 1, hours, minutes));
}

function labelForDate(value: string, timeZone: string) {
  return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric', timeZone })
    .format(new Date(`${value}T12:00:00Z`));
}

function displayWeek(dates: string[], timeZone: string) {
  const format = (value: string) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone })
    .format(new Date(`${value}T12:00:00Z`));
  return `${format(dates[0])} – ${format(dates[6])}`;
}

export function StudentTimetablePage() {
  const { activeMembership, user } = useAuth();
  const schoolId = activeMembership?.school_id;
  const userId = user?.id;
  const timeZone = resolveTimeZone(activeMembership?.school.timezone);
  const [weekOffset, setWeekOffset] = useState(0);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [changes, setChanges] = useState<TimetableChange[]>([]);
  const [studentClass, setStudentClass] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const dates = weekDates(schoolDate(new Date(), timeZone), weekOffset);
  const today = schoolDate(new Date(), timeZone);
  const startDate = dates[0];
  const endDate = dates[6];
  const anchorDate = dates[3];

  useEffect(() => {
    if (!schoolId || !userId) return;
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const client = requireSupabase();
        const { data: studentRow, error: studentError } = await client.from('students')
          .select('id,class_id,school_class:school_classes(name,calendar_id,academic_year_id)')
          .eq('school_id', schoolId).eq('profile_id', userId).maybeSingle();
        if (studentError) throw studentError;
        if (!studentRow) throw new Error('Your student profile is not linked to this account. Ask the school administrator for help.');
        const student = studentRow as unknown as Student;
        const schoolClass = relation(student.school_class);
        const nextLessons: Lesson[] = [];
        let nextChanges: TimetableChange[] = [];
        if (active) setStudentClass(schoolClass?.name ?? '');

        if (student.class_id) {
          let schedule: { id: string; calendar_id: string; academic_year_id: string | null; cycle_weeks: number } | null = null;
          if (schoolClass?.calendar_id) {
            const anchorDate = dates[3];
            let targetYearId = schoolClass.academic_year_id;
            if (!targetYearId) {
              const { data: academicYears, error: yearError } = await client.from('academic_years')
                .select('id,start_date,end_date,is_current')
                .eq('school_id', schoolId).eq('calendar_id', schoolClass.calendar_id)
                .order('start_date', { ascending: false });
              if (yearError) throw yearError;
              const activeYear = (academicYears ?? []).find((year) => year.start_date <= anchorDate && year.end_date >= anchorDate)
                ?? (academicYears ?? []).find((year) => year.is_current);
              targetYearId = activeYear?.id ?? null;
            }
            let scheduleQuery = client.from('timetable_schedules')
              .select('id,calendar_id,academic_year_id,cycle_weeks')
              .eq('school_id', schoolId).eq('calendar_id', schoolClass.calendar_id)
              .eq('status', 'published').order('updated_at', { ascending: false }).limit(1);
            scheduleQuery = targetYearId
              ? scheduleQuery.eq('academic_year_id', targetYearId)
              : scheduleQuery.is('academic_year_id', null);
            const { data: scheduleRow, error: scheduleError } = await scheduleQuery.maybeSingle();
            if (scheduleError) throw scheduleError;
            schedule = scheduleRow;

            if (schedule) {
              let cycleWeek = 1;
              if (schedule.academic_year_id && schedule.cycle_weeks > 1) {
                const { data: academicWeek, error: weekError } = await client.from('academic_calendar_weeks')
                  .select('cycle_week')
                  .eq('school_id', schoolId).eq('calendar_id', schedule.calendar_id)
                  .eq('academic_year_id', schedule.academic_year_id)
                  .lte('starts_on', anchorDate).gte('ends_on', anchorDate).maybeSingle();
                if (weekError) throw weekError;
                if (academicWeek) cycleWeek = academicWeek.cycle_week;
              }
              const { data: lessonRows, error: lessonError } = await client.from('timetable')
                .select('id,day_of_week,starts_at,ends_at,room,subject:subjects(name),teacher:teacher_profiles(first_name,last_name)')
                .eq('school_id', schoolId).eq('schedule_id', schedule.id)
                .eq('class_id', student.class_id).eq('entry_type', 'lesson')
                .eq('cycle_week', cycleWeek).order('starts_at');
              if (lessonError) throw lessonError;
              nextLessons.push(...(lessonRows ?? []) as unknown as Lesson[]);

              const { data: changeRows, error: changeError } = await client.from('timetable_date_overrides')
                .select('id,event_date,action,starts_at,ends_at,room,label,subject:subjects(name),teacher:teacher_profiles(first_name,last_name)')
                .eq('school_id', schoolId).eq('schedule_id', schedule.id)
                .gte('event_date', startDate).lte('event_date', endDate)
                .order('event_date').order('starts_at');
              if (changeError) throw changeError;
              nextChanges = (changeRows ?? []) as unknown as TimetableChange[];
            }
          }

          if (!schedule) {
            const { data: lessonRows, error: lessonError } = await client.from('timetable')
              .select('id,day_of_week,starts_at,ends_at,room,subject:subjects(name),teacher:teacher_profiles(first_name,last_name)')
              .eq('school_id', schoolId).eq('class_id', student.class_id)
              .is('schedule_id', null).eq('entry_type', 'lesson').order('starts_at');
            if (lessonError) throw lessonError;
            nextLessons.push(...(lessonRows ?? []) as unknown as Lesson[]);
          }
        }

        if (active) {
          setLessons(nextLessons);
          setChanges(nextChanges);
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Your timetable could not be loaded.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [schoolId, userId, startDate, endDate, anchorDate]);

  const weekLabel = displayWeek(dates, timeZone);

  return <div className="page-stack student-timetable-page timetable-workspace">
    <header className="page-heading">
      <div><span className="eyebrow">{activeMembership?.school.name} · {studentClass || 'Student timetable'}</span><h1>My timetable</h1><p>Published lessons for your class, with any timetable changes for this week.</p></div>
      <div className="student-week-controls">
        <button className="button button-quiet" type="button" onClick={() => setWeekOffset((offset) => offset - 1)} aria-label="Previous week"><ArrowLeft size={16} />Previous</button>
        <span className="date-chip"><CalendarDays size={15} />{weekLabel}</span>
        <button className="button button-quiet" type="button" onClick={() => setWeekOffset((offset) => offset + 1)} aria-label="Next week">Next<ArrowRight size={16} /></button>
        {weekOffset !== 0 && <button className="button button-quiet" type="button" onClick={() => setWeekOffset(0)}>This week</button>}
      </div>
    </header>
    {error && <ErrorState message={error} />}
    {loading ? <LoadingState label="Loading your timetable…" /> : <>
      <section className="student-timetable-week" aria-label="Weekly timetable">
        {dates.map((date, index) => {
          const dayLessons = lessons.filter((lesson) => lesson.day_of_week === index + 1)
            .sort((left, right) => left.starts_at.localeCompare(right.starts_at));
          return <article className={`content-card student-timetable-day${date === today ? ' is-today' : ''}`} key={date}>
            <header><span>{labelForDate(date, timeZone)}</span>{date === today && <small>Today</small>}</header>
            {dayLessons.length ? <ol>{dayLessons.map((lesson) => {
              const subject = relation(lesson.subject)?.name ?? 'Lesson';
              const teacher = relation(lesson.teacher);
              return <li key={lesson.id}>
                <strong>{subject}</strong>
                <span><Clock3 size={13} />{formatTime(lesson.starts_at)}–{formatTime(lesson.ends_at)}</span>
                <small>{teacher ? `${teacher.first_name} ${teacher.last_name}` : 'Teacher to be confirmed'}{lesson.room ? ` · ${lesson.room}` : ''}</small>
              </li>;
            })}</ol> : <p className="student-timetable-empty">{studentClass ? 'No lessons scheduled' : 'Your class is not assigned yet'}</p>}
          </article>;
        })}
      </section>
      <section className="content-card">
        <div className="section-heading"><div><span className="eyebrow">Schedule updates</span><h2>Changes this week</h2></div></div>
        {changes.length ? <div className="student-timetable-changes">{changes.map((change) => {
          const subject = relation(change.subject)?.name ?? change.label;
          const teacher = relation(change.teacher);
          return <article key={change.id}>
            <span className={`student-change-action ${change.action}`}>{change.action === 'cancel' ? 'Cancelled' : change.action === 'replace' ? 'Changed' : 'Added'}</span>
            <div><strong>{subject || 'Scheduled lesson'}</strong><p>{labelForDate(change.event_date, timeZone)}{change.starts_at && change.ends_at ? ` · ${formatTime(change.starts_at)}–${formatTime(change.ends_at)}` : ''}{change.room ? ` · ${change.room}` : ''}</p>
              {teacher && <small>{teacher.first_name} {teacher.last_name}</small>}
            </div>
          </article>;
        })}</div> : <EmptyState title="No timetable changes" detail="Any published schedule changes for this week will appear here." />}
      </section>
    </>}
  </div>;
}
