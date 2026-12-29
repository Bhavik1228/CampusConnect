import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft, ArrowRight, CalendarDays, ChevronRight, Clock3, Download,
  Plus, RefreshCw, Search, Settings2, Trash2, Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { EmptyState, ErrorState, LoadingState, SuccessMessage } from '../components/Feedback';
import { requireSupabase } from '../lib/supabase';
import {
  downloadCalendarPdf,
  type CalendarPdfDate,
  type CalendarPdfEvent,
  type CalendarPdfPeriod,
} from '../lib/calendar-pdf';

type CalendarTab = 'overview' | 'month' | 'structure' | 'dates';
type DateType = 'public_holiday' | 'closure' | 'examination' | 'activity' | 'special' | 'meeting' | 'reminder';
type Calendar = { id: string; name: string; division_name: string | null; is_default: boolean };
type AcademicYear = { id: string; name: string; start_date: string; end_date: string; is_current: boolean; calendar_id: string };
type Term = { id: string; name: string; start_date: string; end_date: string; academic_year_id: string };
type Pattern = { id: string; name: string; calendar_id: string };
type PatternDay = { pattern_id: string; day_of_week: number; is_open: boolean };
type TeachingWeek = { id: string; week_number: number; starts_on: string; ends_on: string; pattern_id: string; cycle_week: number; academic_year_id: string };
type CalendarDate = { id: string; event_date: string; title: string; description: string | null; date_type: DateType; lessons_allowed: boolean; academic_year_id: string | null };
type SchoolEvent = { id: string; title: string; description: string | null; starts_at: string; ends_at: string; location: string | null; audience: string };
type BellSchedule = { id: string; name: string; week_pattern_id: string; cycle_weeks: number };
type Summary = { academic_years: number; terms: number; teaching_weeks: number; calendar_dates: number; events: number; closures: number };

const tabs: { id: CalendarTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'month', label: 'Month view' },
  { id: 'structure', label: 'Years & teaching structure' },
  { id: 'dates', label: 'Dates & events' },
];

const dateTypes: { id: DateType; label: string }[] = [
  { id: 'public_holiday', label: 'Public holiday' },
  { id: 'closure', label: 'School closure' },
  { id: 'examination', label: 'Examination' },
  { id: 'activity', label: 'Activity day' },
  { id: 'special', label: 'Special date' },
  { id: 'meeting', label: 'Meeting' },
  { id: 'reminder', label: 'Reminder' },
];

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function displayDate(value: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }) {
  return new Intl.DateTimeFormat(undefined, options).format(new Date(`${value}T12:00:00`));
}

function monthGrid(year: number, month: number) {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const gridStart = new Date(year, month, 1 - offset);
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(gridStart);
    day.setDate(gridStart.getDate() + index);
    return day;
  });
}

function isoDay(value: string) {
  return ((new Date(`${value}T12:00:00`).getDay() + 6) % 7) + 1;
}

