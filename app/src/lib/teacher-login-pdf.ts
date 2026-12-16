import { jsPDF } from 'jspdf';
import { resolveTimeZone } from './timezone';

export type TeacherLoginPdfCredential = {
  teacherId: string;
  name: string;
  employeeNumber: string;
  loginIdentifier: string;
  temporaryPassword: string;
  expiresAt: string;
};

export type TeacherLoginPdfFeature = {
  key: string;
  title: string;
  introduction: string;
  steps: string[];
  tip: string;
};

export type TeacherLoginPdfSchool = {
  name: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
  address?: string | null;
  website?: string | null;
  primaryColor?: string | null;
  logoUrl?: string | null;
  timezone?: string | null;
};

const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const MARGIN = 17;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const INK: [number, number, number] = [31, 41, 55];
const MUTED: [number, number, number] = [82, 100, 119];
const BORDER: [number, number, number] = [216, 225, 233];
const PALE: [number, number, number] = [244, 248, 250];
const NAVY: [number, number, number] = [20, 43, 73];
const TEAL: [number, number, number] = [8, 126, 131];

function safeFilename(name: string) {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'teacher';
}

function colorFromHex(value?: string | null): [number, number, number] {
  const match = value?.match(/^#([0-9a-f]{6})$/i);
  if (!match) return TEAL;
  const color: [number, number, number] = [
    Number.parseInt(match[1].slice(0, 2), 16),
    Number.parseInt(match[1].slice(2, 4), 16),
    Number.parseInt(match[1].slice(4, 6), 16),
  ];
  const luminance = color
    .map((channel) => channel / 255)
    .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
  return 1.05 / (luminance + 0.05) < 4.5 ? TEAL : color;
}

function lines(doc: jsPDF, value: string, width: number) {
  return doc.splitTextToSize(value || ' ', width) as string[];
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
    console.warn('School logo could not be embedded in the teacher login PDF; using the school name instead.');
    return null;
  }
}

function drawHeader(
  doc: jsPDF,
  school: TeacherLoginPdfSchool,
  logo: Awaited<ReturnType<typeof loadLogo>>,
  accent: [number, number, number],
) {
  const schoolName = school.name.trim() || 'School';
  const headerX = logo ? 43 : MARGIN;
  const headerWidth = PAGE_WIDTH - MARGIN - headerX;
  if (logo) {
    const dimensions = doc.getImageProperties(logo.data);
    const scale = Math.min(21 / dimensions.width, 17 / dimensions.height);
    doc.addImage(logo.data, logo.format, MARGIN, 11, dimensions.width * scale, dimensions.height * scale);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...NAVY);
  const schoolLines = lines(doc, schoolName, headerWidth);
  doc.text(schoolLines, headerX, 17);
  const contacts = [school.contactPhone, school.contactEmail].filter((value): value is string => Boolean(value?.trim()));
  let headerBottom = 11 + Math.max(19, schoolLines.length * 5.7 + (contacts.length ? 7 : 0));
  if (contacts.length) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    const contactLines = lines(doc, contacts.join('  |  '), headerWidth);
    doc.text(contactLines, headerX, 17 + schoolLines.length * 5.7 + 4);
    headerBottom = Math.max(headerBottom, 17 + schoolLines.length * 5.7 + contactLines.length * 3.6 + 4);
  }
  doc.setDrawColor(...accent);
  doc.setLineWidth(0.8);
  doc.line(MARGIN, headerBottom, PAGE_WIDTH - MARGIN, headerBottom);
  return headerBottom + 9;
}

function drawFooter(doc: jsPDF, schoolName: string, pageNumber: number, totalPages: number) {
  const y = PAGE_HEIGHT - 15;
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.3);
  doc.line(MARGIN, y - 4, PAGE_WIDTH - MARGIN, y - 4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text(`${schoolName} · Confidential teacher portal information`, MARGIN, y);
  doc.text(`${pageNumber} / ${totalPages}`, PAGE_WIDTH - MARGIN, y, { align: 'right' });
}

function drawCredentialBox(
  doc: jsPDF,
  credential: TeacherLoginPdfCredential,
  signInUrl: string,
  accent: [number, number, number],
  timezone: string,
  y: number,
) {
  const fields = [
    { label: 'Sign-in page', value: signInUrl, font: 'courier' as const, style: 'normal' as const },
    { label: 'Login ID', value: credential.loginIdentifier, font: 'courier' as const, style: 'bold' as const },
    { label: 'Temporary password', value: credential.temporaryPassword, font: 'courier' as const, style: 'bold' as const },
    {
      label: 'Temporary password expires',
      value: new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone })
        .format(new Date(credential.expiresAt)),
      font: 'helvetica' as const,
      style: 'normal' as const,
    },
  ];
  const innerX = MARGIN + 5;
  const innerWidth = CONTENT_WIDTH - 10;
  const prepared = fields.map((field) => {
    doc.setFont(field.font, field.style);
    doc.setFontSize(field.label === 'Temporary password' ? 10 : 9);
    const text = lines(doc, field.value, innerWidth);
    return { ...field, text, height: 3.5 + text.length * 4.3 + 2.5 };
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
    doc.text(field.text, innerX, fieldY);
    fieldY += field.text.length * 4.3 + 2.5;
  }
  return y + boxHeight + 8;
}

