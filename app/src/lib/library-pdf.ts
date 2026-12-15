import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { savePdfBlob } from './official-documents';

export interface LibraryPdfBook {
  barcode: string;
  title: string;
  authors: string[];
  isbn: string | null;
}

export interface LibraryCheckoutSlip {
  code: string;
  schoolName: string;
  book: LibraryPdfBook;
  studentName: string;
  studentNumber: string;
  checkedOutAt: string;
  dueAt: string;
}

export interface LibraryCirculationRow {
  book: string;
  borrower: string;
  checkedOutAt: string;
  dueAt: string;
  status: string;
}

function printable(value: unknown) {
  return String(value ?? '').normalize('NFKD').replace(/\p{Diacritic}/gu, '').replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
}

function safeFilename(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'library';
}

function formatCode(value: string) {
  return value.replace(/[^A-Z0-9]/gi, '').toUpperCase().match(/.{1,4}/g)?.join('-') ?? '';
}

export async function downloadLibraryCheckoutSlip(slip: LibraryCheckoutSlip) {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [105, 148], compress: true });
  const code = formatCode(slip.code);
  const qr = await QRCode.toDataURL(`CCLIB-RETURN:${code}`, {
    errorCorrectionLevel: 'H', margin: 2, width: 480,
    color: { dark: '#142B49', light: '#ffffff' },
  });
  pdf.setFillColor(8, 126, 131);
  pdf.rect(0, 0, 105, 31, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.text(printable(`${slip.schoolName} Library`), 8, 11, { maxWidth: 89 });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7);
  pdf.text('Campus Connect · Book return slip', 8, 18);
  pdf.text(`Checked out ${new Date(slip.checkedOutAt).toLocaleDateString()}`, 8, 25);

  pdf.setTextColor(31, 41, 55);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text(pdf.splitTextToSize(printable(slip.book.title), 89).slice(0, 2), 8, 40);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.text(printable(slip.studentName), 8, 54);
  pdf.text(`Student ${printable(slip.studentNumber)}`, 8, 60);
  pdf.text(`Barcode ${printable(slip.book.barcode)}`, 8, 66);
  pdf.addImage(qr, 'PNG', 34, 72, 37, 37);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text(code, 52.5, 113, { align: 'center' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7);
  pdf.setTextColor(82, 100, 119);
  pdf.text(`Due ${new Date(slip.dueAt).toLocaleDateString()}`, 52.5, 120, { align: 'center' });
  pdf.text('Scan the QR code or enter the access code to record the return.', 52.5, 128, { align: 'center', maxWidth: 89 });
  pdf.text('Keep this slip with the book until it is returned.', 52.5, 136, { align: 'center', maxWidth: 89 });
  savePdfBlob(pdf.output('blob'), `library-return-${safeFilename(slip.studentNumber)}-${safeFilename(slip.book.barcode)}.pdf`);
}

export async function downloadLibraryStickers(
  schoolName: string,
  publicUrl: (barcode: string) => string,
  books: LibraryPdfBook[],
) {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const margin = 7;
  const columns = 3;
  const rows = 7;
  const gap = 2;
  const width = (210 - margin * 2 - gap * (columns - 1)) / columns;
  const height = (297 - margin * 2 - gap * (rows - 1)) / rows;
  for (let index = 0; index < books.length; index += 1) {
    if (index > 0 && index % (columns * rows) === 0) pdf.addPage();
    const slot = index % (columns * rows);
    const x = margin + (slot % columns) * (width + gap);
    const y = margin + Math.floor(slot / columns) * (height + gap);
    const book = books[index];
    const qr = await QRCode.toDataURL(publicUrl(book.barcode), {
      errorCorrectionLevel: 'M', margin: 1, width: 256,
      color: { dark: '#142B49', light: '#ffffff' },
    });
    pdf.setDrawColor(217, 226, 234);
    pdf.setFillColor(255, 255, 255);
    pdf.roundedRect(x, y, width, height, 2, 2, 'FD');
    pdf.setFillColor(8, 126, 131);
    pdf.roundedRect(x, y, 2, height, 1, 1, 'F');
    pdf.addImage(qr, 'PNG', x + 4, y + 5, 24, 24);
    pdf.setTextColor(31, 41, 55);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.text(pdf.splitTextToSize(printable(book.title), width - 34).slice(0, 3), x + 31, y + 9);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.5);
    pdf.setTextColor(82, 100, 119);
    pdf.text(pdf.splitTextToSize(printable(book.authors.join(', ') || 'Author not listed'), width - 34).slice(0, 2), x + 31, y + 22);
    pdf.setFontSize(6);
    pdf.text(printable(schoolName), x + 31, y + height - 10);
    pdf.text(printable(book.barcode), x + 31, y + height - 6);
    pdf.text(book.isbn ? `ISBN ${printable(book.isbn)}` : 'Campus Connect Library', x + 31, y + height - 2.5);
  }
  savePdfBlob(pdf.output('blob'), `${safeFilename(schoolName)}-library-stickers.pdf`);
}

