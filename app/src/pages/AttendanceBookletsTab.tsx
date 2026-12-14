import { useCallback, useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { BookOpen, Download, QrCode, Save, Users } from 'lucide-react';
import { ErrorState, LoadingState, SuccessMessage } from '../components/Feedback';
import { buildAttendanceBookletMonths, formatAttendanceBookletId } from '../lib/attendance-booklets';
import { requireSupabase } from '../lib/supabase';

interface ClassRow {
  id: string;
  name: string;
  calendar_id: string;
  academic_year_id: string | null;
  tutor_teacher_id: string | null;
}

interface TeacherRow {
  id: string;
  first_name: string;
  last_name: string;
}

interface CurrentYear {
  id: string;
  name: string;
  calendar_id: string;
  start_date: string;
  end_date: string;
}

interface SchoolBrand {
  name: string;
  logo_path: string | null;
  primary_color: string | null;
}

interface RosterStudent {
  id: string;
  first_name: string;
  last_name: string;
  student_number: string;
}

interface BookletRecord {
  class_id: string;
  id: string;
  academic_year_id: string;
  generated_at: string;
}

interface BookletSnapshot {
  id: string;
  school_name: string;
  logo_path: string | null;
  primary_color: string | null;
  class_id: string;
  class_name: string;
  academic_year_id: string;
  academic_year_name: string;
  academic_year_start_date: string;
  academic_year_end_date: string;
  form_tutor_name: string;
  generated_at: string;
  students: RosterStudent[];
}

const INK: [number, number, number] = [31, 41, 55];
const MUTED: [number, number, number] = [90, 101, 116];
const BORDER: [number, number, number] = [207, 216, 225];
const PALE: [number, number, number] = [244, 247, 249];
const WHITE: [number, number, number] = [255, 255, 255];
const WEEKEND: [number, number, number] = [224, 228, 232];
const OFF_YEAR: [number, number, number] = [242, 243, 244];
const MARGIN = 9;
const FOOTER_SPACE = 13;

function colorFromHex(value: string | null): [number, number, number] {
  const match = value?.match(/^#([0-9a-f]{6})$/i);
  if (!match) return [8, 126, 131];
  return [
    Number.parseInt(match[1].slice(0, 2), 16),
    Number.parseInt(match[1].slice(2, 4), 16),
    Number.parseInt(match[1].slice(4, 6), 16),
  ];
}

function formatBookletDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00Z`));
}

function printable(value: string) {
  return value.normalize('NFKD').replace(/\p{Diacritic}/gu, '').replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
}

function readBookletSnapshot(value: unknown): BookletSnapshot {
  if (!isBookletSnapshot(value)) throw new Error('The booklet snapshot response was incomplete. No PDF was created.');
  return value;
}

function isRosterStudent(value: unknown): value is RosterStudent {
  return Boolean(value && typeof value === 'object'
    && 'id' in value && typeof value.id === 'string'
    && 'first_name' in value && typeof value.first_name === 'string'
    && 'last_name' in value && typeof value.last_name === 'string'
    && 'student_number' in value && typeof value.student_number === 'string');
}

function isBookletSnapshot(value: unknown): value is BookletSnapshot {
  return Boolean(value && typeof value === 'object'
    && 'id' in value && typeof value.id === 'string'
    && 'school_name' in value && typeof value.school_name === 'string'
    && 'logo_path' in value && (typeof value.logo_path === 'string' || value.logo_path === null)
    && 'primary_color' in value && (typeof value.primary_color === 'string' || value.primary_color === null)
    && 'class_id' in value && typeof value.class_id === 'string'
    && 'class_name' in value && typeof value.class_name === 'string'
    && 'academic_year_id' in value && typeof value.academic_year_id === 'string'
    && 'academic_year_name' in value && typeof value.academic_year_name === 'string'
    && 'academic_year_start_date' in value && typeof value.academic_year_start_date === 'string'
    && 'academic_year_end_date' in value && typeof value.academic_year_end_date === 'string'
    && 'form_tutor_name' in value && typeof value.form_tutor_name === 'string'
    && 'generated_at' in value && typeof value.generated_at === 'string'
    && 'students' in value && Array.isArray(value.students) && value.students.every(isRosterStudent));
}

function safeFilename(value: string) {
  return value.normalize('NFKD').replace(/\p{Diacritic}/gu, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'attendance-booklet';
}

function currentYearForClass(schoolClass: ClassRow, years: CurrentYear[]) {
  return years.find((year) => year.calendar_id === schoolClass.calendar_id
    && (!schoolClass.academic_year_id || schoolClass.academic_year_id === year.id)) ?? null;
}

async function loadLogoData(url: string | null) {
  if (!url) return null;
  const parsedUrl = new URL(url, window.location.origin);
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new Error('The school logo URL must use HTTP or HTTPS.');
  }
  const response = await fetch(parsedUrl.href);
  if (!response.ok) throw new Error(`The school logo could not be loaded (HTTP ${response.status}).`);
  const blob = await response.blob();
  if (!blob.type.startsWith('image/') || blob.size > 2_000_000) {
    throw new Error('The school logo must be an image smaller than 2 MB.');
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not prepare the school logo for the booklet.');
    context.drawImage(image, 0, 0);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function drawFooter(doc: jsPDF, label: string) {
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.25);
  doc.line(MARGIN, height - 9, width - MARGIN, height - 9);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(...MUTED);
  doc.text(label, MARGIN, height - 5);
  doc.text(`${doc.getCurrentPageInfo().pageNumber}`, width - MARGIN, height - 5, { align: 'right' });
}

function drawRosterPage(doc: jsPDF, students: RosterStudent[], className: string, yearName: string) {
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const rowHeight = 7;
  const top = 36;
  const bottom = height - FOOTER_SPACE;
  const rowsPerPage = Math.max(1, Math.floor((bottom - top - 8) / rowHeight));
  const pages = Math.ceil(students.length / rowsPerPage);

  for (let pageIndex = 0; pageIndex < pages; pageIndex += 1) {
    doc.addPage();
    const startIndex = pageIndex * rowsPerPage;
    const pageStudents = students.slice(startIndex, startIndex + rowsPerPage);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.setTextColor(...INK);
    doc.text('Class roster', MARGIN, 17);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(`${printable(className)}  ·  ${printable(yearName)}  ·  ${pageIndex + 1} of ${pages}`, MARGIN, 24);

    let y = top;
    const numberWidth = 16;
    const idWidth = 60;
    const nameWidth = width - MARGIN * 2 - numberWidth - idWidth;
    doc.setFillColor(20, 43, 73);
    doc.rect(MARGIN, y, width - MARGIN * 2, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(255, 255, 255);
    doc.text('NO.', MARGIN + 3, y + 5.3);
    doc.text('STUDENT NAME', MARGIN + numberWidth + 3, y + 5.3);
    doc.text('STUDENT ID', width - MARGIN - idWidth + 3, y + 5.3);
    y += 8;

    pageStudents.forEach((student, index) => {
      if (index % 2 === 0) {
        doc.setFillColor(...PALE);
        doc.rect(MARGIN, y, width - MARGIN * 2, rowHeight, 'F');
      }
      doc.setDrawColor(...BORDER);
      doc.rect(MARGIN, y, numberWidth, rowHeight);
      doc.rect(MARGIN + numberWidth, y, nameWidth, rowHeight);
      doc.rect(MARGIN + numberWidth + nameWidth, y, idWidth, rowHeight);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(...INK);
      doc.text(String(startIndex + index + 1), MARGIN + 3, y + 4.7);
      doc.text(printable(`${student.first_name} ${student.last_name}`), MARGIN + numberWidth + 3, y + 4.7, { maxWidth: nameWidth - 6 });
      doc.text(printable(student.student_number), width - MARGIN - idWidth + 3, y + 4.7, { maxWidth: idWidth - 6 });
      y += rowHeight;
    });
    drawFooter(doc, `Attendance booklet · ${printable(className)} · Student roster`);
  }
}

function drawMonthPages(doc: jsPDF, students: RosterStudent[], months: ReturnType<typeof buildAttendanceBookletMonths>, className: string, yearName: string, schoolName: string) {
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const fixedWidth = 96;
  const rowHeight = 6;
  const tableTop = 42;
  const bottom = height - FOOTER_SPACE;
  const rowsPerPage = Math.max(1, Math.floor((bottom - tableTop - 14) / rowHeight));

  months.forEach((month) => {
    const monthName = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(Date.UTC(month.year, month.month, 1)));
    const pages = Math.ceil(students.length / rowsPerPage);
    for (let pageIndex = 0; pageIndex < pages; pageIndex += 1) {
      doc.addPage();
      const startIndex = pageIndex * rowsPerPage;
      const pageStudents = students.slice(startIndex, startIndex + rowsPerPage);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      doc.text(printable(schoolName), MARGIN, 13);
      doc.setFontSize(16);
      doc.setTextColor(...INK);
      doc.text(monthName, MARGIN, 24);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(...MUTED);
      doc.text(`${printable(className)}  ·  ${printable(yearName)}${pages > 1 ? `  ·  Page ${pageIndex + 1} of ${pages}` : ''}`, MARGIN, 30);

      const numberWidth = 10;
      const nameWidth = 57;
      const studentIdWidth = fixedWidth - numberWidth - nameWidth;
      const dateWidth = (width - MARGIN * 2 - fixedWidth) / month.days.length;
      const headerHeight = 14;
      let x = MARGIN;
      const headerCells = [
        { width: numberWidth, label: 'No.' },
        { width: nameWidth, label: 'Student name' },
        { width: studentIdWidth, label: 'Student ID' },
      ];
      headerCells.forEach((cell) => {
        doc.setFillColor(20, 43, 73);
        doc.setDrawColor(...BORDER);
        doc.rect(x, tableTop, cell.width, headerHeight, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.3);
        doc.setTextColor(255, 255, 255);
        doc.text(cell.label, x + 1.8, tableTop + 8.5, { maxWidth: cell.width - 3.6 });
        x += cell.width;
      });

      month.days.forEach(({ date, inYear }) => {
        const weekday = date.getUTCDay();
        const weekend = weekday === 0 || weekday === 6;
        doc.setFillColor(...(weekend ? WEEKEND : inYear ? PALE : OFF_YEAR));
        doc.setDrawColor(...BORDER);
        doc.rect(x, tableTop, dateWidth, headerHeight, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6);
        doc.setTextColor(...INK);
        doc.text(String(date.getUTCDate()).padStart(2, '0'), x + dateWidth / 2, tableTop + 6, { align: 'center' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(4.8);
        doc.setTextColor(...MUTED);
        doc.text(['S', 'M', 'T', 'W', 'T', 'F', 'S'][weekday], x + dateWidth / 2, tableTop + 11, { align: 'center' });
        x += dateWidth;
      });

      pageStudents.forEach((student, rowIndex) => {
        const rowY = tableTop + headerHeight + rowIndex * rowHeight;
        let cellX = MARGIN;
        const values = [
          { width: numberWidth, value: String(startIndex + rowIndex + 1) },
          { width: nameWidth, value: printable(`${student.first_name} ${student.last_name}`) },
          { width: studentIdWidth, value: printable(student.student_number) },
        ];
        values.forEach((cell, cellIndex) => {
          doc.setFillColor(...(rowIndex % 2 === 0 ? PALE : WHITE));
          doc.setDrawColor(...BORDER);
          doc.rect(cellX, rowY, cell.width, rowHeight, 'FD');
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(cellIndex === 1 ? 6.1 : 5.8);
          doc.setTextColor(...INK);
          doc.text(cell.value, cellX + 1.5, rowY + 3.8, { maxWidth: cell.width - 3 });
          cellX += cell.width;
        });
        month.days.forEach(({ date, inYear }) => {
          const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
          doc.setFillColor(...(weekend ? WEEKEND : inYear ? (rowIndex % 2 === 0 ? PALE : WHITE) : OFF_YEAR));
          doc.setDrawColor(...BORDER);
          doc.rect(cellX, rowY, dateWidth, rowHeight, 'FD');
          cellX += dateWidth;
        });
      });
      drawFooter(doc, `Attendance booklet · ${printable(className)} · Manual register`);
    }
  });
}

function createBookletPdf(
  school: SchoolBrand,
  schoolLogo: string | null,
  className: string,
  tutorName: string,
  year: CurrentYear,
  bookletId: string,
  students: RosterStudent[],
  qrData: string,
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3', compress: true });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const accent = colorFromHex(school.primary_color);
  const bookId = formatAttendanceBookletId(bookletId);
  doc.setProperties({
    title: `${school.name} · ${className} attendance booklet`,
    subject: `Attendance booklet for ${year.name}`,
    author: school.name,
  });

  doc.setFillColor(247, 249, 250);
  doc.rect(0, 0, width, height, 'F');
  doc.setFillColor(20, 43, 73);
  doc.rect(0, 0, width, 62, 'F');
  doc.setFillColor(...accent);
  doc.rect(0, 62, width, 2, 'F');
  const logoBox = { x: MARGIN + 2, y: 8, width: 40, height: 40 };
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(255, 255, 255);
  doc.roundedRect(logoBox.x, logoBox.y, logoBox.width, logoBox.height, 2, 2, 'FD');
  if (schoolLogo) {
    const logoProperties = doc.getImageProperties(schoolLogo);
    const imageBox = { x: logoBox.x + 3, y: logoBox.y + 3, width: logoBox.width - 6, height: logoBox.height - 6 };
    const scale = Math.min(imageBox.width / logoProperties.width, imageBox.height / logoProperties.height);
    const logoWidth = logoProperties.width * scale;
    const logoHeight = logoProperties.height * scale;
    doc.addImage(schoolLogo, 'PNG', imageBox.x + (imageBox.width - logoWidth) / 2, imageBox.y + (imageBox.height - logoHeight) / 2, logoWidth, logoHeight);
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.setTextColor(20, 43, 73);
    doc.text(printable(school.name).slice(0, 1).toUpperCase() || 'S', logoBox.x + logoBox.width / 2, logoBox.y + 25, { align: 'center' });
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(255, 255, 255);
  const schoolName = printable(school.name);
  const schoolNameWidth = width - MARGIN * 2 - 72;
  while (doc.getFontSize() > 15 && doc.getTextWidth(schoolName) > schoolNameWidth) {
    doc.setFontSize(doc.getFontSize() - 1);
  }
  doc.text(schoolName, MARGIN + 52, 27, { maxWidth: schoolNameWidth });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(224, 232, 241);
  doc.text('SCHOOL ATTENDANCE BOOKLET', MARGIN + 52, 38);
  doc.setFillColor(...accent);
  doc.roundedRect(MARGIN + 52, 43, 26, 1.5, 0.75, 0.75, 'F');

  const panel = { x: MARGIN + 2, y: 78, width: width - (MARGIN + 2) * 2, height: 166 };
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(224, 231, 236);
  doc.roundedRect(panel.x, panel.y, panel.width, panel.height, 3, 3, 'FD');
  const yearPanel = { x: 282, y: panel.y, width: panel.x + panel.width - 282, height: panel.height };
  doc.setFillColor(20, 43, 73);
  doc.roundedRect(yearPanel.x, yearPanel.y, yearPanel.width, yearPanel.height, 3, 3, 'F');
  doc.setFillColor(...accent);
  doc.rect(yearPanel.x, yearPanel.y + 3, 2, yearPanel.height - 6, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...accent);
  doc.text('CLASS ATTENDANCE REGISTER', 24, 98);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(30);
  doc.setTextColor(...INK);
  const printableClassName = printable(className);
  while (doc.getFontSize() > 20 && doc.getTextWidth(printableClassName) > yearPanel.x - 34) {
    doc.setFontSize(doc.getFontSize() - 1);
  }
  doc.text(printableClassName, 24, 119);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(...MUTED);
  doc.text('Student roster and daily attendance record', 24, 130);
  doc.setDrawColor(224, 231, 236);
  doc.setLineWidth(0.35);
  doc.line(24, 140, yearPanel.x - 12, 140);

  const details = [
    ['FORM TUTOR', tutorName],
    ['CLASS STRENGTH', `${students.length} students`],
    ['BOOKLET ID', bookId],
  ];
  const cardGap = 6;
  const detailRight = yearPanel.x - 12;
  const cardWidth = (detailRight - 24 - cardGap * (details.length - 1)) / details.length;
  details.forEach(([label, value], index) => {
    const x = 24 + index * (cardWidth + cardGap);
    doc.setFillColor(247, 249, 250);
    doc.setDrawColor(230, 235, 239);
    doc.roundedRect(x, 151, cardWidth, 48, 2, 2, 'FD');
    doc.setFillColor(...accent);
    doc.roundedRect(x + 4, 157, 2, 5, 0.8, 0.8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);
    doc.text(label, x + 9, 161);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(index === 0 ? 9 : index === 2 ? 7 : 11);
    doc.setTextColor(...INK);
    doc.text(printable(value), x + 5, 180, { maxWidth: cardWidth - 10 });
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text('Includes the class roster and monthly attendance sheets', 24, 218);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(191, 210, 221);
  doc.text('ACADEMIC YEAR', yearPanel.x + 13, 98);
  doc.setFontSize(18);
  doc.setTextColor(255, 255, 255);
  doc.text(printable(year.name), yearPanel.x + 13, 117, { maxWidth: yearPanel.width - 24 });
  doc.setDrawColor(80, 105, 129);
  doc.setLineWidth(0.4);
  doc.line(yearPanel.x + 13, 128, yearPanel.x + yearPanel.width - 13, 128);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(191, 210, 221);
  doc.text('SCHOOL YEAR DATES', yearPanel.x + 13, 141);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(255, 255, 255);
  doc.text(`${formatBookletDate(year.start_date)}  —  ${formatBookletDate(year.end_date)}`, yearPanel.x + 13, 153, { maxWidth: yearPanel.width - 24 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(191, 210, 221);
  doc.text('Prepared for daily class use', yearPanel.x + 13, 224);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text(`Issued for the ${year.name} school year`, MARGIN + 4, height - 26);
  drawFooter(doc, `${printable(school.name)} · ${bookId} · Cover`);

  drawRosterPage(doc, students, className, year.name);
  drawMonthPages(doc, students, buildAttendanceBookletMonths(year.start_date, year.end_date), className, year.name, school.name);

  doc.addPage();
  doc.setFillColor(20, 43, 73);
  doc.rect(0, 0, width, 48, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  doc.text(printable(school.name), width / 2, 21, { align: 'center', maxWidth: width - 2 * MARGIN });
  doc.setFontSize(18);
  doc.text('Attendance register access', width / 2, 34, { align: 'center' });
  const qrSize = 92;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(width / 2 - qrSize / 2 - 8, 64, qrSize + 16, qrSize + 16, 3, 3, 'F');
  doc.addImage(qrData, 'PNG', width / 2 - qrSize / 2, 72, qrSize, qrSize);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...INK);
  doc.text(printable(className), width / 2, 181, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text('Scan to open this class attendance register. Sign in with a school account to continue.', width / 2, 190, { align: 'center', maxWidth: width - 2 * MARGIN });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...INK);
  doc.text(bookId, width / 2, 202, { align: 'center' });
  drawFooter(doc, `${printable(school.name)} · ${bookId} · Back cover`);
  return doc;
}

export function AttendanceBookletsTab({ schoolId }: { schoolId: string }) {
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [years, setYears] = useState<CurrentYear[]>([]);
  const [school, setSchool] = useState<SchoolBrand | null>(null);
  const [booklets, setBooklets] = useState<Record<string, string>>({});
  const [tutorDrafts, setTutorDrafts] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [savingClass, setSavingClass] = useState('');
  const [downloadingClass, setDownloadingClass] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const [classResult, teacherResult, yearResult, schoolResult, bookletResult] = await Promise.all([
        client.from('school_classes').select('id,name,calendar_id,academic_year_id,tutor_teacher_id')
          .eq('school_id', schoolId).order('name'),
        client.from('teacher_profiles').select('id,first_name,last_name')
          .eq('school_id', schoolId).eq('status', 'active').eq('employment_status', 'active').order('last_name'),
        client.from('academic_years').select('id,name,calendar_id,start_date,end_date')
          .eq('school_id', schoolId).eq('is_current', true).order('start_date'),
        client.from('schools').select('name,logo_path,primary_color')
          .eq('id', schoolId).single(),
        client.from('attendance_booklets').select('class_id,id,academic_year_id,generated_at')
          .eq('school_id', schoolId).order('generated_at', { ascending: false }),
      ]);
      const failed = [classResult.error, teacherResult.error, yearResult.error, schoolResult.error, bookletResult.error].find(Boolean);
      if (failed) throw failed;
      const currentYears = (yearResult.data ?? []) as CurrentYear[];
      const classRows = (classResult.data ?? []) as ClassRow[];
      const classesById = new Map(classRows.map((schoolClass) => [schoolClass.id, schoolClass]));
      setClasses(classRows);
      setTutorDrafts(Object.fromEntries(classRows.map((item) => [item.id, item.tutor_teacher_id ?? ''])));
      setTeachers((teacherResult.data ?? []) as TeacherRow[]);
      setYears(currentYears);
      setSchool(schoolResult.data as SchoolBrand);
      const latestBooklets = new Map<string, string>();
      for (const item of (bookletResult.data ?? []) as BookletRecord[]) {
        const schoolClass = classesById.get(item.class_id);
        const currentYear = schoolClass ? currentYearForClass(schoolClass, currentYears) : null;
        if (item.academic_year_id === currentYear?.id && !latestBooklets.has(item.class_id)) {
          latestBooklets.set(item.class_id, item.id);
        }
      }
      setBooklets(Object.fromEntries(latestBooklets));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load attendance booklet setup.');
    } finally {
      setLoading(false);
    }
  }, [schoolId]);

  useEffect(() => { void loadData(); }, [loadData]);

  const filteredClasses = useMemo(() => {
    const normalized = search.trim().toLowerCase();
    return classes.filter((item) => item.name.toLowerCase().includes(normalized));
  }, [classes, search]);
  const assignedTutorCount = classes.filter((item) => item.tutor_teacher_id).length;
  const yearSummary = years.length === 1 ? years[0].name : years.length ? `${years.length} calendars` : '—';

  async function saveTutor(schoolClass: ClassRow) {
    setSavingClass(schoolClass.id);
    setError('');
    setNotice('');
    try {
      const { error: saveError } = await requireSupabase().rpc('assign_class_form_tutor', {
        target_school: schoolId,
        target_class: schoolClass.id,
        target_teacher: tutorDrafts[schoolClass.id] || null,
      });
      if (saveError) throw saveError;
      setClasses((current) => current.map((item) => item.id === schoolClass.id
        ? { ...item, tutor_teacher_id: tutorDrafts[schoolClass.id] || null }
        : item));
      setNotice(`Form tutor updated for ${schoolClass.name}.`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : `Could not assign a form tutor to ${schoolClass.name}.`);
    } finally {
      setSavingClass('');
    }
  }

  async function downloadBooklet(schoolClass: ClassRow) {
    const year = currentYearForClass(schoolClass, years);
    if (!year || !school) {
      setError(`Set a current academic year for ${schoolClass.name} before downloading its booklet.`);
      return;
    }
    const tutorId = schoolClass.tutor_teacher_id;
    const tutor = teachers.find((item) => item.id === tutorId);
    if (!tutor) {
      setError(`Assign an active form tutor to ${schoolClass.name} before downloading its booklet.`);
      return;
    }

    setDownloadingClass(schoolClass.id);
    setError('');
    setNotice('');
    try {
      const client = requireSupabase();
      const { data: snapshotData, error: snapshotError } = await client.rpc('create_attendance_booklet_snapshot', {
        target_school: schoolId,
        target_class: schoolClass.id,
        target_academic_year: year.id,
      });
      if (snapshotError) throw snapshotError;
      const snapshot = readBookletSnapshot(snapshotData);

      const logoData = await loadLogoData(snapshot.logo_path);
      const attendanceUrl = new URL('/attendance', window.location.origin);
      attendanceUrl.searchParams.set('class', snapshot.class_id);
      const qrData = await QRCode.toDataURL(attendanceUrl.toString(), {
        errorCorrectionLevel: 'Q',
        margin: 1,
        width: 480,
      });
      const snapshotSchool: SchoolBrand = {
        name: snapshot.school_name,
        logo_path: snapshot.logo_path,
        primary_color: snapshot.primary_color,
      };
      const snapshotYear: CurrentYear = {
        id: snapshot.academic_year_id,
        name: snapshot.academic_year_name,
        calendar_id: year.calendar_id,
        start_date: snapshot.academic_year_start_date,
        end_date: snapshot.academic_year_end_date,
      };
      const pdf = createBookletPdf(
        snapshotSchool,
        logoData,
        snapshot.class_name,
        snapshot.form_tutor_name,
        snapshotYear,
        snapshot.id,
        snapshot.students,
        qrData,
      );
      pdf.save(`${safeFilename(snapshot.school_name)}-${safeFilename(snapshot.class_name)}-attendance-booklet.pdf`);
      setBooklets((current) => ({ ...current, [schoolClass.id]: snapshot.id }));
      setNotice(`Attendance booklet for ${schoolClass.name} downloaded with ${snapshot.students.length} students.`);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : `Could not create the ${schoolClass.name} attendance booklet.`);
    } finally {
      setDownloadingClass('');
    }
  }

  if (loading) return <LoadingState label="Loading class tutors and booklet setup…" />;

  return (
    <section className="attendance-booklets">
      <header className="attendance-booklets-intro">
        <div>
          <span className="eyebrow">Manual attendance</span>
          <h2>Attendance booklets</h2>
          <p>Assign a form tutor to each class, then download a print-ready register for the current academic year.</p>
        </div>
        <div className="attendance-booklet-stats" aria-label="Booklet setup summary">
          <div><strong>{classes.length}</strong><span>Classes</span></div>
          <div><strong>{assignedTutorCount}/{classes.length}</strong><span>Tutors assigned</span></div>
          <div><strong>{yearSummary}</strong><span>Current academic year</span></div>
        </div>
      </header>
      {error && <ErrorState message={error} />}
      {notice && <SuccessMessage message={notice} />}
      {!years.length && <div className="attendance-booklet-warning" role="status">Set a current academic year for each class calendar in Academic Calendar to create booklets.</div>}
      {!school?.logo_path && <div className="attendance-booklet-warning" role="status">No school logo is configured. Add one in School Settings to print it on booklet covers.</div>}
      {!classes.length
        ? <section className="content-card"><div className="attendance-booklet-empty"><BookOpen size={22} /><strong>No classes to prepare</strong><span>Create classes and enroll students before making attendance booklets.</span></div></section>
        : <section className="content-card attendance-booklet-card">
          <div className="attendance-booklet-toolbar">
            <label><span>Find a class</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search class name" /></label>
            <span className="attendance-booklet-year"><BookOpen size={15} />{years.length === 1 ? years[0].name : years.length ? 'Multiple calendars' : 'No current year'}</span>
          </div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Class</th><th>Form tutor</th><th>Booklet</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {filteredClasses.map((schoolClass) => {
                  const selectedTutor = tutorDrafts[schoolClass.id] ?? '';
                  const currentTutor = schoolClass.tutor_teacher_id ?? '';
                  const year = currentYearForClass(schoolClass, years);
                  return <tr key={schoolClass.id}>
                    <td className="attendance-booklet-class"><strong>{schoolClass.name}</strong><small>{year?.name ?? 'No current year for this class'}</small></td>
                    <td>
                      <div className="attendance-booklet-tutor">
                        <select
                          aria-label={`Form tutor for ${schoolClass.name}`}
                          value={selectedTutor}
                          onChange={(event) => setTutorDrafts((current) => ({ ...current, [schoolClass.id]: event.target.value }))}
                          disabled={!teachers.length || Boolean(savingClass)}
                        >
                          <option value="">Assign a form tutor</option>
                          {teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.first_name} {teacher.last_name}</option>)}
                        </select>
                        <button
                          type="button"
                          className="button button-quiet"
                          onClick={() => void saveTutor(schoolClass)}
                          disabled={selectedTutor === currentTutor || Boolean(savingClass)}
                        >
                          <Save size={14} />{savingClass === schoolClass.id ? 'Saving…' : 'Save tutor'}
                        </button>
                      </div>
                    </td>
                    <td>
                      {booklets[schoolClass.id]
                        ? <span className="attendance-booklet-id">{formatAttendanceBookletId(booklets[schoolClass.id])}</span>
                        : <span className="attendance-booklet-not-issued">Not issued</span>}
                    </td>
                    <td className="attendance-booklet-action-cell">
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => void downloadBooklet(schoolClass)}
                        disabled={!year || !school || !schoolClass.tutor_teacher_id || Boolean(downloadingClass)}
                        title={!year ? 'Set a current academic year for this class first' : !schoolClass.tutor_teacher_id ? 'Assign a form tutor first' : undefined}
                      >
                        {downloadingClass === schoolClass.id ? <><Users size={15} />Preparing…</> : <><Download size={15} />Download PDF</>}
                      </button>
                    </td>
                  </tr>;
                })}
                {!filteredClasses.length && <tr><td colSpan={4}>No classes match that search.</td></tr>}
              </tbody>
            </table>
          </div>
          <footer className="attendance-booklet-footnote"><QrCode size={15} /><span>Each PDF contains a cover, student roster, monthly register sheets with weekends shaded, and a QR code that opens this class’s digital register after sign-in.</span></footer>
        </section>}
    </section>
  );
}
