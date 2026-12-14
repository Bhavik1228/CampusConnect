import { requireSupabase } from './supabase';

export type OfficialDocumentType = 'academic_report' | 'invoice' | 'receipt' | 'statement';

export interface PreparedOfficialDocument {
  id: string;
  reference: string;
  version: number;
  token: string;
  object_path: string;
}

export interface AcademicReportDocument {
  id: string;
  student_id: string;
  student_name: string;
  student_number: string;
  document_reference: string;
  version: number;
  status: 'issued' | 'superseded';
  issued_at: string | null;
  created_at: string;
  object_path: string;
  total_count: number;
}

function isPreparedDocument(value: unknown): value is PreparedOfficialDocument {
  return typeof value === 'object' && value !== null
    && 'id' in value && typeof value.id === 'string'
    && 'reference' in value && typeof value.reference === 'string'
    && 'version' in value && typeof value.version === 'number'
    && 'token' in value && typeof value.token === 'string' && /^[0-9a-f]{64}$/.test(value.token)
    && 'object_path' in value && typeof value.object_path === 'string';
}

function isAcademicReportDocument(value: unknown): value is AcademicReportDocument {
  return typeof value === 'object' && value !== null
    && 'id' in value && typeof value.id === 'string'
    && 'student_id' in value && typeof value.student_id === 'string'
    && 'student_name' in value && typeof value.student_name === 'string'
    && 'student_number' in value && typeof value.student_number === 'string'
    && 'document_reference' in value && typeof value.document_reference === 'string'
    && 'version' in value && typeof value.version === 'number'
    && 'status' in value && (value.status === 'issued' || value.status === 'superseded')
    && 'issued_at' in value && (typeof value.issued_at === 'string' || value.issued_at === null)
    && 'created_at' in value && typeof value.created_at === 'string'
    && 'object_path' in value && typeof value.object_path === 'string'
    && 'total_count' in value && typeof value.total_count === 'number';
}

export function documentVerificationUrl(token: string) {
  if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
    throw new Error('Document verification requires a secure HTTPS connection.');
  }
  return `${window.location.origin}/verify/document/${encodeURIComponent(token)}`;
}

export async function prepareAcademicReportDocument(
  schoolId: string,
  studentId: string,
): Promise<PreparedOfficialDocument> {
  const { data, error } = await requireSupabase().rpc('prepare_academic_report_document', {
    target_school: schoolId,
    target_student: studentId,
  });
  if (error) throw error;
  if (!isPreparedDocument(data)) throw new Error('The server returned an invalid academic report reference.');
  return data;
}

export async function listAcademicReportDocuments(
  schoolId: string,
  options: { search?: string; studentId?: string; offset?: number; limit?: number } = {},
): Promise<AcademicReportDocument[]> {
  const { data, error } = await requireSupabase().rpc('list_academic_report_documents', {
    target_school: schoolId,
    target_search: options.search ?? '',
    target_student: options.studentId ?? null,
    target_offset: options.offset ?? 0,
    target_limit: options.limit ?? 20,
  });
  if (error) throw error;
  if (!Array.isArray(data) || !data.every(isAcademicReportDocument)) {
    throw new Error('The server returned invalid academic report history.');
  }
  return data;
}

export async function prepareOfficialDocument(
  schoolId: string,
  documentType: OfficialDocumentType,
  sourceId: string,
): Promise<PreparedOfficialDocument> {
  const { data, error } = await requireSupabase().rpc('prepare_school_document', {
    target_school: schoolId,
    target_type: documentType,
    target_source: sourceId,
  });
  if (error) throw error;
  if (!isPreparedDocument(data)) throw new Error('The server returned an invalid official document reference.');
  return data;
}

export async function storeOfficialDocument(document: PreparedOfficialDocument, pdf: Blob) {
  const client = requireSupabase();
  const { error: uploadError } = await client.storage
    .from('school-official-documents')
    .upload(document.object_path, pdf, { contentType: 'application/pdf', upsert: false });
  if (uploadError) throw uploadError;

  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await pdf.arrayBuffer()));
  const hexDigest = [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const { error: finalizeError } = await client.rpc('finalize_school_document', {
    target_document: document.id,
    target_sha256: `\\x${hexDigest}`,
  });
  if (finalizeError) throw finalizeError;

  const { error: auditError } = await client.rpc('record_school_document_download', {
    target_document: document.id,
  });
  if (auditError) throw auditError;
}

export function savePdfBlob(pdf: Blob, filename: string) {
  const url = URL.createObjectURL(pdf);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
