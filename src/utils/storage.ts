import type {
  AuthUser,
  BookingStatus,
  CostCurrency,
  CostItem,
  ExcelSheetRow,
  MonthlyFixedCost,
  Reservation,
  StaffAccount,
  UserRole,
} from '../types/erp';
import { INITIAL_RESERVATIONS } from './sampleData';

export const DEFAULT_KRW_RATE = 1400;
export const DEFAULT_VND_RATE = 25400;

export function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeBookingStatus(rawStatus: unknown): BookingStatus {
  const s = String(rawStatus || '').trim();
  if (s === '견적대기' || s === '상담중') return '견적대기';
  if (s === '행사완료' || s === '완료') return '행사완료';
  if (s === '예약취소' || s === '취소') return '예약취소';
  if (s === '예약확정' || s === '진행중') return '예약확정';
  return '예약확정';
}

export function resolveEffectiveBookingStatus(
  res: { status?: unknown; endDate?: string } | null | undefined,
  todayIso: string = getLocalTodayIso()
): BookingStatus {
  const normalized = normalizeBookingStatus(res?.status);
  if (
    normalized === '예약확정' &&
    typeof res?.endDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(res.endDate) &&
    res.endDate < todayIso
  ) {
    return '행사완료';
  }
  return normalized;
}

export function isBookingCancelled(
  res: { status?: unknown; endDate?: string } | null | undefined
): boolean {
  return normalizeBookingStatus(res?.status) === '예약취소';
}

const RESERVATIONS_KEY = 'mango_tour_erp_reservations_v1';
const AUTH_KEY = 'mango_tour_erp_auth_v1';
const STAFF_ACCOUNTS_KEY = 'mango_tour_erp_staff_v1';
const EXCEL_SHEET_KEY = 'mango_tour_erp_excel_sheet_v1';
const FIXED_COSTS_KEY = 'mango_tour_erp_monthly_fixed_costs_v1';

export const DEFAULT_STAFF_ACCOUNTS: StaffAccount[] = [
  {
    id: 'staff-default-1',
    username: 'staff',
    password: '1234',
    displayName: '오퍼레이터',
    fullName: '오퍼레이터',
    role: 'staff',
    isActive: true,
    position: '일반 사무',
    phone: '010-2345-6789',
    createdAt: '2026-11-01T00:00:00.000Z',
  },
];

export const INITIAL_EXCEL_SHEET_ROWS: ExcelSheetRow[] = [
  {
    id: 'xl-1',
    date: '2026-11-26',
    category: '골프장 선납',
    customerOrVendor: '떤선녓 CC',
    description: '11~12월 티타임 디파짓 예치금',
    incomeUsd: 0,
    expenseUsd: 1500,
    paymentMethod: '현지 계좌이체',
    status: '완료',
    note: '바우처 정산 시 차감',
  },
  {
    id: 'xl-2',
    date: '2026-11-26',
    category: '차량 계약',
    customerOrVendor: '사이공 VIP 리무진',
    description: '9인승 솔라티 11월 3주차 정산',
    incomeUsd: 0,
    expenseUsd: 680,
    paymentMethod: '현금(VND 환산)',
    status: '완료',
    note: '기사 팁 별도',
  },
  {
    id: 'xl-3',
    date: '2026-11-27',
    category: '추가 옵션',
    customerOrVendor: '이정민 고객님',
    description: '현지 시내 디너 크루즈 추가 결제',
    incomeUsd: 320,
    expenseUsd: 210,
    paymentMethod: '신용카드',
    status: '완료',
    note: '4인 기준',
  },
  {
    id: 'xl-4',
    date: '2026-11-28',
    category: '가이드비',
    customerOrVendor: '김도현 가이드',
    description: '최성우팀 4박5일 전담 가이드 선지급',
    incomeUsd: 0,
    expenseUsd: 250,
    paymentMethod: '현지 계좌이체',
    status: '대기',
    note: '투어 종료 후 잔액 정산',
  },
];

