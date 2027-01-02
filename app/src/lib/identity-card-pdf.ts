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
  motto: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  website: string | null;
  address: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  logoUrl: string | null;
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
    return null;
  }
}

function cardRoleLabel(card: IdentityCardPdfRow) {
  if (card.card_type === 'temporary_access') return 'TEMPORARY ACCESS';
  if (card.card_type === 'staff') return 'STAFF ID CARD';
  return 'STUDENT ID CARD';
}

function drawCardFront(
  doc: jsPDF,
  card: IdentityCardPdfRow,
  school: SchoolBrand,
  accent: [number, number, number],
  secondary: [number, number, number],
  logo: Awaited<ReturnType<typeof loadLogo>>,
  qr: string,
  x: number,
  y: number,
) {
  const width = 85.6;
  const height = 54;
  doc.setFillColor(250, 251, 253);
  doc.roundedRect(x, y, width, height, 3, 3, 'F');
  doc.setFillColor(...accent);
  doc.roundedRect(x, y, width, 13, 3, 3, 'F');
  doc.rect(x, y + 10, width, 3, 'F');
  doc.setFillColor(...secondary);
  doc.triangle(x + width - 24, y + 13, x + width, y + 13, x + width, y + 2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(school.name, x + 4, y + 6.3, { maxWidth: width - 28 });
  doc.setFontSize(5.8);
  doc.text(school.motto || 'LEARN · GROW · LEAD', x + 4, y + 10.2, { maxWidth: width - 28 });
  if (logo) {
    doc.addImage(logo.data, logo.format, x + width - 19, y + 2.2, 13, 8);
  } else {
    doc.setFillColor(255, 255, 255);
    doc.circle(x + width - 9, y + 6.5, 4.5, 'F');
    doc.setTextColor(...accent);
    doc.setFontSize(7);
    doc.text(school.name.slice(0, 1).toUpperCase(), x + width - 9, y + 8.7, { align: 'center' });
  }

  doc.setTextColor(40, 45, 60);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(card.holder_name, x + 4, y + 21, { maxWidth: 53 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(91, 98, 115);
  doc.text(card.holder_identifier || card.card_number, x + 4, y + 26);
  doc.text(card.holder_secondary || card.holder_role || 'Campus Connect', x + 4, y + 31);
  doc.setTextColor(...accent);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.text(cardRoleLabel(card), x + 4, y + 36);
  doc.setTextColor(91, 98, 115);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6);
  if (card.card_type === 'temporary_access') {
    doc.text(`Organization: ${card.temporary_organization || '—'}`, x + 4, y + 41);
    doc.text(`Purpose: ${card.temporary_purpose || '—'}`, x + 4, y + 46);
  } else if (card.card_type === 'staff') {
    doc.text(`Department: ${card.holder_secondary || '—'}`, x + 4, y + 41);
    doc.text(`Role: ${card.holder_role || 'Staff member'}`, x + 4, y + 46);
  } else {
    doc.text(`Class: ${card.holder_secondary || 'Not assigned'}`, x + 4, y + 41);
    doc.text(`Student ID: ${card.holder_identifier || card.card_number}`, x + 4, y + 46);
  }
  doc.text(`Valid: ${dateLabel(card.valid_from ?? card.expires_at)} – ${dateLabel(card.valid_until ?? card.expires_at)}`, x + 4, y + 51);
  doc.addImage(qr, 'PNG', x + 63, y + 18, 17, 17);
  doc.setTextColor(...accent);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5);
  doc.text('SCAN CARD', x + 71.5, y + 38.2, { align: 'center' });
}

function drawCardBack(
  doc: jsPDF,
  card: IdentityCardPdfRow,
  school: SchoolBrand,
  accent: [number, number, number],
  secondary: [number, number, number],
  logo: Awaited<ReturnType<typeof loadLogo>>,
  barcode: string,
  x: number,
  y: number,
) {
  const width = 85.6;
  const height = 54;
  doc.setFillColor(250, 251, 253);
  doc.roundedRect(x, y, width, height, 3, 3, 'F');
  doc.setFillColor(...accent);
  doc.roundedRect(x, y, width, 8, 3, 3, 'F');
  doc.rect(x, y + 5, width, 3, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.text('TERMS & CONDITIONS', x + 4, y + 5.2);
  doc.setTextColor(79, 86, 102);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.7);
  doc.text('This card remains the property of the school. Return it when it expires, is replaced, or is no longer required.', x + 4, y + 13, { maxWidth: 76 });
  doc.text('Use of this card is subject to school access and safeguarding rules. Report loss or misuse immediately.', x + 4, y + 21, { maxWidth: 76 });
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(40, 45, 60);
  doc.text('School contact', x + 4, y + 29);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.7);
  doc.setTextColor(79, 86, 102);
  doc.text(`Phone: ${school.contactPhone || 'Not provided'}`, x + 4, y + 34);
  doc.text(`Email: ${school.contactEmail || 'Not provided'}`, x + 4, y + 39);
  doc.text(`Website: ${school.website || 'Not provided'}`, x + 4, y + 44);
  doc.text(`Address: ${school.address || 'Not provided'}`, x + 4, y + 49, { maxWidth: 47 });
  doc.setFillColor(...secondary);
  doc.triangle(x, y + height, x + width, y + height, x + width, y + height - 12, 'F');
  if (logo) doc.addImage(logo.data, logo.format, x + width - 27, y + height - 12, 11, 7);
  doc.addImage(barcode, 'PNG', x + width - 30, y + 25, 26, 12);
  doc.setTextColor(...accent);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.2);
  doc.text(card.card_number, x + width - 17, y + 39, { align: 'center' });
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(6.2);
  doc.text('SCHOOL ADMINISTRATION', x + width - 13, y + height - 4, { align: 'right' });
}

export async function createIdentityCardPdf(card: IdentityCardPdfRow, school: SchoolBrand) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  const accent = rgb(school.primaryColor);
  const secondary = rgb(school.secondaryColor);
  const logo = await loadLogo(school.logoUrl);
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

  doc.setFillColor(242, 245, 248);
  doc.rect(0, 0, 297, 210, 'F');
  doc.setTextColor(52, 58, 84);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(school.name, 148.5, 12, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(110, 117, 137);
  doc.text('Front / back print layout · cut along the card edges', 148.5, 18, { align: 'center' });
  drawCardFront(doc, card, school, accent, secondary, logo, qr, 10, 42);
  drawCardBack(doc, card, school, accent, secondary, logo, barcodeCanvas.toDataURL('image/png'), 110, 42);
  doc.setTextColor(110, 117, 137);
  doc.setFontSize(6);
  doc.text('Front', 52.8, 103, { align: 'center' });
  doc.text('Back', 152.8, 103, { align: 'center' });

  const filename = `${card.holder_name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${card.card_number.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;
  return { doc, filename };
}
