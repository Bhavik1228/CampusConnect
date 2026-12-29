import { useEffect, useState } from 'react';
import { BellRing, CalendarDays } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';

type Announcement = {
  id: string;
  class_id: string | null;
  title: string;
  content: string;
  audience: 'school' | 'class' | 'staff' | 'students' | 'parents';
  published_at: string;
  school_class: { name: string } | { name: string }[] | null;
};

function className(value: Announcement['school_class']) {
  return Array.isArray(value) ? value[0]?.name ?? null : value?.name ?? null;
}

function readableError(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    const code = 'code' in error && typeof error.code === 'string' ? `${error.code}: ` : '';
    return `${code}${error.message}`;
  }
  return 'Announcements could not be loaded. Please try again.';
}

export function StudentAnnouncementsPage() {
  const { activeMembership, user } = useAuth();
  const schoolId = activeMembership?.school_id;
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!schoolId) {
      setAnnouncements([]);
      setLoading(false);
      return;
    }

    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const client = requireSupabase();
        const { data: student, error: studentError } = await client.from('students')
          .select('class_id')
          .eq('school_id', schoolId)
          .eq('profile_id', user?.id ?? '')
          .maybeSingle();
        if (studentError) throw studentError;
        if (!student) throw new Error('Your student record is not linked to this account. Ask your school for help.');

        const { data, error: queryError } = await client
          .from('announcements')
          .select('id,class_id,title,content,audience,published_at,school_class:school_classes(name)')
          .eq('school_id', schoolId)
          .not('published_at', 'is', null)
          .order('published_at', { ascending: false });
        if (queryError) throw queryError;
        const visibleAnnouncements = ((data ?? []) as unknown as Announcement[]).filter((announcement) => (
          announcement.audience === 'school'
          || announcement.audience === 'students'
          || (announcement.audience === 'class' && announcement.class_id === student.class_id)
        ));
        if (active) setAnnouncements(visibleAnnouncements);
        await Promise.all(visibleAnnouncements.map((item) =>
          client.rpc('mark_announcement_read', { target_announcement: item.id }),
        ));
      } catch (loadError) {
        console.error('Student announcements failed to load.', loadError);
        if (active) setError(readableError(loadError));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [schoolId, user?.id]);

  return <div className="page-stack">
    <header className="page-heading">
      <div>
        <span className="eyebrow">{activeMembership?.school.name}</span>
        <h1>School announcements</h1>
        <p>Updates shared with your school, your class, or students.</p>
      </div>
    </header>
    {error && <ErrorState message={error} />}
    {loading ? <LoadingState label="Loading your announcements…" /> : announcements.length === 0
      ? <EmptyState title="No announcements yet" detail="New school and class updates will appear here when they are published." />
      : <section className="page-stack" aria-label="Published announcements">
        {announcements.map((announcement) => {
          const audience = announcement.audience === 'school'
            ? 'Whole school'
            : announcement.audience === 'class'
              ? className(announcement.school_class) ?? 'Your class'
              : 'Students';
          return <article className="content-card" key={announcement.id}>
            <div className="section-heading">
              <div>
                <span className="eyebrow"><BellRing size={14} /> {audience}</span>
                <h2>{announcement.title}</h2>
              </div>
              <span className="table-count"><CalendarDays size={14} />{new Intl.DateTimeFormat(undefined, {
                dateStyle: 'medium',
                timeZone: activeMembership?.school.timezone ?? undefined,
              }).format(new Date(announcement.published_at))}</span>
            </div>
            <p style={{ whiteSpace: 'pre-wrap' }}>{announcement.content}</p>
          </article>;
        })}
      </section>}
  </div>;
}