export function loadReservations(): Reservation[] {
  try {
    const raw = localStorage.getItem(RESERVATIONS_KEY);
    if (!raw) {
      localStorage.setItem(RESERVATIONS_KEY, JSON.stringify(INITIAL_RESERVATIONS));
      return INITIAL_RESERVATIONS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : INITIAL_RESERVATIONS;
  } catch {
    return INITIAL_RESERVATIONS;
  }
}

export function saveReservations(reservations: Reservation[]): void {
  localStorage.setItem(RESERVATIONS_KEY, JSON.stringify(reservations));
}

export function loadStaffAccounts(): StaffAccount[] {
  try {
    const raw = localStorage.getItem(STAFF_ACCOUNTS_KEY);
    if (!raw) {
      localStorage.setItem(STAFF_ACCOUNTS_KEY, JSON.stringify(DEFAULT_STAFF_ACCOUNTS));
      return DEFAULT_STAFF_ACCOUNTS;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_STAFF_ACCOUNTS;
    return parsed.map((item) => {
      const roleRaw = String((item as Partial<StaffAccount>)?.role || '').toLowerCase();
      const role: UserRole =
        roleRaw === 'admin' || roleRaw === 'staff' || roleRaw === 'guide' || roleRaw === 'accountant'
          ? roleRaw
          : 'staff';
      const displayName = String(
        (item as Partial<StaffAccount>)?.fullName ||
          (item as Partial<StaffAccount>)?.displayName ||
          (item as Partial<StaffAccount>)?.username ||
          '직원'
      );
      return {
        ...(item as StaffAccount),
        displayName,
        fullName: displayName,
        role,
        isActive: (item as Partial<StaffAccount>)?.isActive !== false,
        position: String((item as Partial<StaffAccount>)?.position || ''),
      };
    });
  } catch {
    return DEFAULT_STAFF_ACCOUNTS;
  }
}

export function saveStaffAccounts(accounts: StaffAccount[]): void {
  localStorage.setItem(STAFF_ACCOUNTS_KEY, JSON.stringify(accounts));
}

export function loadExcelSheetRows(): ExcelSheetRow[] {
  try {
    const raw = localStorage.getItem(EXCEL_SHEET_KEY);
    if (!raw) {
      localStorage.setItem(EXCEL_SHEET_KEY, JSON.stringify(INITIAL_EXCEL_SHEET_ROWS));
      return INITIAL_EXCEL_SHEET_ROWS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : INITIAL_EXCEL_SHEET_ROWS;
  } catch {
    return INITIAL_EXCEL_SHEET_ROWS;
  }
}

export function saveExcelSheetRows(rows: ExcelSheetRow[]): void {
  localStorage.setItem(EXCEL_SHEET_KEY, JSON.stringify(rows));
}

export function loadAuthUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthUser>;
    if (!parsed || !parsed.username) return null;
    const roleRaw = String(parsed.role || '').toLowerCase();
    const role: UserRole =
      roleRaw === 'admin' || roleRaw === 'staff' || roleRaw === 'guide' || roleRaw === 'accountant'
        ? roleRaw
        : 'staff';
    const fullName = String(parsed.fullName || parsed.displayName || parsed.username);
    return {
      id: parsed.id,
      username: String(parsed.username),
      role,
      displayName: fullName,
      fullName,
    };
  } catch {
    return null;
  }
}

export function saveAuthUser(user: AuthUser | null): void {
  if (!user) {
    localStorage.removeItem(AUTH_KEY);
  } else {
    localStorage.setItem(AUTH_KEY, JSON.stringify(user));
  }
}

export function formatUsd(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const hasCents = Math.abs(safe - Math.round(safe)) >= 0.005;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  }).format(safe);
}

