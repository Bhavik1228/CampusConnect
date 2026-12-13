export interface AttendanceBookletMonth {
  year: number;
  month: number;
  days: Array<{ date: Date; inYear: boolean }>;
}

export function formatAttendanceBookletId(id: string) {
  return `AB-${id.replaceAll('-', '').toUpperCase()}`;
}

export function parseAttendanceBookletId(value: string) {
  const hex = value.trim().replace(/^AB[-\s]*/i, '').replaceAll('-', '');
  if (!/^[\da-f]{32}$/i.test(hex)) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function buildAttendanceBookletMonths(start: string, end: string): AttendanceBookletMonth[] {
  const first = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  const months: AttendanceBookletMonth[] = [];
  let year = first.getUTCFullYear();
  let month = first.getUTCMonth();
  while (year < last.getUTCFullYear() || (year === last.getUTCFullYear() && month <= last.getUTCMonth())) {
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    months.push({
      year,
      month,
      days: Array.from({ length: daysInMonth }, (_, index) => {
        const date = new Date(Date.UTC(year, month, index + 1));
        const iso = date.toISOString().slice(0, 10);
        return { date, inYear: iso >= start && iso <= end };
      }),
    });
    month += 1;
    if (month === 12) {
      year += 1;
      month = 0;
    }
  }
  return months;
}