export function CalendarPage() {
  const { activeMembership, user } = useAuth();
  const schoolId = activeMembership?.school_id;
  const role = activeMembership?.role;
  const canManage = role === 'school_admin' || role === 'academic_coordinator' || role === 'system_admin';
  const today = dateKey(new Date());
  const [tab, setTab] = useState<CalendarTab>('overview');
  const [calendars, setCalendars] = useState<Calendar[]>([]);
  const [calendarId, setCalendarId] = useState('');
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [patterns, setPatterns] = useState<Pattern[]>([]);
  const [patternDays, setPatternDays] = useState<PatternDay[]>([]);
  const [weeks, setWeeks] = useState<TeachingWeek[]>([]);
  const [calendarDates, setCalendarDates] = useState<CalendarDate[]>([]);
  const [events, setEvents] = useState<SchoolEvent[]>([]);
  const [bellSchedules, setBellSchedules] = useState<BellSchedule[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [selectedDate, setSelectedDate] = useState(today);
  const [month, setMonth] = useState(() => new Date().getMonth());
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [query, setQuery] = useState('');
  const [dateFilter, setDateFilter] = useState<'all' | DateType>('all');
  const [exportPeriod, setExportPeriod] = useState<CalendarPdfPeriod>('monthly');
  const [exportTermId, setExportTermId] = useState('');
  const [exportYearId, setExportYearId] = useState('');
  const [exporting, setExporting] = useState(false);

  const [calendarName, setCalendarName] = useState('');
  const [divisionName, setDivisionName] = useState('');
  const [yearName, setYearName] = useState('');
  const [yearStart, setYearStart] = useState('');
  const [yearEnd, setYearEnd] = useState('');
  const [termName, setTermName] = useState('');
  const [termYearId, setTermYearId] = useState('');
  const [termStart, setTermStart] = useState('');
  const [termEnd, setTermEnd] = useState('');
  const [patternName, setPatternName] = useState('');
  const [operatingDays, setOperatingDays] = useState([1, 2, 3, 4, 5]);
  const [weekNumber, setWeekNumber] = useState(1);
  const [weekPatternId, setWeekPatternId] = useState('');
  const [weekStart, setWeekStart] = useState('');
  const [weekEnd, setWeekEnd] = useState('');
  const [weekCycle, setWeekCycle] = useState(1);
  const [bellName, setBellName] = useState('');
  const [bellPatternId, setBellPatternId] = useState('');
  const [bellCycleWeeks, setBellCycleWeeks] = useState(1);
  const [dateTitle, setDateTitle] = useState('');
  const [dateDescription, setDateDescription] = useState('');
  const [dateType, setDateType] = useState<DateType>('public_holiday');
  const [dateLessonsAllowed, setDateLessonsAllowed] = useState(false);
  const [dateYearId, setDateYearId] = useState('');
  const [eventTitle, setEventTitle] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [eventLocation, setEventLocation] = useState('');
  const [eventStart, setEventStart] = useState('');
  const [eventEnd, setEventEnd] = useState('');
  const [eventAudience, setEventAudience] = useState('school');

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const calendarResult = await client.from('academic_calendars')
        .select('id,name,division_name,is_default').eq('school_id', schoolId).order('name');
      if (calendarResult.error) throw calendarResult.error;
      const loadedCalendars = (calendarResult.data ?? []) as Calendar[];
      setCalendars(loadedCalendars);
      const targetCalendar = calendarId && loadedCalendars.some((item) => item.id === calendarId)
        ? calendarId
        : loadedCalendars.find((item) => item.is_default)?.id ?? loadedCalendars[0]?.id ?? '';
      if (targetCalendar !== calendarId) setCalendarId(targetCalendar);
      if (!targetCalendar) {
        setYears([]); setTerms([]); setPatterns([]); setPatternDays([]); setWeeks([]);
        setCalendarDates([]); setEvents([]); setBellSchedules([]); setSummary(null);
        return;
      }

      const firstDay = `${year}-01-01`;
      const lastDay = `${year}-12-31`;
      const [yearResult, termResult, patternResult, weekResult, dateResult, eventResult, bellResult, summaryResult] = await Promise.all([
        client.from('academic_years').select('id,name,start_date,end_date,is_current,calendar_id').eq('school_id', schoolId).eq('calendar_id', targetCalendar).order('start_date', { ascending: false }),
        client.from('terms').select('id,name,start_date,end_date,academic_year_id').eq('school_id', schoolId).eq('calendar_id', targetCalendar).order('start_date'),
        client.from('academic_calendar_week_patterns').select('id,name,calendar_id').eq('school_id', schoolId).eq('calendar_id', targetCalendar).order('name'),
        client.from('academic_calendar_weeks').select('id,week_number,starts_on,ends_on,pattern_id,cycle_week,academic_year_id').eq('school_id', schoolId).eq('calendar_id', targetCalendar).gte('ends_on', firstDay).lte('starts_on', lastDay).order('week_number'),
        client.from('academic_calendar_dates').select('id,event_date,title,description,date_type,lessons_allowed,academic_year_id').eq('school_id', schoolId).eq('calendar_id', targetCalendar).gte('event_date', firstDay).lte('event_date', lastDay).order('event_date'),
        client.from('events').select('id,title,description,starts_at,ends_at,location,audience').eq('school_id', schoolId).gte('ends_at', `${firstDay}T00:00:00Z`).lte('starts_at', `${lastDay}T23:59:59Z`).order('starts_at'),
        client.from('academic_bell_schedules').select('id,name,week_pattern_id,cycle_weeks').eq('school_id', schoolId).eq('calendar_id', targetCalendar).order('name'),
        client.rpc('get_calendar_module_summary', { target_school: schoolId, target_calendar: targetCalendar, target_year: null }),
      ]);
      const failed = [yearResult, termResult, patternResult, weekResult, dateResult, eventResult, bellResult, summaryResult].find((result) => result.error);
      if (failed?.error) throw failed.error;
      const loadedYears = (yearResult.data ?? []) as AcademicYear[];
      const loadedPatterns = (patternResult.data ?? []) as Pattern[];
      setYears(loadedYears);
      setTerms((termResult.data ?? []) as Term[]);
      const loadedTerms = (termResult.data ?? []) as Term[];
      setExportTermId((current) => loadedTerms.some((item) => item.id === current)
        ? current
        : loadedTerms.find((item) => item.start_date <= today && item.end_date >= today)?.id
          ?? loadedTerms[0]?.id
          ?? '');
      setPatterns(loadedPatterns);
      setWeeks((weekResult.data ?? []) as TeachingWeek[]);
      setCalendarDates((dateResult.data ?? []) as CalendarDate[]);
      setEvents((eventResult.data ?? []) as SchoolEvent[]);
      setBellSchedules((bellResult.data ?? []) as BellSchedule[]);
      setSummary(summaryResult.data as Summary);
      setExportYearId((current) => loadedYears.some((item) => item.id === current)
        ? current
        : loadedYears.find((item) => item.is_current)?.id ?? loadedYears[0]?.id ?? '');
      setTermYearId((current) => loadedYears.some((item) => item.id === current) ? current : loadedYears.find((item) => item.is_current)?.id ?? loadedYears[0]?.id ?? '');
      setDateYearId((current) => loadedYears.some((item) => item.id === current) ? current : loadedYears.find((item) => item.is_current)?.id ?? loadedYears[0]?.id ?? '');
      setWeekPatternId((current) => loadedPatterns.some((item) => item.id === current) ? current : loadedPatterns[0]?.id ?? '');
      setBellPatternId((current) => loadedPatterns.some((item) => item.id === current) ? current : loadedPatterns[0]?.id ?? '');
      if (loadedPatterns.length) {
        const patternDayResult = await client.from('academic_calendar_pattern_days')
          .select('pattern_id,day_of_week,is_open').eq('school_id', schoolId).eq('calendar_id', targetCalendar);
        if (patternDayResult.error) throw patternDayResult.error;
        setPatternDays((patternDayResult.data ?? []) as PatternDay[]);
      } else {
        setPatternDays([]);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load the calendar.');
    } finally {
      setLoading(false);
    }
  }, [schoolId, calendarId, year]);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const activeCalendar = calendars.find((item) => item.id === calendarId) ?? null;
  const currentYear = years.find((item) => item.is_current) ?? years[0] ?? null;
  const selectedYear = years.find((item) => selectedDate >= item.start_date && selectedDate <= item.end_date) ?? currentYear;
  const selectedWeek = weeks.find((item) => selectedDate >= item.starts_on && selectedDate <= item.ends_on);
  const selectedPattern = patterns.find((item) => item.id === selectedWeek?.pattern_id) ?? patterns[0] ?? null;
  const openDays = new Set(patternDays.filter((item) => item.pattern_id === selectedPattern?.id && item.is_open).map((item) => item.day_of_week));
  const selectedFlags = calendarDates.filter((item) => item.event_date === selectedDate);
  const selectedEvents = events.filter((item) => dateKey(new Date(item.starts_at)) === selectedDate);
  const monthDays = monthGrid(year, month);
  const monthTitle = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(year, month, 1));
  const datesByDay = useMemo(() => {
    const result = new Map<string, CalendarDate[]>();
    calendarDates.forEach((item) => result.set(item.event_date, [...(result.get(item.event_date) ?? []), item]));
    return result;
  }, [calendarDates]);
  const filteredDates = calendarDates.filter((item) => (dateFilter === 'all' || item.date_type === dateFilter)
    && `${item.title} ${item.description ?? ''}`.toLowerCase().includes(query.toLowerCase()));
  const isOperatingDay = openDays.size ? openDays.has(isoDay(selectedDate)) : isoDay(selectedDate) <= 5;
  const dayClosed = selectedFlags.some((item) => !item.lessons_allowed);

  async function runMutation(message: string, action: () => Promise<void>) {
    setSaving(true); setError(''); setSuccess('');
    try {
      await action();
      setSuccess(message);
      setRefreshKey((value) => value + 1);
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : 'The calendar update could not be completed.');
    } finally {
      setSaving(false);
    }
  }

  async function createCalendar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schoolId) return;
    await runMutation('Calendar created.', async () => {
      const { data, error: insertError } = await requireSupabase().from('academic_calendars')
        .insert({ school_id: schoolId, name: calendarName.trim(), division_name: divisionName.trim() || null, is_default: calendars.length === 0 })
        .select('id').single();
      if (insertError) throw insertError;
      setCalendarId(data.id); setCalendarName(''); setDivisionName('');
    });
  }

  async function createYear(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schoolId || !calendarId) return;
    await runMutation('Academic year created.', async () => {
      if (yearEnd <= yearStart) throw new Error('The end date must be after the start date.');
      if (years.some((item) => yearStart <= item.end_date && yearEnd >= item.start_date)) throw new Error('Academic years cannot overlap.');
      const { error: insertError } = await requireSupabase().from('academic_years')
        .insert({ school_id: schoolId, calendar_id: calendarId, name: yearName.trim(), start_date: yearStart, end_date: yearEnd });
      if (insertError) throw insertError;
      setYearName(''); setYearStart(''); setYearEnd('');
    });
  }

  async function createTerm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schoolId || !calendarId) return;
    await runMutation('Term created.', async () => {
      const academicYear = years.find((item) => item.id === termYearId);
      if (!academicYear) throw new Error('Choose an academic year.');
      if (termEnd <= termStart || termStart < academicYear.start_date || termEnd > academicYear.end_date) throw new Error('Term dates must be valid and inside the academic year.');
      if (terms.some((item) => item.academic_year_id === termYearId && termStart <= item.end_date && termEnd >= item.start_date)) throw new Error('Terms cannot overlap.');
      const { error: insertError } = await requireSupabase().from('terms')
        .insert({ school_id: schoolId, calendar_id: calendarId, academic_year_id: termYearId, name: termName.trim(), start_date: termStart, end_date: termEnd });
      if (insertError) throw insertError;
      setTermName(''); setTermStart(''); setTermEnd('');
    });
  }

  async function savePattern(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!calendarId) return;
    await runMutation('Teaching pattern saved.', async () => {
      const { data, error: saveError } = await requireSupabase().rpc('save_academic_week_pattern', {
        target_calendar: calendarId, pattern_name: patternName.trim(), operating_days: operatingDays,
      });
      if (saveError) throw saveError;
      setWeekPatternId(data); setPatternName('');
    });
  }

  async function createWeek(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schoolId || !calendarId || !selectedYear) return;
    await runMutation('Teaching week added.', async () => {
      const { error: insertError } = await requireSupabase().from('academic_calendar_weeks').insert({
        school_id: schoolId, calendar_id: calendarId, academic_year_id: selectedYear.id,
        pattern_id: weekPatternId, week_number: weekNumber, starts_on: weekStart, ends_on: weekEnd, cycle_week: weekCycle,
      });
      if (insertError) throw insertError;
      setWeekStart(''); setWeekEnd('');
    });
  }

  async function createBellSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schoolId || !calendarId) return;
    await runMutation('Bell schedule created.', async () => {
      const { error: insertError } = await requireSupabase().from('academic_bell_schedules').insert({
        school_id: schoolId, calendar_id: calendarId, week_pattern_id: bellPatternId,
        name: bellName.trim(), cycle_weeks: bellCycleWeeks,
      });
      if (insertError) throw insertError;
      setBellName('');
    });
  }

  async function saveCalendarDate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schoolId || !calendarId) return;
    await runMutation('Calendar date saved.', async () => {
      const { error: saveError } = await requireSupabase().rpc('save_calendar_date', {
        target_school: schoolId, target_calendar: calendarId, target_date: null,
        target_event_date: selectedDate, target_academic_year: dateYearId || null,
        target_title: dateTitle, target_description: dateDescription,
        target_date_type: dateType, target_lessons_allowed: dateLessonsAllowed,
      });
      if (saveError) throw saveError;
      setDateTitle(''); setDateDescription('');
    });
  }

  async function createEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schoolId || !user) return;
    await runMutation('School event published.', async () => {
      if (!eventEnd || eventEnd <= eventStart) throw new Error('The event end must be after its start.');
      const { error: insertError } = await requireSupabase().from('events').insert({
        school_id: schoolId, organizer_id: user.id, title: eventTitle.trim(),
        description: eventDescription.trim() || null, starts_at: eventStart,
        ends_at: eventEnd, location: eventLocation.trim() || null, audience: eventAudience,
      });
      if (insertError) throw insertError;
      setEventTitle(''); setEventDescription(''); setEventLocation(''); setEventStart(''); setEventEnd('');
    });
  }

  async function deleteRecord(table: 'academic_calendar_dates' | 'events' | 'terms' | 'academic_calendar_weeks' | 'academic_bell_schedules', id: string, label: string) {
    if (!schoolId || !window.confirm(`Delete ${label}?`)) return;
    await runMutation(`${label} deleted.`, async () => {
      const { error: deleteError } = await requireSupabase().from(table).delete().eq('school_id', schoolId).eq('id', id);
      if (deleteError) throw deleteError;
    });
  }

  async function setCurrentYear(yearId: string) {
    await runMutation('Current academic year updated.', async () => {
      const { error: updateError } = await requireSupabase().rpc('set_current_academic_year', { target_year: yearId });
      if (updateError) throw updateError;
    });
  }

  async function exportCalendar() {
    if (!activeCalendar) return;
    const selectedTerm = terms.find((item) => item.id === exportTermId);
    const selectedAcademicYear = years.find((item) => item.id === exportYearId);
    if (exportPeriod === 'termly' && !selectedTerm) {
      setError('Choose a term before downloading a termly calendar.');
      return;
    }
    if (exportPeriod === 'yearly' && !selectedAcademicYear) {
      setError('Choose an academic year before downloading a yearly calendar.');
      return;
    }
    setExporting(true);
    setError('');
    setSuccess('');
    try {
      const rangeStart = exportPeriod === 'monthly'
        ? `${year}-${String(month + 1).padStart(2, '0')}-01`
        : exportPeriod === 'termly'
          ? selectedTerm?.start_date ?? ''
          : selectedAcademicYear?.start_date ?? '';
      const rangeEnd = exportPeriod === 'monthly'
        ? new Date(year, month + 1, 0).toISOString().slice(0, 10)
        : exportPeriod === 'termly'
          ? selectedTerm?.end_date ?? ''
          : selectedAcademicYear?.end_date ?? '';
      const client = requireSupabase();
      const [dateResult, eventResult] = await Promise.all([
        client.from('academic_calendar_dates')
          .select('event_date,title,date_type,lessons_allowed')
          .eq('school_id', schoolId)
          .eq('calendar_id', activeCalendar.id)
          .gte('event_date', rangeStart)
          .lte('event_date', rangeEnd)
          .order('event_date'),
        client.from('events')
          .select('title,starts_at,location')
          .eq('school_id', schoolId)
          .gte('ends_at', `${rangeStart}T00:00:00Z`)
          .lte('starts_at', `${rangeEnd}T23:59:59Z`)
          .order('starts_at'),
      ]);
      if (dateResult.error) throw dateResult.error;
      if (eventResult.error) throw eventResult.error;
      downloadCalendarPdf({
        schoolName: activeMembership?.school.name ?? 'School',
        calendarName: activeCalendar.name,
        period: exportPeriod,
        month,
        year,
        term: selectedTerm,
        academicYear: selectedAcademicYear,
        dates: (dateResult.data ?? []) as CalendarPdfDate[],
        events: (eventResult.data ?? []) as CalendarPdfEvent[],
        filename: `${activeCalendar.name}-${exportPeriod}-${exportPeriod === 'monthly'
          ? `${year}-${String(month + 1).padStart(2, '0')}`
          : exportPeriod === 'termly'
            ? selectedTerm?.name ?? 'term'
            : selectedAcademicYear?.name ?? 'year'}`,
      });
      setSuccess(`${exportPeriod[0].toUpperCase()}${exportPeriod.slice(1)} calendar PDF downloaded.`);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'Could not create the calendar PDF.');
    } finally {
      setExporting(false);
    }
  }

  if (!schoolId) return <ErrorState message="Select a school before opening the calendar." />;

  return (
    <div className="page-stack calendar-module">
      <header className="page-heading calendar-module-heading">
        <div><span className="eyebrow">{activeMembership?.school.name}</span><h1>Calendar</h1><p>One workspace for academic years, teaching days, school events, holidays, and timetable schedules.</p></div>
        <div className="calendar-module-actions">
          <label><span className="sr-only">Calendar</span><select value={calendarId} onChange={(event) => setCalendarId(event.target.value)} disabled={!calendars.length}>{calendars.map((item) => <option key={item.id} value={item.id}>{item.name}{item.division_name ? ` · ${item.division_name}` : ''}</option>)}</select></label>
          <button className="button button-quiet" type="button" onClick={() => setRefreshKey((value) => value + 1)} disabled={loading}><RefreshCw size={15} />Refresh</button>
        </div>
      </header>

      <section className="calendar-export-bar" aria-label="Download calendar">
        <div><Download size={17} /><span><strong>Download calendar</strong><small>PDF · school dates and events included</small></span></div>
        <label><span>Period</span><select value={exportPeriod} onChange={(event) => setExportPeriod(event.target.value as CalendarPdfPeriod)}><option value="monthly">Monthly</option><option value="termly">Termly</option><option value="yearly">Yearly</option></select></label>
        {exportPeriod === 'termly' && <label><span>Term</span><select value={exportTermId} onChange={(event) => setExportTermId(event.target.value)}><option value="">Choose a term</option>{terms.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        {exportPeriod === 'yearly' && <label><span>Academic year</span><select value={exportYearId} onChange={(event) => setExportYearId(event.target.value)}><option value="">Choose a year</option>{years.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        <button className="button button-primary" type="button" onClick={() => void exportCalendar()} disabled={loading || exporting || !activeCalendar}><Download size={15} />{exporting ? 'Creating PDF…' : 'Download PDF'}</button>
      </section>

      {error && <ErrorState message={error} />}
      {success && <SuccessMessage message={success} />}
      {canManage && <form className="calendar-create-inline" onSubmit={createCalendar}>
        <span><Plus size={16} /><strong>New calendar</strong></span>
        <input required minLength={2} maxLength={120} value={calendarName} onChange={(event) => setCalendarName(event.target.value)} placeholder="Calendar name" />
        <input maxLength={120} value={divisionName} onChange={(event) => setDivisionName(event.target.value)} placeholder="Division (optional)" />
        <button className="button button-primary" type="submit" disabled={saving}>Create</button>
      </form>}

      <nav className="calendar-module-tabs" aria-label="Calendar sections">
        {tabs.map((item) => <button type="button" key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)}>{item.label}</button>)}
      </nav>

      {loading ? <LoadingState label="Loading calendar…" /> : !activeCalendar ? <section className="calendar-panel"><EmptyState title="No calendar configured" detail={canManage ? 'Create a calendar above to begin.' : 'Your school has not configured a calendar yet.'} /></section> : (
        <>
          {tab === 'overview' && (
            <div className="calendar-overview">
              <section className="calendar-hero">
                <div><span className="eyebrow">{activeCalendar.name}</span><h2>{currentYear?.name ?? 'No academic year'}</h2><p>{currentYear ? `${displayDate(currentYear.start_date)} – ${displayDate(currentYear.end_date)}` : 'Add an academic year to begin planning.'}</p></div>
                <div><button className="button button-primary" type="button" onClick={() => setTab('month')}><CalendarDays size={16} />Open month view</button><button className="button button-quiet" type="button" onClick={() => setTab('dates')}><Plus size={16} />Add date</button></div>
              </section>
              <section className="calendar-metrics">
                <article><span><CalendarDays size={18} /></span><div><small>Academic years</small><strong>{summary?.academic_years ?? years.length}</strong></div></article>
                <article><span><Clock3 size={18} /></span><div><small>Terms</small><strong>{summary?.terms ?? terms.length}</strong></div></article>
                <article><span><Settings2 size={18} /></span><div><small>Teaching weeks</small><strong>{summary?.teaching_weeks ?? weeks.length}</strong></div></article>
                <article><span><Users size={18} /></span><div><small>Upcoming events</small><strong>{summary?.events ?? events.length}</strong></div></article>
              </section>
              <div className="calendar-overview-grid">
                <section className="calendar-panel">
                  <div className="calendar-panel-heading"><div><span className="eyebrow">Today</span><h2>{displayDate(today, { weekday: 'long', month: 'long', day: 'numeric' })}</h2></div><span className={`calendar-status ${dayClosed ? 'closed' : 'open'}`}>{dayClosed ? 'No lessons' : isOperatingDay ? 'Teaching day' : 'Non-teaching day'}</span></div>
                  {selectedFlags.length || selectedEvents.length ? <div className="calendar-agenda">{selectedFlags.map((item) => <article key={item.id}><span className={`calendar-date-dot ${item.date_type}`} /><div><strong>{item.title}</strong><small>{dateTypes.find((type) => type.id === item.date_type)?.label}</small></div></article>)}{selectedEvents.map((item) => <article key={item.id}><span className="calendar-date-dot event" /><div><strong>{item.title}</strong><small>{new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(item.starts_at))}{item.location ? ` · ${item.location}` : ''}</small></div></article>)}</div> : <EmptyState title="Nothing scheduled" detail="No calendar dates or events are scheduled for today." />}
                </section>
                <section className="calendar-panel">
                  <div className="calendar-panel-heading"><div><span className="eyebrow">Upcoming</span><h2>Next school events</h2></div><button type="button" onClick={() => setTab('dates')}>View all <ChevronRight size={14} /></button></div>
                  <div className="calendar-upcoming">{events.filter((item) => item.ends_at >= new Date().toISOString()).slice(0, 5).map((item) => <article key={item.id}><time>{displayDate(item.starts_at.slice(0, 10), { month: 'short', day: 'numeric' })}</time><div><strong>{item.title}</strong><small>{item.location || item.audience}</small></div></article>)}{!events.length && <p>No upcoming events.</p>}</div>
                </section>
              </div>
            </div>
          )}

          {tab === 'month' && (
            <section className="calendar-panel calendar-month-panel">
              <div className="calendar-month-toolbar"><button className="icon-button" type="button" onClick={() => { const next = new Date(year, month - 1, 1); setMonth(next.getMonth()); setYear(next.getFullYear()); }} aria-label="Previous month"><ArrowLeft size={17} /></button><div><span className="eyebrow">{activeCalendar.name}</span><h2>{monthTitle}</h2></div><button className="icon-button" type="button" onClick={() => { const next = new Date(year, month + 1, 1); setMonth(next.getMonth()); setYear(next.getFullYear()); }} aria-label="Next month"><ArrowRight size={17} /></button></div>
              <div className="calendar-month-grid"><div className="calendar-weekdays">{weekdays.map((day) => <span key={day}>{day.slice(0, 3)}</span>)}</div><div className="calendar-days">{monthDays.map((day) => {
                const key = dateKey(day);
                const flags = datesByDay.get(key) ?? [];
                const week = weeks.find((item) => key >= item.starts_on && key <= item.ends_on);
                const pattern = patterns.find((item) => item.id === week?.pattern_id) ?? selectedPattern;
                const open = patternDays.some((item) => item.pattern_id === pattern?.id && item.day_of_week === isoDay(key) && item.is_open);
                return <button type="button" key={key} className={`${day.getMonth() !== month ? 'outside' : ''}${selectedDate === key ? ' selected' : ''}${key === today ? ' today' : ''}${!open || flags.some((item) => !item.lessons_allowed) ? ' closed' : ''}`} onClick={() => { setSelectedDate(key); if (day.getMonth() !== month) { setMonth(day.getMonth()); setYear(day.getFullYear()); } }}>
                  <span>{day.getDate()}</span>{week && <small>W{week.week_number}</small>}<div>{flags.slice(0, 3).map((item) => <i key={item.id} className={item.date_type} title={item.title} />)}{events.some((item) => dateKey(new Date(item.starts_at)) === key) && <i className="event" />}</div>
                </button>;
              })}</div></div>
              <div className="calendar-legend">{dateTypes.map((item) => <span key={item.id}><i className={item.id} />{item.label}</span>)}</div>
              <aside className="calendar-selected-day"><div><span className="eyebrow">Selected date</span><h3>{displayDate(selectedDate, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</h3></div>{selectedFlags.length ? selectedFlags.map((item) => <article key={item.id}><strong>{item.title}</strong><small>{item.description || dateTypes.find((type) => type.id === item.date_type)?.label}</small></article>) : <p>No calendar dates on this day.</p>}{selectedEvents.map((item) => <article key={item.id}><strong>{item.title}</strong><small>{new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(item.starts_at))}{item.location ? ` · ${item.location}` : ''}</small></article>)}</aside>
            </section>
          )}

          {tab === 'structure' && (
            <div className="calendar-structure-grid">
              {canManage && <section className="calendar-panel"><div className="calendar-panel-heading"><div><span className="eyebrow">Academic setup</span><h2>Add academic year</h2></div></div><form className="calendar-form" onSubmit={createYear}><label className="field"><span>Year name</span><input required maxLength={80} value={yearName} onChange={(event) => setYearName(event.target.value)} placeholder="2026–2027" /></label><div className="form-row"><label className="field"><span>Starts</span><input required type="date" value={yearStart} onChange={(event) => setYearStart(event.target.value)} /></label><label className="field"><span>Ends</span><input required type="date" value={yearEnd} onChange={(event) => setYearEnd(event.target.value)} /></label></div><button className="button button-primary" type="submit" disabled={saving}>Create year</button></form></section>}
              <section className="calendar-panel"><div className="calendar-panel-heading"><div><span className="eyebrow">Academic years</span><h2>Year timeline</h2></div><span className="calendar-count">{years.length}</span></div><div className="calendar-record-list">{years.map((item) => <article key={item.id}><div><strong>{item.name}</strong><small>{displayDate(item.start_date)} – {displayDate(item.end_date)}</small></div>{item.is_current ? <span className="calendar-status open">Current</span> : canManage && <button type="button" onClick={() => void setCurrentYear(item.id)} disabled={saving}>Set current</button>}</article>)}</div></section>
              {canManage && <section className="calendar-panel"><div className="calendar-panel-heading"><div><span className="eyebrow">Terms</span><h2>Add term or semester</h2></div></div><form className="calendar-form" onSubmit={createTerm}><label className="field"><span>Academic year</span><select required value={termYearId} onChange={(event) => setTermYearId(event.target.value)}>{years.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="field"><span>Term name</span><input required maxLength={80} value={termName} onChange={(event) => setTermName(event.target.value)} /></label><div className="form-row"><label className="field"><span>Starts</span><input required type="date" value={termStart} onChange={(event) => setTermStart(event.target.value)} /></label><label className="field"><span>Ends</span><input required type="date" value={termEnd} onChange={(event) => setTermEnd(event.target.value)} /></label></div><button className="button button-primary" type="submit" disabled={saving || !years.length}>Create term</button></form></section>}
              <section className="calendar-panel"><div className="calendar-panel-heading"><div><span className="eyebrow">Terms</span><h2>Configured periods</h2></div><span className="calendar-count">{terms.length}</span></div><div className="calendar-record-list">{terms.map((item) => <article key={item.id}><div><strong>{item.name}</strong><small>{years.find((year) => year.id === item.academic_year_id)?.name} · {displayDate(item.start_date)} – {displayDate(item.end_date)}</small></div>{canManage && <button className="icon-button" type="button" onClick={() => void deleteRecord('terms', item.id, item.name)} aria-label={`Delete ${item.name}`}><Trash2 size={14} /></button>}</article>)}</div></section>
              {canManage && <section className="calendar-panel"><div className="calendar-panel-heading"><div><span className="eyebrow">Teaching pattern</span><h2>School operating days</h2></div></div><form className="calendar-form" onSubmit={savePattern}><label className="field"><span>Pattern name</span><input required maxLength={40} value={patternName} onChange={(event) => setPatternName(event.target.value)} placeholder="Standard" /></label><div className="calendar-day-picker">{weekdays.map((day, index) => <label key={day}><input type="checkbox" checked={operatingDays.includes(index + 1)} onChange={() => setOperatingDays((current) => current.includes(index + 1) ? current.filter((item) => item !== index + 1) : [...current, index + 1].sort())} />{day.slice(0, 3)}</label>)}</div><button className="button button-primary" type="submit" disabled={saving || !operatingDays.length}>Save pattern</button></form><div className="calendar-pattern-list">{patterns.map((pattern) => <div key={pattern.id}><strong>{pattern.name}</strong><span>{patternDays.filter((item) => item.pattern_id === pattern.id && item.is_open).map((item) => weekdays[item.day_of_week - 1].slice(0, 3)).join(', ') || 'No days'}</span></div>)}</div></section>}
              {canManage && <section className="calendar-panel"><div className="calendar-panel-heading"><div><span className="eyebrow">Teaching weeks</span><h2>Add week to the year</h2></div></div><form className="calendar-form" onSubmit={createWeek}><div className="form-row"><label className="field"><span>Week number</span><input required type="number" min={1} max={80} value={weekNumber} onChange={(event) => setWeekNumber(Number(event.target.value))} /></label><label className="field"><span>Cycle</span><select value={weekCycle} onChange={(event) => setWeekCycle(Number(event.target.value))}><option value={1}>Cycle A</option><option value={2}>Cycle B</option></select></label></div><label className="field"><span>Pattern</span><select required value={weekPatternId} onChange={(event) => setWeekPatternId(event.target.value)}>{patterns.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><div className="form-row"><label className="field"><span>Starts</span><input required type="date" value={weekStart} onChange={(event) => setWeekStart(event.target.value)} /></label><label className="field"><span>Ends</span><input required type="date" value={weekEnd} onChange={(event) => setWeekEnd(event.target.value)} /></label></div><button className="button button-primary" type="submit" disabled={saving || !selectedYear || !patterns.length}>Create week</button></form></section>}
              <section className="calendar-panel calendar-wide-panel"><div className="calendar-panel-heading"><div><span className="eyebrow">Teaching weeks</span><h2>Configured weeks</h2></div><span className="calendar-count">{weeks.length}</span></div><div className="calendar-week-list">{weeks.map((item) => <article key={item.id}><span>W{item.week_number}</span><div><strong>Cycle {item.cycle_week === 1 ? 'A' : 'B'} · {patterns.find((pattern) => pattern.id === item.pattern_id)?.name}</strong><small>{displayDate(item.starts_on)} – {displayDate(item.ends_on)}</small></div>{canManage && <button className="icon-button" type="button" onClick={() => void deleteRecord('academic_calendar_weeks', item.id, `Week ${item.week_number}`)} aria-label={`Delete week ${item.week_number}`}><Trash2 size={14} /></button>}</article>)}</div></section>
              {canManage && <section className="calendar-panel calendar-wide-panel"><div className="calendar-panel-heading"><div><span className="eyebrow">Bell schedules</span><h2>Daily timetable structure</h2></div></div><form className="calendar-inline-form" onSubmit={createBellSchedule}><label className="field"><span>Schedule name</span><input required maxLength={100} value={bellName} onChange={(event) => setBellName(event.target.value)} /></label><label className="field"><span>Pattern</span><select required value={bellPatternId} onChange={(event) => setBellPatternId(event.target.value)}>{patterns.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="field"><span>Cycle</span><select value={bellCycleWeeks} onChange={(event) => setBellCycleWeeks(Number(event.target.value))}><option value={1}>One week</option><option value={2}>Two weeks</option></select></label><button className="button button-primary" type="submit" disabled={saving || !patterns.length}>Create schedule</button></form><div className="calendar-schedule-list">{bellSchedules.map((item) => <article key={item.id}><strong>{item.name}</strong><span>{item.cycle_weeks === 1 ? 'One-week' : 'Two-week'} cycle · {patterns.find((pattern) => pattern.id === item.week_pattern_id)?.name}</span><button className="icon-button" type="button" onClick={() => void deleteRecord('academic_bell_schedules', item.id, item.name)} aria-label={`Delete ${item.name}`}><Trash2 size={14} /></button></article>)}</div></section>}
            </div>
          )}

          {tab === 'dates' && (
            <div className="calendar-dates-grid">
              <section className="calendar-panel"><div className="calendar-panel-heading"><div><span className="eyebrow">Calendar dates</span><h2>Dates and exceptions</h2></div><span className="calendar-count">{calendarDates.length}</span></div><div className="calendar-list-toolbar"><label className="calendar-search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search calendar dates" /></label><select value={dateFilter} onChange={(event) => setDateFilter(event.target.value as typeof dateFilter)}><option value="all">All types</option>{dateTypes.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></div><div className="calendar-date-list">{filteredDates.map((item) => <article key={item.id}><span className={`calendar-date-dot ${item.date_type}`} /><div><strong>{item.title}</strong><small>{displayDate(item.event_date)} · {dateTypes.find((type) => type.id === item.date_type)?.label}</small>{item.description && <p>{item.description}</p>}</div><span className={item.lessons_allowed ? 'calendar-lessons allowed' : 'calendar-lessons'}>{item.lessons_allowed ? 'Lessons allowed' : 'No lessons'}</span>{canManage && <button className="icon-button" type="button" onClick={() => void deleteRecord('academic_calendar_dates', item.id, item.title)} aria-label={`Delete ${item.title}`}><Trash2 size={14} /></button>}</article>)}</div></section>
              {canManage && <section className="calendar-panel calendar-date-editor"><div className="calendar-panel-heading"><div><span className="eyebrow">Add exception</span><h2>{displayDate(selectedDate)}</h2></div></div><form className="calendar-form" onSubmit={saveCalendarDate}><label className="field"><span>Title</span><input required maxLength={120} value={dateTitle} onChange={(event) => setDateTitle(event.target.value)} placeholder="e.g. Mid-term holiday" /></label><label className="field"><span>Description</span><textarea maxLength={500} value={dateDescription} onChange={(event) => setDateDescription(event.target.value)} /></label><label className="field"><span>Type</span><select value={dateType} onChange={(event) => setDateType(event.target.value as DateType)}>{dateTypes.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label className="field"><span>Academic year</span><select value={dateYearId} onChange={(event) => setDateYearId(event.target.value)}><option value="">Not assigned</option>{years.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="calendar-checkbox"><input type="checkbox" checked={dateLessonsAllowed} onChange={(event) => setDateLessonsAllowed(event.target.checked)} />Allow lessons on this date</label><button className="button button-primary" type="submit" disabled={saving}>Save calendar date</button></form></section>}
              <section className="calendar-panel calendar-wide-panel"><div className="calendar-panel-heading"><div><span className="eyebrow">School events</span><h2>Upcoming events</h2></div><span className="calendar-count">{events.length}</span></div><div className="calendar-event-list">{events.map((item) => <article key={item.id}><time>{displayDate(item.starts_at.slice(0, 10), { month: 'short', day: 'numeric' })}<span>{new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(item.starts_at))}</span></time><div><strong>{item.title}</strong><small>{item.location || item.audience}{item.description ? ` · ${item.description}` : ''}</small></div>{canManage && <button className="icon-button" type="button" onClick={() => void deleteRecord('events', item.id, item.title)} aria-label={`Delete ${item.title}`}><Trash2 size={14} /></button>}</article>)}</div></section>
              {canManage && <section className="calendar-panel calendar-wide-panel"><div className="calendar-panel-heading"><div><span className="eyebrow">Publish event</span><h2>Add a school event</h2></div></div><form className="calendar-event-form" onSubmit={createEvent}><label className="field"><span>Event title</span><input required maxLength={120} value={eventTitle} onChange={(event) => setEventTitle(event.target.value)} /></label><label className="field"><span>Location</span><input maxLength={120} value={eventLocation} onChange={(event) => setEventLocation(event.target.value)} /></label><label className="field"><span>Audience</span><select value={eventAudience} onChange={(event) => setEventAudience(event.target.value)}><option value="school">Whole school</option><option value="students">Students</option><option value="staff">Staff</option><option value="parents">Parents</option><option value="class">Specific class</option></select></label><label className="field"><span>Starts</span><input required type="datetime-local" value={eventStart} onChange={(event) => setEventStart(event.target.value)} /></label><label className="field"><span>Ends</span><input required type="datetime-local" value={eventEnd} onChange={(event) => setEventEnd(event.target.value)} /></label><label className="field calendar-event-description"><span>Description</span><textarea maxLength={500} value={eventDescription} onChange={(event) => setEventDescription(event.target.value)} /></label><button className="button button-primary" type="submit" disabled={saving}>Publish event</button></form></section>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
