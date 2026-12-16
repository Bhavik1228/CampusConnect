export function normalizeLoginName(value: string, fallback = 'student') {
  const normalized = value.normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  return normalized || fallback;
}

export function normalizeStudentLoginDomain(value: string) {
  const normalized = value.trim().toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/^\./, '')
    .replace(/\.$/, '');
  if (!/^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(normalized)) {
    throw new Error('Enter a valid student login domain, such as students.example.edu.');
  }
  const labels = normalized.split('.');
  if (labels.some((label) => label.length > 63)) {
    throw new Error('The student login domain contains a label longer than 63 characters.');
  }
  return normalized;
}

export function generateStudentLoginIdentifier(studentNumber: string, firstName: string, domain: string) {
  const normalizedNumber = studentNumber.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  const normalizedName = normalizeLoginName(firstName);
  if (!normalizedNumber) throw new Error('Student number is required for a portal login identifier.');
  return `s${normalizedNumber}${normalizedName}@${domain}`;
}

export function generateTemporaryPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%*';
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let password = '';
  for (let index = 0; index < 24; index += 1) {
    password += alphabet[bytes[index] % alphabet.length];
  }
  return password;
}
