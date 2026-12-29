import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { useLocation } from 'react-router-dom';
import { ErrorState, LoadingState } from '../components/Feedback';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';
import { invokeSystemOwnerAction } from '../lib/system-owner-actions';

type WrappedData = {
  role: 'school_admin' | 'teacher' | 'student' | 'system_owner';
  period: { start: string; end: string };
  metrics: Record<string, unknown>;
  insufficient: Record<string, boolean>;
};

const roleNames: Record<WrappedData['role'], string> = {
  school_admin: 'School Admin',
  teacher: 'Teacher',
  student: 'Student',
  system_owner: 'System Owner',
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function formatNumber(value: unknown): string {
  return new Intl.NumberFormat().format(asNumber(value));
}

function formatMoney(value: unknown): string {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(asNumber(value));
}

function metricRows(data: WrappedData): Array<{ label: string; value: string; insufficient?: boolean }> {
  const m = data.metrics;
  const attendance = asRecord(m.attendance);
  const academic = asRecord(m.academic_performance);
  const studentPerformance = asRecord(m.student_performance);
  const improvement = asRecord(m.academic_improvement);
  const schoolActivity = asRecord(m.school_activity);
  if (data.role === 'school_admin') return [
    { label: 'Active students', value: formatNumber(m.total_students) },
    { label: 'Active teachers', value: formatNumber(m.total_teachers) },
    { label: '2026 enrolments', value: formatNumber(m.enrolment_2026) },
    { label: '2025 enrolments', value: formatNumber(m.enrolment_2025) },
    { label: 'Attendance marks', value: formatNumber(attendance.total), insufficient: data.insufficient.attendance },
    { label: 'Attendance present', value: formatNumber(attendance.present), insufficient: data.insufficient.attendance },
    { label: 'Exam average', value: `${asNumber(academic.average_percentage).toFixed(1)}%`, insufficient: data.insufficient.academic_performance },
    { label: 'Examinations created', value: formatNumber(m.examinations_2026) },
    { label: 'Assignments completed', value: formatNumber(m.assignments_completed_2026) },
    { label: 'Fees collected', value: formatMoney(m.fees_collected_2026), insufficient: data.insufficient.fees },
    { label: 'Outstanding fees', value: formatMoney(m.outstanding_fees) },
    { label: 'Library borrowing', value: formatNumber(m.library_borrowing_2026), insufficient: data.insufficient.library },
    { label: 'Department performance', value: 'Insufficient verified data', insufficient: true },
    { label: 'School runtime activity', value: formatNumber(schoolActivity.runtime_events) },
  ];
  if (data.role === 'teacher') return [
    { label: 'Lessons conducted', value: formatNumber(m.lessons_conducted), insufficient: data.insufficient.lessons },
    { label: 'Classes taught', value: formatNumber(m.classes_taught) },
    { label: 'Attendance registers submitted', value: formatNumber(m.attendance_submitted) },
    { label: 'Examinations created', value: formatNumber(m.examinations_created) },
    { label: 'Assignments created', value: formatNumber(m.assignments_created) },
    { label: 'Student exam average', value: `${asNumber(studentPerformance.average_percentage).toFixed(1)}%`, insufficient: data.insufficient.student_performance },
    { label: 'Teaching workspace activity', value: formatNumber(m.teaching_activity) },
  ];
  if (data.role === 'student') return [
    { label: 'Attendance', value: `${asNumber(attendance.percentage).toFixed(1)}%`, insufficient: data.insufficient.attendance },
    { label: 'Academic exam average', value: `${asNumber(academic.average_percentage).toFixed(1)}%`, insufficient: data.insufficient.academic_performance },
    { label: 'Examination results', value: formatNumber(m.examination_results) },
    { label: 'Assignments completed', value: formatNumber(m.assignments_completed) },
    { label: 'Library borrowing', value: formatNumber(m.library_borrowing) },
    { label: 'First exam average', value: `${asNumber(improvement.first_average).toFixed(1)}%`, insufficient: data.insufficient.improvement },
    { label: 'Latest exam average', value: `${asNumber(improvement.latest_average).toFixed(1)}%`, insufficient: data.insufficient.improvement },
    { label: 'Achievements', value: 'No verifiable achievement records', insufficient: true },
  ];
  return [
    { label: 'Registered schools', value: formatNumber(m.total_registered_schools) },
    { label: 'Active schools', value: formatNumber(m.active_schools) },
    { label: '2026 registrations', value: formatNumber(m.new_registrations_2026) },
    { label: '2025 registrations', value: formatNumber(m.registrations_2025) },
    { label: 'Platform activity events', value: formatNumber(m.platform_activity_2026), insufficient: data.insufficient.platform_activity },
    { label: 'Active users', value: formatNumber(m.active_users_2026) },
    { label: 'Active sessions', value: formatNumber(m.active_sessions_2026) },
    { label: 'Operational events', value: formatNumber(m.operational_events_2026) },
  ];
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function Wrapped2026Page() {
  const { activeMembership } = useAuth();
  const location = useLocation();
  const [data, setData] = useState<WrappedData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const systemOwner = location.pathname === '/system-owner/wrapped';

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const targetSchool = systemOwner ? null : activeMembership?.school_id;
      if (!systemOwner && !targetSchool) throw new Error('Select a school to view Wrapped 2026.');
      let result: unknown;
      if (systemOwner) {
        const { data: response, error: actionError } = await invokeSystemOwnerAction({ body: { action: 'wrapped-2026' } });
        if (actionError) throw actionError;
        result = response?.wrapped;
      } else {
        const { data: rpcResult, error: rpcError } = await requireSupabase().rpc('get_campus_wrapped_2026', { target_school: targetSchool });
        if (rpcError) throw rpcError;
        result = rpcResult;
      }
      if (!result || typeof result !== 'object') throw new Error('Wrapped 2026 returned invalid data.');
      setData(result as WrappedData);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load Wrapped 2026.');
    } finally {
      setLoading(false);
    }
  }, [activeMembership?.school_id, systemOwner]);

  useEffect(() => { void load(); }, [load]);
  const rows = useMemo(() => data ? metricRows(data) : [], [data]);

  function downloadPdf() {
    if (!data) return;
    const doc = new jsPDF();
    doc.setFontSize(22);
    doc.text('Campus Connect Wrapped 2026', 14, 20);
    doc.setFontSize(12);
    doc.text(`${roleNames[data.role]} · Actual historical data from 1 Jan to 31 Dec 2026`, 14, 30);
    rows.forEach((row, index) => {
      const y = 45 + index * 9;
      if (y > 275) { doc.addPage(); }
      doc.text(`${row.label}: ${row.insufficient ? 'Insufficient verified data' : row.value}`, 14, y > 275 ? 20 : y);
    });
    doc.save(`campus-connect-wrapped-2026-${data.role}.pdf`);
  }

  async function createCardBlob(): Promise<Blob> {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 675;
    const context = canvas.getContext('2d');
    if (!context || !data) throw new Error('The summary card could not be created.');
    context.fillStyle = '#091326';
    context.fillRect(0, 0, 1200, 675);
    context.fillStyle = '#7c3aed';
    context.fillRect(0, 0, 18, 675);
    context.fillStyle = '#ffffff';
    context.font = '700 58px Arial';
    context.fillText('Campus Connect Wrapped 2026', 70, 105);
    context.font = '400 28px Arial';
    context.fillText(`${roleNames[data.role]} · Actual 2026 data`, 70, 155);
    const highlights = rows.filter((row) => !row.insufficient).slice(0, 4);
    highlights.forEach((row, index) => {
      context.fillStyle = '#a78bfa';
      context.font = '700 26px Arial';
      context.fillText(row.label, 70, 245 + index * 80);
      context.fillStyle = '#ffffff';
      context.font = '700 42px Arial';
      context.fillText(row.value, 70, 292 + index * 80);
    });
    context.fillStyle = '#94a3b8';
    context.font = '400 22px Arial';
    context.fillText('Historical records only · Missing data is never estimated', 70, 630);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Card export failed.')), 'image/png'));
  }

  async function shareCard() {
    try {
      const blob = await createCardBlob();
      const file = new File([blob], 'campus-connect-wrapped-2026.png', { type: 'image/png' });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: 'Campus Connect Wrapped 2026', files: [file] });
      } else {
        downloadBlob(blob, 'campus-connect-wrapped-2026.png');
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not share the summary card.');
    }
  }

  if (loading) return <LoadingState label="Loading actual 2026 records…" />;
  if (error) return <ErrorState message={error} />;
  if (!data) return <ErrorState message="Wrapped 2026 is unavailable." />;
  return (
    <main className="wrapped-page">
      <section className="wrapped-hero">
        <span className="eyebrow">Campus Connect Wrapped 2026</span>
        <h1>{roleNames[data.role]} year in review</h1>
        <p>Actual historical records from 1 January to 31 December 2026. No estimates, fabricated values, or cross-school records.</p>
        <div className="wrapped-actions">
          <button className="button button-primary" type="button" onClick={downloadPdf}><Download size={16} /> Download PDF report</button>
          <button className="button button-quiet" type="button" onClick={() => void shareCard()}><Share2 size={16} /> Share summary card</button>
        </div>
      </section>
      <section className="wrapped-grid">
        {rows.map((row) => <article className={`wrapped-card${row.insufficient ? ' insufficient' : ''}`} key={row.label}>
          <span>{row.label}</span>
          <strong>{row.insufficient ? 'Insufficient verified data' : row.value}</strong>
          {row.insufficient && <small>Campus Connect did not find enough actual 2026 records to calculate this metric.</small>}
        </article>)}
      </section>
      {data.role === 'school_admin' && Array.isArray(data.metrics.most_populated_classes) && data.metrics.most_populated_classes.length > 0 && <section className="content-card">
        <h2>Most populated classes</h2>
        <ul>{(data.metrics.most_populated_classes as Array<{ class: string; students: number }>).map((item) => <li key={item.class}>{item.class}: {item.students} students</li>)}</ul>
      </section>}
      {data.role === 'system_owner' && Array.isArray(data.metrics.feature_adoption) && data.metrics.feature_adoption.length > 0 && <section className="content-card">
        <h2>Feature adoption from actual page activity</h2>
        <ul>{(data.metrics.feature_adoption as Array<{ feature: string; events: number }>).map((item) => <li key={item.feature}>{item.feature}: {item.events} page events</li>)}</ul>
      </section>}
    </main>
  );
}
