import { jsPDF } from 'jspdf';
import { savePdfBlob } from './official-documents';

export type CalendarPdfPeriod = 'monthly' | 'termly' | 'yearly';

export interface CalendarPdfDate {
  event_date: string;
  title: string;
  date_type: string;
  lessons_allowed: boolean;
}

export interface CalendarPdfEvent {
  title: string;
  starts_at: string;
  location: string | null;
}

export interface CalendarPdfTerm {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
}

export interface CalendarPdfYear {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
}

interface CalendarPdfOptions {
  schoolName: string;
  calendarName: string;
  period: CalendarPdfPeriod;
  month: number;
  year: number;
  term?: CalendarPdfTerm;
  academicYear?: CalendarPdfYear;
  dates: CalendarPdfDate[];
  events: CalendarPdfEvent[];
  filename: string;
}

const PAGE_WIDTH = 297;
const PAGE_HEIGHT = 210;
const MARGIN = 13;
const NAVY: [number, number, number] = [20, 43, 73];
const INK: [number, number, number] = [31, 41, 55];
const MUTED: [number, number, number] = [82, 100, 119];
const BORDER: [number, number, number] = [217, 226, 234];
const PALE: [number, number, number] = [244, 247, 250];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const dateTypeColors: Record<string, [number, number, number]> = {
  public_holiday: [196, 95, 97],
  closure: [167, 77, 88],
  examination: [115, 93, 181],
  activity: [61, 138, 103],
  special: [63, 125, 173],
};

function printable(value: unknown) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function monthGrid(year: number, month: number) {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(year, month, 1 - offset);
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
}