export async function createTeacherLoginPdf(
  credential: TeacherLoginPdfCredential,
  school: TeacherLoginPdfSchool,
  features: TeacherLoginPdfFeature[],
  signInUrl: string,
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const accent = colorFromHex(school.primaryColor);
  const timezone = resolveTimeZone(school.timezone);
  const logo = await loadLogo(school.logoUrl);
  const schoolName = school.name.trim() || 'School';
  doc.setProperties({
    title: 'Teacher Portal Login and Feature Guide',
    subject: 'Teacher portal credentials and currently available feature instructions',
    author: schoolName,
  });

  let y = drawHeader(doc, school, logo, accent);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(...INK);
  doc.text('Teacher Portal Login Credentials', MARGIN, y);
  y += 9;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const intro = lines(doc, 'This page contains the sign-in details for your school’s teacher portal account. Change the temporary password when prompted.', CONTENT_WIDTH);
  doc.text(intro, MARGIN, y);
  y += intro.length * 4.3 + 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...accent);
  doc.text('TEACHER INFORMATION', MARGIN, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...INK);
  for (const [label, value] of [
    ['Teacher name', credential.name],
    ['Teacher ID', credential.employeeNumber],
    ['School', schoolName],
  ]) {
    doc.setFont('helvetica', 'bold');
    doc.text(label, MARGIN, y);
    doc.setFont('helvetica', 'normal');
    doc.text(lines(doc, value, CONTENT_WIDTH - 38), MARGIN + 38, y);
    y += 7;
  }
  y += 3;
  y = drawCredentialBox(doc, credential, signInUrl, accent, timezone, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...INK);
  doc.text('Important', MARGIN, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const note = lines(doc,
    'This login ID is only for signing in. It is not an email inbox. Keep this page private, do not share the temporary password, and replace it with a personal password when asked.',
    CONTENT_WIDTH,
  );
  doc.text(note, MARGIN, y);
  y += note.length * 4 + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Sign in', MARGIN, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  const signInSteps = [
    '1. Open the sign-in page printed above.',
    '2. Enter the login ID and temporary password exactly as shown.',
    '3. Select Sign in, then create a new password when prompted.',
    '4. Keep the new password private and return to the portal.',
  ];
  for (const step of signInSteps) {
    const stepLines = lines(doc, step, CONTENT_WIDTH - 4);
    doc.text(stepLines, MARGIN + 2, y);
    y += stepLines.length * 4 + 1;
  }
  drawFooter(doc, schoolName, 1, features.length + 1);

  features.forEach((feature, index) => {
    doc.addPage();
    y = drawHeader(doc, school, logo, accent);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...accent);
    doc.text(`TEACHER PORTAL FEATURE ${index + 1} OF ${features.length}`, MARGIN, y);
    y += 8;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(...INK);
    doc.text(lines(doc, feature.title, CONTENT_WIDTH), MARGIN, y);
    y += 10;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const introduction = lines(doc, feature.introduction, CONTENT_WIDTH);
    doc.text(introduction, MARGIN, y);
    y += introduction.length * 5 + 9;

    doc.setFillColor(...PALE);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(MARGIN, y, CONTENT_WIDTH, 8, 1.2, 1.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...accent);
    doc.text('HOW TO USE THIS FEATURE', MARGIN + 4, y + 5.3);
    y += 15;

    for (const [stepIndex, step] of feature.steps.entries()) {
      const stepLines = lines(doc, step, CONTENT_WIDTH - 15);
      const itemHeight = Math.max(13, stepLines.length * 5 + 7);
      doc.setFillColor(...accent);
      doc.circle(MARGIN + 4, y + 2.1, 3.1, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(255, 255, 255);
      doc.text(String(stepIndex + 1), MARGIN + 4, y + 3.1, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(...INK);
      doc.text(stepLines, MARGIN + 11, y + 3);
      y += itemHeight;
    }

    y += 5;
    const tipLines = lines(doc, feature.tip, CONTENT_WIDTH - 12);
    const tipHeight = 12 + tipLines.length * 4.5;
    doc.setFillColor(...PALE);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(MARGIN, y, CONTENT_WIDTH, tipHeight, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...INK);
    doc.text('Helpful note', MARGIN + 5, y + 5);
    doc.setFont('helvetica', 'normal');
    doc.text(tipLines, MARGIN + 5, y + 10);
    drawFooter(doc, schoolName, index + 2, features.length + 1);
  });

  return {
    filename: `teacher-login-information-${safeFilename(credential.name)}-${safeFilename(credential.employeeNumber)}.pdf`,
    doc,
  };
}
