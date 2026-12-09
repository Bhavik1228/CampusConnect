import { jsPDF } from 'jspdf';

export type StudentLoginPdfCredential = {
  studentId: string;
  name: string;
  studentNumber: string;
  loginIdentifier: string;
  temporaryPassword: string;
  expiresAt: string;
};

export type StudentLoginPdfSchool = {
  name: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
  address?: string | null;
  website?: string | null;
  primaryColor?: string | null;
  logoUrl?: string | null;
};

function safeFilename(name: string) {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'student';
}

function addPdfHeader(doc: jsPDF, school: StudentLoginPdfSchool) {
  const primary = school.primaryColor && /^#[0-9a-f]{6}$/i.test(school.primaryColor)
    ? school.primaryColor
    : '#087e83';
  doc.setFillColor(primary);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(school.name || 'School', 15, 17);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text('Student Portal Login Information', 195, 17, { align: 'right' });
  doc.setTextColor(35, 38, 54);
}

export function createStudentLoginPdf(
  credential: StudentLoginPdfCredential,
  school: StudentLoginPdfSchool,
  signInUrl: string,
) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  addPdfHeader(doc, school);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('Student Portal Login Information', 15, 42);
  doc.setDrawColor(210, 212, 220);
  doc.line(15, 46, 195, 46);

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('Student', 15, 56);
  doc.setFont('helvetica', 'normal');
  doc.text(credential.name, 55, 56);
  doc.setFont('helvetica', 'bold');
  doc.text('Student ID', 15, 64);
  doc.setFont('helvetica', 'normal');
  doc.text(credential.studentNumber, 55, 64);

  doc.setFont('helvetica', 'bold');
  doc.text('Portal login identifier', 15, 76);
  doc.setFont('courier', 'normal');
  doc.text(credential.loginIdentifier, 55, 76);
  doc.setFont('helvetica', 'bold');
  doc.text('Temporary password', 15, 84);
  doc.setFont('courier', 'bold');
  doc.text(credential.temporaryPassword, 55, 84);

  doc.setFont('helvetica', 'bold');
  doc.text('Sign-in URL', 15, 96);
  doc.setFont('courier', 'normal');
  doc.text(signInUrl, 55, 96, { maxWidth: 140 });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('First-login instructions', 15, 112);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  const instructions = [
    '1. Open the sign-in page.',
    '2. Enter the login identifier and temporary password.',
    '3. Change the password when prompted.',
  ];
  instructions.forEach((line, index) => doc.text(line, 20, 122 + index * 7));

  doc.setFont('helvetica', 'bold');
  doc.text('Portal access', 15, 148);
  doc.setFont('helvetica', 'normal');
  doc.text([
    'The Student Portal provides access to timetable, assignments, published',
    'results, school notices and other authorized student information.',
  ], 15, 155, { maxWidth: 180 });

  doc.setFont('helvetica', 'bold');
  doc.text('Important', 15, 171);
  doc.setFont('helvetica', 'normal');
  doc.text('This login identifier is not an email inbox.', 15, 178);
  doc.text('Keep these details private. Do not share the password.', 15, 185);
  doc.text('Contact the school if access is lost or the temporary password expires.', 15, 192);

  doc.setFont('helvetica', 'bold');
  doc.text('Issued', 15, 205);
  doc.setFont('helvetica', 'normal');
  doc.text(new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeStyle: 'short' })
    .format(new Date()), 55, 205);
  doc.setFont('helvetica', 'bold');
  doc.text('Password expiry', 15, 213);
  doc.setFont('helvetica', 'normal');
  doc.text(new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeStyle: 'short' })
    .format(new Date(credential.expiresAt)), 55, 213);

  doc.setDrawColor(210, 212, 220);
  doc.line(15, 224, 195, 224);
  doc.setFontSize(9);
  if (school.address) doc.text(school.address, 15, 232);
  if (school.contactEmail) doc.text(`Support: ${school.contactEmail}`, 15, 238);
  if (school.contactPhone) doc.text(`Phone: ${school.contactPhone}`, 15, 244);
  if (school.website) doc.text(`Website: ${school.website}`, 195, 232, { align: 'right' });

  doc.setTextColor(120, 124, 140);
  doc.setFontSize(8);
  doc.text('Issue this document privately. It contains sensitive login credentials.', 105, 286, { align: 'center' });

  return {
    filename: `student-login-information-${safeFilename(credential.name)}-${safeFilename(credential.studentNumber)}.pdf`,
    doc,
  };
}

export function createStudentLoginBundle(
  credentials: StudentLoginPdfCredential[],
  school: StudentLoginPdfSchool,
  signInUrl: string,
) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  credentials.forEach((credential, index) => {
    if (index > 0) doc.addPage();
    doc.setPage(index + 1);
    addPdfHeader(doc, school);
    doc.setTextColor(35, 38, 54);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text('Student Portal Login Information', 15, 42);
    doc.setFontSize(11);
    doc.text(credential.name, 15, 54);
    doc.setFont('helvetica', 'normal');
    doc.text(`Student ID: ${credential.studentNumber}`, 15, 62);
    doc.text(`Portal login identifier: ${credential.loginIdentifier}`, 15, 70);
    doc.text(`Temporary password: ${credential.temporaryPassword}`, 15, 78);
    doc.text(`Sign-in URL: ${signInUrl}`, 15, 86, { maxWidth: 180 });
    doc.text('This login identifier is not an email inbox.', 15, 98);
    doc.text('Change the temporary password when prompted on first sign-in.', 15, 106);
  });
  return { filename: 'student-login-information-bundle.pdf', doc };
}
