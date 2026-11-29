import { jsPDF } from 'jspdf';
import type {
  CostCurrency,
  MonthlyFixedCost,
  ReceiptImageAttachment,
  Reservation,
  TaxPaymentMethod,
  VatRate,
} from '../types/erp';
import { generateUuid } from './pdfParser';
import {
  DEFAULT_KRW_RATE,
  DEFAULT_VND_RATE,
  getCostItemCurrency,
  getCostItemOriginalAmount,
  isBookingCancelled,
  resolveEffectiveBookingStatus,
} from './storage';

export const VIETNAM_CASH_LIMIT_VND = 5_000_000;
export const VIETNAM_CASH_WARNING_TEXT =
  '⚠️ 500만 VND 이상 현금 지출: 베트남 세법상 VAT 공제 및 비용 인정 불가';

export function convertToVnd(
  amount: number,
  currency: CostCurrency,
  krwPerUsd: number = DEFAULT_KRW_RATE,
  vndPerUsd: number = DEFAULT_VND_RATE
): number {
  const safeAmt = Number.isFinite(amount) && amount >= 0 ? amount : 0;
  const safeKrw = Number.isFinite(krwPerUsd) && krwPerUsd > 0 ? krwPerUsd : DEFAULT_KRW_RATE;
  const safeVnd = Number.isFinite(vndPerUsd) && vndPerUsd > 0 ? vndPerUsd : DEFAULT_VND_RATE;

  if (currency === 'VND') return Math.round(safeAmt);
  if (currency === 'USD') return Math.round(safeAmt * safeVnd);
  return Math.round((safeAmt / safeKrw) * safeVnd);
}

export function formatVnd(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `${new Intl.NumberFormat('ko-KR').format(safe)} VND`;
}

export function isVietnamCashLimitExceeded(
  vndAmount: number,
  paymentMethod?: TaxPaymentMethod
): boolean {
  return paymentMethod === '현금' && vndAmount >= VIETNAM_CASH_LIMIT_VND;
}

export function normalizeVatRate(raw: unknown, fallback: VatRate = 0): VatRate {
  const num = Number(raw);
  if (num === 8 || num === 10 || num === 0) return num;
  return fallback;
}

