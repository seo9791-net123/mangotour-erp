import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Camera,
  Check,
  Copy,
  Database,
  Edit3,
  ExternalLink,
  FolderPlus,
  Loader2,
  MessageCircle,
  Phone,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  createPartner,
  DEFAULT_PARTNER_CATEGORIES,
  deletePartner,
  fetchPartners,
  generatePartnerId,
  loadCustomPartnerCategories,
  PARTNER_CURRENCIES,
  PARTNER_REGIONS,
  PARTNERS_SETUP_SQL,
  saveCustomPartnerCategories,
  updatePartner,
  type Partner,
  type PartnerCurrency,
  type PartnerRateItem,
} from '../services/partnersService';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

interface PartnersViewProps {
  onNotify?: (message: string) => void;
}

function formatMoneyByCurrency(amount: number, currency: PartnerCurrency): string {
  const safe = Number(amount) || 0;
  if (currency === 'USD') {
    const formatted = Number.isInteger(safe)
      ? safe.toLocaleString('ko-KR')
      : safe.toLocaleString('ko-KR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    return `$${formatted}`;
  }
  if (currency === 'KRW') {
    return `${Math.round(safe).toLocaleString('ko-KR')}원`;
  }
  return `${Math.round(safe).toLocaleString('ko-KR')} ₫`;
}

function calculateRateMetrics(normalPrice: number, netPrice: number): {
  discountAmount: number;
  marginPercent: number;
} {
  const normal = Math.max(0, Number(normalPrice) || 0);
  const net = Math.max(0, Number(netPrice) || 0);
  const discountAmount = normal - net;
  const marginPercent = normal > 0 ? (discountAmount / normal) * 100 : 0;
  return { discountAmount, marginPercent };
}

function isLikelyMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent
  );
}

function getKakaoUrlIfLink(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^(open\.kakao\.com|pf\.kakao\.com|qr\.kakao\.com)/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return null;
}

function buildZaloUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^zalo\.me\//i.test(trimmed)) return `https://${trimmed}`;
  const cleaned = trimmed.replace(/[\s\-().+]/g, '');
  if (!cleaned) return null;
  return `https://zalo.me/${encodeURIComponent(cleaned)}`;
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function createEmptyRateRow(): PartnerRateItem {
  return {
    id: generatePartnerId(),
    itemName: '',
    currency: 'VND',
    normalPrice: 0,
    netPrice: 0,
  };
}

async function prepareBusinessCardImage(
  file: File
): Promise<{ dataUrl: string; mimeType: string }> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('이미지 파일을 읽지 못했습니다.'));
    reader.readAsDataURL(file);
  });

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('이미지 로드 실패'));
      el.src = rawDataUrl;
    });

    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const targetWidth = Math.max(1, Math.round(img.width * scale));
    const targetHeight = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { dataUrl: rawDataUrl, mimeType: file.type || 'image/jpeg' };
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
    const compressedUrl = canvas.toDataURL('image/jpeg', 0.85);
    return { dataUrl: compressedUrl, mimeType: 'image/jpeg' };
  } catch {
    return { dataUrl: rawDataUrl, mimeType: file.type || 'image/jpeg' };
  }
}

