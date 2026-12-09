import { jsPDF } from 'jspdf';
import { resolveTimeZone } from './timezone';

export type StudentLoginPdfCredential = {
  studentId: string;
  name: string;
  studentNumber: string;
  loginIdentifier: string;
  temporaryPassword: string;
  expiresAt: string;
  className?: string | null;
};

export type StudentLoginPdfSchool = {
  name: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
  address?: string | null;
  website?: string | null;
  primaryColor?: string | null;
  logoUrl?: string | null;
  timezone?: string | null;
  portalFeatures?: string[];
};

function safeFilename(name: string) {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'student';
}

const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const MARGIN = 16;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const INK: [number, number, number] = [31, 41, 55];
const MUTED: [number, number, number] = [82, 100, 119];
const BORDER: [number, number, number] = [216, 225, 233];
const PALE: [number, number, number] = [244, 248, 250];
const NAVY: [number, number, number] = [20, 43, 73];
const TEAL: [number, number, number] = [8, 126, 131];

function colorFromHex(value?: string | null): [number, number, number] {
  const match = value?.match(/^#([0-9a-f]{6})$/i);
  if (!match) return TEAL;
  const parsed = [
    Number.parseInt(match[1].slice(0, 2), 16),
    Number.parseInt(match[1].slice(2, 4), 16),
    Number.parseInt(match[1].slice(4, 6), 16),
  ] as [number, number, number];
  const luminance = parsed
    .map((channel) => channel / 255)
    .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
  if ((1.05 / (luminance + 0.05)) < 4.5) return TEAL;
  return [
    Number.parseInt(match[1].slice(0, 2), 16),
    Number.parseInt(match[1].slice(2, 4), 16),
    Number.parseInt(match[1].slice(4, 6), 16),
  ];
}

function textLines(doc: jsPDF, value: string, width: number) {
  return doc.splitTextToSize(value || ' ', width) as string[];
}

function formatIssuedDate(value: Date, timezone: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeZone: timezone }).format(value);
}

function formatExpiry(value: string, timezone: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Contact the school for a new temporary password.';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: timezone,
  }).format(date);
}

async function loadLogo(url?: string | null) {
  if (!url) return null;
  try {
    const parsedUrl = new URL(url, window.location.origin);
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) return null;
    const response = await fetch(parsedUrl.href);
    if (!response.ok) throw new Error('Logo request failed.');
    const blob = await response.blob();
    if (!['image/png', 'image/jpeg'].includes(blob.type) || blob.size > 2_000_000) {
      throw new Error('Logo format or size is not supported.');
    }
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Logo could not be read.'));
      reader.readAsDataURL(blob);
    });
    return { data, format: blob.type === 'image/png' ? 'PNG' as const : 'JPEG' as const };
  } catch {
    console.warn('School logo could not be embedded in the student login PDF; using the school name instead.');
    return null;
  }
}

function sectionHeading(doc: jsPDF, title: string, y: number, accent: [number, number, number]) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...accent);
  doc.text(title.toUpperCase(), MARGIN, y);
  return y + 5;
}

function drawStudentInformation(
  doc: jsPDF,
  credential: StudentLoginPdfCredential,
  school: StudentLoginPdfSchool,
  y: number,
  accent: [number, number, number],
) {
  y = sectionHeading(doc, 'Student information', y, accent);
  const rows = [
    ['Student name', credential.name],
    ['Student ID', credential.studentNumber],
    ...(credential.className ? [['Class', credential.className]] : []),
    ['School', school.name || 'School'],
  ];
  const labelWidth = 34;
  const valueX = MARGIN + labelWidth;
  const valueWidth = CONTENT_WIDTH - labelWidth - 5;
  const prepared = rows.map(([label, value]) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const lines = textLines(doc, value, valueWidth);
    return { label, lines, height: Math.max(7, lines.length * 4.2 + 2.5) };
  });
  const boxHeight = prepared.reduce((total, row) => total + row.height, 0) + 2;
  doc.setFillColor(...PALE);
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.25);
  doc.roundedRect(MARGIN, y, CONTENT_WIDTH, boxHeight, 1.5, 1.5, 'FD');
  let rowY = y + 5;
  for (const [index, row] of prepared.entries()) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(row.label, MARGIN + 4, rowY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...INK);
    doc.text(row.lines, valueX, rowY);
    rowY += row.height;
    if (index < prepared.length - 1) {
      doc.setDrawColor(...BORDER);
      doc.line(MARGIN + 4, rowY - 2, PAGE_WIDTH - MARGIN - 4, rowY - 2);
    }
  }
  return y + boxHeight + 5;
}

