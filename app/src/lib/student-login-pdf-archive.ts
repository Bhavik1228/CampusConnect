import { requireSupabase } from './supabase';
import { createStudentLoginPdf, type StudentLoginPdfCredential, type StudentLoginPdfSchool } from './student-login-pdf';

type PdfArchiveFailure = {
  studentId: string;
  name: string;
  error: string;
};

function toBase64(bytes: Uint8Array) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export async function archiveStudentLoginPdf(
  schoolId: string,
  credential: StudentLoginPdfCredential,
  school: StudentLoginPdfSchool,
  signInUrl: string,
) {
  const { doc } = await createStudentLoginPdf(credential, school, signInUrl);
  const pdf = new Uint8Array(doc.output('arraybuffer'));
  const { data, error } = await requireSupabase().functions.invoke('student-credential-setup', {
    body: {
      schoolId,
      mode: 'archive_pdf',
      studentId: credential.studentId,
      pdfBase64: toBase64(pdf),
    },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
}

export async function archiveStudentLoginPdfs(
  schoolId: string,
  credentials: StudentLoginPdfCredential[],
  school: StudentLoginPdfSchool,
  signInUrl: string,
) {
  const failures: PdfArchiveFailure[] = [];
  let nextIndex = 0;
  const workerCount = Math.min(4, credentials.length);
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (nextIndex < credentials.length) {
      const credential = credentials[nextIndex];
      nextIndex += 1;
      try {
        await archiveStudentLoginPdf(schoolId, credential, school, signInUrl);
      } catch (error) {
        failures.push({
          studentId: credential.studentId,
          name: credential.name,
          error: error instanceof Error ? error.message : 'Could not archive this login PDF.',
        });
      }
    }
  }));
  return failures;
}

export async function downloadArchivedStudentLoginPdf(schoolId: string, studentId: string) {
  const { data, error } = await requireSupabase().functions.invoke('student-credential-setup', {
    body: { schoolId, mode: 'download_pdf', studentId },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  if (typeof data?.pdfBase64 !== 'string' || typeof data?.filename !== 'string') {
    throw new Error('The archived student login PDF could not be retrieved.');
  }

  const binary = atob(data.pdfBase64);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = data.filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