export const PartnersView: React.FC<PartnersViewProps> = ({ onNotify }) => {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [dbWarning, setDbWarning] = useState<string>('');
  const [isLocalFallback, setIsLocalFallback] = useState<boolean>(false);
  const [showSqlModal, setShowSqlModal] = useState<boolean>(false);
  const [copiedSql, setCopiedSql] = useState<boolean>(false);

  const [customCategories, setCustomCategories] = useState<string[]>(() =>
    loadCustomPartnerCategories()
  );
  const [regionTab, setRegionTab] = useState<string>('전체');
  const [categoryTab, setCategoryTab] = useState<string>('전체');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showAddCategoryInput, setShowAddCategoryInput] = useState<boolean>(false);
  const [newCategoryTabName, setNewCategoryTabName] = useState<string>('');

  // Modal state for Create / Edit Partner
  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [regionInput, setRegionInput] = useState<string>('호치민');
  const [nameInput, setNameInput] = useState<string>('');
  const [categoryInput, setCategoryInput] = useState<string>('호텔');
  const [isCustomCategoryMode, setIsCustomCategoryMode] = useState<boolean>(false);
  const [customCategoryInput, setCustomCategoryInput] = useState<string>('');
  const [contactPersonInput, setContactPersonInput] = useState<string>('');
  const [phoneInput, setPhoneInput] = useState<string>('');
  const [kakaoInput, setKakaoInput] = useState<string>('');
  const [zaloInput, setZaloInput] = useState<string>('');
  const [ratesInput, setRatesInput] = useState<PartnerRateItem[]>([createEmptyRateRow()]);
  const [notesInput, setNotesInput] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);

  // Business card AI scan state
  const cardInputRef = useRef<HTMLInputElement | null>(null);
  const [cardPreviewUrl, setCardPreviewUrl] = useState<string>('');
  const [scanningCard, setScanningCard] = useState<boolean>(false);
  const [cardScanMessage, setCardScanMessage] = useState<string>('');
  const [cardScanError, setCardScanError] = useState<string>('');

  // Two-step inline delete confirmation (avoids window.confirm)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmModalDelete, setConfirmModalDelete] = useState<boolean>(false);

  // Local fallback toast if parent onNotify is not passed
  const [localToast, setLocalToast] = useState<string>('');

  useBodyScrollLock(formOpen || showSqlModal);

  const notify = (msg: string) => {
    if (onNotify) {
      onNotify(msg);
    } else {
      setLocalToast(msg);
      setTimeout(() => {
        setLocalToast((prev) => (prev === msg ? '' : prev));
      }, 3000);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      setLoading(true);
      try {
        const res = await fetchPartners();
        if (!cancelled) {
          setPartners(res.items);
          setDbWarning(res.warning || '');
          setIsLocalFallback(res.isLocalFallback);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };
    init();
    return () => {
      cancelled = true;
    };
  }, []);

  const allCategories = useMemo(() => {
    const merged = new Set<string>([
      ...DEFAULT_PARTNER_CATEGORIES,
      ...customCategories,
    ]);
    partners.forEach((p) => {
      if (p.category && p.category.trim()) {
        merged.add(p.category.trim());
      }
    });
    return Array.from(merged);
  }, [customCategories, partners]);

  const registerCategoryIfNew = (catName: string) => {
    const trimmed = catName.trim();
    if (!trimmed) return;
    if (!(DEFAULT_PARTNER_CATEGORIES as readonly string[]).includes(trimmed)) {
      setCustomCategories((prev) => {
        const next = Array.from(new Set([...prev, trimmed]));
        saveCustomPartnerCategories(next);
        return next;
      });
    }
  };

  const handleAddCategoryTab = () => {
    const trimmed = newCategoryTabName.trim();
    if (!trimmed) return;
    registerCategoryIfNew(trimmed);
    setCategoryTab(trimmed);
    setNewCategoryTabName('');
    setShowAddCategoryInput(false);
    notify(`'${trimmed}' 카테고리가 추가되었습니다.`);
  };

  const filteredPartners = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return partners.filter((p) => {
      if (regionTab !== '전체' && (p.region || '') !== regionTab) return false;
      if (categoryTab !== '전체' && p.category !== categoryTab) return false;
      if (!q) return true;
      const rateNames = p.rates.map((r) => r.itemName).join(' ');
      const hay = `${p.region || ''} ${p.name} ${p.category} ${p.contactPerson} ${p.phone} ${p.kakao} ${p.zalo} ${rateNames} ${p.notes}`.toLowerCase();
      return hay.includes(q);
    });
  }, [partners, regionTab, categoryTab, searchQuery]);

  const resetCardScanner = () => {
    setCardPreviewUrl('');
    setScanningCard(false);
    setCardScanMessage('');
    setCardScanError('');
    if (cardInputRef.current) {
      cardInputRef.current.value = '';
    }
  };

  const openCreateModal = () => {
    setEditingId(null);
    setRegionInput(regionTab !== '전체' ? regionTab : '호치민');
    setNameInput('');
    setCategoryInput(categoryTab !== '전체' ? categoryTab : '호텔');
    setIsCustomCategoryMode(false);
    setCustomCategoryInput('');
    setContactPersonInput('');
    setPhoneInput('');
    setKakaoInput('');
    setZaloInput('');
    setRatesInput([createEmptyRateRow()]);
    setNotesInput('');
    setFormError('');
    setConfirmModalDelete(false);
    resetCardScanner();
    setFormOpen(true);
  };

  const openEditModal = (partner: Partner) => {
    setEditingId(partner.id);
    setRegionInput(partner.region || '');
    setNameInput(partner.name);
    setCategoryInput(partner.category || '호텔');
    setIsCustomCategoryMode(false);
    setCustomCategoryInput('');
    setContactPersonInput(partner.contactPerson || '');
    setPhoneInput(partner.phone || '');
    setKakaoInput(partner.kakao || '');
    setZaloInput(partner.zalo || '');
    setRatesInput(
      partner.rates.length > 0
        ? partner.rates.map((r) => ({ ...r }))
        : [createEmptyRateRow()]
    );
    setNotesInput(partner.notes || '');
    setFormError('');
    setConfirmModalDelete(false);
    resetCardScanner();
    setFormOpen(true);
  };

  const handleBusinessCardUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setCardScanError('');
    setCardScanMessage('');
    setScanningCard(true);

    try {
      const prepared = await prepareBusinessCardImage(file);
      setCardPreviewUrl(prepared.dataUrl);

      const response = await fetch('/api/parse-business-card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image: {
            mimeType: prepared.mimeType,
            data: prepared.dataUrl,
          },
        }),
      });

      const rawText = await response.text();
      let json: {
        data?: {
          companyName?: string;
          category?: string;
          region?: string;
          contactPerson?: string;
          position?: string;
          phone?: string;
          zalo?: string;
          kakao?: string;
          memo?: string;
        };
        error?: string;
      } = {};

      try {
        json = JSON.parse(rawText);
      } catch {
        throw new Error('서버 응답을 해석하지 못했습니다.');
      }

      if (!response.ok || !json.data) {
        throw new Error(json.error || '명함 분석 요청에 실패했습니다.');
      }

      const parsed = json.data;
      if (parsed.companyName) {
        setNameInput(parsed.companyName);
      }
      if (parsed.category && allCategories.includes(parsed.category)) {
        setIsCustomCategoryMode(false);
        setCategoryInput(parsed.category);
      }
      if (
        parsed.region &&
        (PARTNER_REGIONS as readonly string[]).includes(parsed.region)
      ) {
        setRegionInput(parsed.region);
      }

      const combinedContact =
        parsed.contactPerson && parsed.position
          ? `${parsed.contactPerson} (${parsed.position})`
          : parsed.contactPerson || parsed.position || '';
      if (combinedContact) {
        setContactPersonInput(combinedContact);
      }

      if (parsed.phone) {
        setPhoneInput(parsed.phone);
      }
      const nextZalo = (parsed.zalo || '').trim() || (parsed.phone || '').trim();
      if (nextZalo) {
        setZaloInput(nextZalo);
      }
      if (parsed.kakao) {
        setKakaoInput(parsed.kakao);
      }
      if (parsed.memo) {
        setNotesInput((prev) =>
          prev.trim() ? `${prev.trim()}\n\n${parsed.memo}` : parsed.memo || ''
        );
      }

      setCardScanMessage(
        '명함 정보가 자동 입력되었습니다. 내용을 확인한 뒤 일반 가격·특약가를 입력해 저장해 주세요.'
      );
      notify('AI 명함 스캔이 완료되어 입력 칸에 자동으로 채워졌습니다.');
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : '명함 분석 중 오류가 발생했습니다.';
      setCardScanError(msg);
    } finally {
      setScanningCard(false);
      if (cardInputRef.current) {
        cardInputRef.current.value = '';
      }
    }
  };

  const handleAddRateRow = () => {
    setRatesInput((prev) => [...prev, createEmptyRateRow()]);
  };

  const handleUpdateRateRow = (
    rowId: string,
    patch: Partial<PartnerRateItem>
  ) => {
    setRatesInput((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, ...patch } : row))
    );
  };

  const handleRemoveRateRow = (rowId: string) => {
    setRatesInput((prev) =>
      prev.length <= 1 ? [createEmptyRateRow()] : prev.filter((r) => r.id !== rowId)
    );
  };

  const handleSavePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = nameInput.trim();
    if (!trimmedName) {
      setFormError('협력사명을 입력해 주세요.');
      return;
    }

    const finalCategory = isCustomCategoryMode
      ? customCategoryInput.trim()
      : categoryInput.trim();
    if (!finalCategory) {
      setFormError('카테고리를 선택하거나 새 카테고리명을 입력해 주세요.');
      return;
    }

    registerCategoryIfNew(finalCategory);

    const cleanedRates = ratesInput
      .map((r) => ({
        ...r,
        itemName: r.itemName.trim(),
        normalPrice: Math.max(0, Number(r.normalPrice) || 0),
        netPrice: Math.max(0, Number(r.netPrice) || 0),
      }))
      .filter((r) => r.itemName || r.normalPrice > 0 || r.netPrice > 0);

    setFormError('');
    setSaving(true);
    try {
      if (editingId) {
        const existing = partners.find((p) => p.id === editingId);
        const target: Partner = {
          id: editingId,
          createdAt: existing?.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          region: regionInput.trim(),
          name: trimmedName,
          category: finalCategory,
          contactPerson: contactPersonInput.trim(),
          phone: phoneInput.trim(),
          kakao: kakaoInput.trim(),
          zalo: zaloInput.trim(),
          rates: cleanedRates,
          notes: notesInput.trim(),
        };
        const res = await updatePartner(target);
        setPartners((prev) => prev.map((p) => (p.id === editingId ? res.item : p)));
        if (res.warning) setDbWarning(res.warning);
        setIsLocalFallback(res.isLocalFallback);
        notify(`'${res.item.name}' 협력사 정보가 수정되었습니다.`);
      } else {
        const target: Partner = {
          id: generatePartnerId(),
          createdAt: new Date().toISOString(),
          region: regionInput.trim(),
          name: trimmedName,
          category: finalCategory,
          contactPerson: contactPersonInput.trim(),
          phone: phoneInput.trim(),
          kakao: kakaoInput.trim(),
          zalo: zaloInput.trim(),
          rates: cleanedRates,
          notes: notesInput.trim(),
        };
        const res = await createPartner(target);
        setPartners((prev) => [res.item, ...prev]);
        if (res.warning) setDbWarning(res.warning);
        setIsLocalFallback(res.isLocalFallback);
        notify(`'${res.item.name}' 협력사가 등록되었습니다.`);
      }
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePartner = async (partner: Partner) => {
    setConfirmDeleteId(null);
    setConfirmModalDelete(false);
    if (editingId === partner.id) {
      setFormOpen(false);
      setEditingId(null);
    }
    setPartners((prev) => prev.filter((p) => p.id !== partner.id));
    const res = await deletePartner(partner.id);
    if (res.warning) setDbWarning(res.warning);
    setIsLocalFallback(res.isLocalFallback);
    notify(`'${partner.name}' 협력사가 삭제되었습니다.`);
  };

  const handleCallPhone = async (partner: Partner) => {
    const phone = (partner.phone || '').trim();
    if (!phone) {
      notify(`[${partner.name}] 등록된 전화번호가 없습니다.`);
      return;
    }

    if (isLikelyMobileDevice()) {
      const telTarget = phone.replace(/[^+\d]/g, '');
      const anchor = document.createElement('a');
      anchor.href = `tel:${telTarget}`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      return;
    }

    const copied = await copyToClipboard(phone);
    notify(
      copied
        ? `[${partner.name}] 전화번호가 클립보드에 복사되었습니다: ${phone}`
        : `전화번호: ${phone}`
    );
  };

  const handleCopyKakaoId = async (partner: Partner) => {
    const kakao = (partner.kakao || '').trim();
    if (!kakao) {
      notify(`[${partner.name}] 등록된 카카오톡 ID/링크가 없습니다.`);
      return;
    }
    const copied = await copyToClipboard(kakao);
    notify(
      copied
        ? `[${partner.name}] 카카오톡 ID(${kakao})가 복사되었습니다. 카카오톡에서 검색해 주세요.`
        : `카카오톡 ID: ${kakao}`
    );
  };

  const handleCopyDispatchTemplate = async (partner: Partner) => {
    const firstRate = partner.rates[0]?.itemName
      ? `${partner.rates[0].itemName}`
      : '이용 항목';
    const template = [
      '안녕하세요, 망고투어(MANGO TOUR)입니다.',
      `[${partner.name}] 예약 문의드립니다.`,
      '',
      '- 희망 이용일: ',
      '- 인원 / 수량: ',
      `- 요청 항목: ${firstRate}`,
      '- 고객명(영문): ',
      '- 특이사항 / 요청사항: ',
      '',
      '확인 후 가능 여부 및 확정 회신 부탁드립니다. 감사합니다!',
    ].join('\n');

    const copied = await copyToClipboard(template);
    notify(
      copied
        ? `[${partner.name}] 표준 예약 요청 문구가 클립보드에 복사되었습니다.`
        : '예약 요청 문구 복사에 실패했습니다.'
    );
  };

  const handleCopySql = async () => {
    const copied = await copyToClipboard(PARTNERS_SETUP_SQL);
    if (copied) {
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
      notify('partners 테이블 생성 SQL이 클립보드에 복사되었습니다.');
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Top Toolbar: Category Tabs, Custom Category Add, Search, Register CTA */}
      <section className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              협력사 네트워크 및 특약 단가 관리
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              등록 {partners.length}곳 · 공시가 대비 특약가(Net) 및 원클릭 수배 연락
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Compact DB / Local Fallback & SQL Guide */}
            <button
              type="button"
              onClick={() => setShowSqlModal(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-500 hover:text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title={dbWarning || 'Supabase partners 테이블 SQL 안내'}
            >
              <Database className="w-3.5 h-3.5 text-[#D97706]" />
              <span>
                {isLocalFallback ? '로컬 임시저장 · SQL 안내' : 'Supabase SQL 안내'}
              </span>
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#054e3a] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>협력사 등록</span>
            </button>
          </div>
        </div>

        {/* Region Filter Tabs + Category Filter Tabs + Search */}
        <div className="space-y-2.5 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-400 mr-1">지역</span>
              {(['전체', ...PARTNER_REGIONS] as const).map((region) => {
                const active = regionTab === region;
                const count =
                  region === '전체'
                    ? partners.length
                    : partners.filter((p) => (p.region || '') === region).length;
                return (
                  <button
                    key={region}
                    type="button"
                    onClick={() => setRegionTab(region)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#065F46] text-white border-[#065F46]'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {region}{' '}
                    <span className="font-mono tabular-nums opacity-75">({count})</span>
                  </button>
                );
              })}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="지역, 협력사명, 담당자, 항목 검색..."
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl w-full focus:outline-none focus:bg-white focus:border-[#065F46]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-400 mr-1">카테고리</span>
            {(['전체', ...allCategories] as const).map((cat) => {
              const active = categoryTab === cat;
              const count =
                cat === '전체'
                  ? partners.length
                  : partners.filter((p) => p.category === cat).length;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryTab(cat)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#065F46] text-white border-[#065F46]'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {cat} <span className="font-mono tabular-nums opacity-75">({count})</span>
                </button>
              );
            })}

            {showAddCategoryInput ? (
              <div className="inline-flex items-center gap-1">
                <input
                  type="text"
                  value={newCategoryTabName}
                  onChange={(e) => setNewCategoryTabName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCategoryTab();
                    } else if (e.key === 'Escape') {
                      setShowAddCategoryInput(false);
                    }
                  }}
                  placeholder="새 카테고리명"
                  className="w-28 px-2.5 py-1 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-[#065F46]"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={handleAddCategoryTab}
                  className="p-1.5 text-white bg-[#065F46] hover:bg-[#054e3a] rounded-lg cursor-pointer"
                  aria-label="카테고리 추가 확인"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddCategoryInput(false);
                    setNewCategoryTabName('');
                  }}
                  className="p-1.5 text-slate-500 hover:text-slate-800 bg-slate-100 rounded-lg cursor-pointer"
                  aria-label="카테고리 추가 취소"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowAddCategoryInput(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-[#065F46] bg-slate-50 hover:bg-emerald-50 border border-dashed border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>카테고리 추가</span>
              </button>
            )}
          </div>
        </div>

        {/* Subtle corner note if local fallback is active */}
        {dbWarning && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-amber-50/70 border border-amber-200/80 rounded-xl text-[11px] text-amber-900">
            <span>
              {dbWarning} (데이터는 현재 브라우저에 안전하게 임시 저장됩니다.)
            </span>
            <button
              type="button"
              onClick={() => setShowSqlModal(true)}
              className="font-semibold underline underline-offset-2 hover:text-amber-950 whitespace-nowrap cursor-pointer"
            >
              partners 테이블 SQL 보기
            </button>
          </div>
        )}
      </section>

      {/* Partner Cards Grid */}
      {loading ? (
        <div className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl p-12 flex flex-col items-center justify-center gap-2.5 text-slate-500">
          <Loader2 className="w-6 h-6 text-[#065F46] animate-spin" />
          <span className="text-xs font-medium">협력사 목록을 불러오는 중...</span>
        </div>
      ) : filteredPartners.length === 0 ? (
        <div className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl p-12 text-center space-y-3">
          <Building2 className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-700">
              {partners.length === 0
                ? '등록된 협력사가 아직 없습니다.'
                : '검색 조건에 맞는 협력사가 없습니다.'}
            </p>
            <p className="text-xs text-slate-400">
              호텔, 차량, 가이드, 골프장, 식당 등 주요 거래처와 특약 단가를 등록해 보세요.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#054e3a] rounded-xl transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>첫 협력사 등록하기</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 px-3 sm:px-0">
          {filteredPartners.map((partner) => {
            const kakaoLink = getKakaoUrlIfLink(partner.kakao);
            const zaloUrl = buildZaloUrl(partner.zalo);

            return (
              <article
                key={partner.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3.5">
                  {/* Card Header: Clean metadata line + Partner Title + Edit/Delete */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                        {partner.region && (
                          <>
                            <span className="font-semibold text-[#D97706]">
                              {partner.region}
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span className="font-semibold text-[#065F46]">
                          {partner.category}
                        </span>
                        {partner.contactPerson && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{partner.contactPerson}</span>
                          </>
                        )}
                      </div>
                      <h3 className="text-base font-bold text-slate-900 mt-0.5 truncate">
                        {partner.name}
                      </h3>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(partner)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:text-[#065F46] bg-slate-50 hover:bg-emerald-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        aria-label="협력사 수정"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>수정</span>
                      </button>

                      {confirmDeleteId === partner.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDeletePartner(partner)}
                            className="px-2.5 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg whitespace-nowrap cursor-pointer"
                          >
                            삭제 확인
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
                          >
                            취소
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(partner.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-red-600 hover:text-red-700 bg-red-50/70 hover:bg-red-100 border border-red-200/80 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                          aria-label="협력사 삭제"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>삭제</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Contact Info Line */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                    <span>
                      <strong className="font-semibold text-slate-500">전화:</strong>{' '}
                      <span className="font-mono tabular-nums">
                        {partner.phone || '-'}
                      </span>
                    </span>
                    <span>
                      <strong className="font-semibold text-slate-500">카톡:</strong>{' '}
                      <span className="font-mono">
                        {partner.kakao ? (kakaoLink ? '오픈채팅/링크' : partner.kakao) : '-'}
                      </span>
                    </span>
                    <span>
                      <strong className="font-semibold text-slate-500">Zalo:</strong>{' '}
                      <span className="font-mono tabular-nums">
                        {partner.zalo || '-'}
                      </span>
                    </span>
                  </div>

                  {/* Rates & Conditions Table */}
                  {partner.rates.length > 0 ? (
                    <div className="overflow-x-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                            <th className="py-2 px-3 whitespace-nowrap">세부 항목</th>
                            <th className="py-2 px-2.5 whitespace-nowrap text-right">공시가</th>
                            <th className="py-2 px-2.5 whitespace-nowrap text-right">특약가(Net)</th>
                            <th className="py-2 px-3 whitespace-nowrap text-right">할인 · 마진율</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {partner.rates.map((rate) => {
                            const { discountAmount, marginPercent } = calculateRateMetrics(
                              rate.normalPrice,
                              rate.netPrice
                            );
                            return (
                              <tr key={rate.id} className="hover:bg-slate-50/60">
                                <td className="py-2 px-3 font-medium text-slate-800">
                                  {rate.itemName || '-'}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                                  {formatMoneyByCurrency(rate.normalPrice, rate.currency)}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                                  {formatMoneyByCurrency(rate.netPrice, rate.currency)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                  <span
                                    className={
                                      discountAmount >= 0
                                        ? 'font-semibold text-[#065F46]'
                                        : 'font-semibold text-red-600'
                                    }
                                  >
                                    {discountAmount >= 0 ? '-' : '+'}
                                    {formatMoneyByCurrency(
                                      Math.abs(discountAmount),
                                      rate.currency
                                    )}{' '}
                                    ({marginPercent.toFixed(1)}%)
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="px-3 py-2.5 border border-slate-100 bg-slate-50/50 rounded-xl text-xs text-slate-400">
                      등록된 단가 항목이 없습니다.
                    </div>
                  )}

                  {/* Notes / Dispatch Instructions */}
                  {partner.notes && (
                    <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200/80 rounded-xl text-xs text-slate-600 whitespace-pre-line leading-relaxed">
                      <span className="font-semibold text-slate-700">수배 유의사항: </span>
                      {partner.notes}
                    </div>
                  )}
                </div>

                {/* One-Click Contact & Dispatch Action Bar */}
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
                  {/* 1) 전화 걸기 */}
                  <button
                    type="button"
                    onClick={() => handleCallPhone(partner)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Phone className="w-3.5 h-3.5 text-[#065F46]" />
                    <span>전화 걸기</span>
                  </button>

                  {/* 2) 카카오톡 */}
                  {kakaoLink ? (
                    <a
                      href={kakaoLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-amber-100/80 hover:bg-amber-200/80 border border-amber-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>카카오톡</span>
                      <ExternalLink className="w-3 h-3 opacity-70" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleCopyKakaoId(partner)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>카카오톡</span>
                    </button>
                  )}

                  {/* 3) Zalo 연결 */}
                  {zaloUrl ? (
                    <a
                      href={zaloUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-900 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-sky-600" />
                      <span>Zalo 연결</span>
                      <ExternalLink className="w-3 h-3 opacity-70" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        notify(`[${partner.name}] 등록된 Zalo 번호/ID가 없습니다.`)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-400 bg-slate-50 border border-slate-200 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Zalo 연결</span>
                    </button>
                  )}

                  {/* 4) 예약 요청 문구 복사 */}
                  <button
                    type="button"
                    onClick={() => handleCopyDispatchTemplate(partner)}
                    className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#054e3a] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>예약 요청 문구 복사</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Partner Create / Edit Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-3 sm:p-6"
          onClick={() => setFormOpen(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingId ? '협력사 정보 수정' : '신규 협력사 등록'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                aria-label="닫기"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePartner} className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Business Card AI Scan Banner */}
              <div className="border border-emerald-200 bg-emerald-50/50 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-[#065F46]">
                      📷 명함 사진으로 자동 입력 (AI 스캔)
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      한국어·영어·베트남어 명함을 촬영하거나 이미지를 올리면 회사명, 담당자, 연락처, Zalo, 주소가 자동 채워집니다.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      ref={cardInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleBusinessCardUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={scanningCard}
                      onClick={() => cardInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#054e3a] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      {scanningCard ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Camera className="w-4 h-4" />
                      )}
                      <span>
                        {scanningCard
                          ? '분석 중...'
                          : '📷 명함 사진 찍기 / 이미지 업로드'}
                      </span>
                    </button>
                    {cardPreviewUrl && !scanningCard && (
                      <button
                        type="button"
                        onClick={resetCardScanner}
                        className="px-2.5 py-2 text-[11px] font-medium text-slate-500 hover:text-slate-800 bg-white border border-slate-200 rounded-xl whitespace-nowrap cursor-pointer"
                      >
                        초기화
                      </button>
                    )}
                  </div>
                </div>

                {(cardPreviewUrl || scanningCard || cardScanMessage || cardScanError) && (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2 border-t border-emerald-200/70">
                    {cardPreviewUrl && (
                      <img
                        src={cardPreviewUrl}
                        alt="업로드된 명함 미리보기"
                        className="h-24 w-40 object-contain rounded-lg border border-slate-200 bg-white shrink-0"
                      />
                    )}
                    <div className="text-xs space-y-1">
                      {scanningCard && (
                        <div className="inline-flex items-center gap-2 font-semibold text-[#065F46]">
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          <span>AI가 명함 정보를 분석 중입니다...</span>
                        </div>
                      )}
                      {!scanningCard && cardScanMessage && (
                        <div className="inline-flex items-center gap-1.5 font-semibold text-[#065F46]">
                          <Check className="w-4 h-4 shrink-0" />
                          <span>{cardScanMessage}</span>
                        </div>
                      )}
                      {!scanningCard && cardScanError && (
                        <p className="font-medium text-red-600">{cardScanError}</p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Basic Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    지역
                  </label>
                  <select
                    value={regionInput}
                    onChange={(e) => setRegionInput(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
                  >
                    <option value="">공통 / 미지정</option>
                    {PARTNER_REGIONS.map((region) => (
                      <option key={region} value={region}>
                        {region}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    협력사명 *
                  </label>
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="예: 롱탄 골프 리조트, 쉐라톤 사이공"
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-semibold text-slate-600">
                      카테고리 *
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsCustomCategoryMode((prev) => !prev)}
                      className="text-[11px] font-semibold text-[#065F46] hover:underline cursor-pointer"
                    >
                      {isCustomCategoryMode ? '목록에서 선택' : '+ 직접 입력'}
                    </button>
                  </div>
                  {isCustomCategoryMode ? (
                    <input
                      type="text"
                      value={customCategoryInput}
                      onChange={(e) => setCustomCategoryInput(e.target.value)}
                      placeholder="새 카테고리명 입력"
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
                    />
                  ) : (
                    <select
                      value={categoryInput}
                      onChange={(e) => setCategoryInput(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
                    >
                      {allCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    담당자 이름 및 직책
                  </label>
                  <input
                    type="text"
                    value={contactPersonInput}
                    onChange={(e) => setContactPersonInput(e.target.value)}
                    placeholder="예: 김민수 팀장 / Ms. Linh (Sales)"
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
                  />
                </div>
              </div>

              {/* Contacts */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    전화번호
                  </label>
                  <input
                    type="text"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="예: +84-90-123-4567"
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    카카오톡 ID 또는 오픈채팅 링크
                  </label>
                  <input
                    type="text"
                    value={kakaoInput}
                    onChange={(e) => setKakaoInput(e.target.value)}
                    placeholder="예: id1234 또는 https://open.kakao.com/o/..."
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    잘로(Zalo) 전화번호 / ID
                  </label>
                  <input
                    type="text"
                    value={zaloInput}
                    onChange={(e) => setZaloInput(e.target.value)}
                    placeholder="예: 0901234567 또는 +84901234567"
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
                  />
                </div>
              </div>

              {/* Multi-Row Rates & Conditions */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-slate-800">
                      단가 및 조건 (일반 공시가 vs 망고투어 특약가)
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      할인액과 마진율(%)이 자동으로 계산됩니다.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddRateRow}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#065F46] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>항목 행 추가</span>
                  </button>
                </div>

                {/* Desktop (>=769px): 5-column table */}
                <div className="hidden min-[769px]:block overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                        <th className="py-2 px-3 min-w-[180px]">세부 항목명</th>
                        <th className="py-2 px-2.5 w-24">통화</th>
                        <th className="py-2 px-2.5 w-32 text-right">일반 가격(공시가)</th>
                        <th className="py-2 px-2.5 w-32 text-right">실 구매가(특약가)</th>
                        <th className="py-2 px-3 w-40 text-right">할인액 / 마진율</th>
                        <th className="py-2 px-2 w-10 text-center">삭제</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ratesInput.map((row) => {
                        const { discountAmount, marginPercent } = calculateRateMetrics(
                          row.normalPrice,
                          row.netPrice
                        );
                        return (
                          <tr key={row.id}>
                            <td className="py-2 px-3">
                              <input
                                type="text"
                                value={row.itemName}
                                onChange={(e) =>
                                  handleUpdateRateRow(row.id, { itemName: e.target.value })
                                }
                                placeholder="예: 주중 18홀 그린피, 디럭스룸"
                                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#065F46]"
                              />
                            </td>
                            <td className="py-2 px-2.5">
                              <select
                                value={row.currency}
                                onChange={(e) =>
                                  handleUpdateRateRow(row.id, {
                                    currency: e.target.value as PartnerCurrency,
                                  })
                                }
                                className="w-full px-2 py-1.5 text-xs font-mono font-semibold bg-slate-50 border border-slate-200 rounded-lg"
                              >
                                {PARTNER_CURRENCIES.map((cur) => (
                                  <option key={cur} value={cur}>
                                    {cur}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-2 px-2.5">
                              <input
                                type="number"
                                min={0}
                                step={row.currency === 'USD' ? 'any' : 1000}
                                value={row.normalPrice || ''}
                                onChange={(e) =>
                                  handleUpdateRateRow(row.id, {
                                    normalPrice: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                placeholder="0"
                                className="w-full px-2.5 py-1.5 text-right font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#065F46]"
                              />
                            </td>
                            <td className="py-2 px-2.5">
                              <input
                                type="number"
                                min={0}
                                step={row.currency === 'USD' ? 'any' : 1000}
                                value={row.netPrice || ''}
                                onChange={(e) =>
                                  handleUpdateRateRow(row.id, {
                                    netPrice: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                placeholder="0"
                                className="w-full px-2.5 py-1.5 text-right font-mono tabular-nums font-semibold bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#065F46]"
                              />
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <span
                                className={
                                  discountAmount >= 0
                                    ? 'font-semibold text-[#065F46]'
                                    : 'font-semibold text-red-600'
                                }
                              >
                                {formatMoneyByCurrency(discountAmount, row.currency)} (
                                {marginPercent.toFixed(1)}%)
                              </span>
                            </td>
                            <td className="py-2 px-2 text-center">
                              <button
                                type="button"
                                onClick={() => handleRemoveRateRow(row.id)}
                                className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                                aria-label="행 삭제"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile (<=768px): Stacked Card Layout */}
                <div className="min-[769px]:hidden space-y-3">
                  {ratesInput.map((row, idx) => {
                    const { discountAmount, marginPercent } = calculateRateMetrics(
                      row.normalPrice,
                      row.netPrice
                    );
                    const isPositiveMargin = discountAmount >= 0;
                    return (
                      <div
                        key={row.id}
                        className="border border-slate-200 bg-slate-50/60 rounded-xl p-3.5 space-y-3"
                      >
                        {/* Row 1: 세부 항목명 (100% width) + 우측 삭제(X) 버튼 */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <label className="text-[11px] font-semibold text-slate-500">
                              세부 항목명 #{idx + 1}
                            </label>
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={row.itemName}
                              onChange={(e) =>
                                handleUpdateRateRow(row.id, { itemName: e.target.value })
                              }
                              placeholder="예: 주중 18홀 그린피, 디럭스룸"
                              className="w-full flex-1 min-w-0 px-3 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#065F46]"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveRateRow(row.id)}
                              className="p-2.5 text-slate-400 hover:text-red-600 hover:bg-red-50 bg-white border border-slate-200 rounded-xl shrink-0 cursor-pointer"
                              aria-label="항목 삭제"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Row 2: 통화 선택 (좌측 30%) + 일반 가격 공시가 (우측 70%) */}
                        <div className="grid grid-cols-10 gap-2.5">
                          <div className="col-span-3 space-y-1">
                            <label className="block text-[11px] font-semibold text-slate-500">
                              통화
                            </label>
                            <select
                              value={row.currency}
                              onChange={(e) =>
                                handleUpdateRateRow(row.id, {
                                  currency: e.target.value as PartnerCurrency,
                                })
                              }
                              className="w-full px-2 py-2.5 text-sm font-mono font-semibold bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#065F46]"
                            >
                              {PARTNER_CURRENCIES.map((cur) => (
                                <option key={cur} value={cur}>
                                  {cur}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="col-span-7 space-y-1">
                            <label className="block text-[11px] font-semibold text-slate-500">
                              일반 가격 (공시가)
                            </label>
                            <input
                              type="number"
                              inputMode={row.currency === 'USD' ? 'decimal' : 'numeric'}
                              min={0}
                              step={row.currency === 'USD' ? 'any' : 1000}
                              value={row.normalPrice || ''}
                              onChange={(e) =>
                                handleUpdateRateRow(row.id, {
                                  normalPrice: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              placeholder="0"
                              className="w-full px-3 py-2.5 text-sm text-right font-mono tabular-nums bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#065F46]"
                            />
                          </div>
                        </div>

                        {/* Row 3: 실 구매가 특약가 (좌측 60%) + 자동 계산 할인액/마진율 배지 (우측 40%) */}
                        <div className="grid grid-cols-10 gap-2.5 items-end">
                          <div className="col-span-6 space-y-1">
                            <label className="block text-[11px] font-semibold text-slate-600">
                              실 구매가 (특약가)
                            </label>
                            <input
                              type="number"
                              inputMode={row.currency === 'USD' ? 'decimal' : 'numeric'}
                              min={0}
                              step={row.currency === 'USD' ? 'any' : 1000}
                              value={row.netPrice || ''}
                              onChange={(e) =>
                                handleUpdateRateRow(row.id, {
                                  netPrice: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              placeholder="0"
                              className="w-full px-3 py-2.5 text-sm text-right font-mono tabular-nums font-bold text-slate-900 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#065F46]"
                            />
                          </div>
                          <div className="col-span-4 space-y-1">
                            <span className="block text-[11px] font-semibold text-slate-500 text-right">
                              할인 · 마진율
                            </span>
                            <div
                              className={`w-full px-2.5 py-2 rounded-xl border text-right font-mono tabular-nums leading-tight ${
                                isPositiveMargin
                                  ? 'bg-emerald-50 border-emerald-200 text-[#065F46]'
                                  : 'bg-red-50 border-red-200 text-red-600'
                              }`}
                            >
                              <div className="text-xs font-bold break-all">
                                {formatMoneyByCurrency(discountAmount, row.currency)}
                              </div>
                              <div className="text-[11px] font-semibold opacity-90">
                                {marginPercent.toFixed(1)}%
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  비고 / 수배 유의사항
                </label>
                <textarea
                  rows={3}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="예: 취소 마감일 규정 (체크인 7일 전 무료 취소), 입금 계좌정보, 예약 시 필수 전달 양식(영문명/여권번호 등)"
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#065F46]"
                />
              </div>

              {formError && (
                <p className="text-xs font-medium text-red-600">{formError}</p>
              )}

              <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  {editingId && (
                    confirmModalDelete ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => {
                            const target = partners.find((p) => p.id === editingId);
                            if (target) {
                              void handleDeletePartner(target);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>삭제 확인</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmModalDelete(false)}
                          className="px-3 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl whitespace-nowrap cursor-pointer"
                        >
                          취소
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmModalDelete(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl whitespace-nowrap cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>협력사 삭제</span>
                      </button>
                    )
                  )}
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => setFormOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#054e3a] rounded-xl cursor-pointer disabled:opacity-50"
                  >
                    {saving ? '저장 중...' : editingId ? '수정 저장' : '협력사 저장'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Supabase partners Table SQL Modal */}
      {showSqlModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          onClick={() => setShowSqlModal(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Supabase 협력사(partners) 테이블 생성 SQL 안내
              </h3>
              <button
                type="button"
                onClick={() => setShowSqlModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                aria-label="닫기"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-600 leading-relaxed">
                Supabase 프로젝트의 SQL Editor에서 아래 쿼리를 실행하면 모든 기기에서 협력사 데이터가 실시간 DB로 동기화됩니다. 테이블 생성 전에도 현재 브라우저의 로컬 저장소에 자동 백업되어 정상 사용 가능합니다.
              </p>
              <div className="relative bg-slate-900 text-slate-100 rounded-xl p-4 text-[11px] font-mono overflow-x-auto">
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-sans font-semibold bg-slate-700 hover:bg-slate-600 text-white rounded-lg cursor-pointer"
                >
                  {copiedSql ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedSql ? '복사됨' : 'SQL 복사'}</span>
                </button>
                <pre className="pr-24 whitespace-pre-wrap">{PARTNERS_SETUP_SQL}</pre>
              </div>
            </div>
          </div>
        </div>
      )}

      {localToast && (
        <div className="fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl bg-slate-900 text-white text-xs font-medium shadow-lg">
          {localToast}
        </div>
      )}
    </div>
  );
};
