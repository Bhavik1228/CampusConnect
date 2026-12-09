import { useEffect, useState } from 'react';
import { BookOpenText, CalendarDays } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback';

type AcademicKind = 'learning' | 'calendar';
type StudentEvent = {
  id: string;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string;
  location: string | null;
  audience: 'school' | 'class' | 'staff' | 'students' | 'parents';
};
type StudentCalendarDate = {
  id: string;
  event_date: string;
  title: string;
  description: string | null;
  date_type: string;
  lessons_allowed: boolean;
};
const content: Record<AcademicKind, { title: string; description: string; table: string; icon: typeof BookOpenText }> = {
  learning: { title: 'Learning', description: 'Assignments and learning resources connected to your school.', table: 'assignments', icon: BookOpenText },
  calendar: { title: 'School calendar', description: 'Upcoming school events and academic dates.', table: 'events', icon: CalendarDays },
};

export function AcademicPages({ kind }: { kind: AcademicKind }) {
  const { activeMembership, user } = useAuth();
  const [count, setCount] = useState<number | null>(null);
  const [studentEvents, setStudentEvents] = useState<StudentEvent[]>([]);
  const [studentCalendarDates, setStudentCalendarDates] = useState<StudentCalendarDate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const meta = content[kind];
  const Icon = meta.icon;
  const schoolId = activeMembership?.school_id;
  useEffect(() => {
    if (!schoolId) return;
    let alive = true;
    async function load() {
      setLoading(true);
      setError('');
      setStudentEvents([]);
      setStudentCalendarDates([]);
      try {
        const client = requireSupabase();
        if (kind === 'calendar' && activeMembership?.role === 'student') {
          const { data: student, error: studentError } = await client.from('students')
            .select('id')
            .eq('school_id', schoolId)
            .eq('profile_id', user?.id ?? '')
            .maybeSingle();
          if (studentError) throw studentError;
          if (!student) throw new Error('Your student record is not linked to this account. Ask your school for help.');
          const today = new Date().toISOString().slice(0, 10);
          const dateEnd = new Date();
          dateEnd.setFullYear(dateEnd.getFullYear() + 1);
          const [calendarResult, eventResult] = await Promise.all([
            client.from('academic_calendars').select('id,is_default').eq('school_id', schoolId).order('name'),
            client.from('events')
              .select('id,title,description,starts_at,ends_at,location,audience')
              .eq('school_id', schoolId)
              .in('audience', ['school', 'students'])
              .gte('ends_at', new Date().toISOString())
              .order('starts_at')
              .limit(100),
          ]);
          if (calendarResult.error) throw calendarResult.error;
          if (eventResult.error) throw eventResult.error;
          const calendarId = calendarResult.data?.find((calendar) => calendar.is_default)?.id
            ?? calendarResult.data?.[0]?.id;
          const dateResult = calendarId
            ? await client.from('academic_calendar_dates')
              .select('id,event_date,title,description,date_type,lessons_allowed')
              .eq('school_id', schoolId)
              .eq('calendar_id', calendarId)
              .gte('event_date', today)
              .lte('event_date', dateEnd.toISOString().slice(0, 10))
              .order('event_date')
            : { data: [], error: null };
          if (dateResult.error) throw dateResult.error;
          const events = ((eventResult.data ?? []) as StudentEvent[]).filter((event) => (
            event.audience === 'school'
            || event.audience === 'students'
          ));
          if (alive) {
            setStudentEvents(events);
            setStudentCalendarDates((dateResult.data ?? []) as StudentCalendarDate[]);
          }
          return;
        }
        const { count: rowCount, error: queryError } = await client.from(meta.table).select('id', { count: 'exact', head: true }).eq('school_id', schoolId);
        if (queryError) throw queryError;
        if (alive) setCount(rowCount ?? 0);
      } catch (loadError) {
        if (alive) setError(loadError instanceof Error ? loadError.message : `Could not load ${meta.title.toLowerCase()}.`);
      } finally {
        if (alive) setLoading(false);
      }
    }
    void load();
    return () => { alive = false; };
  }, [activeMembership?.role, kind, meta.table, meta.title, schoolId, user?.id]);
  const isStudentCalendar = kind === 'calendar' && activeMembership?.role === 'student';
  if (isStudentCalendar) {
    return <div className="page-stack">
      <header className="page-heading"><div><span className="eyebrow">{activeMembership?.school.name}</span><h1>School calendar</h1><p>Upcoming events shared with your school or students.</p></div></header>
      {error && <ErrorState message={error} />}
      {loading ? <LoadingState label="Loading your school calendar…" /> : studentEvents.length === 0 && studentCalendarDates.length === 0
        ? <EmptyState title="No upcoming events or holidays" detail="Published school-wide events and school calendar dates will appear here." />
        : <section className="page-stack" aria-label="Upcoming school events and dates">
          {studentEvents.map((event) => <article className="content-card" key={event.id}>
            <div className="section-heading"><div><span className="eyebrow">{event.audience === 'students' ? 'For students' : 'School event'}</span><h2>{event.title}</h2></div>
              <span className="table-count">{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: activeMembership?.school.timezone ?? undefined }).format(new Date(event.starts_at))}</span>
            </div>
            {event.description && <p>{event.description}</p>}
            {event.location && <p>{event.location}</p>}
          </article>)}
          {studentCalendarDates.map((date) => <article className="content-card" key={date.id}>
            <div className="section-heading"><div><span className="eyebrow">{date.date_type.replaceAll('_', ' ')}</span><h2>{date.title}</h2></div>
              <span className="table-count">{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${date.event_date}T00:00:00Z`))}</span>
            </div>
            {date.description && <p>{date.description}</p>}
            <p>{date.lessons_allowed ? 'Lessons are scheduled' : 'No regular lessons'}</p>
          </article>)}
        </section>}
    </div>;
  }
  return <div className="page-stack"><div className="page-heading"><div><span className="eyebrow">{activeMembership?.school.name}</span><h1>{meta.title}</h1><p>{meta.description}</p></div></div>{error && <ErrorState message={error} />}{loading ? <LoadingState label={`Loading ${meta.title.toLowerCase()}…`} /> : <section className="content-card module-state"><span className="module-icon"><Icon size={22} /></span><span className="eyebrow">Live school data</span><h2>{meta.title}</h2><p>{count} {count === 1 ? 'record' : 'records'} currently belong to this school.</p>{count === 0 && <EmptyState title={`No ${meta.title.toLowerCase()} records yet`} detail="When records are added to your school's database, they will appear in this workspace." />}</section>}</div>;
}
