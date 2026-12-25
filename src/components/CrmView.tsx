import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  MessageSquareText,
  Search,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { Reservation } from '../types/erp';
import {
  buildCustomerCrmProfiles,
  buildCustomerProposalMessage,
  buildTagDistribution,
  CRM_TAG_META,
  CRM_TAGS,
  recommendProductsForCustomer,
  type CrmTag,
  type CustomerCrmProfile,
  type RecommendedProduct,
} from '../utils/crmAnalyzer';
import { formatKrw, formatUsd } from '../utils/storage';

interface CrmViewProps {
  reservations: Reservation[];
  onOpenReservationDetail: (reservationId: string) => void;
  onNotify?: (message: string) => void;
}

const TAG_BADGE_CLASS: Record<CrmTag, string> = {
  '#골프투어': 'bg-emerald-50 text-[#065F46] border-emerald-200',
  '#가족휴양': 'bg-amber-50 text-amber-900 border-amber-200',
  '#VIP단독투어': 'bg-slate-900 text-white border-slate-900',
  '#재방문유력': 'bg-sky-50 text-sky-900 border-sky-200',
  '#가성비자유여행': 'bg-slate-100 text-slate-700 border-slate-200',
};

async function copyTextToClipboard(text: string): Promise<boolean> {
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

export const CrmView: React.FC<CrmViewProps> = ({
  reservations,
  onOpenReservationDetail,
  onNotify,
}) => {
  const [selectedTagFilter, setSelectedTagFilter] = useState<'ALL' | CrmTag>('ALL');
  const [hoveredTag, setHoveredTag] = useState<CrmTag | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'spend' | 'visits' | 'recent'>('spend');
  const [selectedCustomerKey, setSelectedCustomerKey] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string>('');

  const profiles = useMemo(
    () => buildCustomerCrmProfiles(reservations),
    [reservations]
  );

  const tagDistribution = useMemo(
    () => buildTagDistribution(profiles),
    [profiles]
  );

  const kpiSummary = useMemo(() => {
    const totalCustomers = profiles.length;
    const totalRevenueKrw = profiles.reduce((sum, p) => sum + p.totalSpentKrw, 0);
    const totalRevenueUsd = profiles.reduce((sum, p) => sum + p.totalSpentUsd, 0);
    const repeatLikelyCount = profiles.filter((p) =>
      p.tags.includes('#재방문유력')
    ).length;
    const vipCount = profiles.filter((p) =>
      p.tags.includes('#VIP단독투어')
    ).length;
    const avgRevenueKrw =
      totalCustomers > 0 ? Math.round(totalRevenueKrw / totalCustomers) : 0;

    return {
      totalCustomers,
      totalRevenueKrw,
      totalRevenueUsd,
      repeatLikelyCount,
      vipCount,
      avgRevenueKrw,
    };
  }, [profiles]);

  const filteredProfiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = profiles.filter((p) => {
      if (selectedTagFilter !== 'ALL' && !p.tags.includes(selectedTagFilter)) {
        return false;
      }
      if (!q) return true;
      const hay = `${p.customerName} ${p.tags.join(' ')} ${p.preferredOptions.join(' ')} ${p.bookings.map((b) => `${b.productName} ${b.destination}`).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'visits') {
        if (b.visitCount !== a.visitCount) return b.visitCount - a.visitCount;
        return b.totalSpentKrw - a.totalSpentKrw;
      }
      if (sortBy === 'recent') {
        return b.lastVisitDate.localeCompare(a.lastVisitDate);
      }
      if (b.totalSpentKrw !== a.totalSpentKrw) return b.totalSpentKrw - a.totalSpentKrw;
      return b.visitCount - a.visitCount;
    });
  }, [profiles, selectedTagFilter, searchQuery, sortBy]);

  useEffect(() => {
    if (filteredProfiles.length === 0) {
      setSelectedCustomerKey('');
      return;
    }
    const stillVisible = filteredProfiles.some((p) => p.key === selectedCustomerKey);
    if (!stillVisible) {
      setSelectedCustomerKey(filteredProfiles[0].key);
    }
  }, [filteredProfiles, selectedCustomerKey]);

  const selectedProfile: CustomerCrmProfile | null = useMemo(
    () =>
      filteredProfiles.find((p) => p.key === selectedCustomerKey) ||
      filteredProfiles[0] ||
      null,
    [filteredProfiles, selectedCustomerKey]
  );

  const recommendedProducts: RecommendedProduct[] = useMemo(() => {
    if (!selectedProfile) return [];
    return recommendProductsForCustomer(selectedProfile);
  }, [selectedProfile]);

  const bundleProposalText = useMemo(() => {
    if (!selectedProfile || recommendedProducts.length === 0) return '';
    return buildCustomerProposalMessage(selectedProfile, recommendedProducts, 'bundle');
  }, [selectedProfile, recommendedProducts]);

  // SVG Donut Geometry
  const donutSegments = useMemo(() => {
    const totalCount = tagDistribution.reduce((sum, item) => sum + item.count, 0);
    const radius = 64;
    const circumference = 2 * Math.PI * radius;
    let cumulativeFraction = 0;

    return tagDistribution.map((item) => {
      const fraction = totalCount > 0 ? item.count / totalCount : 0;
      const strokeLength = fraction * circumference;
      const dashArray = `${strokeLength} ${circumference}`;
      const dashOffset = -cumulativeFraction * circumference;
      cumulativeFraction += fraction;

      return {
        ...item,
        radius,
        circumference,
        dashArray,
        dashOffset,
      };
    });
  }, [tagDistribution]);

  const handleCopyProposal = async (
    keyId: string,
    text: string,
    label: string
  ) => {
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(keyId);
      setTimeout(() => {
        setCopiedId((prev) => (prev === keyId ? '' : prev));
      }, 2200);
      onNotify?.(label);
    } else {
      onNotify?.('클립보드 복사에 실패했습니다. 텍스트를 직접 복사해 주세요.');
    }
  };

  if (profiles.length === 0) {
    return (
      <section className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl p-12 text-center space-y-3">
        <Users className="w-8 h-8 text-slate-300 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">
          분석할 고객 예약 데이터가 아직 없습니다.
        </h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          견적/예약 관리에서 고객 예약이 등록되면 Supabase 데이터를 자동 분석하여 성향 태그, 비율 차트, 맞춤 추천 상품을 생성합니다.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Top KPI Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 px-3 sm:px-0">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="text-[11px] font-semibold text-slate-500">분석 고객 수</div>
          <div className="mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900">
            {kpiSummary.totalCustomers}명
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Supabase 예약·정산 기반 집계
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="text-[11px] font-semibold text-slate-500">재방문 유력 고객</div>
          <div className="mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#065F46]">
            {kpiSummary.repeatLikelyCount}명
          </div>
          <div className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums">
            VIP 성향 {kpiSummary.vipCount}명 포함
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="text-[11px] font-semibold text-slate-500">고객 누적 결제 총액</div>
          <div className="mt-1.5 text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 truncate">
            {formatKrw(kpiSummary.totalRevenueKrw)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums">
            {formatUsd(kpiSummary.totalRevenueUsd)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="text-[11px] font-semibold text-slate-500">고객당 평균 누적액</div>
          <div className="mt-1.5 text-lg sm:text-xl font-bold font-mono tabular-nums text-[#D97706] truncate">
            {formatKrw(kpiSummary.avgRevenueKrw)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            세일즈 업셀링 타깃 기준
          </div>
        </div>
      </section>

      {/* Section 1: Donut Chart & Persona Distribution */}
      <section className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              고객 성향 자동 분류 비율
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              예약 상품·원가 내역·결제 규모를 분석해 5대 세일즈 성향 태그를 자동 부여합니다. 차트나 태그를 클릭하면 해당 고객만 필터링됩니다.
            </p>
          </div>
          {selectedTagFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => setSelectedTagFilter('ALL')}
              className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              전체 성향 보기
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center pt-5">
          {/* Interactive SVG Donut Chart */}
          <div className="lg:col-span-5 flex flex-col items-center justify-center">
            <div className="relative w-52 h-52 sm:w-56 sm:h-56 flex items-center justify-center">
              <svg
                viewBox="0 0 180 180"
                className="w-full h-full -rotate-90"
                role="img"
                aria-label="고객 성향별 비율 도넛 차트"
              >
                <circle
                  cx="90"
                  cy="90"
                  r="64"
                  fill="none"
                  stroke="#f1f5f9"
                  strokeWidth="22"
                />
                {donutSegments.map((seg) => {
                  if (seg.count === 0) return null;
                  const isActive =
                    selectedTagFilter === seg.tag || hoveredTag === seg.tag;
                  return (
                    <circle
                      key={seg.tag}
                      cx="90"
                      cy="90"
                      r={seg.radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth={isActive ? 26 : 22}
                      strokeDasharray={seg.dashArray}
                      strokeDashoffset={seg.dashOffset}
                      className="transition-all duration-200 cursor-pointer"
                      opacity={
                        selectedTagFilter === 'ALL' || selectedTagFilter === seg.tag
                          ? 1
                          : 0.3
                      }
                      onMouseEnter={() => setHoveredTag(seg.tag)}
                      onMouseLeave={() => setHoveredTag(null)}
                      onClick={() =>
                        setSelectedTagFilter((prev) =>
                          prev === seg.tag ? 'ALL' : seg.tag
                        )
                      }
                    />
                  );
                })}
              </svg>

              {/* Center Metric */}
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-6">
                <span className="text-[11px] font-semibold text-slate-400">
                  {hoveredTag || (selectedTagFilter !== 'ALL' ? selectedTagFilter : '총 분석 고객')}
                </span>
                <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {hoveredTag
                    ? `${tagDistribution.find((d) => d.tag === hoveredTag)?.percent.toFixed(1) || '0.0'}%`
                    : selectedTagFilter !== 'ALL'
                    ? `${filteredProfiles.length}명`
                    : `${profiles.length}명`}
                </span>
                <span className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  {hoveredTag
                    ? `${tagDistribution.find((d) => d.tag === hoveredTag)?.count || 0}명 해당`
                    : '중복 성향 포함 비율'}
                </span>
              </div>
            </div>
          </div>

          {/* Right Legend & Filter List */}
          <div className="lg:col-span-7 divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {tagDistribution.map((item) => {
              const active = selectedTagFilter === item.tag;
              const meta = CRM_TAG_META[item.tag];
              return (
                <button
                  key={item.tag}
                  type="button"
                  onMouseEnter={() => setHoveredTag(item.tag)}
                  onMouseLeave={() => setHoveredTag(null)}
                  onClick={() =>
                    setSelectedTagFilter((prev) =>
                      prev === item.tag ? 'ALL' : item.tag
                    )
                  }
                  className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                    active ? 'bg-emerald-50/70' : 'bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-3 h-3 rounded-sm shrink-0"
                      style={{ backgroundColor: item.color }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs sm:text-sm font-bold text-slate-900 whitespace-nowrap">
                          {item.tag}
                        </span>
                        <span className="text-[11px] text-slate-500 truncate">
                          {meta.label}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">
                        {meta.description}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                    <span className="text-xs font-semibold text-slate-700">
                      {item.count}명
                    </span>
                    <span className="w-12 text-right text-xs font-bold text-slate-900">
                      {item.percent.toFixed(1)}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 2: Customer Directory + Customer Detail & Next-Best Recommendations */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
        {/* Left Column: Filterable Customer List */}
        <section className="lg:col-span-5 bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                고객 세그먼트 목록 ({filteredProfiles.length}명)
              </h3>
              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as 'spend' | 'visits' | 'recent')
                }
                className="px-2.5 py-1 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#065F46]"
                aria-label="고객 정렬 기준"
              >
                <option value="spend">누적 결제액순</option>
                <option value="visits">방문 횟수순</option>
                <option value="recent">최근 방문순</option>
              </select>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="고객명, 상품명, 선호 옵션 검색..."
                className="pl-8 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl w-full focus:outline-none focus:bg-white focus:border-[#065F46]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedTagFilter('ALL')}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  selectedTagFilter === 'ALL'
                    ? 'bg-[#065F46] text-white border-[#065F46]'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                전체
              </button>
              {CRM_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() =>
                    setSelectedTagFilter((prev) => (prev === tag ? 'ALL' : tag))
                  }
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    selectedTagFilter === tag
                      ? 'bg-[#065F46] text-white border-[#065F46]'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100 max-h-[640px] overflow-y-auto">
            {filteredProfiles.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">
                선택한 조건에 해당하는 고객이 없습니다.
              </div>
            ) : (
              filteredProfiles.map((profile) => {
                const isSelected = selectedProfile?.key === profile.key;
                return (
                  <button
                    key={profile.key}
                    type="button"
                    onClick={() => setSelectedCustomerKey(profile.key)}
                    className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-50/70'
                        : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-900 truncate">
                            {profile.customerName} 고객님
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            {profile.visitCount}회 방문
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span className="font-semibold text-[#065F46]">
                            {profile.tags.join(' ')}
                          </span>
                        </div>
                      </div>

                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <div className="text-xs font-bold text-slate-900">
                          {formatKrw(profile.totalSpentKrw)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {formatUsd(profile.totalSpentUsd)}
                        </div>
                      </div>
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="truncate">
                        선호: {profile.preferredOptions.slice(0, 3).join(' · ')}
                      </span>
                      <span className="font-mono tabular-nums shrink-0">
                        최근 {profile.lastVisitDate || '-'}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Column: Selected Customer 360 Summary & 2 Recommended Products */}
        <section className="lg:col-span-7 space-y-4 sm:space-y-5">
          {selectedProfile ? (
            <>
              {/* Customer Profile Summary Card */}
              <div className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl p-4 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-500">
                      선택 고객 성향 프로필
                    </div>
                    <h3 className="text-lg sm:text-xl font-bold text-slate-900 mt-0.5">
                      {selectedProfile.customerName} 고객님
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {selectedProfile.tags.map((tag) => (
                      <span
                        key={tag}
                        className={`px-2.5 py-1 text-[11px] font-bold border rounded-md whitespace-nowrap ${TAG_BADGE_CLASS[tag]}`}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Summary Metrics Row */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
                  <div>
                    <div className="text-[11px] text-slate-400">누적 결제액</div>
                    <div className="mt-0.5 text-sm sm:text-base font-bold font-mono tabular-nums text-slate-900">
                      {formatKrw(selectedProfile.totalSpentKrw)}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500">
                      {formatUsd(selectedProfile.totalSpentUsd)}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] text-slate-400">방문 횟수</div>
                    <div className="mt-0.5 text-sm sm:text-base font-bold font-mono tabular-nums text-[#065F46]">
                      {selectedProfile.visitCount}회
                    </div>
                    <div className="text-[11px] text-slate-500">
                      행사완료 {selectedProfile.completedCount}건
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] text-slate-400">평균 동반 인원</div>
                    <div className="mt-0.5 text-sm sm:text-base font-bold font-mono tabular-nums text-slate-900">
                      {selectedProfile.avgGroupSize}명
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500">
                      최근 {selectedProfile.lastVisitDate || '-'}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] text-slate-400">골프 라운딩</div>
                    <div className="mt-0.5 text-sm sm:text-base font-bold font-mono tabular-nums text-[#D97706]">
                      {selectedProfile.golfRoundsCount}회
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {selectedProfile.topCategories.join(' · ') || '일반 투어'}
                    </div>
                  </div>
                </div>

                {/* Preferred Options & Tag Reasoning */}
                <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="font-semibold text-slate-500 shrink-0">
                      선호 옵션 요약:
                    </span>
                    <span className="font-medium text-slate-800">
                      {selectedProfile.preferredOptions.join(' · ')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="font-semibold text-slate-500 shrink-0">
                      성향 분류 근거:
                    </span>
                    <span className="text-slate-600">
                      {selectedProfile.tagReasons.join(' / ')}
                    </span>
                  </div>
                </div>

                {/* Compact Booking History */}
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="text-[11px] font-semibold text-slate-500">
                    누적 예약 이력 ({selectedProfile.bookings.length}건)
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {selectedProfile.bookings.slice(0, 4).map((b) => (
                      <div
                        key={b.id}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50/40"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono tabular-nums">
                            <span>{b.bookingCode}</span>
                            <span aria-hidden="true">·</span>
                            <span>{b.startDate || '-'}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-sans font-semibold text-slate-600">
                              {b.status}
                            </span>
                          </div>
                          <div className="font-semibold text-slate-900 truncate mt-0.5">
                            {b.productName}
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="font-mono tabular-nums font-bold text-slate-800">
                            {formatKrw(b.amountKrw)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onOpenReservationDetail(b.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#065F46] hover:bg-emerald-50 border border-slate-200 bg-white rounded-lg whitespace-nowrap cursor-pointer"
                          >
                            <span>상세</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Next-Best 2 Product Recommendations + Proposal Copy */}
              <div className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl p-4 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#065F46]">
                      <Sparkles className="w-4 h-4 text-[#D97706]" />
                      <span>세일즈 맞춤 상품 추천 TOP 2</span>
                    </div>
                    <h4 className="text-base font-bold text-slate-900 mt-0.5">
                      {selectedProfile.customerName} 고객님께 다음 제안 추천 상품
                    </h4>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      handleCopyProposal(
                        `bundle-${selectedProfile.key}`,
                        bundleProposalText,
                        `'${selectedProfile.customerName} 고객님' 2종 맞춤 제안서가 복사되었습니다.`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#054e3a] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedId === `bundle-${selectedProfile.key}` ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {copiedId === `bundle-${selectedProfile.key}`
                        ? '복사 완료!'
                        : '2개 상품 카톡 제안서 복사'}
                    </span>
                  </button>
                </div>

                {/* Two Recommended Product Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {recommendedProducts.map((product, index) => {
                    const singleProposal = buildCustomerProposalMessage(
                      selectedProfile,
                      [product],
                      'single'
                    );
                    const copyKey = `single-${selectedProfile.key}-${product.id}`;
                    const isCopied = copiedId === copyKey;

                    return (
                      <article
                        key={product.id}
                        className="border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-4 bg-slate-50/40"
                      >
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                            <span className="text-[#065F46]">
                              추천 0{index + 1} · {product.region}
                            </span>
                            <span className="font-mono text-slate-500">
                              {product.duration}
                            </span>
                          </div>

                          <div>
                            <h5 className="text-sm font-bold text-slate-900 leading-snug">
                              {product.title}
                            </h5>
                            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                              {product.pitchSummary}
                            </p>
                          </div>

                          <div className="flex items-baseline justify-between gap-2 pt-2 border-t border-slate-200/70">
                            <span className="text-[11px] text-slate-500">
                              {product.priceUnit}
                            </span>
                            <div className="text-right font-mono tabular-nums">
                              <span className="text-sm font-bold text-slate-900">
                                {formatUsd(product.estimatedPriceUsd)}
                              </span>
                              <span className="text-[11px] text-slate-500 ml-1.5">
                                (약 {formatKrw(product.estimatedPriceKrw)})
                              </span>
                            </div>
                          </div>

                          <ul className="space-y-1 text-xs text-slate-600">
                            {product.highlights.map((hl) => (
                              <li key={hl} className="flex items-start gap-1.5">
                                <span
                                  className="text-[#065F46] font-bold shrink-0"
                                  aria-hidden="true"
                                >
                                  ·
                                </span>
                                <span>{hl}</span>
                              </li>
                            ))}
                          </ul>

                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#D97706] pt-1">
                            <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                            <span>{product.matchReason}</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            handleCopyProposal(
                              copyKey,
                              singleProposal,
                              `'${product.title}' 카톡/문자 제안서가 복사되었습니다.`
                            )
                          }
                          className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
                            isCopied
                              ? 'bg-[#065F46] text-white border-[#065F46]'
                              : 'bg-white text-slate-900 border-slate-200 hover:bg-amber-50 hover:border-amber-300'
                          }`}
                        >
                          {isCopied ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <MessageSquareText className="w-3.5 h-3.5 text-[#D97706]" />
                          )}
                          <span>
                            {isCopied
                              ? '제안서 복사됨'
                              : '카카오톡/문자 제안서 복사'}
                          </span>
                        </button>
                      </article>
                    );
                  })}
                </div>

                {/* Live Preview of Auto-Generated Sales Message */}
                <div className="pt-2 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-500">
                      자동 생성 카카오톡/문자 제안서 미리보기 (2개 상품 종합)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyProposal(
                          `preview-${selectedProfile.key}`,
                          bundleProposalText,
                          `'${selectedProfile.customerName} 고객님' 제안서 문구가 복사되었습니다.`
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#065F46] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      {copiedId === `preview-${selectedProfile.key}` ? (
                        <Check className="w-3 h-3" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>전체 문구 복사</span>
                    </button>
                  </div>
                  <pre className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 font-sans whitespace-pre-wrap leading-relaxed">
                    {bundleProposalText}
                  </pre>
                </div>
              </div>
            </>
          ) : (
            <div className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl p-12 text-center text-xs text-slate-400">
              좌측 목록에서 고객을 선택하면 상세 성향 요약과 맞춤 추천 상품이 표시됩니다.
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
