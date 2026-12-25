export type UserRole = 'admin' | 'staff' | 'guide' | 'accountant';

export interface AuthUser {
  id?: string;
  username: string;
  role: UserRole;
  displayName: string;
  fullName?: string;
}

export type ScheduleType = 'GOLF' | 'TOUR';
export type GolfBookingStatus = '대기' | '확정';
export const BOOKING_STATUSES = [
  '견적대기',
  '예약확정',
  '행사완료',
  '예약취소',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export const COST_CATEGORIES = [
  '숙박',
  '골프장',
  '차량',
  '가이드',
  '식사',
  '마사지/옵션',
  '여행/자유여행',
  '기타',
] as const;
export type CostCategory = (typeof COST_CATEGORIES)[number];
export type CostCurrency = 'USD' | 'VND' | 'KRW';

export const TAX_PAYMENT_METHODS = [
  '법인계좌이체',
  '법인카드',
  '현금',
  '기타',
] as const;
export type TaxPaymentMethod = (typeof TAX_PAYMENT_METHODS)[number];

export const VAT_RATES = [0, 8, 10] as const;
export type VatRate = (typeof VAT_RATES)[number];

export interface ReceiptImageAttachment {
  id: string;
  name: string;
  dataUrl: string;
  uploadedAt: string;
}

export interface ScheduleItem {
  id: string;
  date: string; // YYYY-MM-DD
  dayNumber: number;
  time: string;
  title: string;
  detail: string;
  type: ScheduleType;
  golfCourseName?: string;
  teeOffTime?: string;
  golfBookingStatus?: GolfBookingStatus;
  vehicleGuideNote?: string;
}

export interface RevenueItem {
  id: string;
  title: string;
  amountUsd: number;
  amountKrw: number;
  note?: string;
}

export interface CostItem {
  id: string;
  title: string;
  category: CostCategory;
  source: 'PDF포함' | '골프원가' | '직접추가';
  serviceDate?: string; // 실제 진행 날짜 YYYY-MM-DD
  currency?: CostCurrency;
  originalAmount?: number;
  costUsd: number;
  costKrw: number;
  paid: boolean;
  note?: string;
  hasVatInvoice?: boolean;
  invoiceNo?: string;
  paymentMethod?: TaxPaymentMethod;
  vatRate?: VatRate;
  receiptImages?: ReceiptImageAttachment[];
}

export interface Reservation {
  id: string;
  bookingCode: string;
  createdAt: string;
  customerName: string;
  customerCount: number;
  rawCustomerText: string;
  destination: string;
  productName: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  managerName: string;
  status: BookingStatus;
  cancelFeeRevenueKrw?: number;
  cancelPenaltyCostKrw?: number;
  salesInvoiceNo?: string;
  salesVatRate?: VatRate;
  totalPriceUsd: number;
  totalPriceKrw: number;
  exchangeRate: number;
  vndExchangeRate?: number;
  depositPaid: boolean;
  depositAmountUsd: number;
  balancePaid: boolean;
  balanceAmountUsd: number;
  revenueItems: RevenueItem[];
  costItems: CostItem[];
  scheduleItems: ScheduleItem[];
  duration?: string;
  inclusions?: string;
  exclusions?: string;
  memo?: string;
}

export interface ParsedQuoteResult {
  customerName: string;
  customerCount: number;
  rawCustomerText: string;
  destination: string;
  productName: string;
  startDate: string;
  endDate: string;
  managerName: string;
  totalPriceUsd: number;
  totalPriceKrw: number;
  exchangeRate: number;
  revenueItems: Array<{
    title: string;
    amountUsd: number;
    amountKrw: number;
    note?: string;
  }>;
  includedCostItems: Array<{
    title: string;
    category: string;
    serviceDate?: string;
    note?: string;
  }>;
  scheduleItems: Array<{
    date: string;
    dayNumber: number;
    time: string;
    title: string;
    detail: string;
    type: string;
    golfCourseName?: string;
    teeOffTime?: string;
  }>;
}

export interface StaffAccount {
  id: string;
  username: string;
  password: string;
  displayName: string;
  fullName?: string;
  role: UserRole;
  isActive: boolean;
  position: string;
  phone?: string;
  createdAt: string;
}

export interface ExcelSheetRow {
  id: string;
  date: string;
  category: string;
  customerOrVendor: string;
  description: string;
  incomeUsd: number;
  expenseUsd: number;
  paymentMethod: string;
  status: '완료' | '대기' | '보류';
  note: string;
}

export const FIXED_COST_CATEGORIES = [
  '직원 급여',
  '사무실 임대료',
  '마케팅/광고비',
  '통신/운영비',
  '기타',
] as const;
export type FixedCostCategory = (typeof FIXED_COST_CATEGORIES)[number];

export interface MonthlyFixedCost {
  id: string;
  yearMonth: string; // YYYY-MM
  category: FixedCostCategory;
  title: string;
  currency: CostCurrency;
  originalAmount: number;
  amountKrw: number;
  note?: string;
  hasVatInvoice?: boolean;
  invoiceNo?: string;
  paymentMethod?: TaxPaymentMethod;
  vatRate?: VatRate;
  receiptImages?: ReceiptImageAttachment[];
}

export const MASTER_PRICE_REGIONS = [
  '호치민',
  '붕따우',
  '무이네',
  '나트랑',
  '달랏',
] as const;
export type MasterPriceRegion = (typeof MASTER_PRICE_REGIONS)[number];

export interface MasterPrice {
  id: string;
  createdAt?: string;
  region?: string;
  category: CostCategory;
  keyword: string;
  vendorName?: string;
  weekdayPrice: number;
  weekendPrice: number;
  currency: CostCurrency;
  note?: string;
}

export type VatCalculationBasis = 'margin' | 'revenue';

export interface TaxSettings {
  id: number;
  vatBasis: VatCalculationBasis;
  vatRate: number;
  incomeTaxRate: number;
  updatedAt?: string;
}

export interface TaxInvoice {
  id: string;
  createdAt?: string;
  bookingId?: string;
  issueDate: string; // YYYY-MM-DD
  invoiceNumber: string;
  clientCompany: string;
  taxCode: string;
  itemDescription: string;
  currency: CostCurrency;
  supplyAmount: number;
  vatAmount: number;
  totalAmount: number;
  memo?: string;
}

export interface DailyVisitorTrendPoint {
  date: string;
  label: string;
  weekday: string;
  count: number;
  isToday: boolean;
}

export interface VisitorStatsSummary {
  todayVisitors: number;
  totalVisitors: number;
  statDate: string;
  updatedAt?: string;
  recent7DaysTrend: DailyVisitorTrendPoint[];
}

export interface VisitorJourneyStep {
  id: string;
  timestamp: string;
  timeLabel: string;
  actionType: string;
  label: string;
  icon: string;
  path?: string;
  targetName?: string;
  isHighIntent: boolean;
}

export interface VisitorJourneySession {
  sessionKey: string;
  visitorCode: string;
  startedAt: string;
  lastActiveAt: string;
  sourceLabel: string;
  referrerRaw?: string;
  steps: VisitorJourneyStep[];
  stepCount: number;
  hasQuoteOrTelegram: boolean;
  reachedQuote: boolean;
  reachedTelegram: boolean;
}

export interface TopViewedItem {
  name: string;
  count: number;
}


