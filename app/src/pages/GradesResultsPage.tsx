import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  AlertTriangle, Award, CalendarDays, Check, ChevronLeft, ChevronRight, Download, Eye, FileText,
  GraduationCap, History, LockKeyhole, MessageSquare, Pencil, Plus, Save, Search, Settings2,
  ShieldCheck, Sparkles, X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ErrorState, LoadingState, SuccessMessage } from '../components/Feedback';
import { DraftRecoveryControls } from '../components/DraftRecoveryControls';
import { requireSupabase } from '../lib/supabase';
import { useRecoverableDraft } from '../lib/recoverable-drafts';
import { PdfPreviewDialog } from '../components/PdfPreviewDialog';
import {
  documentVerificationUrl,
  listAcademicReportDocuments,
  prepareAcademicReportDocument,
  savePdfBlob,
  storeOfficialDocument,
  type AcademicReportDocument,
} from '../lib/official-documents';
import './GradesStudentReports.css';

type ResultStatus = 'draft' | 'approved' | 'published';
type Result = {
  id: string;
  student_id: string;
  assessment_id: string;
  created_by: string;
  marks_obtained: number;
  maximum_marks: number;
  percentage: number;
  assessment_date: string;
  notes: string;
  teacher_comment: string;
  status: ResultStatus;
  correction_reason: string;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
};
type ResultRevision = {
  result_id: string;
  previous_marks: number;
  previous_comment: string;
  reason: string;
  created_at: string;
};
type Student = {
  id: string;
  student_number: string;
  first_name: string;
  last_name: string;
  status: string;
  class_id: string | null;
};
type ClassChoice = { id: string; name: string };
type Assessment = {
  id: string;
  title: string;
  subject: string;
  total_marks: number;
};
type ReportTemplate = {
  id: string;
  school_id: string;
  name: string;
  layout: TemplateLayout;
  title: string;
  subtitle: string;
  accent_color: string;
  footer: string;
};
type TemplateLayout = 'classic' | 'modern' | 'minimal' | 'academic' | 'vibrant';
type GradingScale = {
  grading_scale: 'percentage' | 'letter' | 'gpa' | 'custom';
  grade_boundaries: Record<string, number>;
};
type ResultForm = {
  student_id: string;
  assessment_id: string;
  marks_obtained: string;
  assessment_date: string;
  teacher_comment: string;
  correction_reason: string;
};

const BUILT_IN_TEMPLATES: Omit<ReportTemplate, 'id' | 'school_id'>[] = [
  { name: 'Classic', layout: 'classic', title: 'STUDENT REPORT', subtitle: 'Academic achievement & progress', accent_color: '#087E83', footer: 'Prepared by the school administration' },
  { name: 'Modern', layout: 'modern', title: 'LEARNING REPORT', subtitle: 'A clear view of progress this term', accent_color: '#167b82', footer: 'Every step forward matters.' },
  { name: 'Minimal', layout: 'minimal', title: 'ACADEMIC RECORD', subtitle: 'Student assessment summary', accent_color: '#344256', footer: 'Official student record' },
  { name: 'Academic', layout: 'academic', title: 'TERM RESULTS', subtitle: 'Assessment results & teacher feedback', accent_color: '#8c612d', footer: 'Learning with purpose' },
  { name: 'Vibrant', layout: 'vibrant', title: 'MY PROGRESS', subtitle: 'Celebrating achievement and growth', accent_color: '#d35476', footer: 'Keep curious. Keep growing.' },
];
const DEFAULT_BOUNDARIES: Record<string, number> = {
  'A*': 90, A: 80, B: 70, C: 60, D: 50, E: 40, U: 0,
};
const MAX_CLASS_REPORT_STUDENTS = 100;
const EMPTY_FORM: ResultForm = {
  student_id: '', assessment_id: '', marks_obtained: '', assessment_date: new Date().toISOString().slice(0, 10),
  teacher_comment: '', correction_reason: '',
};

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

async function loadReportLogo(url: string | null) {
  if (!url || !/^https:\/\//i.test(url)) return null;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`School logo request failed (${response.status}).`);
  const blob = await response.blob();
  if (!['image/png', 'image/jpeg'].includes(blob.type) || blob.size > 2_000_000) {
    throw new Error('School logo must be a PNG or JPEG under 2 MB.');
  }
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the school logo.'));
    reader.readAsDataURL(blob);
  });
  return { data, format: blob.type === 'image/png' ? 'PNG' as const : 'JPEG' as const };
}

function formatDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString(undefined, {
    day: 'numeric', month: 'short', year: 'numeric',
  });
}

function formatReportPeriod(fromDate: string, toDate: string) {
  if (!fromDate && !toDate) return 'All published results';
  return `${fromDate ? formatDate(fromDate) : 'All dates'} to ${toDate ? formatDate(toDate) : 'Present'}`;
}

function gradeFor(percentage: number, boundaries: Record<string, number>) {
  const entry = Object.entries(boundaries)
    .filter(([, boundary]) => Number.isFinite(Number(boundary)))
    .sort((left, right) => Number(right[1]) - Number(left[1]))
    .find(([, boundary]) => percentage >= Number(boundary));
  return entry?.[0] ?? '—';
}

function median(values: number[]) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function loadSchoolStudents(schoolId: string, profileId?: string) {
  const rows: Student[] = [];
  for (let offset = 0; ; offset += 500) {
    let query = requireSupabase().from('students')
      .select('id,student_number,first_name,last_name,status,class_id')
      .eq('school_id', schoolId);
    if (profileId) query = query.eq('profile_id', profileId);
    const { data, error } = await query.order('last_name').order('first_name').order('id').range(offset, offset + 499);
    if (error) throw error;
    const batch = (data ?? []) as Student[];
    rows.push(...batch);
    if (batch.length < 500) return rows;
  }
}

async function loadSchoolResults(schoolId: string, studentId?: string) {
  const rows: Result[] = [];
  for (let offset = 0; ; offset += 500) {
    let query = requireSupabase().from('learning_assessment_results')
      .select('*').eq('school_id', schoolId);
    if (studentId) query = query.eq('student_id', studentId).eq('status', 'published');
    const { data, error } = await query
      .order('assessment_date', { ascending: false }).order('created_at', { ascending: false }).order('id')
      .range(offset, offset + 499);
    if (error) throw error;
    const batch = (data ?? []) as Result[];
    rows.push(...batch);
    if (batch.length < 500) return rows;
  }
}

async function loadSchoolClasses(schoolId: string) {
  const rows: ClassChoice[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await requireSupabase().from('school_classes')
      .select('id,name').eq('school_id', schoolId).order('name').order('id').range(offset, offset + 499);
    if (error) throw error;
    const batch = (data ?? []) as ClassChoice[];
    rows.push(...batch);
    if (batch.length < 500) return rows;
  }
}

function hexRgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ];
}

