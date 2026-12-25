import React, { useRef, useState } from 'react';
import { AlertTriangle, Camera, Loader2, Trash2, X } from 'lucide-react';
import {
  TAX_PAYMENT_METHODS,
  VAT_RATES,
  type ReceiptImageAttachment,
  type TaxPaymentMethod,
  type VatRate,
} from '../types/erp';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import {
  compressReceiptImage,
  formatVnd,
  isVietnamCashLimitExceeded,
  VIETNAM_CASH_WARNING_TEXT,
} from '../utils/taxUtils';

interface TaxEvidenceFieldsProps {
  vndAmount: number;
  paymentMethod?: TaxPaymentMethod;
  hasVatInvoice?: boolean;
  invoiceNo?: string;
  vatRate?: VatRate;
  receiptImages?: ReceiptImageAttachment[];
  readOnly?: boolean;
  canEditTaxInvoice?: boolean;
  defaultPaymentMethod?: TaxPaymentMethod;
  onChange: (updates: {
    paymentMethod?: TaxPaymentMethod;
    hasVatInvoice?: boolean;
    invoiceNo?: string;
    vatRate?: VatRate;
    receiptImages?: ReceiptImageAttachment[];
  }) => void;
}

export const TaxEvidenceFields: React.FC<TaxEvidenceFieldsProps> = ({
  vndAmount,
  paymentMethod,
  hasVatInvoice = false,
  invoiceNo = '',
  vatRate,
  receiptImages = [],
  readOnly = false,
  canEditTaxInvoice,
  defaultPaymentMethod = '법인계좌이체',
  onChange,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [previewImage, setPreviewImage] = useState<ReceiptImageAttachment | null>(null);

  useBodyScrollLock(Boolean(previewImage));

  const effectiveMethod: TaxPaymentMethod = paymentMethod || defaultPaymentMethod;
  const effectiveVatRate: VatRate =
    vatRate === 0 || vatRate === 8 || vatRate === 10 ? vatRate : hasVatInvoice ? 8 : 0;
  const safeImages = Array.isArray(receiptImages) ? receiptImages : [];
  const showCashWarning = isVietnamCashLimitExceeded(vndAmount, effectiveMethod);
  const invoiceReadOnly = canEditTaxInvoice !== undefined ? !canEditTaxInvoice : readOnly;

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0 || readOnly) return;

    setIsUploading(true);
    setUploadError('');
    try {
      const compressed = await Promise.all(files.map((file) => compressReceiptImage(file)));
      onChange({
        receiptImages: [...safeImages, ...compressed],
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '이미지 압축 중 오류가 발생했습니다.';
      setUploadError(msg);
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemoveImage = (imageId: string) => {
    if (readOnly) return;
    onChange({
      receiptImages: safeImages.filter((img) => img.id !== imageId),
    });
  };

  return (
    <div className="pt-2 border-t border-slate-100 space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        {/* 결제수단 */}
        <div className="inline-flex items-center gap-1.5">
          <span className="font-semibold text-slate-500 whitespace-nowrap">결제수단</span>
          <select
            value={effectiveMethod}
            disabled={readOnly}
            aria-label="결제수단 선택"
            onChange={(e) =>
              onChange({ paymentMethod: e.target.value as TaxPaymentMethod })
            }
            className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#065F46] cursor-pointer disabled:opacity-75 disabled:cursor-default"
          >
            {TAX_PAYMENT_METHODS.map((method) => (
              <option key={method} value={method}>
                {method}
              </option>
            ))}
          </select>
        </div>

        {/* VAT 인보이스 수취 체크박스 */}
        <label
          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border select-none whitespace-nowrap ${
            hasVatInvoice
              ? 'bg-emerald-50 border-emerald-200 text-[#065F46]'
              : 'bg-slate-50 border-slate-200 text-slate-600'
          } ${invoiceReadOnly ? 'cursor-default opacity-80' : 'cursor-pointer'}`}
        >
          <input
            type="checkbox"
            checked={Boolean(hasVatInvoice)}
            disabled={invoiceReadOnly}
            onChange={(e) => {
              const checked = e.target.checked;
              onChange(
                readOnly
                  ? { hasVatInvoice: checked }
                  : {
                      hasVatInvoice: checked,
                      vatRate: checked && effectiveVatRate === 0 ? 8 : effectiveVatRate,
                    }
              );
            }}
            className="w-3.5 h-3.5 accent-[#065F46] rounded"
          />
          <span className="font-semibold">VAT 인보이스</span>
        </label>

        {/* 세율 선택 */}
        <div className="inline-flex items-center gap-1">
          <span className="font-semibold text-slate-500 whitespace-nowrap">세율</span>
          <select
            value={effectiveVatRate}
            disabled={readOnly}
            aria-label="VAT 세율 선택"
            onChange={(e) => onChange({ vatRate: Number(e.target.value) as VatRate })}
            className="px-1.5 py-1 text-[11px] font-mono font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#065F46] cursor-pointer disabled:opacity-75 disabled:cursor-default"
          >
            {VAT_RATES.map((rate) => (
              <option key={rate} value={rate}>
                {rate}%
              </option>
            ))}
          </select>
        </div>

        {/* 인보이스 번호 */}
        <input
          type="text"
          value={invoiceNo}
          disabled={invoiceReadOnly}
          onChange={(e) => onChange({ invoiceNo: e.target.value })}
          placeholder="인보이스 번호/조회코드"
          aria-label="인보이스 번호"
          className="px-2.5 py-1 text-[11px] font-mono bg-slate-50 border border-slate-200 rounded-lg w-36 sm:w-44 focus:outline-none focus:bg-white focus:border-[#065F46] disabled:opacity-75"
        />

        {/* 증빙 사진 첨부 */}
        {!readOnly && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              multiple
              onChange={handleFilesSelected}
              className="hidden"
            />
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#065F46] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {isUploading ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Camera className="w-3 h-3" />
              )}
              <span>
                증빙 사진 첨부{safeImages.length > 0 ? ` (${safeImages.length})` : ''}
              </span>
            </button>
          </>
        )}

        <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
          VND 환산 {formatVnd(vndAmount)}
        </span>
      </div>

      {/* 베트남 세법 500만 VND 이상 현금 지출 경고 배지 */}
      {showCashWarning && (
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 text-[11px] font-semibold text-red-700">
          <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" />
          <span>{VIETNAM_CASH_WARNING_TEXT}</span>
        </div>
      )}

      {uploadError && (
        <p className="text-[11px] font-medium text-red-600">{uploadError}</p>
      )}

      {/* 첨부 영수증/인보이스 썸네일 미리보기 */}
      {safeImages.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {safeImages.map((img, idx) => (
            <div
              key={img.id || idx}
              className="relative group w-14 h-14 rounded-lg border border-slate-200 overflow-hidden bg-slate-50 shrink-0"
            >
              <button
                type="button"
                onClick={() => setPreviewImage(img)}
                className="w-full h-full block cursor-pointer"
                title={`${img.name} 크게 보기`}
              >
                <img
                  src={img.dataUrl}
                  alt={img.name || `증빙 이미지 ${idx + 1}`}
                  className="w-full h-full object-cover"
                />
              </button>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => handleRemoveImage(img.id)}
                  aria-label="증빙 사진 삭제"
                  className="absolute top-0.5 right-0.5 p-0.5 rounded bg-slate-900/75 text-white opacity-90 hover:bg-red-600 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Lightbox Image Preview Modal */}
      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/75 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl border border-slate-200"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">{previewImage.name}</p>
                <p className="text-[11px] font-mono text-slate-400">
                  {previewImage.uploadedAt ? previewImage.uploadedAt.slice(0, 10) : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                aria-label="미리보기 닫기"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-100 flex items-center justify-center max-h-[75vh] overflow-auto">
              <img
                src={previewImage.dataUrl}
                alt={previewImage.name}
                className="max-w-full max-h-[68vh] object-contain rounded-lg bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