export async function compressReceiptImage(file: File): Promise<ReceiptImageAttachment> {
  if (!file.type.startsWith('image/')) {
    throw new Error('이미지 파일(JPG, PNG, WEBP)만 업로드할 수 있습니다.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('이미지를 불러올 수 없습니다.'));
      image.src = objectUrl;
    });

    const maxWidth = 1000;
    const scale = img.width > maxWidth ? maxWidth / img.width : 1;
    const targetWidth = Math.max(1, Math.round(img.width * scale));
    const targetHeight = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('이미지 압축 컨텍스트를 초기화하지 못했습니다.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
    return {
      id: generateUuid(),
      name: file.name || 'receipt.jpg',
      dataUrl,
      uploadedAt: new Date().toISOString(),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export type TaxEntryType = '매출' | '원가지출' | '고정비';

export interface MonthlyTaxLedgerRow {
  no: number;
  entryType: TaxEntryType;
  transactionDate: string;
  bookingCode: string;
  counterparty: string;
  description: string;
  currency: CostCurrency;
  originalAmount: number;
  appliedVndRate: number;
  supplyVnd: number;
  vatRate: VatRate;
  vatVnd: number;
  totalVnd: number;
  paymentMethod: string;
  hasVatInvoice: boolean;
  invoiceNo: string;
  receiptImages: ReceiptImageAttachment[];
  cashLimitWarning: boolean;
}

export interface MonthlyTaxPackageSummary {
  rows: MonthlyTaxLedgerRow[];
  totalSalesVnd: number;
  totalCostVnd: number;
  totalFixedVnd: number;
  totalExpenseVnd: number;
  salesVatVnd: number;
  inputVatVnd: number;
  expenseCount: number;
  expenseWithInvoiceCount: number;
  totalReceiptCount: number;
  cashWarningCount: number;
}

function splitVatBreakdown(totalVnd: number, vatRate: VatRate): { supplyVnd: number; vatVnd: number } {
  const safeTotal = Math.max(0, Math.round(totalVnd));
  if (vatRate <= 0) {
    return { supplyVnd: safeTotal, vatVnd: 0 };
  }
  const supplyVnd = Math.round(safeTotal / (1 + vatRate / 100));
  return {
    supplyVnd,
    vatVnd: Math.max(0, safeTotal - supplyVnd),
  };
}

export function buildMonthlyTaxPackage(
  yearMonth: string,
  reservations: Reservation[],
  fixedCosts: MonthlyFixedCost[]
): MonthlyTaxPackageSummary {
  const safeReservations = Array.isArray(reservations) ? reservations : [];
  const safeFixedCosts = Array.isArray(fixedCosts) ? fixedCosts : [];
  const rawRows: Array<Omit<MonthlyTaxLedgerRow, 'no'>> = [];

  // 1. 매출 (예약확정 / 행사완료) & 원가 지출 (costItems)
  safeReservations.forEach((res) => {
    if (!res || isBookingCancelled(res)) return;
    const status = resolveEffectiveBookingStatus(res);
    const krwRate = Number(res.exchangeRate) > 0 ? Number(res.exchangeRate) : DEFAULT_KRW_RATE;
    const vndRate =
      Number(res.vndExchangeRate) > 0 ? Number(res.vndExchangeRate) : DEFAULT_VND_RATE;

    // 1-A. 매출: 예약확정 / 행사완료 이며 startDate가 선택한 YYYY-MM에 속한 건
    if (
      (status === '예약확정' || status === '행사완료') &&
      typeof res.startDate === 'string' &&
      res.startDate.startsWith(yearMonth)
    ) {
      const usdAmount = Number(res.totalPriceUsd) || 0;
      const krwAmount = Number(res.totalPriceKrw) || 0;
      const useKrw = usdAmount <= 0 && krwAmount > 0;
      const currency: CostCurrency = useKrw ? 'KRW' : 'USD';
      const originalAmount = useKrw ? krwAmount : usdAmount;
      const appliedVndRate = useKrw
        ? Number((vndRate / krwRate).toFixed(2))
        : vndRate;
      const totalVnd = convertToVnd(originalAmount, currency, krwRate, vndRate);
      const vatRate = normalizeVatRate(res.salesVatRate, 8);
      const { supplyVnd, vatVnd } = splitVatBreakdown(totalVnd, vatRate);
      const invoiceNo = (res.salesInvoiceNo || '').trim();

      rawRows.push({
        entryType: '매출',
        transactionDate: res.startDate,
        bookingCode: res.bookingCode || '',
        counterparty: `${res.customerName} (${res.customerCount || 1}인)`,
        description: res.productName || '투어 상품',
        currency,
        originalAmount,
        appliedVndRate,
        supplyVnd,
        vatRate,
        vatVnd,
        totalVnd,
        paymentMethod:
          res.depositPaid && res.balancePaid
            ? '법인계좌이체'
            : res.depositPaid
              ? '부분입금'
              : '입금대기',
        hasVatInvoice: Boolean(invoiceNo),
        invoiceNo,
        receiptImages: [],
        cashLimitWarning: false,
      });
    }

    // 1-B. 원가 지출: 해당 월(serviceDate || startDate)에 발생한 항목
    const costs = Array.isArray(res.costItems) ? res.costItems : [];
    const includeBookingCosts = status === '예약확정' || status === '행사완료';
    costs.forEach((cost) => {
      if (!cost) return;
      const txDate = (cost.serviceDate || res.startDate || '').trim();
      if (!txDate.startsWith(yearMonth)) return;

      const hasEvidence =
        Boolean(cost.paid) ||
        Boolean(cost.hasVatInvoice) ||
        (Array.isArray(cost.receiptImages) && cost.receiptImages.length > 0);
      if (!includeBookingCosts && !hasEvidence) return;

      const currency = getCostItemCurrency(cost);
      const originalAmount = getCostItemOriginalAmount(cost);
      const appliedVndRate =
        currency === 'VND'
          ? 1
          : currency === 'USD'
            ? vndRate
            : Number((vndRate / krwRate).toFixed(2));
      const totalVnd = convertToVnd(originalAmount, currency, krwRate, vndRate);
      const vatRate = normalizeVatRate(cost.vatRate, cost.hasVatInvoice ? 8 : 0);
      const { supplyVnd, vatVnd } = splitVatBreakdown(totalVnd, vatRate);
      const paymentMethod: TaxPaymentMethod = cost.paymentMethod || '기타';
      const receiptImages = Array.isArray(cost.receiptImages) ? cost.receiptImages : [];

      rawRows.push({
        entryType: '원가지출',
        transactionDate: txDate,
        bookingCode: res.bookingCode || '',
        counterparty: `${res.customerName} · ${cost.category || '기타'}`,
        description: cost.title || '원가 지출',
        currency,
        originalAmount,
        appliedVndRate,
        supplyVnd,
        vatRate,
        vatVnd,
        totalVnd,
        paymentMethod,
        hasVatInvoice: Boolean(cost.hasVatInvoice),
        invoiceNo: (cost.invoiceNo || '').trim(),
        receiptImages,
        cashLimitWarning: isVietnamCashLimitExceeded(totalVnd, paymentMethod),
      });
    });
  });

  // 2. 월간 고정비 (MonthlyFixedCost)
  safeFixedCosts.forEach((fc) => {
    if (!fc || fc.yearMonth !== yearMonth) return;
    const currency: CostCurrency = fc.currency || 'KRW';
    const originalAmount = Number(fc.originalAmount ?? fc.amountKrw) || 0;
    const appliedVndRate =
      currency === 'VND'
        ? 1
        : currency === 'USD'
          ? DEFAULT_VND_RATE
          : Number((DEFAULT_VND_RATE / DEFAULT_KRW_RATE).toFixed(2));
    const totalVnd = convertToVnd(originalAmount, currency, DEFAULT_KRW_RATE, DEFAULT_VND_RATE);
    const vatRate = normalizeVatRate(fc.vatRate, fc.hasVatInvoice ? 8 : 0);
    const { supplyVnd, vatVnd } = splitVatBreakdown(totalVnd, vatRate);
    const paymentMethod: TaxPaymentMethod = fc.paymentMethod || '법인계좌이체';
    const receiptImages = Array.isArray(fc.receiptImages) ? fc.receiptImages : [];

    rawRows.push({
      entryType: '고정비',
      transactionDate: `${yearMonth}-01`,
      bookingCode: `FIXED-${yearMonth.replace('-', '')}`,
      counterparty: fc.category || '판관비',
      description: fc.title || fc.category,
      currency,
      originalAmount,
      appliedVndRate,
      supplyVnd,
      vatRate,
      vatVnd,
      totalVnd,
      paymentMethod,
      hasVatInvoice: Boolean(fc.hasVatInvoice),
      invoiceNo: (fc.invoiceNo || '').trim(),
      receiptImages,
      cashLimitWarning: isVietnamCashLimitExceeded(totalVnd, paymentMethod),
    });
  });

  const typeOrder: Record<TaxEntryType, number> = {
    매출: 1,
    원가지출: 2,
    고정비: 3,
  };

  rawRows.sort((a, b) => {
    if (typeOrder[a.entryType] !== typeOrder[b.entryType]) {
      return typeOrder[a.entryType] - typeOrder[b.entryType];
    }
    const dateCmp = a.transactionDate.localeCompare(b.transactionDate);
    if (dateCmp !== 0) return dateCmp;
    return a.description.localeCompare(b.description, 'ko-KR');
  });

  const rows: MonthlyTaxLedgerRow[] = rawRows.map((row, idx) => ({
    ...row,
    no: idx + 1,
  }));

  let totalSalesVnd = 0;
  let totalCostVnd = 0;
  let totalFixedVnd = 0;
  let salesVatVnd = 0;
  let inputVatVnd = 0;
  let expenseCount = 0;
  let expenseWithInvoiceCount = 0;
  let totalReceiptCount = 0;
  let cashWarningCount = 0;

  rows.forEach((r) => {
    totalReceiptCount += r.receiptImages.length;
    if (r.cashLimitWarning) cashWarningCount += 1;

    if (r.entryType === '매출') {
      totalSalesVnd += r.totalVnd;
      salesVatVnd += r.vatVnd;
    } else {
      expenseCount += 1;
      if (r.hasVatInvoice) expenseWithInvoiceCount += 1;
      inputVatVnd += r.vatVnd;
      if (r.entryType === '원가지출') totalCostVnd += r.totalVnd;
      else totalFixedVnd += r.totalVnd;
    }
  });

  return {
    rows,
    totalSalesVnd,
    totalCostVnd,
    totalFixedVnd,
    totalExpenseVnd: totalCostVnd + totalFixedVnd,
    salesVatVnd,
    inputVatVnd,
    expenseCount,
    expenseWithInvoiceCount,
    totalReceiptCount,
    cashWarningCount,
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportMonthlyTaxCsv(yearMonth: string, rows: MonthlyTaxLedgerRow[]): void {
  const headers = [
    '순번(No)',
    '구분(매출/원가지출/고정비)',
    '거래일자',
    '예약코드',
    '고객/거래처명',
    '적요(상품/항목명)',
    '통화',
    '원래금액',
    '적용환율(VND)',
    '공급가액(VND)',
    'VAT세율(%)',
    'VAT세액(VND)',
    '합계금액(VND)',
    '결제수단',
    '적격인보이스여부(O/X)',
    '인보이스번호',
    '증빙첨부건수',
  ];

  const csvRows = rows.map((r) => [
    r.no,
    r.entryType,
    r.transactionDate,
    r.bookingCode,
    r.counterparty,
    r.description,
    r.currency,
    r.originalAmount,
    r.appliedVndRate,
    r.supplyVnd,
    r.vatRate,
    r.vatVnd,
    r.totalVnd,
    r.paymentMethod,
    r.hasVatInvoice ? 'O' : 'X',
    r.invoiceNo || '-',
    r.receiptImages.length,
  ]);

  const csvContent =
    '\uFEFF' +
    [headers, ...csvRows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `MANGOTOUR_TAX_${yearMonth}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface FlattenedReceiptPage {
  ledgerNo: number;
  entryType: TaxEntryType;
  transactionDate: string;
  description: string;
  totalVnd: number;
  paymentMethod: string;
  invoiceNo: string;
  hasVatInvoice: boolean;
  cashLimitWarning: boolean;
  imageIndexInRow: number;
  totalImagesInRow: number;
  image: ReceiptImageAttachment;
}

export function flattenReceiptPages(rows: MonthlyTaxLedgerRow[]): FlattenedReceiptPage[] {
  const pages: FlattenedReceiptPage[] = [];
  rows.forEach((row) => {
    if (!Array.isArray(row.receiptImages) || row.receiptImages.length === 0) return;
    row.receiptImages.forEach((img, idx) => {
      if (!img?.dataUrl) return;
      pages.push({
        ledgerNo: row.no,
        entryType: row.entryType,
        transactionDate: row.transactionDate,
        description: row.description,
        totalVnd: row.totalVnd,
        paymentMethod: row.paymentMethod,
        invoiceNo: row.invoiceNo || '미입력',
        hasVatInvoice: row.hasVatInvoice,
        cashLimitWarning: row.cashLimitWarning,
        imageIndexInRow: idx + 1,
        totalImagesInRow: row.receiptImages.length,
        image: img,
      });
    });
  });
  return pages;
}

async function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('영수증 이미지를 PDF로 변환하는 중 오류가 발생했습니다.'));
    img.src = src;
  });
}

function drawTruncatedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number
) {
  if (ctx.measureText(text).width <= maxWidth) {
    ctx.fillText(text, x, y);
    return;
  }
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}...`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  ctx.fillText(`${trimmed}...`, x, y);
}

export async function generateReceiptsPdf(
  yearMonth: string,
  rows: MonthlyTaxLedgerRow[]
): Promise<number> {
  const pages = flattenReceiptPages(rows);
  if (pages.length === 0) {
    return 0;
  }

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  // A4 at 150 DPI: 1240 x 1754 px — crisp Korean text + compact file size
  const canvasWidth = 1240;
  const canvasHeight = 1754;
  const marginX = 56;
  const headerTop = 48;
  const headerHeight = 148;

  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i];
    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    // White A4 background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    // Header Card
    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.fillRect(marginX, headerTop, canvasWidth - marginX * 2, headerHeight);
    ctx.strokeRect(marginX, headerTop, canvasWidth - marginX * 2, headerHeight);

    // Emerald top accent stripe inside header
    ctx.fillStyle = '#065F46';
    ctx.fillRect(marginX, headerTop, canvasWidth - marginX * 2, 10);

    // Primary required label:
    // [증빙 No.X] 거래일자 | 항목명 | 금액(VND) | 결제수단 | 인보이스번호
    const primaryHeader = `[증빙 No.${page.ledgerNo}] ${page.transactionDate} | ${page.description} | ${formatVnd(page.totalVnd)} | ${page.paymentMethod} | ${page.invoiceNo}`;
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 26px "Plus Jakarta Sans", "Noto Sans KR", sans-serif';
    drawTruncatedText(ctx, primaryHeader, marginX + 24, headerTop + 62, canvasWidth - marginX * 2 - 48);

    // Sub metadata line
    const subLine = `MANGO TOUR 호치민 세무 정산 (${yearMonth}) · 구분: ${page.entryType} · VAT 인보이스: ${
      page.hasVatInvoice ? '수취(O)' : '미수취(X)'
    } · 첨부 ${page.imageIndexInRow}/${page.totalImagesInRow} (${page.image.name})`;
    ctx.fillStyle = '#475569';
    ctx.font = '500 20px "Plus Jakarta Sans", "Noto Sans KR", sans-serif';
    drawTruncatedText(ctx, subLine, marginX + 24, headerTop + 104, canvasWidth - marginX * 2 - 48);

    if (page.cashLimitWarning) {
      ctx.fillStyle = '#B91C1C';
      ctx.font = 'bold 18px "Plus Jakarta Sans", "Noto Sans KR", sans-serif';
      ctx.fillText(VIETNAM_CASH_WARNING_TEXT, marginX + 24, headerTop + 134);
    }

    // Image frame area
    const frameTop = headerTop + headerHeight + 28;
    const frameHeight = canvasHeight - frameTop - 68;
    const frameWidth = canvasWidth - marginX * 2;

    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.strokeRect(marginX, frameTop, frameWidth, frameHeight);

    try {
      const img = await loadImageElement(page.image.dataUrl);
      const innerPad = 16;
      const maxImgW = frameWidth - innerPad * 2;
      const maxImgH = frameHeight - innerPad * 2;
      const ratio = Math.min(maxImgW / img.width, maxImgH / img.height);
      const drawW = Math.round(img.width * ratio);
      const drawH = Math.round(img.height * ratio);
      const drawX = Math.round(marginX + (frameWidth - drawW) / 2);
      const drawY = Math.round(frameTop + (frameHeight - drawH) / 2);
      ctx.drawImage(img, drawX, drawY, drawW, drawH);
    } catch {
      ctx.fillStyle = '#94A3B8';
      ctx.font = '24px "Plus Jakarta Sans", "Noto Sans KR", sans-serif';
      ctx.fillText('이미지를 불러올 수 없습니다.', marginX + 40, frameTop + 80);
    }

    // Footer page counter
    ctx.fillStyle = '#64748B';
    ctx.font = '500 18px "JetBrains Mono", "Noto Sans KR", monospace';
    ctx.fillText(
      `MANGO TOUR HO CHI MINH · TAX ARCHIVE ${yearMonth} · Page ${i + 1} / ${pages.length}`,
      marginX,
      canvasHeight - 28
    );

    const pageDataUrl = canvas.toDataURL('image/jpeg', 0.88);
    if (i > 0) {
      doc.addPage('a4', 'portrait');
    }
    doc.addImage(pageDataUrl, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
  }

  doc.save(`MANGOTOUR_RECEIPTS_${yearMonth}.pdf`);
  return pages.length;
}