export function formatKrw(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${new Intl.NumberFormat('ko-KR').format(Math.round(safe))}원`;
}

export function convertCostAmount(
  amount: number,
  currency: CostCurrency,
  krwPerUsd: number,
  vndPerUsd: number
): { costUsd: number; costKrw: number } {
  const safeAmount = Number.isFinite(amount) && amount >= 0 ? amount : 0;
  const safeKrwRate = Number.isFinite(krwPerUsd) && krwPerUsd > 0 ? krwPerUsd : DEFAULT_KRW_RATE;
  const safeVndRate = Number.isFinite(vndPerUsd) && vndPerUsd > 0 ? vndPerUsd : DEFAULT_VND_RATE;

  if (currency === 'VND') {
    const usd = safeAmount / safeVndRate;
    return {
      costUsd: Number(usd.toFixed(2)),
      costKrw: Math.round(usd * safeKrwRate),
    };
  }

  if (currency === 'KRW') {
    const usd = safeAmount / safeKrwRate;
    return {
      costUsd: Number(usd.toFixed(2)),
      costKrw: Math.round(safeAmount),
    };
  }

  return {
    costUsd: Number(safeAmount.toFixed(2)),
    costKrw: Math.round(safeAmount * safeKrwRate),
  };
}

export function getCostItemCurrency(item: Partial<CostItem> | null | undefined): CostCurrency {
  if (item?.currency === 'VND' || item?.currency === 'KRW') {
    return item.currency;
  }
  return 'USD';
}

export function getCostItemOriginalAmount(item: Partial<CostItem> | null | undefined): number {
  const currency = getCostItemCurrency(item);
  if (typeof item?.originalAmount === 'number' && Number.isFinite(item.originalAmount)) {
    return item.originalAmount;
  }
  if (currency === 'KRW') {
    return Number(item?.costKrw) || 0;
  }
  return Number(item?.costUsd) || 0;
}

export function recalculateCostItemsWithRates(
  costItems: CostItem[],
  krwPerUsd: number,
  vndPerUsd: number
): CostItem[] {
  const safeItems = Array.isArray(costItems) ? costItems : [];
  return safeItems.map((item) => {
    const currency = getCostItemCurrency(item);
    const originalAmount = getCostItemOriginalAmount(item);
    const { costUsd, costKrw } = convertCostAmount(originalAmount, currency, krwPerUsd, vndPerUsd);
    return {
      ...item,
      currency,
      originalAmount,
      costUsd,
      costKrw,
    };
  });
}

export function calculateReservationFinance(res: Reservation) {
  const costItems = Array.isArray(res?.costItems) ? res.costItems : [];
  const krwRate = Number(res?.exchangeRate) > 0 ? Number(res.exchangeRate) : DEFAULT_KRW_RATE;
  const vndRate = Number(res?.vndExchangeRate) > 0 ? Number(res.vndExchangeRate) : DEFAULT_VND_RATE;

  let totalCostUsd = 0;
  let totalCostKrw = 0;
  costItems.forEach((item) => {
    if (!item) return;
    if (item.currency && typeof item.originalAmount === 'number' && Number.isFinite(item.originalAmount)) {
      const converted = convertCostAmount(item.originalAmount, item.currency, krwRate, vndRate);
      totalCostUsd += converted.costUsd;
      totalCostKrw += converted.costKrw;
    } else {
      totalCostUsd += Number(item.costUsd) || 0;
      totalCostKrw += Number(item.costKrw) || 0;
    }
  });

  const totalPriceUsd = Number(res?.totalPriceUsd) || 0;
  const totalPriceKrw = Number(res?.totalPriceKrw) || Math.round(totalPriceUsd * krwRate);
  const netProfitUsd = totalPriceUsd - totalCostUsd;
  const netProfitKrw = totalPriceKrw - totalCostKrw;
  const marginPercent = totalPriceKrw > 0 ? (netProfitKrw / totalPriceKrw) * 100 : 0;
  const isUnpaid = !res?.depositPaid || !res?.balancePaid;
  const paidCostCount = costItems.filter((c) => Boolean(c?.paid)).length;

  return {
    totalCostUsd: Number(totalCostUsd.toFixed(2)),
    totalCostKrw,
    netProfitUsd: Number(netProfitUsd.toFixed(2)),
    netProfitKrw,
    marginPercent,
    isUnpaid,
    paidCostCount,
    totalCostCount: costItems.length,
  };
}

function escapeCsvCell(value: string | number | boolean): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportReservationsToCsv(reservations: Reservation[], role: UserRole): void {
  const isAdmin = role === 'admin';
  const safeReservations = Array.isArray(reservations) ? reservations : [];
  const headers = isAdmin
    ? [
        '예약코드',
        '진행상태',
        '고객명',
        '총인원',
        '여행지',
        '상품명',
        '출발일',
        '종료일',
        '담당자',
        '총매출(USD)',
        '총매출(KRW)',
        '총원가(USD)',
        '순수익(USD)',
        '마진율(%)',
        '계약금입금',
        '잔금입금',
      ]
    : ['예약코드', '진행상태', '고객명', '총인원', '여행지', '상품명', '출발일', '종료일', '담당자', '일정수'];

  const rows = safeReservations.map((r) => {
    const scheduleCount = Array.isArray(r?.scheduleItems) ? r.scheduleItems.length : 0;
    const effectiveStatus = resolveEffectiveBookingStatus(r);
    if (!isAdmin) {
      return [
        r.bookingCode || '',
        effectiveStatus,
        r.customerName || '',
        r.customerCount || 0,
        r.destination || '',
        r.productName || '',
        r.startDate || '',
        r.endDate || '',
        r.managerName || '',
        scheduleCount,
      ];
    }
    const fin = calculateReservationFinance(r);
    return [
      r.bookingCode || '',
      effectiveStatus,
      r.customerName || '',
      r.customerCount || 0,
      r.destination || '',
      r.productName || '',
      r.startDate || '',
      r.endDate || '',
      r.managerName || '',
      r.totalPriceUsd || 0,
      r.totalPriceKrw || 0,
      fin.totalCostUsd,
      fin.netProfitUsd,
      fin.marginPercent.toFixed(1),
      r.depositPaid ? '완료' : '미입금',
      r.balancePaid ? '완료' : '미입금',
    ];
  });

  const csvContent =
    '\uFEFF' +
    [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `MANGOTOUR_ERP_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportCustomSheetToCsv(rows: ExcelSheetRow[]): void {
  const headers = ['날짜', '구분', '거래처/고객', '세부내역', '수입(USD)', '지출(USD)', '결제수단', '상태', '비고'];
  const csvRows = rows.map((r) => [
    r.date,
    r.category,
    r.customerOrVendor,
    r.description,
    r.incomeUsd,
    r.expenseUsd,
    r.paymentMethod,
    r.status,
    r.note,
  ]);
  const csvContent =
    '\uFEFF' +
    [headers, ...csvRows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `MANGOTOUR_SHEET_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function loadMonthlyFixedCosts(): MonthlyFixedCost[] {
  try {
    const raw = localStorage.getItem(FIXED_COSTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MonthlyFixedCost[]) : [];
  } catch {
    return [];
  }
}

export function saveMonthlyFixedCosts(items: MonthlyFixedCost[]): void {
  localStorage.setItem(FIXED_COSTS_KEY, JSON.stringify(items));
}

export function calculateReservationReceivable(res: Reservation): {
  unpaidUsd: number;
  unpaidKrw: number;
} {
  const krwRate = Number(res?.exchangeRate) > 0 ? Number(res.exchangeRate) : DEFAULT_KRW_RATE;
  const totalUsd = Number(res?.totalPriceUsd) || 0;
  const totalKrw = Number(res?.totalPriceKrw) || Math.round(totalUsd * krwRate);
  const depositUsd = Number(res?.depositAmountUsd) || Math.round(totalUsd * 0.3);
  const balanceUsd = Number(res?.balanceAmountUsd) || Math.max(0, totalUsd - depositUsd);

  if (res?.depositPaid && res?.balancePaid) {
    return { unpaidUsd: 0, unpaidKrw: 0 };
  }
  if (!res?.depositPaid && !res?.balancePaid) {
    return { unpaidUsd: totalUsd, unpaidKrw: totalKrw };
  }
  if (!res?.depositPaid && res?.balancePaid) {
    return { unpaidUsd: depositUsd, unpaidKrw: Math.round(depositUsd * krwRate) };
  }
  const depositKrw = Math.round(depositUsd * krwRate);
  return {
    unpaidUsd: balanceUsd,
    unpaidKrw: Math.max(0, totalKrw - depositKrw) || Math.round(balanceUsd * krwRate),
  };
}

export function exportAnnualPnlToCsv(
  year: number,
  rows: Array<{ label: string; values: Array<string | number>; annual: string | number }>
): void {
  const headers = [
    '손익 항목',
    '1월',
    '2월',
    '3월',
    '4월',
    '5월',
    '6월',
    '7월',
    '8월',
    '9월',
    '10월',
    '11월',
    '12월',
    `${year}년 연간 누적`,
  ];
  const csvRows = rows.map((r) => [r.label, ...r.values, r.annual]);
  const csvContent =
    '\uFEFF' +
    [headers, ...csvRows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `MANGOTOUR_PNL_${year}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface MonthlySettlementCsvTourRow {
  bookingCode: string;
  status: string;
  customerName: string;
  customerCount: number;
  productName: string;
  startDate: string;
  endDate: string;
  managerName: string;
  revenueKrw: number;
  costKrw: number;
  netProfitKrw: number;
  marginPercent: number | null;
  paymentStatus: string;
  unpaidReceivableKrw: number;
  unpaidPayableKrw: number;
}

export interface MonthlySettlementCsvSummary {
  totalRevenueKrw: number;
  totalRevenueUsd: number;
  totalCostKrw: number;
  totalCostUsd: number;
  grossProfitKrw: number;
  totalFixedCostKrw: number;
  operatingProfitKrw: number;
  netMarginPercent: number;
  unpaidReceivableKrw: number;
  unpaidPayableKrw: number;
}

export function exportMonthlySettlementToCsv(
  yearMonth: string,
  summary: MonthlySettlementCsvSummary,
  tours: MonthlySettlementCsvTourRow[],
  fixedCosts: MonthlyFixedCost[]
): void {
  const [yStr, mStr] = yearMonth.split('-');
  const monthLabel = yStr && mStr ? `${yStr}년 ${Number(mStr)}월` : yearMonth;
  const tourGrossMargin =
    summary.totalRevenueKrw > 0
      ? `${((summary.grossProfitKrw / summary.totalRevenueKrw) * 100).toFixed(1)}%`
      : '-';

  const totalPax = tours.reduce((acc, t) => acc + (Number(t.customerCount) || 0), 0);

  const lines: Array<Array<string | number | boolean>> = [
    [`[${monthLabel} 월간 정산 요약]`],
    ['항목', '금액(KRW)', '비고'],
    [
      '총 매출액 (KRW)',
      Math.round(summary.totalRevenueKrw),
      `USD 환산: $${summary.totalRevenueUsd.toFixed(2)} / 투어 ${tours.length}건`,
    ],
    [
      '총 투어 매입원가 (KRW)',
      Math.round(summary.totalCostKrw),
      `USD 환산: $${summary.totalCostUsd.toFixed(2)}`,
    ],
    ['매출총이익 (KRW)', Math.round(summary.grossProfitKrw), '총 매출 - 총 매입원가'],
    [
      '월간 고정비 합계 (KRW)',
      Math.round(summary.totalFixedCostKrw),
      `판관비 ${fixedCosts.length}건`,
    ],
    [
      '최종 영업이익 (KRW)',
      Math.round(summary.operatingProfitKrw),
      `영업이익률 ${summary.netMarginPercent.toFixed(1)}%`,
    ],
    ['미수금 합계 (KRW)', Math.round(summary.unpaidReceivableKrw), '고객 미입금 잔액'],
    ['미지급 원가 합계 (KRW)', Math.round(summary.unpaidPayableKrw), '거래처 미지급 원가'],
    [],
    [`[${monthLabel} 투어별 매출·매입·순수익 내역]`],
    [
      '예약코드',
      '진행상태',
      '고객명',
      '인원(명)',
      '상품명',
      '출발일',
      '종료일',
      '담당자',
      '매출(KRW)',
      '매입원가(KRW)',
      '순수익(KRW)',
      '마진율(%)',
      '수금상태',
      '미수금(KRW)',
      '미지급원가(KRW)',
    ],
  ];

  if (tours.length === 0) {
    lines.push(['해당 월 투어 내역 없음']);
  } else {
    tours.forEach((t) => {
      lines.push([
        t.bookingCode,
        t.status,
        t.customerName,
        t.customerCount,
        t.productName,
        t.startDate,
        t.endDate,
        t.managerName,
        Math.round(t.revenueKrw),
        Math.round(t.costKrw),
        Math.round(t.netProfitKrw),
        t.marginPercent !== null ? `${t.marginPercent.toFixed(1)}%` : '-',
        t.paymentStatus,
        Math.round(t.unpaidReceivableKrw),
        Math.round(t.unpaidPayableKrw),
      ]);
    });
    lines.push([
      '투어 소계',
      '',
      '',
      totalPax,
      `총 ${tours.length}건`,
      '',
      '',
      '',
      Math.round(summary.totalRevenueKrw),
      Math.round(summary.totalCostKrw),
      Math.round(summary.grossProfitKrw),
      tourGrossMargin,
      '',
      Math.round(summary.unpaidReceivableKrw),
      Math.round(summary.unpaidPayableKrw),
    ]);
  }

  lines.push([]);
  lines.push([`[${monthLabel} 월간 고정비(판관비) 내역]`]);
  lines.push([
    '구분',
    '세부 항목명',
    '금액(KRW)',
    '결제수단',
    '세금계산서 여부',
    '인보이스 번호',
    'VAT(%)',
    '비고',
  ]);

  if (fixedCosts.length === 0) {
    lines.push(['해당 월 고정비 내역 없음']);
  } else {
    fixedCosts.forEach((fc) => {
      lines.push([
        fc.category || '',
        fc.title || fc.category || '',
        Math.round(Number(fc.amountKrw) || 0),
        fc.paymentMethod || '법인계좌이체',
        fc.hasVatInvoice ? '수취' : '미수취',
        fc.invoiceNo || '',
        Number(fc.vatRate) || 0,
        fc.note || '',
      ]);
    });
    lines.push([
      '고정비 합계',
      `총 ${fixedCosts.length}건`,
      Math.round(summary.totalFixedCostKrw),
      '',
      '',
      '',
      '',
      '',
    ]);
  }

  const csvContent =
    '\uFEFF' + lines.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `MANGOTOUR_SETTLEMENT_${yearMonth}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportBackupJson(reservations: Reservation[]): void {
  const payload = {
    app: 'MANGO TOUR ERP',
    exportedAt: new Date().toISOString(),
    version: 1,
    reservations,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `MANGOTOUR_BACKUP_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