export function downloadLibraryCirculationReport(
  schoolName: string,
  rows: LibraryCirculationRow[],
) {
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  const pageWidth = 297;
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const columns = [70, 58, 42, 42, 45];
  let y = 42;
  const drawHeader = (page: number) => {
    pdf.setFillColor(20, 43, 73);
    pdf.rect(0, 0, pageWidth, 28, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    pdf.text(printable(schoolName), margin, 11);
    pdf.setFontSize(10);
    pdf.text('Library circulation report', pageWidth - margin, 11, { align: 'right' });
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    pdf.text(`Generated ${new Date().toLocaleString()} · Page ${page}`, pageWidth - margin, 18, { align: 'right' });
  };
  const drawTableHeader = () => {
    pdf.setFillColor(8, 126, 131);
    pdf.rect(margin, y, contentWidth, 10, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7);
    ['Book', 'Borrower', 'Checked out', 'Due', 'Status'].forEach((label, index) => {
      const x = margin + columns.slice(0, index).reduce((sum, width) => sum + width, 0);
      pdf.text(label.toUpperCase(), x + 2, y + 6.5);
    });
    y += 10;
  };
  drawHeader(1);
  drawTableHeader();
  rows.forEach((row, index) => {
    const values = [row.book, row.borrower, row.checkedOutAt, row.dueAt, row.status];
    const lines = values.map((value, column) => pdf.splitTextToSize(printable(value), columns[column] - 4) as string[]);
    const rowHeight = Math.max(10, ...lines.map((line) => line.length * 4 + 4));
    if (y + rowHeight > 192) {
      pdf.addPage();
      drawHeader(pdf.getNumberOfPages());
      y = 34;
      drawTableHeader();
    }
    pdf.setFillColor(index % 2 === 0 ? 255 : 248, index % 2 === 0 ? 255 : 250, index % 2 === 0 ? 255 : 252);
    pdf.rect(margin, y, contentWidth, rowHeight, 'F');
    pdf.setDrawColor(217, 226, 234);
    pdf.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);
    values.forEach((_value, column) => {
      const x = margin + columns.slice(0, column).reduce((sum, width) => sum + width, 0);
      pdf.setFont('helvetica', column === 0 ? 'bold' : 'normal');
      pdf.setFontSize(7);
      const textColor: [number, number, number] = column === 0 ? [31, 41, 55] : [82, 100, 119];
      pdf.setTextColor(...textColor);
      pdf.text(lines[column], x + 2, y + 6, { maxWidth: columns[column] - 4 });
    });
    y += rowHeight;
  });
  if (!rows.length) {
    pdf.setFillColor(244, 247, 250);
    pdf.rect(margin, y, contentWidth, 24, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.setTextColor(82, 100, 119);
    pdf.text('No circulation records match this report.', pageWidth / 2, y + 14, { align: 'center' });
  }
  savePdfBlob(pdf.output('blob'), `${safeFilename(schoolName)}-library-circulation.pdf`);
}
