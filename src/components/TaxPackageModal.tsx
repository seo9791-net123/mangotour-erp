import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  X,
} from 'lucide-react';
import type { MonthlyFixedCost, Reservation } from '../types/erp';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import {
  buildMonthlyTaxPackage,
  exportMonthlyTaxCsv,
  flattenReceiptPages,
  formatVnd,
  generateReceiptsPdf,
} from '../utils/taxUtils';

interface TaxPackageModalProps {
  reservations: Reservation[];
  fixedCosts: MonthlyFixedCost[];
  initialYear?: number;
  initialMonth?: number;
  onClose: () => void;
}

type PackagePreviewTab = 'ledger' | 'receipts';

export const TaxPackageModal: React.FC<TaxPackageModalProps> = ({
  reservations,
  fixedCosts,
  initialYear,
  initialMonth,
  onClose,
}) => {
  const now = new Date();
  const [selectedYear, setSelectedYear] = useState<number>(initialYear || now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(initialMonth || now.getMonth() + 1);
  const [previewTab, setPreviewTab] = useState<PackagePreviewTab>('ledger');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState('');

  useBodyScrollLock(true);

  const yearMonth = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;

  const yearOptions = useMemo(() => {
    const set = new Set<number>([now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1]);
    (Array.isArray(reservations) ? reservations : []).forEach((r) => {
      const y = Number((r?.startDate || '').slice(0, 4));
      if (y >= 2020 && y <= 2035) set.add(y);
    });
    (Array.isArray(fixedCosts) ? fixedCosts : []).forEach((f) => {
      const y = Number((f?.yearMonth || '').slice(0, 4));
      if (y >= 2020 && y <= 2035) set.add(y);
    });
    return Array.from(set).sort((a, b) => a - b);
  }, [reservations, fixedCosts, now]);

  const taxPackage = useMemo(
    () => buildMonthlyTaxPackage(yearMonth, reservations, fixedCosts),
    [yearMonth, reservations, fixedCosts]
  );

  const receiptPages = useMemo(
    () => flattenReceiptPages(taxPackage.rows),
    [taxPackage.rows]
  );

  const handleDownloadCsvOnly = () => {
    exportMonthlyTaxCsv(yearMonth, taxPackage.rows);
    setFeedbackMsg(`MANGOTOUR_TAX_${yearMonth}.csv 파일이 다운로드되었습니다.`);
  };

  const handleDownloadPdfOnly = async () => {
    if (receiptPages.length === 0) {
      setFeedbackMsg('해당 월에 첨부된 증빙 영수증 이미지가 없습니다.');
      return;
    }
    setIsGeneratingPdf(true);
    setFeedbackMsg('');
    try {
      const count = await generateReceiptsPdf(yearMonth, taxPackage.rows);
      setFeedbackMsg(`MANGOTOUR_RECEIPTS_${yearMonth}.pdf (${count}페이지)가 생성되었습니다.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'PDF 생성 중 오류가 발생했습니다.';
      setFeedbackMsg(msg);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleDownloadBoth = async () => {
    setIsGeneratingPdf(true);
    setFeedbackMsg('');
    try {
      exportMonthlyTaxCsv(yearMonth, taxPackage.rows);
      if (receiptPages.length > 0) {
        const count = await generateReceiptsPdf(yearMonth, taxPackage.rows);
        setFeedbackMsg(
          `${yearMonth} 세무 엑셀(CSV) + 영수증 증빙 PDF(${count}페이지)를 모두 다운로드했습니다.`
        );
      } else {
        setFeedbackMsg(
          `세무 엑셀(CSV)이 다운로드되었습니다. (첨부된 증빙 이미지가 없어 PDF는 생략되었습니다)`
        );
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '정산 패키지 생성 중 오류가 발생했습니다.';
      setFeedbackMsg(msg);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handlePrintA4 = () => {
    if (receiptPages.length === 0) {
      setFeedbackMsg('인쇄할 증빙 영수증 이미지가 없습니다.');
      return;
    }
    setPreviewTab('receipts');
    setTimeout(() => {
      window.print();
    }, 100);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-[1px] p-0 sm:p-4 overflow-hidden">
      <div className="bg-white border-0 sm:border border-slate-200 rounded-none sm:rounded-2xl w-full max-w-full sm:max-w-5xl h-full sm:h-auto sm:max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="no-print px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              베트남 회계사 전달용 월말 정산 패키지
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              VND 기준 세무 기장 엑셀(CSV)과 순번(No) 1:1 매칭 A4 증빙 영수증 PDF를 한 번에 생성합니다.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              aria-label="정산 연도 선택"
              className="px-2.5 py-1.5 text-xs font-mono font-bold bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#065F46] cursor-pointer"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}년
                </option>
              ))}
            </select>
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(Number(e.target.value))}
              aria-label="정산 월 선택"
              className="px-2.5 py-1.5 text-xs font-mono font-bold bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#065F46] cursor-pointer"
            >
              {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                <option key={m} value={m}>
                  {m}월
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onClose}
              aria-label="닫기"
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-4">
          {/* 4 Summary Metrics */}
          <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <span className="block text-[11px] font-semibold text-slate-500">
                {yearMonth} 매출 합계 (VND)
              </span>
              <span className="mt-1 block text-sm sm:text-base font-bold font-mono text-[#065F46]">
                {formatVnd(taxPackage.totalSalesVnd)}
              </span>
              <span className="mt-0.5 block text-[11px] font-mono text-slate-400">
                매출 VAT {formatVnd(taxPackage.salesVatVnd)}
              </span>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <span className="block text-[11px] font-semibold text-slate-500">
                원가 + 고정비 지출 (VND)
              </span>
              <span className="mt-1 block text-sm sm:text-base font-bold font-mono text-slate-900">
                {formatVnd(taxPackage.totalExpenseVnd)}
              </span>
              <span className="mt-0.5 block text-[11px] font-mono text-slate-400">
                매입 VAT {formatVnd(taxPackage.inputVatVnd)}
              </span>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <span className="block text-[11px] font-semibold text-slate-500">
                적격 VAT 인보이스 수취
              </span>
              <span className="mt-1 block text-sm sm:text-base font-bold font-mono text-slate-900">
                {taxPackage.expenseWithInvoiceCount} / {taxPackage.expenseCount}건
              </span>
              <span className="mt-0.5 block text-[11px] text-slate-400">
                지출 항목 기준 Red Invoice
              </span>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <span className="block text-[11px] font-semibold text-slate-500">
                첨부 증빙 이미지 (PDF)
              </span>
              <span className="mt-1 block text-sm sm:text-base font-bold font-mono text-[#D97706]">
                {taxPackage.totalReceiptCount}장
              </span>
              <span className="mt-0.5 block text-[11px] text-slate-400">
                A4 페이지 1:1 순번 라벨링
              </span>
            </div>
          </div>

          {/* 500만 VND 이상 현금 지출 경고 */}
          {taxPackage.cashWarningCount > 0 && (
            <div className="no-print px-4 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>
                5,000,000 VND 이상 현금 지출이 <strong>{taxPackage.cashWarningCount}건</strong> 포함되어 있습니다. 회계사 전달 전 법인계좌이체/법인카드 여부 또는 증빙을 확인해 주세요.
              </span>
            </div>
          )}

          {/* Sub-Tabs */}
          <div className="no-print flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setPreviewTab('ledger')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  previewTab === 'ledger'
                    ? 'bg-white text-[#065F46] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                세무 기장 내역 ({taxPackage.rows.length}건)
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab('receipts')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  previewTab === 'receipts'
                    ? 'bg-white text-[#065F46] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                A4 증빙 영수증 미리보기 ({receiptPages.length}장)
              </button>
            </div>

            {feedbackMsg && (
              <span className="text-xs font-semibold text-[#065F46]">{feedbackMsg}</span>
            )}
          </div>

          {/* Tab 1: Ledger Preview */}
          {previewTab === 'ledger' && (
            <div className="no-print border border-slate-200 rounded-xl overflow-hidden">
              {taxPackage.rows.length === 0 ? (
                <div className="py-12 px-4 text-center text-xs text-slate-400">
                  {yearMonth}에 해당하는 매출·원가지출·고정비 내역이 없습니다.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[360px]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold z-10">
                      <tr>
                        <th className="py-2.5 px-3 whitespace-nowrap">No</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">구분</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">거래일자</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">적요 / 거래처</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">합계금액(VND)</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">VAT(VND)</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">결제수단</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">인보이스</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">증빙</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {taxPackage.rows.map((row) => (
                        <tr
                          key={`${row.no}-${row.entryType}-${row.bookingCode}`}
                          className={row.cashLimitWarning ? 'bg-red-50/40' : 'hover:bg-slate-50/70'}
                        >
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-700 whitespace-nowrap">
                            No.{row.no}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-bold rounded border ${
                                row.entryType === '매출'
                                  ? 'bg-emerald-50 text-[#065F46] border-emerald-200'
                                  : row.entryType === '원가지출'
                                    ? 'bg-amber-50 text-amber-900 border-amber-200'
                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {row.entryType}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                            {row.transactionDate}
                          </td>
                          <td className="py-2.5 px-3 max-w-xs">
                            <div className="font-semibold text-slate-900 truncate">
                              {row.description}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {row.bookingCode} · {row.counterparty}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                            {formatVnd(row.totalVnd)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-600 whitespace-nowrap">
                            {row.vatRate}% ({new Intl.NumberFormat('ko-KR').format(row.vatVnd)})
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={
                                row.cashLimitWarning
                                  ? 'font-bold text-red-600'
                                  : 'text-slate-700'
                              }
                            >
                              {row.paymentMethod}
                              {row.cashLimitWarning ? ' ⚠️' : ''}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                            <span
                              className={`font-bold ${
                                row.hasVatInvoice ? 'text-[#065F46]' : 'text-slate-400'
                              }`}
                            >
                              {row.hasVatInvoice ? 'O' : 'X'}
                            </span>
                            {row.invoiceNo && (
                              <span className="ml-1 text-[11px] text-slate-600">
                                {row.invoiceNo}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                            {row.receiptImages.length > 0 ? (
                              <span className="font-bold text-[#065F46]">
                                {row.receiptImages.length}장
                              </span>
                            ) : (
                              <span className="text-slate-300">-</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Tab 2 / Printable A4 View: Receipt Pages Preview */}
          {previewTab === 'receipts' && (
            <div id="tax-receipt-print-area" className="space-y-4">
              {receiptPages.length === 0 ? (
                <div className="py-12 px-4 text-center text-xs text-slate-400 border border-slate-200 rounded-xl">
                  {yearMonth}에 첨부된 영수증·인보이스 이미지가 없습니다. 각 지출 항목에서 증빙 사진을 첨부해 주세요.
                </div>
              ) : (
                receiptPages.map((page, idx) => (
                  <div
                    key={`${page.ledgerNo}-${page.image.id}-${idx}`}
                    className="tax-print-page bg-white border border-slate-300 rounded-xl p-4 sm:p-5 space-y-3"
                  >
                    <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 space-y-1">
                      <div className="text-xs sm:text-sm font-bold text-slate-900 font-mono">
                        [증빙 No.{page.ledgerNo}] {page.transactionDate} | {page.description} |{' '}
                        {formatVnd(page.totalVnd)} | {page.paymentMethod} | {page.invoiceNo}
                      </div>
                      <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                        <span>구분: {page.entryType}</span>
                        <span>·</span>
                        <span>VAT 인보이스: {page.hasVatInvoice ? '수취(O)' : '미수취(X)'}</span>
                        <span>·</span>
                        <span>
                          첨부 {page.imageIndexInRow}/{page.totalImagesInRow} ({page.image.name})
                        </span>
                      </div>
                    </div>

                    <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/40 flex items-center justify-center">
                      <img
                        src={page.image.dataUrl}
                        alt={`증빙 No.${page.ledgerNo} - ${page.image.name}`}
                        className="max-h-[420px] w-auto object-contain rounded"
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="no-print px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadCsvOnly}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#065F46]" />
              <span>세무 엑셀(CSV)만</span>
            </button>
            <button
              type="button"
              disabled={isGeneratingPdf || receiptPages.length === 0}
              onClick={handleDownloadPdfOnly}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-[#D97706]" />
              <span>증빙 PDF만 ({receiptPages.length}장)</span>
            </button>
            <button
              type="button"
              disabled={receiptPages.length === 0}
              onClick={handlePrintA4}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5 text-slate-500" />
              <span>A4 인쇄</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl whitespace-nowrap cursor-pointer"
            >
              닫기
            </button>
            <button
              type="button"
              disabled={isGeneratingPdf}
              onClick={handleDownloadBoth}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#054e3a] rounded-xl whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              {isGeneratingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>엑셀(CSV) + 증빙 PDF 한 번에 다운로드</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
