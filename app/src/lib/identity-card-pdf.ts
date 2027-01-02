import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';

export type IdentityCardPdfRow = {
  id: string;
  card_type: 'student' | 'staff' | 'temporary_access';
  holder_type: 'student' | 'staff' | 'temporary';
  holder_name: string;
  holder_identifier: string;
  holder_secondary: string;
  holder_role: string;
  temporary_organization: string;
  temporary_purpose: string;
  card_number: string;
  qr_token: string;
  barcode_value: string;
  status: string;
  expires_at: string | null;
  valid_from: string | null;
  valid_until: string | null;
};

type SchoolBrand = {
  name: string;
  primaryColor: string | null;
};

function rgb(hex: string | null) {
  const value = (hex ?? '#5b4fe9').replace('#', '');
  const normalized = value.length === 3 ? value.split('').map((char) => char + char).join('') : value;
  const number = Number.parseInt(normalized, 16);
  return [number >> 16, (number >> 8) & 255, number & 255] as [number, number, number];
}

function dateLabel(value: string | null) {
  if (!value) return 'No expiry';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'No expiry' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

export async function createIdentityCardPdf(card: IdentityCardPdfRow, school: SchoolBrand) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [85.6, 54], compress: true });
  const accent = rgb(school.primaryColor);
  const qrUrl = `${window.location.origin}/card/scan?token=${card.qr_token}`;
  const qr = await QRCode.toDataURL(qrUrl, { errorCorrectionLevel: 'M', margin: 1, width: 260 });
  const barcodeCanvas = document.createElement('canvas');
  JsBarcode(barcodeCanvas, card.barcode_value, {
    format: 'CODE128',
    width: 1.25,
    height: 26,
    displayValue: true,
    fontSize: 8,
    margin: 0,
  });

  doc.setFillColor(248, 249, 253);
  doc.rect(0, 0, 85.6, 54, 'F');
  doc.setFillColor(...accent);
  doc.rect(0, 0, 85.6, 8.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(school.name.slice(0, 36), 4, 5.3);
  doc.setFontSize(5.5);
  doc.text(card.card_type === 'temporary_access' ? 'TEMPORARY ACCESS PASS' : card.card_type === 'staff' ? 'STAFF ID CARD' : 'STUDENT ID CARD', 81.5, 5.3, { align: 'right' });

  doc.setTextColor(38, 43, 58);
  doc.setFontSize(14);
  doc.text(card.holder_name, 4, 16, { maxWidth: 55 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(94, 101, 119);
  doc.text(card.holder_identifier || card.card_number, 4, 22);
  doc.text(card.holder_secondary || card.holder_role || 'Campus Connect', 4, 27);
  if (card.card_type === 'temporary_access') {
    doc.text(card.temporary_organization || 'Temporary access', 4, 32);
    doc.text(card.temporary_purpose || 'School access', 4, 37);
  } else {
    doc.text(card.holder_role || (card.card_type === 'student' ? 'Student' : 'Staff'), 4, 32);
  }
  doc.setFontSize(6);
  doc.text(`Valid: ${dateLabel(card.valid_from ?? card.expires_at)} – ${dateLabel(card.valid_until ?? card.expires_at)}`, 4, 42);
  doc.text(`Card: ${card.card_number}`, 4, 47);

  doc.addImage(qr, 'PNG', 64, 12, 17, 17);
  doc.addImage(barcodeCanvas.toDataURL('image/png'), 'PNG', 51, 34, 30, 12);
  doc.setTextColor(...accent);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5);
  doc.text('SCAN FOR VERIFIED CARD INFORMATION', 66.5, 50, { align: 'center' });

  const filename = `${card.holder_name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${card.card_number.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;
  return { doc, filename };
}
