import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  FileText,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { TAX_INVOICES_SETUP_SQL } from '../services/taxInvoicesService';
import type { CostCurrency, Reservation, TaxInvoice } from '../types/erp';
import { generateUuid } from '../utils/pdfParser';
import {
  DEFAULT_KRW_RATE,
  DEFAULT_VND_RATE,
  formatKrw,
  formatUsd,
  isBookingCancelled,
} from '../utils/storage';
import { convertToVnd } from '../utils/taxUtils';

interface TaxInvoicesSectionProps {
  reservations: Reservation[];
  taxInvoices: TaxInvoice[];
  taxInvoicesWarning?: string;
  selectedYear: number;
  selectedMonth: number;
  yearOptions: number[];
  onChangeYear: (year: number) => void;
  onChangeMonth: (month: number) => void;
  onAddTaxInvoice?: (item: TaxInvoice) => Promise<void> | void;
  onUpdateTaxInvoice?: (item: TaxInvoice) => Promise<void> | void;
  onDeleteTaxInvoice?: (id: string) => Promise<void> | void;
}

function getLocalTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function roundCurrencyAmount(value: number, currency: CostCurrency): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  if (currency === 'USD') return Math.round(value * 100) / 100;
  return Math.round(value);
}

function formatInvoiceCurrency(amount: number, currency: CostCurrency): string {
  if (currency === 'KRW') return formatKrw(amount);
  if (currency === 'USD') return formatUsd(amount);
  return `${new Intl.NumberFormat('ko-KR').format(Math.round(amount))} ₫`;
}

function formatCurrencyBreakdown(totals: Record<CostCurrency, number>): string {
  const parts: string[] = [];
  if (totals.VND > 0) parts.push(`${new Intl.NumberFormat('ko-KR').format(Math.round(totals.VND))} VND`);
  if (totals.KRW > 0) parts.push(formatKrw(totals.KRW));
  if (totals.USD > 0) parts.push(formatUsd(totals.USD));
  return parts.length > 0 ? parts.join(' + ') : '0 VND';
}