function drawLoginDetails(
  doc: jsPDF,
  credential: StudentLoginPdfCredential,
  signInUrl: string,
  y: number,
  timezone: string,
  accent: [number, number, number],
) {
  y = sectionHeading(doc, 'Your Student Portal login', y, accent);
  const fields = [
    { label: 'Sign-in page', value: signInUrl, font: 'courier' as const, style: 'normal' as const },
    { label: 'Login ID', value: credential.loginIdentifier, font: 'courier' as const, style: 'bold' as const },
    { label: 'Temporary password', value: credential.temporaryPassword, font: 'courier' as const, style: 'bold' as const },
    { label: 'Temporary password expires', value: formatExpiry(credential.expiresAt, timezone), font: 'helvetica' as const, style: 'normal' as const },
  ];
  const innerX = MARGIN + 5;
  const innerWidth = CONTENT_WIDTH - 10;
  const valueWidth = innerWidth - 2;
  const prepared = fields.map((field) => {
    doc.setFont(field.font, field.style);
    doc.setFontSize(field.label === 'Temporary password' ? 10 : 9);
    const lines = textLines(doc, field.value, valueWidth);
    return { ...field, lines, height: 3.5 + lines.length * 4.3 + 2.5 };
  });
  const boxHeight = prepared.reduce((total, field) => total + field.height, 8);
  doc.setFillColor(241, 247, 249);
  doc.setDrawColor(...accent);
  doc.setLineWidth(0.4);
  doc.roundedRect(MARGIN, y, CONTENT_WIDTH, boxHeight, 1.5, 1.5, 'FD');
  let fieldY = y + 5;
  for (const field of prepared) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(field.label.toUpperCase(), innerX, fieldY);
    fieldY += 3.5;
    doc.setFont(field.font, field.style);
    doc.setFontSize(field.label === 'Temporary password' ? 10 : 9);
    doc.setTextColor(...INK);
    doc.text(field.lines, innerX, fieldY);
    fieldY += field.lines.length * 4.3 + 2.5;
  }
  return y + boxHeight + 4;
}