function drawReportPage(
  pdf: jsPDF,
  student: Student,
  studentResults: Result[],
  assessmentsById: Map<string, Assessment>,
  template: Omit<ReportTemplate, 'id' | 'school_id'>,
  school: {
    name: string;
    address?: string | null;
    motto?: string | null;
    primary_color?: string | null;
    contact_email?: string | null;
    contact_phone?: string | null;
    website?: string | null;
    logo_path?: string | null;
  },
  boundaries: Record<string, number>,
  pageIndex = 0,
  reportPageCount = 1,
  verificationQr?: string,
  documentReference?: string,
  logoData?: { data: string; format: 'PNG' | 'JPEG' },
  reportPeriod = 'All published results',
) {
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const [red, green, blue] = hexRgb(template.accent_color || school.primary_color || '#087E83');
  const margin = 42;
  const headerHeight = template.layout === 'minimal' ? 90 : 116;
  const lightHeader = template.layout === 'minimal' || template.layout === 'academic';
  if (logoData) {
    try {
      const image = pdf.getImageProperties(logoData.data);
      const scale = Math.min(42 / image.width, 42 / image.height);
      pdf.addImage(logoData.data, logoData.format, margin + 16, 37,
        image.width * scale, image.height * scale);
    } catch (imageError) {
      console.warn('School logo could not be embedded in the student report.', imageError);
    }
  }
  if (template.layout === 'minimal') {
    pdf.setDrawColor(red, green, blue);
    pdf.setLineWidth(2);
    pdf.line(margin + 12, 39, margin + 12, 28 + headerHeight - 6);
  } else if (template.layout === 'academic') {
    pdf.setFillColor(250, 246, 237);
    pdf.roundedRect(margin, 28, width - margin * 2, headerHeight, 12, 12, 'F');
    pdf.setFillColor(red, green, blue);
    pdf.rect(margin, 28 + headerHeight - 4, width - margin * 2, 4, 'F');
  } else {
    pdf.setFillColor(red, green, blue);
    pdf.roundedRect(margin, 28, width - margin * 2, headerHeight, 12, 12, 'F');
    pdf.rect(margin, 28 + headerHeight - 12, width - margin * 2, 12, 'F');
    if (template.layout === 'vibrant') {
      pdf.setDrawColor(255, 255, 255);
      pdf.setLineWidth(1.5);
      pdf.circle(width - margin - 48, 63, 18, 'S');
      pdf.circle(width - margin - 48, 63, 10, 'S');
    }
  }
  pdf.setTextColor(lightHeader ? 43 : 255, lightHeader ? 48 : 255, lightHeader ? 66 : 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  const schoolNameX = margin + (logoData ? 64 : template.layout === 'minimal' ? 22 : 24);
  pdf.text(school.name.toUpperCase(), schoolNameX, 54, {
    maxWidth: width - schoolNameX - margin - 210,
  });
  pdf.setFontSize(template.layout === 'vibrant' ? 20 : 18);
  pdf.text(pageIndex > 0 ? `${template.title} - CONTINUED` : template.title, schoolNameX, 80, {
    maxWidth: width - schoolNameX - margin - 20,
  });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.text(template.subtitle || 'Academic achievement & progress', schoolNameX, 98, {
    maxWidth: width - schoolNameX - margin - 20,
  });
  const schoolDetails = [school.address, school.contact_phone, school.contact_email, school.website]
    .filter((detail): detail is string => Boolean(detail?.trim()));
  if (schoolDetails.length) {
    pdf.setFontSize(8);
    pdf.setTextColor(lightHeader ? 113 : 255, lightHeader ? 120 : 255, lightHeader ? 140 : 255);
    const contactLines = pdf.splitTextToSize(schoolDetails.join(' · '), 180).slice(0, 2);
    pdf.text(contactLines, width - margin - 24, 54, { align: 'right', maxWidth: 180 });
  }

  let y = 28 + headerHeight + 26;
  pdf.setTextColor(39, 43, 67);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(15);
  pdf.text(`${student.first_name} ${student.last_name}`, margin + 10, y);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(113, 120, 140);
  pdf.text(`Student ID  ${student.student_number}`, margin + 10, y + 17);
  pdf.text(`Report date  ${new Date().toLocaleDateString()}`, width - margin - 10, y + 17, { align: 'right' });
  pdf.setFontSize(8);
  pdf.text(`Assessment window  ${reportPeriod}`, margin + 10, y + 31, { maxWidth: width - margin * 2 - 20 });
  y += 50;

  const totalMarks = studentResults.reduce((total, result) => total + Number(result.marks_obtained), 0);
  const possibleMarks = studentResults.reduce((total, result) => total + Number(result.maximum_marks), 0);
  const average = possibleMarks ? (totalMarks / possibleMarks) * 100 : 0;
  const cards = [
    ['ASSESSMENTS', String(studentResults.length)],
    ['TOTAL MARKS', `${totalMarks.toFixed(1)} / ${possibleMarks.toFixed(1)}`],
    ['OVERALL', `${average.toFixed(1)}%`],
    ['GRADE', gradeFor(average, boundaries)],
  ];
  const cardGap = 9;
  const cardWidth = (width - margin * 2 - 20 - cardGap * 3) / 4;
  cards.forEach(([label, value], index) => {
    const x = margin + 10 + index * (cardWidth + cardGap);
    pdf.setFillColor(index === 2 ? red : 246, index === 2 ? green : 247, index === 2 ? blue : 251);
    pdf.roundedRect(x, y, cardWidth, 48, 7, 7, 'F');
    pdf.setTextColor(index === 2 ? 255 : 135, index === 2 ? 255 : 139, index === 2 ? 255 : 158);
    pdf.setFontSize(7);
    pdf.setFont('helvetica', 'bold');
    pdf.text(label, x + 9, y + 15);
    pdf.setTextColor(index === 2 ? 255 : 46, index === 2 ? 255 : 51, index === 2 ? 255 : 73);
    pdf.setFontSize(value.length > 13 ? 10 : 13);
    pdf.text(value, x + 9, y + 35);
  });
  y += 68;

  pdf.setTextColor(44, 49, 70);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.text('ASSESSMENT RESULTS', margin + 10, y);
  y += 12;
  const columns = [
    { title: 'SUBJECT / ASSESSMENT', x: margin + 12, width: 205 },
    { title: 'DATE', x: margin + 226, width: 72 },
    { title: 'MARK', x: margin + 306, width: 72 },
    { title: 'RESULT', x: margin + 385, width: 70 },
  ];
  pdf.setFillColor(246, 247, 251);
  pdf.roundedRect(margin + 8, y, width - margin * 2 - 16, 23, 4, 4, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7);
  pdf.setTextColor(117, 123, 143);
  for (const column of columns) pdf.text(column.title, column.x, y + 15);
  y += 23;

  const rowsPerPage = 10;
  const pageResults = studentResults.slice(pageIndex * rowsPerPage, (pageIndex + 1) * rowsPerPage);
  pageResults.forEach((result, index) => {
    const assessment = assessmentsById.get(result.assessment_id);
    if (index % 2 === 1) {
      pdf.setFillColor(250, 250, 252);
      pdf.rect(margin + 8, y, width - margin * 2 - 16, 31, 'F');
    }
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(47, 52, 73);
    pdf.text((assessment?.subject || 'Assessment').slice(0, 31), columns[0].x, y + 12);
    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(111, 117, 137);
    pdf.setFontSize(7);
    pdf.text((assessment?.title || 'Assessment').slice(0, 42), columns[0].x, y + 24);
    pdf.text(formatDate(result.assessment_date), columns[1].x, y + 18);
    pdf.text(`${Number(result.marks_obtained).toFixed(1)} / ${Number(result.maximum_marks).toFixed(1)}`, columns[2].x, y + 18);
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(red, green, blue);
    pdf.text(`${Number(result.percentage).toFixed(1)}% · ${gradeFor(Number(result.percentage), boundaries)}`, columns[3].x, y + 18);
    y += 31;
  });

  if (school.motto && pageIndex === 0 && y < height - 65) {
    pdf.setFont('helvetica', 'italic');
    pdf.setFontSize(8);
    pdf.setTextColor(125, 130, 147);
    pdf.text(school.motto.slice(0, 110), width / 2, height - 65, { align: 'center', maxWidth: width - 120 });
  }
  pdf.setDrawColor(232, 234, 241);
  pdf.line(margin + 10, height - 52, width - margin - 10, height - 52);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7);
  pdf.setTextColor(144, 149, 164);
  pdf.text(template.footer || 'Confidential student report', margin + 10, height - 39);
  pdf.text(`PAGE ${pageIndex + 1} OF ${reportPageCount}`, width - margin - 10, height - 39, { align: 'right' });
  if (verificationQr) {
    pdf.addImage(verificationQr, 'PNG', width - margin - 47, height - 101, 34, 34);
    pdf.setFontSize(5.5);
    pdf.text('SCAN TO VERIFY', width - margin - 30, height - 62, { align: 'center' });
    if (documentReference) {
      pdf.setFontSize(6);
      pdf.text(documentReference, width - margin - 30, height - 56, { align: 'center', maxWidth: 62 });
    }
  }
}

  type ReportFeedbackBlock = { heading: string[]; comment: string[] };

  function paginateReportFeedback(pdf: jsPDF, results: Result[], assessmentsById: Map<string, Assessment>) {
    const width = pdf.internal.pageSize.getWidth();
    const height = pdf.internal.pageSize.getHeight();
    const contentWidth = width - 2 * 42 - 36;
    const contentBottom = height - 112;
    const firstLineY = 164;
    const pages: ReportFeedbackBlock[][] = [];
    let page: ReportFeedbackBlock[] = [];
    let y = firstLineY;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);

    for (const result of results) {
      if (!result.teacher_comment.trim()) continue;
      const assessment = assessmentsById.get(result.assessment_id);
      const heading = pdf.splitTextToSize(
        `${assessment?.subject || 'Assessment'} · ${assessment?.title || 'Assessment'} · ${formatDate(result.assessment_date)}`,
        contentWidth,
      ).slice(0, 4);
      const comment = pdf.splitTextToSize(result.teacher_comment.trim(), contentWidth);
      let commentOffset = 0;
      while (commentOffset < comment.length) {
        const availableHeight = contentBottom - y;
        const commentLineCapacity = Math.floor((availableHeight - heading.length * 10 - 28) / 10);
        if (commentLineCapacity < 1) {
          if (page.length) pages.push(page);
          page = [];
          y = firstLineY;
          continue;
        }
        const lines = comment.slice(commentOffset, commentOffset + commentLineCapacity);
        page.push({ heading, comment: lines });
        y += 28 + heading.length * 10 + lines.length * 10 + 8;
        commentOffset += lines.length;
        if (commentOffset < comment.length) {
          pages.push(page);
          page = [];
          y = firstLineY;
        }
      }
    }
    if (page.length) pages.push(page);
    return pages;
  }

  function drawReportFeedbackPage(
    pdf: jsPDF,
    student: Student,
    blocks: ReportFeedbackBlock[],
    template: Omit<ReportTemplate, 'id' | 'school_id'>,
    school: { name: string; primary_color?: string | null },
    pageNumber: number,
    pageCount: number,
    verificationQr?: string,
    documentReference?: string,
    logoData?: { data: string; format: 'PNG' | 'JPEG' },
  ) {
    const width = pdf.internal.pageSize.getWidth();
    const height = pdf.internal.pageSize.getHeight();
    const margin = 42;
    const [red, green, blue] = hexRgb(template.accent_color || school.primary_color || '#087E83');
    const lightHeader = template.layout === 'minimal' || template.layout === 'academic';

    if (template.layout === 'minimal') {
      pdf.setDrawColor(red, green, blue);
      pdf.setLineWidth(2);
      pdf.line(margin + 12, 39, margin + 12, 124);
    } else {
      pdf.setFillColor(red, green, blue);
      pdf.roundedRect(margin, 28, width - margin * 2, 96, 12, 12, 'F');
    }
    if (logoData) {
      try {
        const image = pdf.getImageProperties(logoData.data);
        const scale = Math.min(34 / image.width, 34 / image.height);
        pdf.addImage(logoData.data, logoData.format, margin + 16, 40, image.width * scale, image.height * scale);
      } catch (imageError) {
        console.warn('School logo could not be embedded in the report feedback page.', imageError);
      }
    }
    pdf.setTextColor(...(lightHeader ? [43, 48, 66] as [number, number, number] : [255, 255, 255] as [number, number, number]));
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.text(school.name.toUpperCase(), margin + (logoData ? 60 : 16), 52, {
      maxWidth: width - margin * 2 - (logoData ? 90 : 32),
    });
    pdf.setFontSize(16);
    pdf.text(`${template.title} · CONTINUED`, margin + 16, 82, { maxWidth: width - margin * 2 - 32 });
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.text(template.subtitle || 'Academic achievement & progress', margin + 16, 101, { maxWidth: width - margin * 2 - 32 });
    pdf.setTextColor(39, 43, 67);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text(`${student.first_name} ${student.last_name} · ${student.student_number}`, margin + 10, 149, { maxWidth: width - margin * 2 - 20 });
    pdf.setFontSize(9);
    pdf.text('TEACHER FEEDBACK', margin + 10, 161);

    let y = 164;
    const blockWidth = width - margin * 2 - 20;
    for (const block of blocks) {
      const blockHeight = 28 + block.heading.length * 10 + block.comment.length * 10;
      pdf.setFillColor(248, 250, 251);
      pdf.roundedRect(margin + 8, y, blockWidth, blockHeight, 5, 5, 'F');
      pdf.setDrawColor(225, 232, 236);
      pdf.roundedRect(margin + 8, y, blockWidth, blockHeight, 5, 5, 'S');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7);
      pdf.setTextColor(red, green, blue);
      pdf.text(block.heading, margin + 18, y + 13);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(82, 96, 112);
      pdf.text(block.comment, margin + 18, y + 18 + block.heading.length * 10);
      y += blockHeight + 8;
    }

    pdf.setDrawColor(232, 234, 241);
    pdf.line(margin + 10, height - 52, width - margin - 10, height - 52);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    pdf.setTextColor(144, 149, 164);
    pdf.text(template.footer || 'Confidential student report', margin + 10, height - 39);
    pdf.text(`PAGE ${pageNumber} OF ${pageCount}`, width - margin - 10, height - 39, { align: 'right' });
    if (verificationQr) {
      pdf.addImage(verificationQr, 'PNG', width - margin - 47, height - 101, 34, 34);
      pdf.setFontSize(5.5);
      pdf.text('SCAN TO VERIFY', width - margin - 30, height - 62, { align: 'center' });
      if (documentReference) {
        pdf.setFontSize(6);
        pdf.text(documentReference, width - margin - 30, height - 56, { align: 'center', maxWidth: 62 });
      }
    }
  }