export const TaxInvoicesSection: React.FC<TaxInvoicesSectionProps> = ({
  reservations,
  taxInvoices,
  taxInvoicesWarning,
  selectedYear,
  selectedMonth,
  yearOptions,
  onChangeYear,
  onChangeMonth,
  onAddTaxInvoice,
  onUpdateTaxInvoice,
  onDeleteTaxInvoice,
}) => {
  const todayIso = useMemo(() => getLocalTodayIso(), []);
  const [showSqlBox, setShowSqlBox] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  // List filter state: 0 = 전체 월, 1..12 = 특정 월
  const [filterMonth, setFilterMonth] = useState<number>(selectedMonth);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [bookingId, setBookingId] = useState<string>('');
  const [issueDate, setIssueDate] = useState<string>(todayIso);
  const [invoiceNumber, setInvoiceNumber] = useState<string>('');
  const [clientCompany, setClientCompany] = useState<string>('');
  const [taxCode, setTaxCode] = useState<string>('');
  const [itemDescription, setItemDescription] = useState<string>('');
  const [currency, setCurrency] = useState<CostCurrency>('VND');
  const [supplyAmount, setSupplyAmount] = useState<string>('');
  const [vatAmount, setVatAmount] = useState<string>('');
  const [totalAmount, setTotalAmount] = useState<string>('');
  const [memo, setMemo] = useState<string>('');
  const [formError, setFormError] = useState<string>('');

  const safeReservations = Array.isArray(reservations) ? reservations : [];
  const safeInvoices = Array.isArray(taxInvoices) ? taxInvoices : [];

  const selectableBookings = useMemo(() => {
    return safeReservations
      .filter((r) => r && !isBookingCancelled(r))
      .slice()
      .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
  }, [safeReservations]);

  const resetForm = () => {
    setEditingId(null);
    setBookingId('');
    setIssueDate(todayIso);
    setInvoiceNumber('');
    setClientCompany('');
    setTaxCode('');
    setItemDescription('');
    setCurrency('VND');
    setSupplyAmount('');
    setVatAmount('');
    setTotalAmount('');
    setMemo('');
    setFormError('');
  };

  const applyBookingAmountsForCurrency = (res: Reservation, targetCurrency: CostCurrency) => {
    const krwRate = Number(res.exchangeRate) > 0 ? Number(res.exchangeRate) : DEFAULT_KRW_RATE;
    const vndRate = Number(res.vndExchangeRate) > 0 ? Number(res.vndExchangeRate) : DEFAULT_VND_RATE;
    const revUsd = Number(res.totalPriceUsd) || 0;
    const revKrw = Number(res.totalPriceKrw) || Math.round(revUsd * krwRate);

    let total = 0;
    if (targetCurrency === 'USD') {
      total = revUsd > 0 ? revUsd : roundCurrencyAmount(revKrw / krwRate, 'USD');
    } else if (targetCurrency === 'KRW') {
      total = revKrw;
    } else {
      total =
        revUsd > 0
          ? convertToVnd(revUsd, 'USD', krwRate, vndRate)
          : convertToVnd(revKrw, 'KRW', krwRate, vndRate);
    }

    const supply = roundCurrencyAmount(total / 1.1, targetCurrency);
    const vat = roundCurrencyAmount(total - supply, targetCurrency);
    setSupplyAmount(supply > 0 ? String(supply) : '');
    setVatAmount(vat > 0 ? String(vat) : '0');
    setTotalAmount(total > 0 ? String(roundCurrencyAmount(total, targetCurrency)) : '');
  };

  const handleSelectBooking = (nextBookingId: string) => {
    setBookingId(nextBookingId);
    if (!nextBookingId) return;
    const found = selectableBookings.find((r) => r.id === nextBookingId);
    if (!found) return;

    setClientCompany(found.customerName || '');
    setItemDescription(found.productName || '');
    if (!invoiceNumber && found.salesInvoiceNo) {
      setInvoiceNumber(found.salesInvoiceNo);
    }
    applyBookingAmountsForCurrency(found, currency);
  };

  const handleCurrencyChange = (nextCurrency: CostCurrency) => {
    setCurrency(nextCurrency);
    if (bookingId) {
      const found = selectableBookings.find((r) => r.id === bookingId);
      if (found) {
        applyBookingAmountsForCurrency(found, nextCurrency);
      }
    }
  };

  const handleSupplyChange = (rawVal: string) => {
    setSupplyAmount(rawVal);
    if (rawVal.trim() === '') {
      setVatAmount('');
      setTotalAmount('');
      return;
    }
    const supplyNum = Math.max(0, Number(rawVal) || 0);
    const autoVat = roundCurrencyAmount(supplyNum * 0.1, currency);
    const nextTotal = roundCurrencyAmount(supplyNum + autoVat, currency);
    setVatAmount(String(autoVat));
    setTotalAmount(String(nextTotal));
  };

  const handleVatChange = (rawVal: string) => {
    setVatAmount(rawVal);
    const supplyNum = Math.max(0, Number(supplyAmount) || 0);
    const vatNum = Math.max(0, Number(rawVal) || 0);
    setTotalAmount(String(roundCurrencyAmount(supplyNum + vatNum, currency)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issueDate) {
      setFormError('발행일을 선택해 주세요.');
      return;
    }
    if (!clientCompany.trim()) {
      setFormError('공급받는 자(법인명 또는 고객명)를 입력해 주세요.');
      return;
    }
    const supplyNum = roundCurrencyAmount(Number(supplyAmount) || 0, currency);
    const vatNum = roundCurrencyAmount(Number(vatAmount) || 0, currency);
    const totalNum =
      totalAmount.trim() !== ''
        ? roundCurrencyAmount(Number(totalAmount) || 0, currency)
        : roundCurrencyAmount(supplyNum + vatNum, currency);

    if (totalNum <= 0 && supplyNum <= 0) {
      setFormError('공급가액 또는 합계금액을 0보다 크게 입력해 주세요.');
      return;
    }

    setFormError('');
    const payload: TaxInvoice = {
      id: editingId || generateUuid(),
      bookingId: bookingId || undefined,
      issueDate,
      invoiceNumber: invoiceNumber.trim(),
      clientCompany: clientCompany.trim(),
      taxCode: taxCode.trim(),
      itemDescription: itemDescription.trim() || '여행 서비스 알선',
      currency,
      supplyAmount: supplyNum,
      vatAmount: vatNum,
      totalAmount: totalNum,
      memo: memo.trim(),
    };

    if (editingId && onUpdateTaxInvoice) {
      await onUpdateTaxInvoice(payload);
    } else if (onAddTaxInvoice) {
      await onAddTaxInvoice(payload);
    }

    const savedYear = Number(issueDate.slice(0, 4));
    const savedMonth = Number(issueDate.slice(5, 7));
    if (savedYear && savedYear !== selectedYear) {
      onChangeYear(savedYear);
    }
    if (filterMonth !== 0 && savedMonth && savedMonth !== filterMonth) {
      setFilterMonth(savedMonth);
      onChangeMonth(savedMonth);
    }
    resetForm();
  };

  const handleEditRow = (inv: TaxInvoice) => {
    setEditingId(inv.id);
    setBookingId(inv.bookingId || '');
    setIssueDate(inv.issueDate || todayIso);
    setInvoiceNumber(inv.invoiceNumber || '');
    setClientCompany(inv.clientCompany || '');
    setTaxCode(inv.taxCode || '');
    setItemDescription(inv.itemDescription || '');
    setCurrency(inv.currency || 'VND');
    setSupplyAmount(String(inv.supplyAmount ?? 0));
    setVatAmount(String(inv.vatAmount ?? 0));
    setTotalAmount(String(inv.totalAmount ?? 0));
    setMemo(inv.memo || '');
    setFormError('');
  };

  const activePeriodPrefix =
    filterMonth === 0
      ? `${selectedYear}-`
      : `${selectedYear}-${String(filterMonth).padStart(2, '0')}`;

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return safeInvoices
      .filter((inv) => {
        if (!inv || typeof inv.issueDate !== 'string') return false;
        if (!inv.issueDate.startsWith(activePeriodPrefix)) return false;
        if (q) {
          const hay = `${inv.invoiceNumber} ${inv.clientCompany} ${inv.taxCode} ${inv.itemDescription} ${inv.memo || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''));
  }, [safeInvoices, activePeriodPrefix, searchQuery]);

  const summary = useMemo(() => {
    const supplyByCur: Record<CostCurrency, number> = { VND: 0, KRW: 0, USD: 0 };
    const vatByCur: Record<CostCurrency, number> = { VND: 0, KRW: 0, USD: 0 };
    const totalByCur: Record<CostCurrency, number> = { VND: 0, KRW: 0, USD: 0 };

    filteredInvoices.forEach((inv) => {
      const cur: CostCurrency = inv.currency || 'VND';
      supplyByCur[cur] += Number(inv.supplyAmount) || 0;
      vatByCur[cur] += Number(inv.vatAmount) || 0;
      totalByCur[cur] += Number(inv.totalAmount) || 0;
    });

    return {
      count: filteredInvoices.length,
      supplyByCur,
      vatByCur,
      totalByCur,
    };
  }, [filteredInvoices]);

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(TAX_INVOICES_SETUP_SQL);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      // ignore
    }
  };

  const periodLabel =
    filterMonth === 0 ? `${selectedYear}년 전체` : `${selectedYear}년 ${filterMonth}월`;

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Optional tax_invoices Supabase setup banner */}
      {taxInvoicesWarning && (
        <div className="mx-3 sm:mx-0 bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2.5 text-xs text-amber-900">
              <AlertCircle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
              <span>{taxInvoicesWarning}</span>
            </div>
            <button
              type="button"
              onClick={() => setShowSqlBox((prev) => !prev)}
              className="px-3 py-1.5 text-xs font-semibold text-amber-900 bg-white border border-amber-300 rounded-xl hover:bg-amber-100/50 transition-colors whitespace-nowrap cursor-pointer"
            >
              {showSqlBox ? 'SQL 닫기' : 'tax_invoices SQL 보기'}
            </button>
          </div>
          {showSqlBox && (
            <div className="relative bg-slate-900 text-slate-100 rounded-xl p-3.5 text-[11px] font-mono overflow-x-auto">
              <button
                type="button"
                onClick={handleCopySql}
                className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-sans font-semibold bg-slate-700 hover:bg-slate-600 text-white rounded-lg cursor-pointer"
              >
                {copiedSql ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedSql ? '복사됨' : 'SQL 복사'}</span>
              </button>
              <pre className="pr-24 whitespace-pre-wrap">{TAX_INVOICES_SETUP_SQL}</pre>
            </div>
          )}
        </div>
      )}

      {/* Top 3 Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 px-3 sm:px-0">
        <div className="bg-white border border-slate-200 rounded-xl sm:rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">총 발행 건수 ({periodLabel})</p>
          <p className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 font-mono">
            {summary.count}건
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            매출 세금계산서(Hóa đơn đầu ra) 기준
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl sm:rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">공급가액 합계</p>
          <p className="mt-1.5 text-lg sm:text-xl font-bold text-[#065F46] font-mono break-all">
            {formatCurrencyBreakdown(summary.supplyByCur)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">부가세 제외 공급가액</p>
        </div>

        <div className="bg-white border border-amber-200/80 rounded-xl sm:rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-amber-900">부가세(VAT) 합계</p>
          <p className="mt-1.5 text-lg sm:text-xl font-bold text-[#D97706] font-mono break-all">
            {formatCurrencyBreakdown(summary.vatByCur)}
          </p>
          <p className="mt-1 text-[11px] text-amber-800/70">
            총 발행합계 {formatCurrencyBreakdown(summary.totalByCur)}
          </p>
        </div>
      </div>

      {/* Registration / Edit Form */}
      <section className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#065F46]" />
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                {editingId
                  ? '세금계산서(Hóa đơn) 발행 내역 수정'
                  : '새 세금계산서(Hóa đơn) 발행 내역 등록'}
              </h2>
              <p className="text-xs text-slate-500">
                Supabase <code className="font-mono text-slate-700">tax_invoices</code> 테이블에 자동 저장됩니다.
              </p>
            </div>
          </div>

          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>수정 취소</span>
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4">
          {/* Load from Existing Booking */}
          <div className="p-3.5 rounded-xl bg-emerald-50/50 border border-emerald-200/80 flex flex-col sm:flex-row sm:items-center gap-2.5">
            <label
              htmlFor="tax-invoice-booking-select"
              className="text-xs font-bold text-[#065F46] whitespace-nowrap shrink-0"
            >
              기존 예약에서 불러오기
            </label>
            <select
              id="tax-invoice-booking-select"
              value={bookingId}
              onChange={(e) => handleSelectBooking(e.target.value)}
              className="flex-1 px-3 py-2 text-xs font-medium bg-white border border-emerald-200 rounded-xl focus:outline-none focus:border-[#065F46] cursor-pointer"
            >
              <option value="">-- 직접 입력 또는 예약 선택 (선택 시 고객명·품목·금액 자동 채워짐) --</option>
              {selectableBookings.map((res) => (
                <option key={res.id} value={res.id}>
                  [{res.startDate}] {res.customerName} ({res.customerCount}인) · {res.productName} (
                  {formatUsd(res.totalPriceUsd)} / {formatKrw(res.totalPriceKrw)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                발행일 <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono font-semibold bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                세금계산서 번호 (Số hóa đơn)
              </label>
              <input
                type="text"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="예: 0000123 / 1C26TMG"
                className="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                공급받는 자 / 법인명 <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={clientCompany}
                onChange={(e) => setClientCompany(e.target.value)}
                placeholder="예: CÔNG TY TNHH ... 또는 고객명"
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                사업자번호 (MST)
              </label>
              <input
                type="text"
                value={taxCode}
                onChange={(e) => setTaxCode(e.target.value)}
                placeholder="예: 0312345678"
                className="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
            <div className="lg:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                품목명 (Tên hàng hóa, dịch vụ)
              </label>
              <input
                type="text"
                value={itemDescription}
                onChange={(e) => setItemDescription(e.target.value)}
                placeholder="예: 호치민 골프 패키지 투어 서비스"
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                통화
              </label>
              <select
                value={currency}
                onChange={(e) => handleCurrencyChange(e.target.value as CostCurrency)}
                aria-label="세금계산서 통화 선택"
                className="w-full px-3 py-2 text-xs font-mono font-bold bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46] cursor-pointer"
              >
                <option value="VND">VND (동)</option>
                <option value="KRW">KRW (원)</option>
                <option value="USD">USD (달러)</option>
              </select>
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                공급가액
              </label>
              <input
                type="number"
                min={0}
                step={currency === 'USD' ? 'any' : 1}
                value={supplyAmount}
                onChange={(e) => handleSupplyChange(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 text-xs font-mono font-semibold text-right bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                부가세 (10% 자동·수정)
              </label>
              <input
                type="number"
                min={0}
                step={currency === 'USD' ? 'any' : 1}
                value={vatAmount}
                onChange={(e) => handleVatChange(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 text-xs font-mono font-semibold text-right bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                합계금액
              </label>
              <input
                type="number"
                min={0}
                step={currency === 'USD' ? 'any' : 1}
                value={totalAmount}
                onChange={(e) => setTotalAmount(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 text-xs font-mono font-bold text-right bg-emerald-50/50 border border-emerald-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="flex-1">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                비고 (Ghi chú)
              </label>
              <input
                type="text"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="발행 메모, 담당자, 이메일 전송 여부 등"
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
              />
            </div>

            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#054e3a] rounded-xl transition-colors whitespace-nowrap cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{editingId ? '세금계산서 수정 저장' : '세금계산서 발행 등록'}</span>
            </button>
          </div>

          {formError && <p className="text-xs font-medium text-red-600">{formError}</p>}
        </form>
      </section>

      {/* Bottom List Table with Year/Month Filter */}
      <section className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              세금계산서(Hóa đơn) 발행 대장 ({filteredInvoices.length}건)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              등록된 내역은 월별/연간 한국어·베트남어 회계사 CSV 파일에도 자동 포함됩니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedYear}
              onChange={(e) => onChangeYear(Number(e.target.value))}
              aria-label="세금계산서 연도 필터"
              className="px-3 py-1.5 text-xs font-mono font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#065F46] cursor-pointer"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}년
                </option>
              ))}
            </select>

            <select
              value={filterMonth}
              onChange={(e) => {
                const m = Number(e.target.value);
                setFilterMonth(m);
                if (m >= 1 && m <= 12) onChangeMonth(m);
              }}
              aria-label="세금계산서 월 필터"
              className="px-3 py-1.5 text-xs font-mono font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#065F46] cursor-pointer"
            >
              <option value={0}>전체 월</option>
              {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                <option key={m} value={m}>
                  {m}월
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="번호, 법인명, MST 검색..."
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl w-44 sm:w-52 focus:outline-none focus:bg-white focus:border-[#065F46]"
              />
            </div>
          </div>
        </div>

        {filteredInvoices.length === 0 ? (
          <div className="py-12 px-4 text-center text-xs text-slate-400">
            {periodLabel}에 등록된 매출 세금계산서 발행 내역이 없습니다.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <th className="py-3 px-4 sm:px-6 whitespace-nowrap">발행일</th>
                  <th className="py-3 px-4 whitespace-nowrap">계산서 번호</th>
                  <th className="py-3 px-4 whitespace-nowrap">공급받는 자 · MST</th>
                  <th className="py-3 px-4 whitespace-nowrap">품목명</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">공급가액</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">부가세(VAT)</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">합계금액</th>
                  <th className="py-3 px-4 whitespace-nowrap">비고</th>
                  <th className="py-3 px-4 sm:px-6 text-right whitespace-nowrap">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredInvoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4 sm:px-6 font-mono text-slate-700 whitespace-nowrap">
                      {inv.issueDate}
                    </td>
                    <td className="py-3.5 px-4 font-mono font-bold text-[#065F46] whitespace-nowrap">
                      {inv.invoiceNumber || '-'}
                    </td>
                    <td className="py-3.5 px-4 max-w-[200px]">
                      <div className="font-bold text-slate-900 truncate">{inv.clientCompany}</div>
                      {inv.taxCode && (
                        <div className="text-[11px] font-mono text-slate-400 truncate">
                          MST: {inv.taxCode}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 max-w-[220px]">
                      <div className="text-slate-700 truncate">{inv.itemDescription || '-'}</div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-slate-700 whitespace-nowrap">
                      {formatInvoiceCurrency(inv.supplyAmount, inv.currency)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-[#D97706] whitespace-nowrap">
                      {formatInvoiceCurrency(inv.vatAmount, inv.currency)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                      {formatInvoiceCurrency(inv.totalAmount, inv.currency)}
                    </td>
                    <td className="py-3.5 px-4 max-w-[160px] text-slate-500 truncate">
                      {inv.memo || '-'}
                    </td>
                    <td className="py-3.5 px-4 sm:px-6 text-right whitespace-nowrap">
                      {confirmDeleteId === inv.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              if (onDeleteTaxInvoice) await onDeleteTaxInvoice(inv.id);
                              setConfirmDeleteId(null);
                              if (editingId === inv.id) resetForm();
                            }}
                            className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                          >
                            삭제
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 rounded-lg cursor-pointer"
                          >
                            취소
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleEditRow(inv)}
                            aria-label="세금계산서 수정"
                            className="p-1.5 text-slate-400 hover:text-[#065F46] hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(inv.id)}
                            aria-label="세금계산서 삭제"
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
