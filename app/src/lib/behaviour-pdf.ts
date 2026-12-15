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

export async function downloadBehaviourReportPdf(
  record: BehaviourPdfRecord,
  options: { parentCopy: boolean; reportUrl: string; schoolName: string },
) {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const pageWidth = 210;
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  const accent: [number, number, number] = record.category === 'positive' ? [22, 128, 74] : [180, 35, 24];
  let y = 16;

  const ensureSpace = (height: number) => {
    if (y + height <= 269) return;
    pdf.addPage();
    y = 18;
  };
  const heading = (title: string) => {
    ensureSpace(15);
    pdf.setFillColor(244, 247, 250);
    pdf.roundedRect(margin, y, contentWidth, 9, 2, 2, 'F');
    pdf.setTextColor(...accent);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.text(printable(title).toUpperCase(), margin + 3, y + 6);
    y += 14;
  };
  const field = (label: string, value: string) => {
    if (!value.trim()) return;
    const lines = pdf.splitTextToSize(printable(value), contentWidth - 43) as string[];
    const height = Math.max(7, lines.length * 4.2 + 2);
    ensureSpace(height);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.5);
    pdf.setTextColor(82, 100, 119);
    pdf.text(printable(label), margin, y);
    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(31, 41, 55);
    pdf.text(lines, margin + 43, y);
    y += height;
  };
  const footer = (page: number) => {
    pdf.setDrawColor(217, 226, 234);
    pdf.line(margin, 286, pageWidth - margin, 286);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.5);
    pdf.setTextColor(82, 100, 119);
    pdf.text(printable(options.schoolName), margin, 292);
    pdf.text(`Page ${page} · Campus Connect`, pageWidth - margin, 292, { align: 'right' });
  };

  pdf.setFillColor(20, 43, 73);
  pdf.roundedRect(margin, y, contentWidth, 32, 3, 3, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(15);
  pdf.text(options.parentCopy ? 'Student Behaviour Summary' : 'Student Behaviour Report', margin + 6, y + 11);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.text(printable(options.schoolName), margin + 6, y + 19);
  pdf.text(`Reference ${record.id.slice(0, 8).toUpperCase()} · ${new Date().toLocaleDateString()}`, margin + 6, y + 25);
  y += 40;

  heading('Student');
  field('Student', record.student_name);
  field('Student ID', record.student_number);
  field('Class', record.class_name || 'Not assigned');

  heading('Behaviour');
  field('Type', record.behaviour_type_name);
  field('Category', record.category === 'positive' ? 'Positive behaviour' : 'Behaviour concern');
  field('Occurred', new Date(record.occurred_at).toLocaleString());
  field('Location', record.location);
  field('Context', record.context);
  field('Severity', record.severity);
  field('Status', record.status.replaceAll('_', ' '));
  if (record.points_awarded !== null) field('Points', String(record.points_awarded));

  heading('Record');
  field('What happened', record.description);
  field('Actions taken', record.actions_taken || 'No immediate action recorded.');
  field('Follow-up', record.action_name || 'No follow-up selected.');
  if (!options.parentCopy) {
    field('Student perspective', record.student_perspective);
    field('Reported by', record.reported_by_name);
    field('Review note', record.review_note);
  }

  const qr = await QRCode.toDataURL(options.reportUrl, {
    errorCorrectionLevel: 'Q',
    margin: 1,
    width: 260,
  });
  ensureSpace(42);
  pdf.setFillColor(244, 247, 250);
  pdf.roundedRect(margin, y, contentWidth, 38, 2, 2, 'F');
  pdf.addImage(qr, 'PNG', margin + 4, y + 4, 30, 30);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(31, 41, 55);
  pdf.text('Secure report access', margin + 40, y + 12);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7);
  pdf.setTextColor(82, 100, 119);
  pdf.text('Scan to open this protected record in Campus Connect.', margin + 40, y + 19, { maxWidth: contentWidth - 45 });
  pdf.text(options.parentCopy ? 'Only linked family members and authorized staff can view this report.' : 'Confidential details remain restricted to authorized staff.', margin + 40, y + 27, { maxWidth: contentWidth - 45 });

  const pageCount = pdf.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    pdf.setPage(page);
    footer(page);
  }
  savePdfBlob(pdf.output('blob'), `behaviour-${safeFilename(record.student_name)}-${record.id.slice(0, 8)}.pdf`);
}