function monthsInRange(start: Date, end: Date) {
  const months: Array<{ year: number; month: number }> = [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const final = new Date(end.getFullYear(), end.getMonth(), 1);
  while (cursor <= final) {
    months.push({ year: cursor.getFullYear(), month: cursor.getMonth() });
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return months;
}

function safeFilename(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'calendar';
}

export function downloadCalendarPdf(options: CalendarPdfOptions) {
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  const generated = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date());
  const dateMap = new Map<string, CalendarPdfDate[]>();
  options.dates.forEach((date) => dateMap.set(date.event_date, [...(dateMap.get(date.event_date) ?? []), date]));
  const eventMap = new Map<string, CalendarPdfEvent[]>();
  options.events.forEach((event) => {
    const key = localDateKey(new Date(event.starts_at));
    eventMap.set(key, [...(eventMap.get(key) ?? []), event]);
  });

  const rangeStart = options.period === 'monthly'
    ? new Date(options.year, options.month, 1)
    : options.period === 'termly'
      ? new Date(`${options.term?.start_date ?? `${options.year}-01-01`}T12:00:00`)
      : new Date(`${options.academicYear?.start_date ?? `${options.year}-01-01`}T12:00:00`);
  const rangeEnd = options.period === 'monthly'
    ? new Date(options.year, options.month + 1, 0)
    : options.period === 'termly'
      ? new Date(`${options.term?.end_date ?? `${options.year}-12-31`}T12:00:00`)
      : new Date(`${options.academicYear?.end_date ?? `${options.year}-12-31`}T12:00:00`);
  const months = monthsInRange(rangeStart, rangeEnd);

  const drawHeader = (title: string, subtitle: string) => {
    pdf.setFillColor(...NAVY);
    pdf.rect(0, 0, PAGE_WIDTH, 23, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(13);
    pdf.setTextColor(255, 255, 255);
    pdf.text(printable(options.schoolName), MARGIN, 9);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.text(printable(options.calendarName), MARGIN, 15);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.text(printable(title), PAGE_WIDTH - MARGIN, 9, { align: 'right' });
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    pdf.text(printable(subtitle), PAGE_WIDTH - MARGIN, 15, { align: 'right' });
  };

  const drawFooter = (pageNumber: number) => {
    pdf.setDrawColor(...BORDER);
    pdf.setLineWidth(0.25);
    pdf.line(MARGIN, PAGE_HEIGHT - 10, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 10);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.5);
    pdf.setTextColor(...MUTED);
    pdf.text(`Generated ${generated}`, MARGIN, PAGE_HEIGHT - 5);
    pdf.text(`${pageNumber} / ${pdf.getNumberOfPages()}`, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 5, { align: 'right' });
  };

  const drawMonth = (
    monthYear: number,
    monthIndex: number,
    x: number,
    y: number,
    width: number,
    height: number,
    detailed: boolean,
  ) => {
    const title = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(monthYear, monthIndex, 1));
    const headerHeight = detailed ? 11 : 8;
    const weekdayHeight = detailed ? 8 : 6;
    const gridHeight = height - headerHeight - weekdayHeight;
    const cellWidth = width / 7;
    const cellHeight = gridHeight / 6;
    const days = monthGrid(monthYear, monthIndex);

    pdf.setFillColor(...PALE);
    pdf.roundedRect(x, y, width, height, 2, 2, 'F');
    pdf.setDrawColor(...BORDER);
    pdf.roundedRect(x, y, width, height, 2, 2, 'S');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(detailed ? 10 : 7);
    pdf.setTextColor(...INK);
    pdf.text(printable(title), x + 4, y + (detailed ? 7 : 5.5));

    WEEKDAYS.forEach((weekday, index) => {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(detailed ? 6.5 : 4.5);
      pdf.setTextColor(...MUTED);
      pdf.text(weekday, x + index * cellWidth + cellWidth / 2, y + headerHeight + (detailed ? 5 : 4), { align: 'center' });
    });

    days.forEach((day, index) => {
      const cellX = x + (index % 7) * cellWidth;
      const cellY = y + headerHeight + weekdayHeight + Math.floor(index / 7) * cellHeight;
      const key = localDateKey(day);
      const inMonth = day.getMonth() === monthIndex;
      const flags = dateMap.get(key) ?? [];
      const dayEvents = eventMap.get(key) ?? [];

      pdf.setDrawColor(...BORDER);
      pdf.setLineWidth(0.2);
      pdf.rect(cellX, cellY, cellWidth, cellHeight, 'S');
      pdf.setFont('helvetica', inMonth ? 'bold' : 'normal');
      pdf.setFontSize(detailed ? 7 : 4.5);
      const textColor: [number, number, number] = inMonth ? INK : [169, 174, 183];
      pdf.setTextColor(...textColor);
      pdf.text(String(day.getDate()), cellX + (detailed ? 3 : 1.5), cellY + (detailed ? 5 : 3));

      if (detailed) {
        const entries = [...flags.map((item) => item.title), ...dayEvents.map((item) => item.title)].slice(0, 2);
        entries.forEach((entry, entryIndex) => {
          const color: [number, number, number] = flags[entryIndex]?.date_type
            ? dateTypeColors[flags[entryIndex].date_type] ?? [8, 126, 131]
            : [8, 126, 131];
          pdf.setFillColor(...color);
          pdf.roundedRect(cellX + 2, cellY + 8 + entryIndex * 6, 2, 2, 0.5, 0.5, 'F');
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(4.5);
          pdf.setTextColor(...MUTED);
          pdf.text(printable(entry), cellX + 5, cellY + 10 + entryIndex * 6, { maxWidth: cellWidth - 7 });
        });
      } else if (flags.length || dayEvents.length) {
        const color: [number, number, number] = flags[0]?.date_type
          ? dateTypeColors[flags[0].date_type] ?? [8, 126, 131]
          : [8, 126, 131];
        pdf.setFillColor(...color);
        pdf.circle(cellX + cellWidth - 3, cellY + 3, 1.2, 'F');
      }
    });
  };

  const periodTitle = options.period === 'monthly'
    ? new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(options.year, options.month, 1))
    : options.period === 'termly'
      ? options.term?.name ?? 'Term calendar'
      : options.academicYear?.name ?? 'Academic year';
  const periodSubtitle = options.period === 'monthly'
    ? 'Monthly calendar'
    : options.period === 'termly'
      ? `${displayPdfDate(rangeStart)} to ${displayPdfDate(rangeEnd)}`
      : `${displayPdfDate(rangeStart)} to ${displayPdfDate(rangeEnd)} · Academic year`;

  if (options.period === 'monthly') {
    drawHeader(periodTitle, periodSubtitle);
    drawMonth(options.year, options.month, MARGIN, 29, PAGE_WIDTH - MARGIN * 2, PAGE_HEIGHT - 44, true);
  } else if (options.period === 'termly') {
    months.forEach((month, index) => {
      if (index > 0) pdf.addPage();
      drawHeader(periodTitle, `${monthTitle(month.year, month.month)} · ${periodSubtitle}`);
      drawMonth(month.year, month.month, MARGIN, 29, PAGE_WIDTH - MARGIN * 2, PAGE_HEIGHT - 44, true);
    });
  } else {
    const pageMonths = Array.from({ length: Math.ceil(months.length / 3) }, (_, index) => months.slice(index * 3, index * 3 + 3));
    pageMonths.forEach((pageItems, pageIndex) => {
      if (pageIndex > 0) pdf.addPage();
      drawHeader(periodTitle, periodSubtitle);
      pageItems.forEach((month, index) => {
        const panelWidth = (PAGE_WIDTH - MARGIN * 2 - 8) / 3;
        const panelHeight = 76;
        drawMonth(month.year, month.month, MARGIN + index * (panelWidth + 4), 29, panelWidth, panelHeight, false);
      });
      if (pageItems.length < 3) {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7);
        pdf.setTextColor(...MUTED);
        pdf.text('Calendar dates and school events are shown with colored markers.', MARGIN, 112);
      }
    });
  }

  const pageCount = pdf.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    pdf.setPage(page);
    drawFooter(page);
  }
  savePdfBlob(pdf.output('blob'), `${safeFilename(options.filename)}.pdf`);
}

function monthTitle(year: number, month: number) {
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(year, month, 1));
}

function displayPdfDate(date: Date) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}