export function GradesResultsPage() {
  const { activeMembership, user } = useAuth();
  const schoolId = activeMembership?.school_id;
  const role = activeMembership?.role;
  const isStudent = role === 'student';
  const isSchoolAdmin = role === 'school_admin';
  const canManage = isSchoolAdmin || role === 'academic_coordinator';
  const canRecordResults = canManage || role === 'teacher';
  const [results, setResults] = useState<Result[]>([]);
  const [classes, setClasses] = useState<ClassChoice[]>([]);
  const [revisions, setRevisions] = useState<ResultRevision[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [templates, setTemplates] = useState<ReportTemplate[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState(BUILT_IN_TEMPLATES[0].name);
  const [templateDraft, setTemplateDraft] = useState({ ...BUILT_IN_TEMPLATES[0], name: 'My school report' });
  const [boundaries, setBoundaries] = useState<Record<string, number>>(DEFAULT_BOUNDARIES);
  const [gradingScale, setGradingScale] = useState<GradingScale['grading_scale']>('percentage');
  const [activeView, setActiveView] = useState<'results' | 'reports' | 'settings'>('results');
  const [entryMode, setEntryMode] = useState<'single' | 'grid'>('single');
  const [gridAssessmentId, setGridAssessmentId] = useState('');
  const [gridClassId, setGridClassId] = useState('');
  const [gridAssessmentDate, setGridAssessmentDate] = useState(new Date().toISOString().slice(0, 10));
  const [gridMarks, setGridMarks] = useState<Record<string, string>>({});
  const [form, setForm] = useState<ResultForm>(EMPTY_FORM);
  const [editingResult, setEditingResult] = useState<Result | null>(null);
  const [search, setSearch] = useState('');
  const [studentFilter, setStudentFilter] = useState('');
  const [assessmentFilter, setAssessmentFilter] = useState('');
  const [expandedAuditResult, setExpandedAuditResult] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [documentBranding, setDocumentBranding] = useState<{
    logo_path: string | null;
    primary_color: string | null;
    motto: string | null;
    contact_email: string | null;
    contact_phone: string | null;
    website: string | null;
  }>({ logo_path: null, primary_color: null, motto: null, contact_email: null, contact_phone: null, website: null });
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewFilename, setPreviewFilename] = useState('');
  const [reportTask, setReportTask] = useState('');
  const reportTaskRef = useRef(false);
  const [reportClassId, setReportClassId] = useState('');
  const [reportStudentId, setReportStudentId] = useState('');
  const [reportStudentSearch, setReportStudentSearch] = useState('');
  const [reportFromDate, setReportFromDate] = useState('');
  const [reportToDate, setReportToDate] = useState('');
  const [reportHistory, setReportHistory] = useState<AcademicReportDocument[]>([]);
  const [reportHistorySearch, setReportHistorySearch] = useState('');
  const [reportHistoryQuery, setReportHistoryQuery] = useState('');
  const [reportHistoryPage, setReportHistoryPage] = useState(0);
  const [reportHistoryCount, setReportHistoryCount] = useState(0);
  const [reportHistoryLoading, setReportHistoryLoading] = useState(false);
  const [reportHistoryError, setReportHistoryError] = useState('');
  const [archiveTask, setArchiveTask] = useState('');
  const reportDraft = useRecoverableDraft({
    schoolId,
    userId: user?.id,
    entity: 'report_comment',
    entityId: editingResult?.id ?? (form.student_id && form.assessment_id
      ? `${form.student_id}:${form.assessment_id}`
      : 'new-result'),
    payload: { form, editingResultId: editingResult?.id ?? null },
    enabled: !loading && canRecordResults && Boolean(schoolId && user),
  });

  function restoreReportDraft(value: { form: ResultForm; editingResultId: string | null }) {
    setEditingResult(results.find((result) => result.id === value.editingResultId) ?? null);
    setForm(value.form);
    setActiveView('results');
    setNotice('Saved report draft restored. Review the student, marks, and comment before saving.');
  }

  useEffect(() => {
    const activeSchoolId = schoolId;
    if (!activeSchoolId) return;
    let alive = true;
    async function load(activeSchoolId: string) {
      setLoading(true);
      setError('');
      setResults([]);
      setStudents([]);
      setClasses([]);
      setReportHistory([]);
      setReportClassId('');
      setReportStudentId('');
      setReportFromDate('');
      setReportToDate('');
      setReportHistoryPage(0);
      setPreviewUrl('');
      setPreviewFilename('');
      try {
        const client = requireSupabase();
        if (role === 'student' && !user?.id) {
          throw new Error('Your student account could not be verified. Sign out and back in, then try again.');
        }
        const loadedStudents = await loadSchoolStudents(activeSchoolId, role === 'student' ? user?.id : undefined);
        const ownStudentId = role === 'student' ? loadedStudents[0]?.id : undefined;
        const loadedResultsPromise = role === 'student' && !ownStudentId
          ? Promise.resolve([])
          : loadSchoolResults(activeSchoolId, ownStudentId);
        const [loadedResults, loadedClasses, assessmentResponse, scaleResponse, templateResponse, brandingResponse] = await Promise.all([
          loadedResultsPromise,
          loadSchoolClasses(activeSchoolId),
          client.from('learning_assessments').select('id, title, subject, total_marks').eq('school_id', activeSchoolId).order('title'),
          client.from('school_academic_policies').select('grading_scale, grade_boundaries, report_card_template').eq('school_id', activeSchoolId).maybeSingle(),
          client.from('school_report_templates').select('*').eq('school_id', activeSchoolId).order('created_at', { ascending: false }),
          client.from('schools').select('logo_path,primary_color,motto,contact_email,contact_phone,website').eq('id', activeSchoolId).single(),
        ]);
        for (const response of [assessmentResponse, scaleResponse, templateResponse, brandingResponse]) {
          if (response.error) throw response.error;
        }
        if (!brandingResponse.data) throw new Error('School document branding could not be loaded.');
        const revisionResponse = canManage
          ? await client.from('learning_result_revisions').select('result_id, previous_marks, previous_comment, reason, created_at').eq('school_id', activeSchoolId).order('created_at', { ascending: false })
          : null;
        if (revisionResponse?.error) throw revisionResponse.error;
        if (!alive) return;
        setResults(loadedResults);
        setRevisions((revisionResponse?.data ?? []) as ResultRevision[]);
        setStudents(loadedStudents);
        setClasses(loadedClasses);
        setAssessments((assessmentResponse.data ?? []) as Assessment[]);
        const availableAssessments = ((assessmentResponse.data ?? []) as Assessment[]).filter((assessment) => Number(assessment.total_marks) > 0);
        setGridAssessmentId((current) => availableAssessments.some((assessment) => assessment.id === current)
          ? current
          : availableAssessments[0]?.id ?? '');
        setGridClassId((current) => loadedClasses.some((schoolClass) => schoolClass.id === current)
          ? current
          : loadedClasses[0]?.id ?? '');
        setGridMarks({});
        setTemplates((templateResponse.data ?? []) as ReportTemplate[]);
        setDocumentBranding(brandingResponse.data);
        const scale = scaleResponse.data as (GradingScale & { report_card_template: string | null }) | null;
        if (scale) {
          setGradingScale(scale.grading_scale);
          setBoundaries(scale.grade_boundaries);
          setSelectedTemplate(scale.report_card_template || BUILT_IN_TEMPLATES[0].name);
        }
      } catch (loadError) {
        if (alive) setError(errorMessage(loadError, 'Could not load grades and results.'));
      } finally {
        if (alive) setLoading(false);
      }
    }
    void load(activeSchoolId);
    return () => { alive = false; };
  }, [schoolId, canManage, role, user?.id]);

  const studentsById = useMemo(() => new Map(students.map((student) => [student.id, student])), [students]);
  const assessmentsById = useMemo(() => new Map(assessments.map((assessment) => [assessment.id, assessment])), [assessments]);
  const activeTemplate = templates.find((template) => template.id === selectedTemplate)
    ?? BUILT_IN_TEMPLATES.find((template) => template.name === selectedTemplate)
    ?? BUILT_IN_TEMPLATES[0];
  const filteredResults = results.filter((result) => {
    const student = studentsById.get(result.student_id);
    const assessment = assessmentsById.get(result.assessment_id);
    const searchText = `${student?.first_name ?? ''} ${student?.last_name ?? ''} ${student?.student_number ?? ''} ${assessment?.title ?? ''} ${assessment?.subject ?? ''}`.toLowerCase();
    return searchText.includes(search.trim().toLowerCase())
      && (!studentFilter || result.student_id === studentFilter)
      && (!assessmentFilter || result.assessment_id === assessmentFilter);
  });
  const publishedResults = useMemo(() => results.filter((result) => result.status === 'published'), [results]);
  const publishedStudentIds = useMemo(
    () => new Set(publishedResults.map((result) => result.student_id)),
    [publishedResults],
  );
  const reportEligibleStudents = useMemo(() => students.filter((student) =>
    publishedStudentIds.has(student.id)
    && (!reportClassId || student.class_id === reportClassId)
    && `${student.first_name} ${student.last_name} ${student.student_number}`
      .toLowerCase().includes(reportStudentSearch.trim().toLowerCase())),
  [publishedStudentIds, reportClassId, reportStudentSearch, students]);
  const selectedReportStudent = studentsById.get(reportStudentId);
  const selectedStudentReportResults = useMemo(() => publishedResults
    .filter((result) => result.student_id === reportStudentId
      && (!reportFromDate || result.assessment_date >= reportFromDate)
      && (!reportToDate || result.assessment_date <= reportToDate))
    .sort((left, right) => left.assessment_date.localeCompare(right.assessment_date)),
  [publishedResults, reportFromDate, reportStudentId, reportToDate]);
  const reportDateRangeInvalid = Boolean(reportFromDate && reportToDate && reportFromDate > reportToDate);
  const reportPeriod = formatReportPeriod(reportFromDate, reportToDate);
  const selectedReportMarks = selectedStudentReportResults.reduce((total, result) => total + Number(result.marks_obtained), 0);
  const selectedReportMaximum = selectedStudentReportResults.reduce((total, result) => total + Number(result.maximum_marks), 0);
  const selectedReportAverage = selectedReportMaximum ? selectedReportMarks / selectedReportMaximum * 100 : 0;
  const recordableAssessments = assessments.filter((assessment) => Number(assessment.total_marks) > 0);
  const selectedAssessment = assessmentsById.get(form.assessment_id);
  const selectedMaximum = editingResult
    ? Number(editingResult.maximum_marks)
    : Number(selectedAssessment?.total_marks ?? 0);
  const gridStudents = useMemo(
    () => students.filter((student) => student.status === 'active' && student.class_id === gridClassId),
    [students, gridClassId],
  );
  const gridResultsByStudent = useMemo(() => {
    const byStudent = new Map<string, Result>();
    for (const result of results) {
      if (result.assessment_id === gridAssessmentId && !byStudent.has(result.student_id)) {
        byStudent.set(result.student_id, result);
      }
    }
    return byStudent;
  }, [gridAssessmentId, results]);
  const gridScores = useMemo(() => gridStudents.flatMap((student) => {
    const savedResult = gridResultsByStudent.get(student.id);
    const value = savedResult
      ? Number(savedResult.marks_obtained)
      : gridMarks[student.id]?.trim() ? Number(gridMarks[student.id]) : null;
    return value !== null && Number.isFinite(value) ? [{ studentId: student.id, mark: value }] : [];
  }), [gridMarks, gridResultsByStudent, gridStudents]);
  const outlierStudentIds = useMemo(() => {
    if (gridScores.length < 5) return new Set<string>();
    const center = median(gridScores.map((item) => item.mark));
    const medianDeviation = median(gridScores.map((item) => Math.abs(item.mark - center)));
    if (medianDeviation === 0) {
      return new Set(gridScores.filter((item) => item.mark !== center).map((item) => item.studentId));
    }
    return new Set(gridScores
      .filter((item) => Math.abs(0.6745 * (item.mark - center) / medianDeviation) > 3.5)
      .map((item) => item.studentId));
  }, [gridScores]);
  const missingGridMarks = gridStudents.filter((student) =>
    !gridResultsByStudent.has(student.id) && !gridMarks[student.id]?.trim()).length;
  const enteredGridMarks = gridStudents.filter((student) =>
    !gridResultsByStudent.has(student.id) && Boolean(gridMarks[student.id]?.trim())).length;
  const pdfSchool = {
    name: activeMembership?.school.name ?? 'School',
    address: activeMembership?.school.address,
    ...documentBranding,
    motto: documentBranding.motto ?? activeMembership?.school.motto,
    primary_color: documentBranding.primary_color ?? activeMembership?.school.primary_color,
    contact_email: documentBranding.contact_email ?? activeMembership?.school.contact_email,
    contact_phone: documentBranding.contact_phone ?? activeMembership?.school.contact_phone,
    website: documentBranding.website ?? activeMembership?.school.website,
  };

  useEffect(() => {
    if (activeView !== 'reports' || !schoolId || !canRecordResults) return;
    let active = true;
    setReportHistoryLoading(true);
    setReportHistoryError('');
    void listAcademicReportDocuments(schoolId, {
      search: reportHistoryQuery,
      studentId: reportStudentId || undefined,
      offset: reportHistoryPage * 10,
      limit: 10,
    }).then((documents) => {
      if (!active) return;
      setReportHistory(documents);
      setReportHistoryCount(documents[0]?.total_count ?? 0);
    }).catch((historyError: unknown) => {
      if (!active) return;
      console.error('Could not load student academic report history.', historyError);
      setReportHistory([]);
      setReportHistoryCount(0);
      setReportHistoryError('Report history could not be loaded. Check your school access and try again.');
    }).finally(() => {
      if (active) setReportHistoryLoading(false);
    });
    return () => { active = false; };
  }, [activeView, canRecordResults, reportHistoryPage, reportHistoryQuery, reportStudentId, schoolId]);

  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  function editResult(result: Result) {
    setEditingResult(result);
    setForm({
      student_id: result.student_id,
      assessment_id: result.assessment_id,
      marks_obtained: String(result.marks_obtained),
      assessment_date: result.assessment_date,
      teacher_comment: result.teacher_comment || result.notes || '',
      correction_reason: '',
    });
    setActiveView('results');
    setError('');
    setNotice('');
  }

  function cancelEdit() {
    setEditingResult(null);
    setForm({ ...EMPTY_FORM, assessment_date: new Date().toISOString().slice(0, 10) });
  }

  async function saveResult(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schoolId || !user) return;
    const marks = Number(form.marks_obtained);
    if (!form.student_id || !form.assessment_id || !form.assessment_date) {
      setError('Choose a student, an assessment, and an assessment date.');
      return;
    }
    if (!Number.isFinite(marks) || marks < 0 || marks > selectedMaximum) {
      setError(`Marks must be between 0 and ${selectedMaximum}.`);
      return;
    }
    if (editingResult && editingResult.status !== 'draft' && !canManage) {
      setError('Approved results can only be corrected by a school administrator or academic coordinator.');
      return;
    }
    if (editingResult && editingResult.status !== 'draft' && form.correction_reason.trim().length < 5) {
      setError('Enter a correction reason of at least five characters.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        marks_obtained: marks,
        assessment_date: form.assessment_date,
        teacher_comment: form.teacher_comment.trim(),
        correction_reason: form.correction_reason.trim(),
        updated_at: new Date().toISOString(),
      };
      const response = editingResult
        ? await requireSupabase().from('learning_assessment_results').update(payload).eq('id', editingResult.id).eq('school_id', schoolId).select().single()
        : await requireSupabase().from('learning_assessment_results').insert({
          ...payload,
          correction_reason: '',
          school_id: schoolId,
          created_by: user.id,
          student_id: form.student_id,
          assessment_id: form.assessment_id,
          maximum_marks: selectedMaximum,
          status: 'draft',
        }).select().single();
      if (response.error) throw response.error;
      const saved = response.data as Result;
      setResults((current) => [saved, ...current.filter((result) => result.id !== saved.id)]);
      await reportDraft.clearDraft();
      cancelEdit();
      setNotice(editingResult ? 'Result updated and the correction was recorded.' : 'Assessment marks recorded as a draft.');
    } catch (saveError) {
      setError(errorMessage(saveError, 'Could not save this result.'));
    } finally {
      setSaving(false);
    }
  }

  async function saveGridMarks() {
    if (!schoolId || !user || !gridAssessmentId || !gridClassId || !gridAssessmentDate) {
      setError('Choose an assessment, class, and date before saving the mark-entry grid.');
      return;
    }
    const assessment = assessmentsById.get(gridAssessmentId);
    if (!assessment || Number(assessment.total_marks) <= 0) {
      setError('Choose an assessment with a valid total mark.');
      return;
    }
    const rows = gridStudents.flatMap((student) => {
      if (gridResultsByStudent.has(student.id) || !gridMarks[student.id]?.trim()) return [];
      const marks = Number(gridMarks[student.id]);
      if (!Number.isFinite(marks) || marks < 0 || marks > assessment.total_marks
        || Math.abs(marks * 100 - Math.round(marks * 100)) > 0.000001) {
        return [{ student, marks: Number.NaN }];
      }
      return [{ student, marks }];
    });
    if (!rows.length) {
      setError('Enter at least one mark for a student without an existing result.');
      return;
    }
    const invalid = rows.find((row) => !Number.isFinite(row.marks));
    if (invalid) {
      setError(`Enter a mark from 0 to ${assessment.total_marks} with no more than two decimal places for ${invalid.student.first_name} ${invalid.student.last_name}.`);
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');
    const savedRows: Result[] = [];
    try {
      for (let offset = 0; offset < rows.length; offset += 200) {
        const batch = rows.slice(offset, offset + 200);
        const { data, error: insertError } = await requireSupabase().from('learning_assessment_results')
          .insert(batch.map(({ student, marks }) => ({
            school_id: schoolId,
            created_by: user.id,
            student_id: student.id,
            assessment_id: assessment.id,
            marks_obtained: marks,
            maximum_marks: assessment.total_marks,
            assessment_date: gridAssessmentDate,
            teacher_comment: '',
            correction_reason: '',
            status: 'draft',
          })))
          .select();
        if (insertError) throw insertError;
        const savedBatch = (data ?? []) as Result[];
        savedRows.push(...savedBatch);
        setResults((current) => [...savedBatch, ...current]);
      }
      const outlierCount = rows.filter((row) => outlierStudentIds.has(row.student.id)).length;
      setGridMarks({});
      setNotice(`Saved ${savedRows.length} mark${savedRows.length === 1 ? '' : 's'} as drafts.${outlierCount ? ` ${outlierCount} potential outlier${outlierCount === 1 ? '' : 's'} flagged for review.` : ''}`);
    } catch (saveError) {
      if (savedRows.length) {
        setNotice(`${savedRows.length} mark${savedRows.length === 1 ? '' : 's'} saved before the remaining batch failed.`);
      }
      setError(errorMessage(saveError, 'Could not save the mark-entry grid.'));
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(result: Result, status: ResultStatus) {
    if (!schoolId || !user || !canManage) return;
    setError('');
    setNotice('');
    try {
      const update = status === 'approved'
        ? { status, approved_by: user.id, approved_at: new Date().toISOString() }
        : { status };
      const response = await requireSupabase().from('learning_assessment_results')
        .update(update).eq('id', result.id).eq('school_id', schoolId).select().single();
      if (response.error) throw response.error;
      const saved = response.data as Result;
      setResults((current) => current.map((item) => item.id === saved.id ? saved : item));
      setNotice(status === 'approved' ? 'Result approved. It is ready to publish.' : 'Result published to the student report.');
    } catch (statusError) {
      setError(errorMessage(statusError, `Could not ${status} this result.`));
    }
  }

  async function saveGradingAndReportSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schoolId || !user || !isSchoolAdmin) return;
    const entries = Object.entries(boundaries);
    if (!entries.length || entries.some(([name, value]) => !name.trim() || !Number.isFinite(Number(value)) || value < 0 || value > 100)
      || new Set(entries.map(([, value]) => Number(value))).size !== entries.length) {
      setError('Grade boundaries must be unique percentages between 0 and 100.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const client = requireSupabase();
      const scaleResponse = await client.from('school_academic_policies').upsert({
        school_id: schoolId,
        grading_scale: gradingScale,
        grade_boundaries: boundaries,
        report_card_template: selectedTemplate,
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'school_id' });
      if (scaleResponse.error) throw scaleResponse.error;
      const customTemplate = templates.find((template) => template.id === selectedTemplate);
      if (customTemplate) setTemplateDraft({
        name: customTemplate.name,
        layout: customTemplate.layout,
        title: customTemplate.title,
        subtitle: customTemplate.subtitle,
        accent_color: customTemplate.accent_color,
        footer: customTemplate.footer,
      });
      setNotice('Grading scale and report template settings saved.');
    } catch (settingsError) {
      setError(errorMessage(settingsError, 'Could not save grading and report settings.'));
    } finally {
      setSaving(false);
    }
  }

  async function saveCustomTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schoolId || !user || !isSchoolAdmin) return;
    if (templateDraft.name.trim().length < 2 || templateDraft.title.trim().length < 2) {
      setError('A custom template needs a name and report title.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    let savedTemplate: ReportTemplate | null = null;
    try {
      const response = await requireSupabase().from('school_report_templates').insert({
        ...templateDraft,
        school_id: schoolId,
        created_by: user.id,
      }).select().single();
      if (response.error) throw response.error;
      savedTemplate = response.data as ReportTemplate;
      const settingsResponse = await requireSupabase().from('school_academic_policies').upsert({
        school_id: schoolId,
        grading_scale: gradingScale,
        grade_boundaries: boundaries,
        report_card_template: savedTemplate.id,
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'school_id' });
      if (settingsResponse.error) throw settingsResponse.error;
      setTemplates((current) => [savedTemplate as ReportTemplate, ...current]);
      setSelectedTemplate(savedTemplate.id);
      setNotice('Custom report template saved and selected for the school.');
    } catch (templateError) {
      if (savedTemplate) {
        setTemplates((current) => [savedTemplate as ReportTemplate, ...current]);
        setError(`The template was created, but could not be selected as the school default: ${errorMessage(templateError, 'Settings could not be saved.')}`);
      } else {
        setError(errorMessage(templateError, 'Could not save this report template.'));
      }
    } finally {
      setSaving(false);
    }
  }

  async function downloadStudentReport(studentId: string, useReportDateRange = true) {
    if (reportTaskRef.current) return;
    if (useReportDateRange && reportDateRangeInvalid) {
      setError('The report start date must be on or before its end date.');
      return;
    }
    const student = studentsById.get(studentId);
    if (!student) {
      setError('Select a student with published results before downloading a report.');
      return;
    }
    const rows = publishedResults
      .filter((result) => result.student_id === studentId
        && (!useReportDateRange || !reportFromDate || result.assessment_date >= reportFromDate)
        && (!useReportDateRange || !reportToDate || result.assessment_date <= reportToDate))
      .sort((left, right) => left.assessment_date.localeCompare(right.assessment_date));
    if (!rows.length) {
      setError('This student has no published results to include in a report.');
      return;
    }
    reportTaskRef.current = true;
    setReportTask(`student:${studentId}`);
    setError('');
    setNotice('');
    try {
      const { jsPDF: PdfDocument } = await import('jspdf');
      const pdf = new PdfDocument({ unit: 'pt', format: 'a4' });
      const reportTemplate = activeTemplate;
      const issuedReportPeriod = useReportDateRange ? reportPeriod : formatReportPeriod('', '');
      const resultsPageCount = Math.ceil(rows.length / 10);
      if (!schoolId) throw new Error('Choose an active school before issuing a student report.');
      const prepared = await prepareAcademicReportDocument(schoolId, studentId);
      const verificationUrl = documentVerificationUrl(prepared.token);
      const verificationQr = await QRCode.toDataURL(verificationUrl, {
        errorCorrectionLevel: 'Q', margin: 1, width: 280,
      });
      let reportLogo: { data: string; format: 'PNG' | 'JPEG' } | null = null;
      try {
        reportLogo = await loadReportLogo(pdfSchool.logo_path ?? null);
      } catch (logoError) {
        console.warn('School logo was omitted from the academic report.', logoError);
      }
      const feedbackPages = paginateReportFeedback(pdf, rows, assessmentsById);
      const pageCount = resultsPageCount + feedbackPages.length;
      for (let pageIndex = 0; pageIndex < resultsPageCount; pageIndex += 1) {
        if (pageIndex > 0) pdf.addPage();
        drawReportPage(
          pdf, student, rows, assessmentsById, reportTemplate, pdfSchool,
          boundaries, pageIndex, pageCount, verificationQr, prepared.reference, reportLogo ?? undefined, issuedReportPeriod,
        );
      }
      feedbackPages.forEach((blocks, index) => {
        pdf.addPage();
        drawReportFeedbackPage(
          pdf, student, blocks, reportTemplate, pdfSchool,
          resultsPageCount + index + 1, pageCount, verificationQr, prepared.reference, reportLogo ?? undefined,
        );
      });
      const output = pdf.output('blob');
      await storeOfficialDocument(prepared, output);
      const safeStudentNumber = student.student_number.replace(/[^a-zA-Z0-9._-]/g, '-') || student.id;
      const filename = `student-report-${safeStudentNumber}.pdf`;
      savePdfBlob(output, filename);
      setPreviewUrl(URL.createObjectURL(output));
      setPreviewFilename(filename);
      setReportHistoryPage(0);
      setNotice(`Issued ${prepared.reference} · version ${prepared.version}. Report downloaded and its authenticity QR is active.`);
    } catch (pdfError) {
      console.error('Could not issue the student academic report.', pdfError);
      setError('The student report could not be issued. Check your connection and permissions, then try again.');
    } finally {
      reportTaskRef.current = false;
      setReportTask('');
    }
  }

  async function downloadAllReports() {
    if (reportTaskRef.current) return;
    if (!reportClassId) {
      setError('Choose a class before creating a combined report PDF.');
      return;
    }
    if (reportDateRangeInvalid) {
      setError('The report start date must be on or before its end date.');
      return;
    }
    const grouped = new Map<string, Result[]>();
    for (const result of publishedResults.filter((item) =>
      (!reportFromDate || item.assessment_date >= reportFromDate)
      && (!reportToDate || item.assessment_date <= reportToDate))) {
      if (studentsById.get(result.student_id)?.class_id !== reportClassId) continue;
      const studentResults = grouped.get(result.student_id) ?? [];
      studentResults.push(result);
      grouped.set(result.student_id, studentResults);
    }
    const reportStudents = [...grouped.keys()]
      .map((id) => studentsById.get(id))
      .filter((student): student is Student => Boolean(student))
      .sort((left, right) => left.last_name.localeCompare(right.last_name) || left.first_name.localeCompare(right.first_name));
    if (!reportStudents.length) {
      setError('This class has no published results in the selected date range.');
      return;
    }
    if (reportStudents.length > MAX_CLASS_REPORT_STUDENTS) {
      setError(`This class has ${reportStudents.length} students with results. Narrow the date range to export no more than ${MAX_CLASS_REPORT_STUDENTS} students at a time.`);
      return;
    }
    reportTaskRef.current = true;
    setReportTask('all');
    setError('');
    setNotice('');
    try {
      const { jsPDF: PdfDocument } = await import('jspdf');
      const pdf = new PdfDocument({ unit: 'pt', format: 'a4' });
      let reportLogo: { data: string; format: 'PNG' | 'JPEG' } | null = null;
      try {
        reportLogo = await loadReportLogo(pdfSchool.logo_path ?? null);
      } catch (logoError) {
        console.warn('School logo was omitted from the combined academic report.', logoError);
      }
      reportStudents.forEach((student, studentIndex) => {
        if (studentIndex > 0) pdf.addPage();
        const rows = (grouped.get(student.id) ?? []).sort((left, right) => left.assessment_date.localeCompare(right.assessment_date));
        const resultsPageCount = Math.ceil(rows.length / 10);
        const feedbackPages = paginateReportFeedback(pdf, rows, assessmentsById);
        const pageCount = resultsPageCount + feedbackPages.length;
        for (let pageIndex = 0; pageIndex < resultsPageCount; pageIndex += 1) {
          if (pageIndex > 0) pdf.addPage();
          drawReportPage(pdf, student, rows, assessmentsById, activeTemplate, pdfSchool, boundaries, pageIndex, pageCount, undefined, undefined, reportLogo ?? undefined, reportPeriod);
        }
        feedbackPages.forEach((blocks, index) => {
          pdf.addPage();
          drawReportFeedbackPage(pdf, student, blocks, activeTemplate, pdfSchool, resultsPageCount + index + 1, pageCount, undefined, undefined, reportLogo ?? undefined);
        });
      });
      const className = classes.find((schoolClass) => schoolClass.id === reportClassId)?.name ?? 'class';
      const safeClassName = className.replace(/[^a-zA-Z0-9._-]/g, '-').replace(/-+/g, '-');
      pdf.save(`student-reports-${safeClassName}.pdf`);
      setNotice(`Downloaded ${reportStudents.length} student report${reportStudents.length === 1 ? '' : 's'} for ${className} in one PDF.`);
    } catch (pdfError) {
      console.error('Could not create the combined student academic reports.', pdfError);
      setError('The combined student reports could not be created. Please try again.');
    } finally {
      reportTaskRef.current = false;
      setReportTask('');
    }
  }

  async function previewArchivedReport(document: AcademicReportDocument) {
    setArchiveTask(document.id);
    setReportHistoryError('');
    try {
      const { data, error: signedUrlError } = await requireSupabase().storage
        .from('school-official-documents')
        .createSignedUrl(document.object_path, 120);
      if (signedUrlError) throw signedUrlError;
      if (!data?.signedUrl) throw new Error('A temporary report preview link could not be created.');
      setPreviewUrl(data.signedUrl);
      setPreviewFilename(`${document.document_reference}-v${document.version}.pdf`);
    } catch (archiveError) {
      console.error('Could not preview the archived student report.', archiveError);
      setReportHistoryError('This report could not be opened. Your access may have changed; refresh the history and try again.');
    } finally {
      setArchiveTask('');
    }
  }

  async function downloadArchivedReport(document: AcademicReportDocument) {
    setArchiveTask(document.id);
    setReportHistoryError('');
    try {
      const filename = `${document.document_reference}-v${document.version}.pdf`;
      const { data, error: signedUrlError } = await requireSupabase().storage
        .from('school-official-documents')
        .createSignedUrl(document.object_path, 120, { download: filename });
      if (signedUrlError) throw signedUrlError;
      if (!data?.signedUrl) throw new Error('A temporary report download link could not be created.');
      const response = await fetch(data.signedUrl);
      if (!response.ok) throw new Error(`The archived report download failed (${response.status}).`);
      const pdf = await response.blob();
      if (pdf.type !== 'application/pdf' || pdf.size > 20 * 1024 * 1024) {
        throw new Error('The archived report is not a valid PDF within the allowed file size.');
      }
      savePdfBlob(pdf, filename);
      setNotice(`Downloaded ${document.document_reference}, version ${document.version}.`);
    } catch (archiveError) {
      console.error('Could not download the archived student report.', archiveError);
      setReportHistoryError('This report could not be downloaded. Check your connection and permissions, then try again.');
    } finally {
      setArchiveTask('');
    }
  }

  function updateBoundary(name: string, value: number) {
    setBoundaries((current) => ({ ...current, [name]: value }));
  }

  if (loading) return <LoadingState />;

  return (
    <>
    <div className="page-stack grades-page">
      <header className="page-heading">
        <div><span className="eyebrow">{isStudent ? activeMembership?.school.name : 'Academic workspace'}</span><h1>{isStudent ? 'My published results' : 'Grades &amp; results'}</h1><p>{isStudent
          ? 'Review marks and teacher feedback that your school has released.'
          : 'Record marks, review achievement, and publish polished student reports.'}</p></div>
      </header>
      {error && <ErrorState message={error} />}
      {notice && <SuccessMessage message={notice} />}
      <div className="grades-tabs" role="tablist" aria-label="Grades and reports">
        <button className={activeView === 'results' ? 'active' : ''} onClick={() => setActiveView('results')}><GraduationCap size={15} />Results</button>
        {canRecordResults && <button className={activeView === 'reports' ? 'active' : ''} onClick={() => setActiveView('reports')}><FileText size={15} />PDF reports</button>}
        {isSchoolAdmin && <button className={activeView === 'settings' ? 'active' : ''} onClick={() => setActiveView('settings')}><Settings2 size={15} />Grading &amp; templates</button>}
      </div>

      {activeView === 'results' && (
        <>
          <div className="grades-summary-grid">
            {isStudent ? <>
              <article className="grades-stat"><span><Award size={16} /></span><small>RESULTS RELEASED</small><strong>{publishedResults.length}</strong></article>
              <article className="grades-stat"><span><MessageSquare size={16} /></span><small>FEEDBACK SHARED</small><strong>{publishedResults.filter((result) => Boolean(result.teacher_comment || result.notes)).length}</strong></article>
              <article className="grades-stat"><span><FileText size={16} /></span><small>SUBJECTS ASSESSED</small><strong>{new Set(publishedResults.map((result) => assessmentsById.get(result.assessment_id)?.subject).filter(Boolean)).size}</strong></article>
            </> : <>
              <article className="grades-stat"><span><FileText size={16} /></span><small>ASSESSMENTS RECORDED</small><strong>{results.length}</strong></article>
              <article className="grades-stat"><span><ShieldCheck size={16} /></span><small>AWAITING APPROVAL</small><strong>{results.filter((result) => result.status === 'draft').length}</strong></article>
              <article className="grades-stat"><span><Award size={16} /></span><small>PUBLISHED RESULTS</small><strong>{publishedResults.length}</strong></article>
            </>}
          </div>
          {canRecordResults && <>
            <div className="grades-entry-modes" role="tablist" aria-label="Mark entry mode">
              <button type="button" role="tab" className={entryMode === 'single' ? 'active' : ''} onClick={() => setEntryMode('single')} aria-selected={entryMode === 'single'}>Single result</button>
              <button type="button" role="tab" className={entryMode === 'grid' ? 'active' : ''} onClick={() => setEntryMode('grid')} aria-selected={entryMode === 'grid'}>Class mark-entry grid</button>
            </div>
          {entryMode === 'single' && <section className="content-card grades-entry-card">
            <div className="section-heading"><div><span className="eyebrow">{editingResult ? 'Update record' : 'New assessment mark'}</span><h2>{editingResult ? 'Edit student result' : 'Record student marks'}</h2></div>{editingResult && <button className="button button-quiet" onClick={cancelEdit}><X size={14} />Cancel</button>}</div>
            <form className="grades-entry-form" onSubmit={(event) => void saveResult(event)}>
              <DraftRecoveryControls entity="report_comment" draft={reportDraft} onRestore={restoreReportDraft} />
              <label className="field"><span>Student</span><select required value={form.student_id} disabled={Boolean(editingResult)} onChange={(event) => setForm((current) => ({ ...current, student_id: event.target.value }))}><option value="">Choose a student</option>{students.filter((student) => student.status === 'active' || student.id === form.student_id).map((student) => <option key={student.id} value={student.id}>{student.last_name}, {student.first_name} · {student.student_number}</option>)}</select></label>
              <label className="field"><span>Assessment</span><select required value={form.assessment_id} disabled={Boolean(editingResult)} onChange={(event) => setForm((current) => ({ ...current, assessment_id: event.target.value, marks_obtained: '' }))}><option value="">Choose an assessment</option>{recordableAssessments.map((assessment) => <option key={assessment.id} value={assessment.id}>{assessment.subject || 'Assessment'}: {assessment.title} ({assessment.total_marks} marks)</option>)}{editingResult && !recordableAssessments.some((assessment) => assessment.id === editingResult.assessment_id) && <option value={editingResult.assessment_id}>{assessmentsById.get(editingResult.assessment_id)?.title ?? 'Saved assessment'} ({editingResult.maximum_marks} marks)</option>}</select></label>
              <label className="field"><span>Marks earned</span><input required type="number" min="0" max={selectedMaximum || undefined} step="0.01" value={form.marks_obtained} onChange={(event) => setForm((current) => ({ ...current, marks_obtained: event.target.value }))} placeholder="0.00" /></label>
              <label className="field"><span>Out of</span><input readOnly value={selectedMaximum || ''} placeholder="Select an assessment" /></label>
              <label className="field"><span>Assessment date</span><input required type="date" value={form.assessment_date} onChange={(event) => setForm((current) => ({ ...current, assessment_date: event.target.value }))} /></label>
              <label className="field grades-comment-field"><span>Teacher comment</span><textarea rows={2} maxLength={1000} value={form.teacher_comment} onChange={(event) => setForm((current) => ({ ...current, teacher_comment: event.target.value }))} placeholder="Personalized feedback for the student" /></label>
              {editingResult && editingResult.status !== 'draft' && <label className="field grades-comment-field correction-field"><span>Correction reason (required)</span><textarea required minLength={5} maxLength={500} rows={2} value={form.correction_reason} onChange={(event) => setForm((current) => ({ ...current, correction_reason: event.target.value }))} placeholder="Explain why this approved mark or comment needs correction" /></label>}
              {editingResult?.status !== 'draft' && editingResult && <p className="grades-permission-note"><LockKeyhole size={14} />Only a school administrator or academic coordinator can correct an approved or published result. Corrections are audited.</p>}
              {!recordableAssessments.length && !editingResult && <p className="grades-permission-note">Create an assessment with a total mark greater than zero in Learning before recording results.</p>}
              <div className="grades-entry-actions"><span>Percentage is calculated automatically from the marks entered.</span><button className="button button-primary" disabled={saving || (!recordableAssessments.length && !editingResult)}><Save size={14} />{saving ? 'Saving…' : editingResult ? 'Save correction' : 'Record draft result'}</button></div>
            </form>
          </section>}
          {entryMode === 'grid' && <section className="content-card grades-entry-card grades-grid-card">
            <div className="section-heading"><div><span className="eyebrow">Class mark entry</span><h2>Missing marks and outlier checks</h2></div></div>
            <div className="grades-grid-controls">
              <label className="field"><span>Assessment</span><select value={gridAssessmentId} onChange={(event) => {
                setGridAssessmentId(event.target.value);
                setGridMarks({});
              }}><option value="">Choose an assessment</option>{recordableAssessments.map((assessment) => <option key={assessment.id} value={assessment.id}>{assessment.subject || 'Assessment'}: {assessment.title} · {assessment.total_marks} marks</option>)}</select></label>
              <label className="field"><span>Class</span><select value={gridClassId} onChange={(event) => {
                setGridClassId(event.target.value);
                setGridMarks({});
              }}><option value="">Choose a class</option>{classes.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>)}</select></label>
              <label className="field"><span>Assessment date</span><input type="date" required value={gridAssessmentDate} onChange={(event) => setGridAssessmentDate(event.target.value)} /></label>
            </div>
            {!recordableAssessments.length && <p className="grades-permission-note">Create an assessment with a total mark greater than zero before entering class marks.</p>}
            {gridAssessmentId && gridClassId && <>
              <div className="grades-grid-summary">
                <span><strong>{missingGridMarks}</strong> missing marks</span>
                <span><strong>{enteredGridMarks}</strong> ready to save</span>
                <span><strong>{outlierStudentIds.size}</strong> potential outliers</span>
                <small>Outliers use a modified z-score and are flagged for human review; they are not automatically changed or blocked.</small>
              </div>
              {gridStudents.length ? <div className="table-scroll grades-grid-scroll">
                <table className="grades-table grades-entry-grid">
                  <thead><tr><th>Student</th><th>Existing mark</th><th>Enter mark / check</th></tr></thead>
                  <tbody>{gridStudents.map((student) => {
                    const existing = gridResultsByStudent.get(student.id);
                    const isOutlier = outlierStudentIds.has(student.id);
                    return <tr key={student.id} className={isOutlier ? 'grades-grid-outlier' : ''}>
                      <td><strong>{student.last_name}, {student.first_name}</strong><small>{student.student_number}</small></td>
                      <td>{existing
                        ? <><strong>{Number(existing.marks_obtained).toFixed(2)} / {Number(existing.maximum_marks).toFixed(2)}</strong><small>{existing.status} result</small></>
                        : <span className="muted-cell">No mark recorded</span>}</td>
                      <td>{existing
                        ? <><span className="grades-grid-locked">Use result correction to change a saved mark.</span>
                          {isOutlier && <small className="grades-grid-outlier-note"><AlertTriangle size={12} />Check this result</small>}</>
                        : <><input aria-label={`Marks for ${student.first_name} ${student.last_name}`} type="number" min="0"
                          max={assessmentsById.get(gridAssessmentId)?.total_marks ?? undefined} step="0.01"
                          value={gridMarks[student.id] ?? ''} onChange={(event) => setGridMarks((current) => ({ ...current, [student.id]: event.target.value }))} placeholder="Missing" />
                          {isOutlier && <small className="grades-grid-outlier-note"><AlertTriangle size={12} />Check this result</small>}</>}
                    </td></tr>;
                  })}</tbody>
                </table>
              </div> : <div className="grades-empty"><GraduationCap size={22} /><strong>No active students in this class</strong><span>Choose another class or update student class assignments.</span></div>}
              <div className="grades-entry-actions">
                <span>{missingGridMarks} active students have no mark recorded for this assessment.</span>
                <button type="button" className="button button-primary" disabled={saving || enteredGridMarks === 0} onClick={() => void saveGridMarks()}><Save size={14} />{saving ? 'Saving…' : `Save ${enteredGridMarks} draft mark${enteredGridMarks === 1 ? '' : 's'}`}</button>
              </div>
            </>}
          </section>}
          </>}
          <section className="content-card grades-list-card">
            <div className="section-heading"><div><span className="eyebrow">{isStudent ? 'Published assessment history' : 'Assessment history'}</span><h2>{isStudent ? 'My results' : 'Student results'}</h2></div><span className="table-count">{filteredResults.length} records</span></div>
            <div className="grades-filters">
              <label className="table-search"><FileText size={14} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={isStudent ? 'Search your subjects and assessments' : 'Search students and assessments'} /></label>
              {!isStudent && <select aria-label="Filter by student" value={studentFilter} onChange={(event) => setStudentFilter(event.target.value)}><option value="">All students</option>{students.map((student) => <option key={student.id} value={student.id}>{student.first_name} {student.last_name}</option>)}</select>}
              {!isStudent && <select aria-label="Filter by assessment" value={assessmentFilter} onChange={(event) => setAssessmentFilter(event.target.value)}><option value="">All assessments</option>{assessments.map((assessment) => <option key={assessment.id} value={assessment.id}>{assessment.title}</option>)}</select>}
            </div>
            <div className="table-scroll"><table className="grades-table"><thead><tr>{isStudent
              ? <><th>Assessment</th><th>Date</th><th>Marks</th><th>Grade</th><th>Status</th><th>Teacher feedback</th></>
              : <><th>Student / assessment</th><th>Date</th><th>Marks</th><th>Grade</th><th>Status</th><th>Teacher comment</th><th>Actions</th></>}</tr></thead><tbody>
              {filteredResults.map((result) => {
                const student = studentsById.get(result.student_id);
                const assessment = assessmentsById.get(result.assessment_id);
                const resultPercentage = Number(result.percentage);
                if (isStudent) return <tr key={result.id}>
                  <td><strong>{assessment?.title ?? 'Published assessment'}</strong><small>{assessment?.subject || 'Assessment'}</small></td>
                  <td>{formatDate(result.assessment_date)}</td>
                  <td><strong>{Number(result.marks_obtained).toFixed(1)} / {Number(result.maximum_marks).toFixed(1)}</strong><small>{resultPercentage.toFixed(1)}%</small></td>
                  <td><span className="grades-letter">{gradeFor(resultPercentage, boundaries)}</span></td>
                  <td><span className="grades-status status-published">Published</span></td>
                  <td className="grades-comment-cell">{result.teacher_comment || result.notes || <span className="muted-cell">No feedback shared</span>}</td>
                </tr>;
                const canCorrect = result.status === 'draft' || canManage;
                const resultRevisions = revisions.filter((revision) => revision.result_id === result.id);
                return <Fragment key={result.id}><tr>
                  <td><strong>{student ? `${student.first_name} ${student.last_name}` : 'Student record unavailable'}</strong><small>{assessment?.subject || 'Assessment'} · {assessment?.title ?? 'Saved assessment'}</small></td>
                  <td>{formatDate(result.assessment_date)}</td>
                  <td><strong>{Number(result.marks_obtained).toFixed(1)} / {Number(result.maximum_marks).toFixed(1)}</strong><small>{resultPercentage.toFixed(1)}%</small></td>
                  <td><span className="grades-letter">{gradeFor(resultPercentage, boundaries)}</span></td>
                  <td><span className={`grades-status status-${result.status}`}>{result.status}</span></td>
                  <td className="grades-comment-cell">{result.teacher_comment || result.notes || <span className="muted-cell">No comment</span>}</td>
                  <td><div className="grades-row-actions">
                    {canCorrect && <button className="icon-button" aria-label={result.status === 'draft' ? 'Edit result' : 'Correct result'} title={result.status === 'draft' ? 'Edit result' : 'Correct result'} onClick={() => editResult(result)}><Pencil size={14} /></button>}
                    {canManage && result.status === 'draft' && <button className="icon-button grades-approve" aria-label="Approve result" title="Approve result" onClick={() => void updateStatus(result, 'approved')}><Check size={15} /></button>}
                    {canManage && result.status === 'approved' && <button className="icon-button grades-publish" aria-label="Publish result" title="Publish result" onClick={() => void updateStatus(result, 'published')}><Sparkles size={14} /></button>}
                    {canRecordResults && result.status === 'published' && <button className="icon-button" aria-label="Download student report" title="Download student report" onClick={() => void downloadStudentReport(result.student_id, false)}><Download size={14} /></button>}
                    {canManage && resultRevisions.length > 0 && <button className="icon-button" aria-label="View correction history" title="View correction history" onClick={() => setExpandedAuditResult((current) => current === result.id ? '' : result.id)}><History size={14} /></button>}
                  </div></td>
                </tr>{expandedAuditResult === result.id && <tr className="grades-audit-row"><td colSpan={7}><div className="grades-audit-history"><strong><History size={14} /> Correction history</strong>{resultRevisions.map((revision, index) => <article key={`${revision.result_id}-${revision.created_at}-${index}`}><span>{formatDate(revision.created_at.slice(0, 10))}</span><span>Previous mark: {Number(revision.previous_marks).toFixed(1)}</span><span>{revision.previous_comment ? `Previous comment: ${revision.previous_comment}` : 'No previous teacher comment'}</span><em>Reason: {revision.reason}</em></article>)}</div></td></tr>}</Fragment>;
              })}
            </tbody></table>{filteredResults.length === 0 && <div className="grades-empty"><Award size={22} /><strong>{isStudent ? 'No published results yet' : 'No matching student results'}</strong><span>{isStudent ? 'Your results will appear here after your school publishes them.' : 'Record assessment marks or adjust the selected filters.'}</span></div>}</div>
          </section>
        </>
      )}

      {activeView === 'reports' && (
        <div className="student-reports-workspace">
          <header className="student-reports-masthead">
            <div>
              <span className="student-reports-kicker"><ShieldCheck size={14} /> CONFIDENTIAL ACADEMIC RECORDS</span>
              <h2>Student reports</h2>
              <p>Create, preview and retrieve school-branded reports from published assessment results.</p>
            </div>
            <div className="student-reports-metric" aria-label={`${publishedResults.length} published assessment results`}>
              <strong>{publishedResults.length}</strong>
              <span>published assessment results</span>
            </div>
          </header>

          <section className="student-report-filters content-card" aria-label="Report filters">
            <div className="student-report-filter-heading">
              <div><span className="eyebrow">Build a report</span><h3>Choose the student and reporting window</h3></div>
              <span className="student-report-format"><FileText size={14} /> A4 PDF</span>
            </div>
            <div className="student-report-filter-grid">
              <label className="field">
                <span>Class</span>
                <select value={reportClassId} onChange={(event) => {
                  const classId = event.target.value;
                  setReportClassId(classId);
                  const currentStudent = studentsById.get(reportStudentId);
                  if (classId && currentStudent?.class_id !== classId) {
                    setReportStudentId('');
                    setReportHistoryPage(0);
                  }
                }}>
                  <option value="">All available classes</option>
                  {classes.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>)}
                </select>
              </label>
              <label className="field student-report-search-field">
                <span>Find a student</span>
                <span className="student-report-search-input"><Search size={16} /><input type="search" value={reportStudentSearch} onChange={(event) => setReportStudentSearch(event.target.value)} placeholder="Name or student number" /></span>
              </label>
              <label className="field">
                <span>Student with published results</span>
                <select value={reportStudentId} onChange={(event) => {
                  setReportStudentId(event.target.value);
                  setReportHistoryPage(0);
                }}>
                  <option value="">Select a student</option>
                  {reportEligibleStudents.map((student) => <option key={student.id} value={student.id}>{student.last_name}, {student.first_name} · {student.student_number}</option>)}
                </select>
              </label>
              <label className="field">
                <span>From assessment date</span>
                <span className="student-report-date-input"><CalendarDays size={15} /><input type="date" value={reportFromDate} onChange={(event) => setReportFromDate(event.target.value)} /></span>
              </label>
              <label className="field">
                <span>Through assessment date</span>
                <span className="student-report-date-input"><CalendarDays size={15} /><input type="date" value={reportToDate} onChange={(event) => setReportToDate(event.target.value)} /></span>
              </label>
            </div>
            {reportDateRangeInvalid && <p className="student-report-inline-error" role="alert">The start date must be on or before the end date.</p>}
          </section>

          <div className="student-report-builder-grid">
            <section className="student-report-preview-panel content-card" aria-labelledby="student-report-preview-title">
              <div className="student-report-panel-heading">
                <div><span className="eyebrow">Document preview</span><h3 id="student-report-preview-title">First page</h3></div>
                <label className="student-report-template-select">
                  <span className="sr-only">Report template</span>
                  <select value={selectedTemplate} onChange={(event) => setSelectedTemplate(event.target.value)}>
                    {BUILT_IN_TEMPLATES.map((template) => <option key={template.name} value={template.name}>{template.name}</option>)}
                    {templates.length > 0 && <optgroup label="School templates">{templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</optgroup>}
                  </select>
                </label>
              </div>
              {selectedReportStudent && selectedStudentReportResults.length > 0 && !reportDateRangeInvalid ? (
                <div className={`student-report-paper report-preview-${activeTemplate.layout}`} style={{ '--report-accent': activeTemplate.accent_color || pdfSchool.primary_color || '#087e83' } as React.CSSProperties}>
                  <header className="student-report-paper-header">
                    <span className="student-report-school-mark" aria-hidden="true">{pdfSchool.name.slice(0, 1).toUpperCase()}</span>
                    <span className="student-report-school-name">{pdfSchool.name}</span>
                    <strong>{activeTemplate.title}</strong><small>{activeTemplate.subtitle}</small>
                  </header>
                  <div className="student-report-paper-meta">
                    <div><span>STUDENT</span><strong>{selectedReportStudent.first_name} {selectedReportStudent.last_name}</strong><small>{selectedReportStudent.student_number}</small></div>
                    <div><span>ASSESSMENT WINDOW</span><strong>{reportPeriod}</strong></div>
                  </div>
                  <div className="student-report-paper-stats">
                    <div><span>ASSESSMENTS</span><strong>{selectedStudentReportResults.length}</strong></div>
                    <div><span>TOTAL MARKS</span><strong>{selectedReportMarks.toFixed(1)} / {selectedReportMaximum.toFixed(1)}</strong></div>
                    <div><span>OVERALL</span><strong>{selectedReportAverage.toFixed(1)}%</strong></div>
                    <div><span>GRADE</span><strong>{gradeFor(selectedReportAverage, boundaries)}</strong></div>
                  </div>
                  <div className="student-report-paper-results">
                    <h3>Assessment results</h3>
                    {selectedStudentReportResults.slice(0, 10).map((result) => {
                      const assessment = assessmentsById.get(result.assessment_id);
                      return <article key={result.id}>
                        <span><strong>{assessment?.subject || 'Assessment'}</strong><small>{assessment?.title || 'Assessment'} · {formatDate(result.assessment_date)}</small></span>
                        <strong>{Number(result.marks_obtained).toFixed(1)} / {Number(result.maximum_marks).toFixed(1)}<small>{Number(result.percentage).toFixed(1)}% · {gradeFor(Number(result.percentage), boundaries)}</small></strong>
                      </article>;
                    })}
                    {selectedStudentReportResults.length > 10 && <p className="student-report-more">+ {selectedStudentReportResults.length - 10} assessment{selectedStudentReportResults.length - 10 === 1 ? '' : 's'} continue on the next page.</p>}
                  </div>
                  {selectedStudentReportResults.some((result) => result.teacher_comment.trim()) && (
                    <div className="student-report-paper-feedback"><strong>Teacher feedback</strong><span>{selectedStudentReportResults.find((result) => result.teacher_comment.trim())?.teacher_comment}</span></div>
                  )}
                  <footer className="student-report-paper-footer">{activeTemplate.footer || 'Confidential student report'}</footer>
                </div>
              ) : (
                <div className="student-report-preview-empty">
                  <span><FileText size={22} /></span>
                  <strong>{reportDateRangeInvalid ? 'Review the assessment dates' : 'Choose a student to preview'}</strong>
                  <p>{reportDateRangeInvalid ? 'The start date must be on or before the end date.' : 'The first-page preview uses this student’s published results and the selected template.'}</p>
                </div>
              )}
              <p className="student-report-preview-note"><Check size={14} /> Preview shows the first page. Open the generated PDF for the complete, paginated report.</p>
            </section>

            <section className="student-report-actions-panel content-card" aria-labelledby="student-report-actions-title">
              <div className="student-report-panel-heading">
                <div><span className="eyebrow">Export</span><h3 id="student-report-actions-title">Generate PDFs</h3></div>
                <ShieldCheck size={18} aria-hidden="true" />
              </div>
              <div className="student-report-action-card">
                <span className="student-report-action-icon"><FileText size={18} /></span>
                <strong>Individual academic report</strong>
                <p>Creates a school-branded PDF, a protected official copy and an authenticity QR.</p>
                <button
                  type="button"
                  className="button button-primary student-report-generate"
                  disabled={!reportStudentId || !selectedStudentReportResults.length || reportDateRangeInvalid || Boolean(reportTask)}
                  onClick={() => void downloadStudentReport(reportStudentId)}
                >
                  <Download size={16} />
                  {reportTask === `student:${reportStudentId}` ? 'Preparing report…' : 'Generate student report'}
                </button>
              </div>
              <div className="student-report-action-card student-report-batch-card">
                <span className="student-report-action-icon"><GraduationCap size={18} /></span>
                <strong>Class report bundle</strong>
                <p>Combines eligible published reports for the selected class and date window. Up to 100 students per PDF.</p>
                <button
                  type="button"
                  className="button button-quiet student-report-batch"
                  disabled={!reportClassId || !publishedResults.length || reportDateRangeInvalid || Boolean(reportTask)}
                  onClick={() => void downloadAllReports()}
                >
                  <Download size={16} />
                  {reportTask === 'all' ? 'Preparing class PDF…' : 'Download class bundle'}
                </button>
              </div>
              <p className="student-reports-footnote"><LockKeyhole size={13} /> Only published assessment results are included. Class bundles are generated on this device; individual reports are archived privately.</p>
            </section>
          </div>

          <section className="student-report-history content-card" aria-labelledby="student-report-history-title">
            <div className="student-report-history-heading">
              <div><span className="eyebrow">Protected archive</span><h3 id="student-report-history-title">Generated report history</h3><p>Previously issued individual reports, restricted to your school access.</p></div>
              <span className="student-report-history-count">{reportHistoryCount} record{reportHistoryCount === 1 ? '' : 's'}</span>
            </div>
            <form className="student-report-history-search" onSubmit={(event) => {
              event.preventDefault();
              setReportHistoryPage(0);
              setReportHistoryQuery(reportHistorySearch.trim());
            }}>
              <label className="student-report-search-input">
                <Search size={16} />
                <span className="sr-only">Search report history</span>
                <input type="search" value={reportHistorySearch} onChange={(event) => setReportHistorySearch(event.target.value)} placeholder="Search student, number or report reference" />
              </label>
              <button className="button button-quiet" type="submit"><Search size={15} />Search archive</button>
              {reportStudentId && <button className="button button-quiet" type="button" onClick={() => {
                setReportStudentId('');
                setReportHistoryPage(0);
              }}>Show all students</button>}
            </form>
            {reportHistoryError && <p className="student-report-inline-error" role="alert">{reportHistoryError}</p>}
            <div className="table-scroll student-report-history-scroll">
              <table className="student-report-history-table">
                <thead><tr><th>Student</th><th>Official reference</th><th>Issued</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  {reportHistory.map((document) => (
                    <tr key={document.id}>
                      <td><strong>{document.student_name}</strong><small>{document.student_number}</small></td>
                      <td><strong>{document.document_reference}</strong><small>Version {document.version}</small></td>
                      <td>{document.issued_at ? formatDate(document.issued_at.slice(0, 10)) : '—'}</td>
                      <td><span className={`student-report-status status-${document.status}`}>{document.status === 'superseded' ? 'Superseded' : 'Issued'}</span></td>
                      <td><div className="student-report-history-actions">
                        <button type="button" className="icon-button" aria-label={`Preview ${document.document_reference}`} title="Preview PDF" disabled={archiveTask === document.id} onClick={() => void previewArchivedReport(document)}><Eye size={15} /></button>
                        <button type="button" className="icon-button" aria-label={`Download ${document.document_reference}`} title="Download PDF" disabled={archiveTask === document.id} onClick={() => void downloadArchivedReport(document)}><Download size={15} /></button>
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!reportHistoryLoading && !reportHistory.length && (
                <div className="student-report-history-empty">
                  <History size={22} />
                  <strong>{reportHistoryQuery ? 'No reports match this search' : 'No issued reports yet'}</strong>
                  <span>{reportHistoryQuery ? 'Try another student name, student number or report reference.' : 'Individual reports you issue will appear here.'}</span>
                </div>
              )}
              {reportHistoryLoading && <div className="student-report-history-empty" role="status">Loading protected report history…</div>}
            </div>
            {reportHistoryCount > 10 && <nav className="student-report-pagination" aria-label="Report history pages">
              <span>Page {reportHistoryPage + 1} of {Math.ceil(reportHistoryCount / 10)}</span>
              <div>
                <button type="button" className="button button-quiet" disabled={reportHistoryPage === 0 || reportHistoryLoading} onClick={() => setReportHistoryPage((page) => page - 1)}><ChevronLeft size={15} />Previous</button>
                <button type="button" className="button button-quiet" disabled={(reportHistoryPage + 1) * 10 >= reportHistoryCount || reportHistoryLoading} onClick={() => setReportHistoryPage((page) => page + 1)}>Next<ChevronRight size={15} /></button>
              </div>
            </nav>}
          </section>
        </div>
      )}

      {activeView === 'settings' && isSchoolAdmin && (
        <div className="grades-settings-layout student-report-settings-layout">
          <section className="content-card student-report-settings-card">
            <div className="section-heading"><div><span className="eyebrow">School-wide settings</span><h2>Grading scale &amp; report template</h2></div><Award size={18} className="muted-icon" /></div>
            <form onSubmit={(event) => void saveGradingAndReportSettings(event)}>
              <label className="field"><span>Grading style</span><select value={gradingScale} onChange={(event) => setGradingScale(event.target.value as GradingScale['grading_scale'])}><option value="percentage">Percentage bands</option><option value="letter">Letter grades</option><option value="gpa">GPA bands</option><option value="custom">Custom school scale</option></select></label>
              <label className="field"><span>Report template</span><select value={selectedTemplate} onChange={(event) => setSelectedTemplate(event.target.value)}>{BUILT_IN_TEMPLATES.map((template) => <option key={template.name} value={template.name}>{template.name} · Campus Connect original</option>)}{templates.length > 0 && <optgroup label="My school templates">{templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</optgroup>}</select></label>
              <div className="grade-boundaries-heading"><strong>Grade boundaries</strong><span>Set the minimum percentage for each grade.</span></div>
              <div className="grade-boundaries-grid">{Object.entries(boundaries).map(([grade, percentage]) => <label className="field" key={grade}><span>{grade} and above</span><input type="number" min="0" max="100" step="0.5" value={percentage} onChange={(event) => updateBoundary(grade, Number(event.target.value))} /></label>)}</div>
              <button type="button" className="button button-quiet add-grade-boundary" onClick={() => {
                const name = window.prompt('Enter the new grade label (for example, C+):');
                if (!name?.trim()) return;
                if (Object.hasOwn(boundaries, name.trim())) {
                  setError('That grade label already exists.');
                  return;
                }
                setBoundaries((current) => ({ ...current, [name.trim()]: 0 }));
                setError('');
              }}><Plus size={14} />Add grade boundary</button>
              <div className="grade-scale-preview"><strong>Live scale preview</strong>{Object.entries(boundaries).sort((left, right) => right[1] - left[1]).map(([grade, percentage]) => <span key={grade}><b>{grade}</b>{percentage}% and above</span>)}</div>
              <div className="grades-settings-save"><button className="button button-primary" disabled={saving}><Save size={14} />{saving ? 'Saving…' : 'Save school settings'}</button></div>
            </form>
          </section>
          <section className="content-card student-report-settings-card">
            <div className="section-heading"><div><span className="eyebrow">Make it yours</span><h2>Create a school template</h2></div><MessageSquare size={17} className="muted-icon" /></div>
            <p className="grades-custom-help">Start from one of our five original layouts, then save a school-branded version with your own title, colors, and message.</p>
            <div className={`student-report-settings-preview report-preview-${templateDraft.layout}`} style={{ '--report-accent': templateDraft.accent_color } as React.CSSProperties}>
              <header><span>{pdfSchool.name.slice(0, 1).toUpperCase()}</span><strong>{pdfSchool.name}</strong><small>A4 · ACADEMIC REPORT</small></header>
              <div><small>REPORT TITLE</small><strong>{templateDraft.title || 'Report title'}</strong><p>{templateDraft.subtitle || 'Academic achievement & progress'}</p></div>
              <div aria-hidden="true"><i /><i /><i /></div>
              <footer>{templateDraft.footer || 'Confidential student report'}</footer>
            </div>
            <form onSubmit={(event) => void saveCustomTemplate(event)}>
              <label className="field"><span>Template name</span><input required maxLength={60} value={templateDraft.name} onChange={(event) => setTemplateDraft((current) => ({ ...current, name: event.target.value }))} placeholder="e.g. Senior school report" /></label>
              <label className="field"><span>Base design</span><select value={templateDraft.layout} onChange={(event) => {
                const selected = BUILT_IN_TEMPLATES.find((template) => template.layout === event.target.value);
                if (selected) setTemplateDraft((current) => ({ ...current, ...selected, name: current.name }));
              }}>{BUILT_IN_TEMPLATES.map((template) => <option key={template.layout} value={template.layout}>{template.name}</option>)}</select></label>
              <label className="field"><span>Report title</span><input required maxLength={100} value={templateDraft.title} onChange={(event) => setTemplateDraft((current) => ({ ...current, title: event.target.value }))} /></label>
              <label className="field"><span>Subtitle</span><input maxLength={160} value={templateDraft.subtitle} onChange={(event) => setTemplateDraft((current) => ({ ...current, subtitle: event.target.value }))} placeholder="A message beneath the title" /></label>
              <label className="field grades-color-field"><span>Accent color</span><input type="color" value={templateDraft.accent_color} onChange={(event) => setTemplateDraft((current) => ({ ...current, accent_color: event.target.value }))} /><small>Choose a color that represents your school.</small></label>
              <label className="field"><span>Report footer</span><input maxLength={200} value={templateDraft.footer} onChange={(event) => setTemplateDraft((current) => ({ ...current, footer: event.target.value }))} placeholder="School message or confidentiality note" /></label>
              <button className="button button-primary" disabled={saving}><Save size={14} />{saving ? 'Saving…' : 'Save & select template'}</button>
            </form>
            <div className="grades-originals-list"><strong><Sparkles size={14} /> Five original designs included</strong><span>Classic, Modern, Minimal, Academic, Vibrant</span></div>
          </section>
        </div>
      )}
      <section className="grades-privacy-note"><LockKeyhole size={15} /><span>Only approved results can be published. Students and parents see published results only. Corrections to approved marks are restricted to authorized academic staff and written to an audit history.</span></section>
    </div>
    {previewUrl && <PdfPreviewDialog
      url={previewUrl}
      filename={previewFilename || 'student-report.pdf'}
      onClose={() => {
        setPreviewUrl('');
      }}
    />}
    </>
  );
}