export async function createStudentLoginPdf(
  credential: StudentLoginPdfCredential,
  school: StudentLoginPdfSchool,
  signInUrl: string,
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const accent = colorFromHex(school.primaryColor);
  const timezone = resolveTimeZone(school.timezone);
  const logo = await loadLogo(school.logoUrl);
  const schoolName = school.name.trim() || 'School';
  doc.setProperties({
    title: 'Student Portal Login Information',
    subject: 'Student portal access information',
    author: schoolName,
  });

  const headerX = logo ? 43 : MARGIN;
  const headerWidth = PAGE_WIDTH - MARGIN - headerX;
  if (logo) {
    const dimensions = doc.getImageProperties(logo.data);
    const maxWidth = 21;
    const maxHeight = 17;
    const scale = Math.min(maxWidth / dimensions.width, maxHeight / dimensions.height);
    doc.addImage(logo.data, logo.format, MARGIN, 11, dimensions.width * scale, dimensions.height * scale);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...NAVY);
  const schoolLines = textLines(doc, schoolName, headerWidth);
  doc.text(schoolLines, headerX, 17);
  const contactDetails = [school.contactPhone, school.contactEmail].filter((value): value is string => Boolean(value?.trim()));
  let headerBottom = 11 + Math.max(19, schoolLines.length * 5.7 + (contactDetails.length ? 7 : 0));
  if (contactDetails.length) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    const contacts = textLines(doc, contactDetails.join('  |  '), headerWidth);
    doc.text(contacts, headerX, 17 + schoolLines.length * 5.7 + 4);
    headerBottom = Math.max(headerBottom, 17 + schoolLines.length * 5.7 + contacts.length * 3.6 + 4);
  }
  doc.setDrawColor(...accent);
  doc.setLineWidth(0.8);
  doc.line(MARGIN, headerBottom, PAGE_WIDTH - MARGIN, headerBottom);

  let y = headerBottom + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(...INK);
  doc.text('Student Portal Login Information', MARGIN, y);
  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Dear Parent, Guardian or Student,', MARGIN, y);
  y += 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...INK);
  const introduction = textLines(
    doc,
    'Your school has provided access to the Student Portal. Please use the details below to sign in and change the temporary password when prompted.',
    CONTENT_WIDTH,
  );
  doc.text(introduction, MARGIN, y);
  y += introduction.length * 4.2 + 5;

  y = drawStudentInformation(doc, credential, school, y, accent);
  y = drawLoginDetails(doc, credential, signInUrl, y, timezone, accent);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  doc.text('Please note:', MARGIN, y);
  doc.setFont('helvetica', 'normal');
  const loginNote = textLines(doc, 'The login ID is only used to sign in to the Student Portal. It is not an email inbox and cannot be used to send or receive email.', CONTENT_WIDTH - 21);
  doc.text(loginNote, MARGIN + 21, y);
  y += Math.max(4.5, loginNote.length * 4) + 5;

  y = sectionHeading(doc, 'How to sign in', y, accent);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  const instructions = [
    '1. Open the sign-in page shown above.',
    '2. Enter the login ID and temporary password.',
    '3. Select Sign in.',
    '4. When prompted, create a new password and keep it private.',
  ];
  for (const instruction of instructions) {
    const lines = textLines(doc, instruction, CONTENT_WIDTH - 4);
    doc.setFont('helvetica', instruction.startsWith('3.') ? 'bold' : 'normal');
    doc.text(lines, MARGIN + 2, y);
    y += lines.length * 4 + 1;
  }
  y += 2;

  y = sectionHeading(doc, 'What the portal is for', y, accent);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  doc.text('In the Student Portal, you may be able to view:', MARGIN, y);
  y += 4.5;
  const features = school.portalFeatures?.length ? school.portalFeatures : [
    'Your timetable and school announcements.',
    'Assignments and learning materials.',
    'Attendance and published results.',
    'Positive recognition and information shared by your school.',
  ];
  for (const feature of features.slice(0, 6)) {
    const lines = textLines(doc, `- ${feature}`, CONTENT_WIDTH - 3);
    doc.text(lines, MARGIN + 2, y);
    y += lines.length * 3.8;
  }
  y += 3;

  const securityMessage = 'Give this document only to the student or their parent or guardian. Do not share the password with other students. After the password is changed, store or dispose of this document securely.';
  const securityLines = textLines(doc, securityMessage, CONTENT_WIDTH - 10);
  const securityHeight = 10 + securityLines.length * 4;
  doc.setFillColor(247, 249, 251);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(MARGIN, y, CONTENT_WIDTH, securityHeight, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  doc.text('Keep these details private.', MARGIN + 5, y + 5);
  doc.setFont('helvetica', 'normal');
  doc.text(securityLines, MARGIN + 5, y + 9);
  y += securityHeight + 4;

  const help = school.contactEmail || school.contactPhone
    ? 'Need help? Contact the school using the details above.'
    : 'Need help? Please contact your school administrator.';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  doc.text(textLines(doc, help, CONTENT_WIDTH), MARGIN, y);

  const footerY = PAGE_HEIGHT - 17;
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.3);
  doc.line(MARGIN, footerY - 4, PAGE_WIDTH - MARGIN, footerY - 4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text(`Issued by: ${schoolName}`, MARGIN, footerY);
  doc.text(`Date issued: ${formatIssuedDate(new Date(), timezone)}`, MARGIN, footerY + 4);
  doc.setFont('helvetica', 'bold');
  doc.text('Confidential - for the named student and their parent or guardian.', MARGIN, footerY + 9);

  return {
    filename: `student-login-information-${safeFilename(credential.name)}-${safeFilename(credential.studentNumber)}.pdf`,
    doc,
  };
}
