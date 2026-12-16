import { requireSupabase } from './supabase';

function toBase64(bytes: Uint8Array) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export async function archiveTeacherLoginPdf(schoolId: string, teacherId: string, pdf: Uint8Array) {
  const { data, error } = await requireSupabase().functions.invoke('teacher-credential-setup', {
    body: {
      schoolId,
      teacherId,
      mode: 'archive_pdf',
      pdfBase64: toBase64(pdf),
    },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
}

export async function downloadArchivedTeacherLoginPdf(schoolId: string, teacherId: string) {
  const { data, error } = await requireSupabase().functions.invoke('teacher-credential-setup', {
    body: { schoolId, teacherId, mode: 'download_pdf' },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  if (typeof data?.pdfBase64 !== 'string' || typeof data?.filename !== 'string') {
    throw new Error('The archived teacher login PDF could not be retrieved.');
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
