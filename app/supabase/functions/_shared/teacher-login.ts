import { normalizeLoginName, normalizeStudentLoginDomain } from './student-login.ts';

export function generateTeacherLoginIdentifier(employeeNumber: string, firstName: string, domain: string) {
  const normalizedNumber = employeeNumber.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!normalizedNumber) throw new Error('Teacher employee number is required for a portal login identifier.');
  const normalizedName = normalizeLoginName(firstName, '');
  if (!normalizedName) throw new Error('Teacher first name must contain letters or numbers for a portal login identifier.');
  return `t${normalizedNumber}${normalizedName}@${normalizeStudentLoginDomain(domain)}`;
}
