import { jsPDF } from 'jspdf';
import type {
  CostCurrency,
  MonthlyFixedCost,
  ReceiptImageAttachment,
  Reservation,
  TaxInvoice,
  TaxPaymentMethod,
  TaxSettings,
  VatRate,
} from '../types/erp';
import { generateUuid } from './pdfParser';
import {
  calculateReservationFinance,
  calculateReservationReceivable,
  convertCostAmount,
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

export interface PeriodTaxEstimate {
  grossProfitKrw: number;
  vatTaxBaseKrw: number;
  estimatedVatKrw: number;
  preTaxProfitKrw: number;
  estimatedIncomeTaxKrw: number;
  afterTaxProfitKrw: number;
  afterTaxMarginPercent: number;
}

export function computePeriodTaxEstimate(
  revenueKrw: number,
  costKrw: number,
  fixedCostKrw: number,
  taxSettings: Pick<TaxSettings, 'vatBasis' | 'vatRate' | 'incomeTaxRate'>
): PeriodTaxEstimate {
  const safeRev = Number(revenueKrw) || 0;
  const safeCost = Number(costKrw) || 0;
  const safeFixed = Number(fixedCostKrw) || 0;
  const vatRate = Math.max(0, Number(taxSettings.vatRate) || 0);
  const incomeTaxRate = Math.max(0, Number(taxSettings.incomeTaxRate) || 0);

  const grossProfitKrw = safeRev - safeCost;
  const vatTaxBaseKrw =
    taxSettings.vatBasis === 'revenue'
      ? Math.max(0, safeRev)
      : Math.max(0, grossProfitKrw);
  const estimatedVatKrw = Math.round(vatTaxBaseKrw * (vatRate / 100));
  const preTaxProfitKrw = grossProfitKrw - safeFixed - estimatedVatKrw;
  const estimatedIncomeTaxKrw =
    preTaxProfitKrw > 0 ? Math.round(preTaxProfitKrw * (incomeTaxRate / 100)) : 0;
  const afterTaxProfitKrw = preTaxProfitKrw - estimatedIncomeTaxKrw;
  const afterTaxMarginPercent = safeRev > 0 ? (afterTaxProfitKrw / safeRev) * 100 : 0;

  return {
    grossProfitKrw,
    vatTaxBaseKrw,
    estimatedVatKrw,
    preTaxProfitKrw,
    estimatedIncomeTaxKrw,
    afterTaxProfitKrw,
    afterTaxMarginPercent,
  };
}

export interface AccountantTaxFilingMonthlyBucket {
  month: number;
  revenueKrw: number;
  totalCostKrw: number;
  grossProfitKrw: number;
  vatTaxBaseKrw: number;
  estimatedVatKrw: number;
  fixedCostKrw: number;
  preTaxProfitKrw: number;
  estimatedIncomeTaxKrw: number;
  afterTaxProfitKrw: number;
}

export type TaxFilingCsvLanguage = 'ko' | 'vi';

export interface ExportAccountantTaxFilingParams {
  scope: 'monthly' | 'annual';
  periodKey: string; // 'YYYY-MM' or 'YYYY'
  language?: TaxFilingCsvLanguage;
  taxSettings: TaxSettings;
  summary: {
    revenueKrw: number;
    totalCostKrw: number;
    grossProfitKrw: number;
    vatTaxBaseKrw: number;
    estimatedVatKrw: number;
    fixedCostKrw: number;
    preTaxProfitKrw: number;
    estimatedIncomeTaxKrw: number;
    afterTaxProfitKrw: number;
    afterTaxMarginPercent: number;
  };
  reservations: Reservation[];
  fixedCosts: MonthlyFixedCost[];
  taxInvoices?: TaxInvoice[];
  monthlyBuckets?: AccountantTaxFilingMonthlyBucket[];
}

function translateCostCategoryVi(rawCategory: string): string {
  const cat = String(rawCategory || '').trim();
  switch (cat) {
    case '숙박':
      return 'Lưu trú / Khách sạn';
    case '골프장':
      return 'Sân Golf';
    case '차량':
      return 'Vận chuyển / Thuê xe';
    case '가이드':
      return 'Hướng dẫn viên';
    case '식사':
      return 'Ăn uống';
    case '마사지/옵션':
    case '마사지':
      return 'Massage / Dịch vụ thêm';
    case '여행/자유여행':
      return 'Tour / Du lịch tự túc';
    default:
      return 'Chi phí khác';
  }
}

function translateFixedCostCategoryVi(rawCategory: string): string {
  const cat = String(rawCategory || '').trim();
  switch (cat) {
    case '직원 급여':
    case '급여':
      return 'Lương nhân viên';
    case '사무실 임대료':
      return 'Thuê văn phòng';
    case '마케팅/광고비':
    case '광고비':
      return 'Chi phí Marketing / Quảng cáo';
    case '통신/운영비':
      return 'Chi phí vận hành / Viễn thông';
    default:
      return 'Chi phí quản lý khác';
  }
}

function translateBookingStatusVi(status: string): string {
  switch (status) {
    case '견적대기':
      return 'Chờ báo giá';
    case '예약확정':
      return 'Đã xác nhận';
    case '행사완료':
      return 'Hoàn thành';
    case '예약취소':
      return 'Đã hủy';
    default:
      return status;
  }
}

function translatePaymentMethodVi(method?: string): string {
  switch (method) {
    case '법인계좌이체':
      return 'Chuyển khoản công ty';
    case '법인카드':
      return 'Thẻ công ty';
    case '현금':
      return 'Tiền mặt';
    default:
      return 'Khác';
  }
}

export function exportAccountantTaxFilingCsv(params: ExportAccountantTaxFilingParams): void {
  const {
    scope,
    periodKey,
    language = 'ko',
    taxSettings,
    summary,
    reservations,
    fixedCosts,
    taxInvoices = [],
    monthlyBuckets,
  } = params;

  const isVi = language === 'vi';

  const periodLabel = isVi
    ? scope === 'monthly'
      ? `Tháng ${Number(periodKey.slice(5, 7))}/${periodKey.slice(0, 4)}`
      : `Năm ${periodKey}`
    : scope === 'monthly'
      ? `${periodKey.slice(0, 4)}년 ${Number(periodKey.slice(5, 7))}월`
      : `${periodKey}년 연간`;

  const vatBasisLabel = isVi
    ? taxSettings.vatBasis === 'revenue'
      ? 'Tính theo tổng doanh thu'
      : 'Tính theo biên lợi nhuận (Doanh thu - Giá vốn)'
    : taxSettings.vatBasis === 'revenue'
      ? '총 매출액 기준'
      : '여행사 마진(매출 - 투어원가) 기준';

  const lines: Array<Array<string | number>> = isVi
    ? [
        [`Báo cáo Doanh thu & Chi phí - MANGO TOUR (${periodLabel})`],
        ['Hạng mục', 'Chỉ tiêu báo cáo', 'Giá trị / Số tiền (KRW)', 'Ghi chú'],
        [
          'Thiết lập thuế',
          'Kỳ báo cáo',
          periodLabel,
          scope === 'monthly' ? 'Báo cáo tháng' : 'Quyết toán năm',
        ],
        [
          'Thiết lập thuế',
          'Phương pháp tính Thuế GTGT / VAT',
          vatBasisLabel,
          'tax_settings (id=1)',
        ],
        ['Thiết lập thuế', 'Thuế suất Thuế GTGT / VAT', `${taxSettings.vatRate}%`, ''],
        [
          'Thiết lập thuế',
          'Thuế suất Thuế TNDN dự kiến',
          `${taxSettings.incomeTaxRate}%`,
          'Áp dụng khi có lợi nhuận dương',
        ],
        [],
        [
          'Tổng hợp kết quả',
          'Doanh thu (Tổng doanh thu)',
          Math.round(summary.revenueKrw),
          `${reservations.length} tour`,
        ],
        ['Tổng hợp kết quả', 'Giá vốn (Tổng giá vốn tour)', Math.round(summary.totalCostKrw), ''],
        [
          'Tổng hợp kết quả',
          'Lợi nhuận gộp (Doanh thu - Giá vốn)',
          Math.round(summary.grossProfitKrw),
          '',
        ],
        [
          'Tổng hợp kết quả',
          'Giá tính thuế GTGT / VAT',
          Math.round(summary.vatTaxBaseKrw),
          vatBasisLabel,
        ],
        [
          'Tổng hợp kết quả',
          `Thuế GTGT / VAT (${taxSettings.vatRate}%)`,
          Math.round(summary.estimatedVatKrw),
          '',
        ],
        [
          'Tổng hợp kết quả',
          'Chi phí cố định (Chi phí quản lý)',
          Math.round(summary.fixedCostKrw),
          `${fixedCosts.length} khoản`,
        ],
        [
          'Tổng hợp kết quả',
          'Lợi nhuận trước thuế',
          Math.round(summary.preTaxProfitKrw),
          'Lợi nhuận gộp - Chi phí cố định - Thuế GTGT / VAT',
        ],
        [
          'Tổng hợp kết quả',
          `Thuế TNDN (${taxSettings.incomeTaxRate}%)`,
          Math.round(summary.estimatedIncomeTaxKrw),
          summary.preTaxProfitKrw > 0 ? 'Có lợi nhuận chịu thuế' : 'Không phát sinh thuế (Lỗ/Hòa vốn)',
        ],
        [
          'Tổng hợp kết quả',
          'Lợi nhuận sau thuế',
          Math.round(summary.afterTaxProfitKrw),
          `Tỷ suất lợi nhuận sau thuế ${summary.afterTaxMarginPercent.toFixed(1)}%`,
        ],
      ]
    : [
        [`[MANGO TOUR 세무사 제출용 신고 내역서 - ${periodLabel}]`],
        ['구분', '설정 및 요약 항목', '값 / 금액(KRW)', '비고'],
        ['세무 기준', '귀속 기간', periodLabel, scope === 'monthly' ? '월간 신고용' : '연간 결산용'],
        ['세무 기준', '부가가치세(VAT) 과세 기준', vatBasisLabel, 'tax_settings(id=1) 연동'],
        ['세무 기준', '적용 부가가치세율 (VAT)', `${taxSettings.vatRate}%`, ''],
        ['세무 기준', '예상 법인세 / 종합소득세율', `${taxSettings.incomeTaxRate}%`, '세전 영업이익 흑자 시 부과'],
        [],
        ['[세무 정산 요약]', '총 매출액 (KRW)', Math.round(summary.revenueKrw), `투어 ${reservations.length}건`],
        ['[세무 정산 요약]', '총 투어 매입원가 (KRW)', Math.round(summary.totalCostKrw), ''],
        ['[세무 정산 요약]', '매출총이익 / 여행사 마진 (KRW)', Math.round(summary.grossProfitKrw), '총 매출 - 매입원가'],
        ['[세무 정산 요약]', 'VAT 과세표준 금액 (KRW)', Math.round(summary.vatTaxBaseKrw), vatBasisLabel],
        ['[세무 정산 요약]', `예상 부가세 (VAT ${taxSettings.vatRate}%)`, Math.round(summary.estimatedVatKrw), '과세표준 × VAT 세율'],
        ['[세무 정산 요약]', '고정비(판관비) 합계 (KRW)', Math.round(summary.fixedCostKrw), `등록 ${fixedCosts.length}건`],
        ['[세무 정산 요약]', '세전 영업이익 (KRW)', Math.round(summary.preTaxProfitKrw), '매출총이익 - 고정비 - 예상 VAT'],
        [
          '[세무 정산 요약]',
          `예상 소득세 / 법인세 (${taxSettings.incomeTaxRate}%)`,
          Math.round(summary.estimatedIncomeTaxKrw),
          summary.preTaxProfitKrw > 0 ? '흑자 과세 적용' : '적자/손익분기 면제',
        ],
        [
          '[세무 정산 요약]',
          '최종 세후 당기순이익 (KRW)',
          Math.round(summary.afterTaxProfitKrw),
          `세후 순이익률 ${summary.afterTaxMarginPercent.toFixed(1)}%`,
        ],
      ];

  if (scope === 'annual' && Array.isArray(monthlyBuckets) && monthlyBuckets.length > 0) {
    lines.push([]);
    lines.push([
      isVi
        ? `Tổng hợp Doanh thu & Chi phí theo tháng (${periodLabel})`
        : `[${periodLabel} 월별 세무 정산 요약]`,
    ]);
    lines.push(
      isVi
        ? [
            'Tháng',
            'Doanh thu',
            'Giá vốn',
            'Lợi nhuận gộp',
            'Giá tính thuế VAT',
            `Thuế GTGT / VAT (${taxSettings.vatRate}%)`,
            'Chi phí cố định',
            'Lợi nhuận trước thuế',
            `Thuế TNDN (${taxSettings.incomeTaxRate}%)`,
            'Lợi nhuận sau thuế',
          ]
        : [
            '월',
            '매출(KRW)',
            '매입원가(KRW)',
            '마진(매출총이익)',
            'VAT 과세표준(KRW)',
            `예상 VAT (${taxSettings.vatRate}%)`,
            '고정비(KRW)',
            '세전 영업이익(KRW)',
            `예상 소득세/법인세 (${taxSettings.incomeTaxRate}%)`,
            '세후 순이익(KRW)',
          ]
    );
    monthlyBuckets.forEach((b) => {
      lines.push([
        isVi ? `Tháng ${b.month}` : `${b.month}월`,
        Math.round(b.revenueKrw),
        Math.round(b.totalCostKrw),
        Math.round(b.grossProfitKrw),
        Math.round(b.vatTaxBaseKrw),
        Math.round(b.estimatedVatKrw),
        Math.round(b.fixedCostKrw),
        Math.round(b.preTaxProfitKrw),
        Math.round(b.estimatedIncomeTaxKrw),
        Math.round(b.afterTaxProfitKrw),
      ]);
    });
    lines.push([
      isVi ? 'Tổng cả năm' : '연간 합계',
      Math.round(summary.revenueKrw),
      Math.round(summary.totalCostKrw),
      Math.round(summary.grossProfitKrw),
      Math.round(summary.vatTaxBaseKrw),
      Math.round(summary.estimatedVatKrw),
      Math.round(summary.fixedCostKrw),
      Math.round(summary.preTaxProfitKrw),
      Math.round(summary.estimatedIncomeTaxKrw),
      Math.round(summary.afterTaxProfitKrw),
    ]);
  }

  lines.push([]);
  lines.push([
    isVi
      ? `Chi tiết Doanh thu, Giá vốn & Thuế GTGT / VAT theo từng Tour (${periodLabel})`
      : `[${periodLabel} 건별 매출 · 매입원가 · 과세표준 · 예상 VAT 명세]`,
  ]);
  lines.push(
    isVi
      ? [
          'Mã tour',
          'Trạng thái',
          'Ngày khởi hành',
          'Ngày kết thúc',
          'Khách hàng',
          'Số khách',
          'Tên tour / Sản phẩm',
          'Doanh thu',
          'Giá vốn',
          'Lợi nhuận gộp',
          'Giá tính thuế VAT',
          `Thuế GTGT / VAT (${taxSettings.vatRate}%)`,
          'Số hóa đơn VAT',
          'Tình trạng thanh toán',
        ]
      : [
          '예약코드',
          '진행상태',
          '출발일',
          '종료일',
          '고객명',
          '인원(명)',
          '상품명',
          '매출(KRW)',
          '매입원가(KRW)',
          '마진(매출-원가)',
          'VAT 과세표준(KRW)',
          `예상 VAT (${taxSettings.vatRate}%)`,
          '매출 인보이스번호',
          '수금상태',
        ]
  );

  if (reservations.length === 0) {
    lines.push([isVi ? 'Không có dữ liệu tour trong kỳ' : '해당 기간 건별 투어 내역 없음']);
  } else {
    let sumRev = 0;
    let sumCost = 0;
    let sumMargin = 0;
    let sumVatBase = 0;
    let sumEstVat = 0;

    reservations.forEach((res) => {
      const krwRate = Number(res.exchangeRate) > 0 ? Number(res.exchangeRate) : DEFAULT_KRW_RATE;
      const effectiveStatus = resolveEffectiveBookingStatus(res);
      const cancelled = isBookingCancelled(res);

      let revKrw = 0;
      let costKrw = 0;
      let paymentStatus = isVi ? 'Đã hủy' : '예약취소';

      if (cancelled) {
        revKrw = Math.max(0, Number(res.cancelFeeRevenueKrw) || 0);
        costKrw = Math.max(0, Number(res.cancelPenaltyCostKrw) || 0);
      } else {
        revKrw =
          Number(res.totalPriceKrw) || Math.round((Number(res.totalPriceUsd) || 0) * krwRate);
        const fin = calculateReservationFinance(res);
        costKrw = fin.totalCostKrw;
        const rec = calculateReservationReceivable(res);
        if (rec.unpaidKrw <= 0) {
          paymentStatus = isVi ? 'Đã thanh toán đủ' : '완납';
        } else if (!res.depositPaid && !res.balancePaid) {
          paymentStatus = isVi ? 'Chưa thanh toán' : '전액 미수금';
        } else {
          paymentStatus = isVi ? 'Thanh toán một phần' : '부분/잔금 미수금';
        }
      }

      const marginKrw = revKrw - costKrw;
      const vatBaseKrw =
        taxSettings.vatBasis === 'revenue' ? Math.max(0, revKrw) : Math.max(0, marginKrw);
      const estVatKrw = Math.round(vatBaseKrw * ((Number(taxSettings.vatRate) || 0) / 100));

      sumRev += revKrw;
      sumCost += costKrw;
      sumMargin += marginKrw;
      sumVatBase += vatBaseKrw;
      sumEstVat += estVatKrw;

      lines.push([
        res.bookingCode || '',
        isVi ? translateBookingStatusVi(effectiveStatus) : effectiveStatus,
        res.startDate || '',
        res.endDate || '',
        res.customerName || '',
        Number(res.customerCount) || 0,
        res.productName || '',
        Math.round(revKrw),
        Math.round(costKrw),
        Math.round(marginKrw),
        Math.round(vatBaseKrw),
        Math.round(estVatKrw),
        (res.salesInvoiceNo || '').trim() || '-',
        paymentStatus,
      ]);
    });

    lines.push([
      isVi ? 'Tổng cộng theo tour' : '건별 합계',
      '',
      '',
      '',
      '',
      reservations.reduce((acc, r) => acc + (Number(r.customerCount) || 0), 0),
      isVi ? `${reservations.length} tour` : `총 ${reservations.length}건`,
      Math.round(sumRev),
      Math.round(sumCost),
      Math.round(sumMargin),
      Math.round(sumVatBase),
      Math.round(sumEstVat),
      '',
      '',
    ]);
  }

  // Tour cost items detailed breakdown (category mapped for Vietnamese accountants)
  lines.push([]);
  lines.push([
    isVi
      ? `Chi tiết Giá vốn theo hạng mục chi phí (${periodLabel})`
      : `[${periodLabel} 투어 원가 항목별 지출 명세]`,
  ]);
  lines.push(
    isVi
      ? [
          'Mã tour',
          'Ngày khởi hành',
          'Ngày phát sinh',
          'Khách hàng',
          'Hạng mục chi phí',
          'Nội dung chi tiết',
          'Nguyên tệ',
          'Số tiền nguyên tệ',
          'Giá vốn (KRW)',
          'Phương thức thanh toán',
          'Hóa đơn GTGT',
          'Số hóa đơn',
          'Ghi chú',
        ]
      : [
          '예약코드',
          '출발일',
          '진행일',
          '고객명',
          '원가 카테고리',
          '세부 지출 항목',
          '통화',
          '원래 금액',
          '원화 환산(KRW)',
          '결제수단',
          '세금계산서 여부',
          '인보이스 번호',
          '비고',
        ]
  );

  let costDetailCount = 0;
  let costDetailTotalKrw = 0;
  reservations.forEach((res) => {
    if (isBookingCancelled(res)) return;
    const krwRate = Number(res.exchangeRate) > 0 ? Number(res.exchangeRate) : DEFAULT_KRW_RATE;
    const vndRate =
      Number(res.vndExchangeRate) > 0 ? Number(res.vndExchangeRate) : DEFAULT_VND_RATE;
    const costs = Array.isArray(res.costItems) ? res.costItems : [];

    costs.forEach((cost) => {
      if (!cost) return;
      const currency = getCostItemCurrency(cost);
      const orig = getCostItemOriginalAmount(cost);
      const conv = convertCostAmount(orig, currency, krwRate, vndRate);
      costDetailCount += 1;
      costDetailTotalKrw += conv.costKrw;

      lines.push([
        res.bookingCode || '',
        res.startDate || '',
        cost.serviceDate || res.startDate || '',
        res.customerName || '',
        isVi ? translateCostCategoryVi(cost.category) : cost.category || '기타',
        cost.title || '',
        currency,
        orig,
        Math.round(conv.costKrw),
        isVi ? translatePaymentMethodVi(cost.paymentMethod) : cost.paymentMethod || '기타',
        isVi
          ? cost.hasVatInvoice
            ? 'Đã nhận HĐ'
            : 'Chưa có HĐ'
          : cost.hasVatInvoice
            ? '수취완료'
            : '미수취',
        (cost.invoiceNo || '').trim() || '-',
        cost.note || '',
      ]);
    });
  });

  if (costDetailCount === 0) {
    lines.push([
      isVi ? 'Không có hạng mục giá vốn chi tiết trong kỳ' : '해당 기간 투어 원가 세부 항목 없음',
    ]);
  } else {
    lines.push([
      isVi ? 'Tổng giá vốn chi tiết' : '원가 세부 합계',
      '',
      '',
      '',
      '',
      isVi ? `${costDetailCount} khoản` : `총 ${costDetailCount}건`,
      '',
      '',
      Math.round(costDetailTotalKrw),
      '',
      '',
      '',
      '',
    ]);
  }

  lines.push([]);
  lines.push([
    isVi
      ? `Chi tiết Chi phí cố định (${periodLabel})`
      : `[${periodLabel} 고정비(판관비) 내역]`,
  ]);
  lines.push(
    isVi
      ? [
          'Kỳ tháng',
          'Loại chi phí cố định',
          'Nội dung chi phí',
          'Chi phí cố định (KRW)',
          'Phương thức thanh toán',
          'Hóa đơn GTGT',
          'Số hóa đơn',
          'Thuế suất VAT (%)',
          'Ghi chú',
        ]
      : [
          '귀속월',
          '항목 구분',
          '세부 항목명',
          '금액(KRW)',
          '결제수단',
          '세금계산서 여부',
          '인보이스 번호',
          'VAT(%)',
          '비고',
        ]
  );

  if (fixedCosts.length === 0) {
    lines.push([isVi ? 'Không có chi phí cố định trong kỳ' : '해당 기간 고정비 내역 없음']);
  } else {
    fixedCosts.forEach((fc) => {
      lines.push([
        fc.yearMonth || '',
        isVi ? translateFixedCostCategoryVi(fc.category) : fc.category || '',
        fc.title || fc.category || '',
        Math.round(Number(fc.amountKrw) || 0),
        isVi
          ? translatePaymentMethodVi(fc.paymentMethod || '법인계좌이체')
          : fc.paymentMethod || '법인계좌이체',
        isVi
          ? fc.hasVatInvoice
            ? 'Đã nhận HĐ'
            : 'Chưa có HĐ'
          : fc.hasVatInvoice
            ? '수취완료'
            : '미수취',
        fc.invoiceNo || '-',
        Number(fc.vatRate) || 0,
        fc.note || '',
      ]);
    });
    lines.push([
      isVi ? 'Tổng Chi phí cố định' : '고정비 합계',
      '',
      isVi ? `${fixedCosts.length} khoản` : `총 ${fixedCosts.length}건`,
      Math.round(
        fixedCosts.reduce((acc, item) => acc + (Number(item?.amountKrw) || 0), 0)
      ),
      '',
      '',
      '',
      '',
      '',
    ]);
  }

  // Issued Sales Tax Invoices Register (tax_invoices)
  const safeTaxInvoices = Array.isArray(taxInvoices) ? taxInvoices : [];
  lines.push([]);
  lines.push([
    isVi
      ? `Bảng kê Hóa đơn đầu ra (${periodLabel})`
      : `[${periodLabel} 세금계산서 발행 대장]`,
  ]);
  lines.push(
    isVi
      ? [
          'Ngày lập HĐ',
          'Số hóa đơn',
          'Đơn vị mua hàng',
          'Mã số thuế',
          'Tên hàng hóa, dịch vụ',
          'Nguyên tệ',
          'Tiền chưa thuế',
          'Thuế GTGT',
          'Tổng tiền thanh toán',
          'Ghi chú',
        ]
      : [
          '발행일',
          '세금계산서 번호',
          '공급받는자(법인명)',
          '사업자번호(MST)',
          '품목명',
          '통화',
          '공급가액',
          '부가세(VAT)',
          '합계금액',
          '비고',
        ]
  );

  if (safeTaxInvoices.length === 0) {
    lines.push([
      isVi ? 'Không có hóa đơn đầu ra trong kỳ' : '해당 기간 세금계산서 발행 내역 없음',
    ]);
  } else {
    const totalsByCurrency: Record<CostCurrency, { supply: number; vat: number; total: number }> = {
      VND: { supply: 0, vat: 0, total: 0 },
      KRW: { supply: 0, vat: 0, total: 0 },
      USD: { supply: 0, vat: 0, total: 0 },
    };

    safeTaxInvoices.forEach((inv) => {
      const cur: CostCurrency = inv.currency || 'VND';
      const supply = Number(inv.supplyAmount) || 0;
      const vat = Number(inv.vatAmount) || 0;
      const total = Number(inv.totalAmount) || 0;
      totalsByCurrency[cur].supply += supply;
      totalsByCurrency[cur].vat += vat;
      totalsByCurrency[cur].total += total;

      lines.push([
        inv.issueDate || '',
        inv.invoiceNumber || '-',
        inv.clientCompany || '',
        inv.taxCode || '-',
        inv.itemDescription || '',
        cur,
        supply,
        vat,
        total,
        inv.memo || '',
      ]);
    });

    (['VND', 'KRW', 'USD'] as const).forEach((cur) => {
      const bucket = totalsByCurrency[cur];
      if (bucket.supply === 0 && bucket.vat === 0 && bucket.total === 0) return;
      lines.push([
        isVi ? `Tổng cộng (${cur})` : `통화별 합계 (${cur})`,
        '',
        '',
        '',
        isVi ? `${safeTaxInvoices.length} hóa đơn` : `총 ${safeTaxInvoices.length}건 중`,
        cur,
        bucket.supply,
        bucket.vat,
        bucket.total,
        '',
      ]);
    });
  }

  const csvContent =
    '\uFEFF' + lines.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = isVi
    ? `MangoTour_KeToan_VN_${periodKey}.csv`
    : `MangoTour_Tax_KR_${periodKey}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

