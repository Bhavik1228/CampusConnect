import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { savePdfBlob } from './official-documents';

export interface BehaviourPdfRecord {
  id: string;
  school_name: string;
  student_name: string;
  student_number: string;
  class_name: string;
  behaviour_type_name: string;
  category: 'positive' | 'negative';
  occurred_at: string;
  location: string;
  description: string;
  actions_taken: string;
  action_name: string | null;
  student_perspective: string;
  context: string;
  severity: string;
  status: string;
  points_awarded: number | null;
  reported_by_name: string;
  review_note: string;
}

const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const MARGIN = 15;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const NAVY: [number, number, number] = [20, 43, 73];
const INK: [number, number, number] = [31, 41, 55];
const MUTED: [number, number, number] = [82, 100, 119];
const BORDER: [number, number, number] = [217, 226, 234];
const PALE: [number, number, number] = [247, 249, 251];

function printable(value: unknown) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeFilename(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'student';
}

function titleCase(value: string) {
  return printable(value).replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export async function downloadBehaviourReportPdf(
  record: BehaviourPdfRecord,
  options: { parentCopy: boolean; reportUrl: string; schoolName: string },
) {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const positive = record.category === 'positive';
  const accent: [number, number, number] = positive ? [22, 128, 74] : [180, 35, 24];
  const softAccent: [number, number, number] = positive ? [232, 244, 236] : [254, 238, 237];
  const generated = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date());
  let y = 0;

  const drawFooter = (page: number) => {
    pdf.setDrawColor(...BORDER);
    pdf.setLineWidth(0.25);
    pdf.line(MARGIN, PAGE_HEIGHT - 14, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 14);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.5);
    pdf.setTextColor(...MUTED);
    pdf.text(printable(options.schoolName), MARGIN, PAGE_HEIGHT - 8);
    pdf.text(`Confidential student information - Page ${page} of ${pdf.getNumberOfPages()}`, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 8, { align: 'right' });
  };

  const drawHeader = (page: number) => {
    pdf.setFillColor(...NAVY);
    pdf.rect(0, 0, PAGE_WIDTH, page === 1 ? 47 : 25, 'F');
    pdf.setFillColor(...accent);
    pdf.rect(0, page === 1 ? 47 : 25, PAGE_WIDTH, 3, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(page === 1 ? 14 : 10);
    pdf.text(printable(options.schoolName), MARGIN, page === 1 ? 13 : 10);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    pdf.text(options.parentCopy ? 'FAMILY-SAFE BEHAVIOUR SUMMARY' : 'CONFIDENTIAL BEHAVIOUR REPORT', MARGIN, page === 1 ? 20 : 16);
    if (page === 1) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(17);
      pdf.text(positive ? 'Positive Behaviour Report' : 'Behaviour Concern Report', PAGE_WIDTH - MARGIN, 14, { align: 'right' });
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7);
      pdf.text(`Reference ${record.id.slice(0, 8).toUpperCase()}`, PAGE_WIDTH - MARGIN, 21, { align: 'right' });
      pdf.text(`Generated ${generated}`, PAGE_WIDTH - MARGIN, 27, { align: 'right' });
    } else {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8);
      pdf.text(`${record.student_name} · ${record.id.slice(0, 8).toUpperCase()}`, PAGE_WIDTH - MARGIN, 11, { align: 'right' });
    }
  };

  const ensureSpace = (height: number) => {
    if (y + height <= PAGE_HEIGHT - 19) return;
    drawFooter(pdf.getNumberOfPages());
    pdf.addPage();
    drawHeader(pdf.getNumberOfPages());
    y = 34;
  };

  const sectionHeading = (title: string, subtitle?: string) => {
    ensureSpace(17);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(...NAVY);
    pdf.text(printable(title), MARGIN, y);
    if (subtitle) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.5);
      pdf.setTextColor(...MUTED);
      pdf.text(printable(subtitle), PAGE_WIDTH - MARGIN, y, { align: 'right' });
    }
    pdf.setDrawColor(...accent);
    pdf.setLineWidth(0.7);
    pdf.line(MARGIN, y + 3, PAGE_WIDTH - MARGIN, y + 3);
    y += 10;
  };

  const factCard = (x: number, cardY: number, width: number, label: string, value: string) => {
    pdf.setFillColor(...PALE);
    pdf.roundedRect(x, cardY, width, 17, 2, 2, 'F');
    pdf.setDrawColor(...BORDER);
    pdf.roundedRect(x, cardY, width, 17, 2, 2, 'S');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6);
    pdf.setTextColor(...MUTED);
    pdf.text(printable(label).toUpperCase(), x + 4, cardY + 6);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.2);
    pdf.setTextColor(...INK);
    pdf.text(pdf.splitTextToSize(printable(value || '-'), width - 8).slice(0, 2), x + 4, cardY + 12);
  };

  const narrativeCard = (title: string, value: string, tone: 'default' | 'accent' = 'default') => {
    const lines = pdf.splitTextToSize(printable(value || 'No information was recorded.'), CONTENT_WIDTH - 12) as string[];
    const height = Math.max(25, lines.length * 4.2 + 15);
    ensureSpace(height + 4);
    pdf.setFillColor(...(tone === 'accent' ? softAccent : PALE));
    pdf.roundedRect(MARGIN, y, CONTENT_WIDTH, height, 2.5, 2.5, 'F');
    pdf.setDrawColor(...(tone === 'accent' ? accent : BORDER));
    pdf.roundedRect(MARGIN, y, CONTENT_WIDTH, height, 2.5, 2.5, 'S');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(...(tone === 'accent' ? accent : NAVY));
    pdf.text(printable(title).toUpperCase(), MARGIN + 5, y + 7);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(...INK);
    pdf.text(lines, MARGIN + 5, y + 14, { lineHeightFactor: 1.35 });
    y += height + 5;
  };

  drawHeader(1);
  y = 57;

  pdf.setFillColor(...softAccent);
  pdf.roundedRect(MARGIN, y, CONTENT_WIDTH, 25, 3, 3, 'F');
  pdf.setTextColor(...accent);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.text(positive ? 'POSITIVE RECOGNITION' : 'BEHAVIOUR CONCERN', MARGIN + 6, y + 8);
  pdf.setTextColor(...INK);
  pdf.setFontSize(13);
  pdf.text(pdf.splitTextToSize(printable(record.behaviour_type_name), CONTENT_WIDTH - 12).slice(0, 2), MARGIN + 6, y + 17);
  y += 32;

  sectionHeading('Student & record details', 'Verified school record');
  const gap = 4;
  const cardWidth = (CONTENT_WIDTH - gap * 2) / 3;
  factCard(MARGIN, y, cardWidth, 'Student', record.student_name);
  factCard(MARGIN + cardWidth + gap, y, cardWidth, 'Student ID', record.student_number);
  factCard(MARGIN + (cardWidth + gap) * 2, y, cardWidth, 'Class', record.class_name || 'Not assigned');
  y += 21;
  factCard(MARGIN, y, cardWidth, 'Occurred', new Date(record.occurred_at).toLocaleString());
  factCard(MARGIN + cardWidth + gap, y, cardWidth, 'Severity', titleCase(record.severity));
  factCard(MARGIN + (cardWidth + gap) * 2, y, cardWidth, 'Status', titleCase(record.status));
  y += 23;

  sectionHeading('Context');
  factCard(MARGIN, y, (CONTENT_WIDTH - gap) / 2, 'Location', record.location || 'Not recorded');
  factCard(MARGIN + (CONTENT_WIDTH - gap) / 2 + gap, y, (CONTENT_WIDTH - gap) / 2, 'Context', record.context || 'Not recorded');
  y += 21;

  sectionHeading('Behaviour record', options.parentCopy ? 'Family-safe information' : 'Complete staff record');
  narrativeCard('What happened', record.description, 'accent');
  narrativeCard('Actions taken', record.actions_taken || 'No immediate action was recorded.');
  narrativeCard('Follow-up or next step', record.action_name || 'No follow-up action was selected.');

  if (!options.parentCopy) {
    sectionHeading('Staff-only notes', 'Restricted to authorized staff');
    narrativeCard('Student perspective', record.student_perspective || 'No student perspective was recorded.');
    narrativeCard('Reported by', record.reported_by_name || 'School staff');
    narrativeCard('Review note', record.review_note || 'No review note was recorded.');
  }

  const qr = await QRCode.toDataURL(options.reportUrl, {
    errorCorrectionLevel: 'H',
    margin: 2,
    width: 420,
    color: { dark: '#142B49', light: '#ffffff' },
  });
  ensureSpace(43);
  pdf.setFillColor(...NAVY);
  pdf.roundedRect(MARGIN, y, CONTENT_WIDTH, 38, 3, 3, 'F');
  pdf.addImage(qr, 'PNG', MARGIN + 5, y + 4, 30, 30);
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.text('Secure report access', MARGIN + 40, y + 12);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(226, 235, 242);
  pdf.text('Scan to open this protected report in Campus Connect.', MARGIN + 40, y + 20);
  pdf.text(options.parentCopy
    ? 'Available only to linked family members and authorized school staff.'
    : 'Confidential information remains restricted to authorized staff.', MARGIN + 40, y + 27);
  y += 45;

  const pageCount = pdf.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    pdf.setPage(page);
    drawFooter(page);
  }

  savePdfBlob(
    pdf.output('blob'),
    `${options.parentCopy ? 'family' : 'staff'}-behaviour-${safeFilename(record.student_name)}-${record.id.slice(0, 8)}.pdf`,
  );
}
