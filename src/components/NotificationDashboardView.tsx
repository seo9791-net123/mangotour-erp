import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  Filter,
  PlaneTakeoff,
  Wallet,
} from 'lucide-react';
import type { CostCurrency, Reservation, ScheduleItem, UserRole } from '../types/erp';
import {
  convertCostAmount,
  DEFAULT_KRW_RATE,
  DEFAULT_VND_RATE,
  formatKrw,
  formatUsd,
  getCostItemCurrency,
  getCostItemOriginalAmount,
  resolveEffectiveBookingStatus,
} from '../utils/storage';

interface NotificationDashboardViewProps {
  reservations: Reservation[];
  role: UserRole;
  onOpenReservationDetail: (reservationId: string) => void;
}

type SectionKey = 'all' | 'urgent' | 'missing' | 'finance' | 'followup';

const WEEKDAYS_KO = ['일', '월', '화', '수', '목', '금', '토'] as const;

function getHoChiMinhTodayIso(): string {
  const hcmNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const y = hcmNow.getUTCFullYear();
  const m = String(hcmNow.getUTCMonth() + 1).padStart(2, '0');
  const d = String(hcmNow.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIsoToUtcMs(iso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function addDaysIso(iso: string, days: number): string {
  const ms = parseIsoToUtcMs(iso);
  if (ms === null) return iso;
  const dt = new Date(ms + days * 24 * 60 * 60 * 1000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffDaysIso(targetIso: string, baseIso: string): number | null {
  const targetMs = parseIsoToUtcMs(targetIso);
  const baseMs = parseIsoToUtcMs(baseIso);
  if (targetMs === null || baseMs === null) return null;
  return Math.round((targetMs - baseMs) / (24 * 60 * 60 * 1000));
}

function formatDateWithWeekday(iso: string): string {
  const ms = parseIsoToUtcMs(iso);
  if (ms === null) return iso || '-';
  const dt = new Date(ms);
  return `${iso} (${WEEKDAYS_KO[dt.getUTCDay()]})`;
}

function formatShortDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return iso || '-';
  return `${iso.slice(5, 7)}.${iso.slice(8, 10)}`;
}

function formatDdayBadge(diff: number | null): string {
  if (diff === null) return '일정 미정';
  if (diff === 0) return 'D-DAY';
  if (diff > 0) return `D-${diff}`;
  return `D+${Math.abs(diff)}`;
}

function formatCurrencyList(usd: number, vnd: number, krw: number): string {
  const parts: string[] = [];
  if (usd > 0) parts.push(formatUsd(usd));
  if (vnd > 0) parts.push(`${new Intl.NumberFormat('ko-KR').format(Math.round(vnd))} VND`);
  if (krw > 0) parts.push(formatKrw(krw));
  return parts.join(' + ');
}

interface UrgentItem {
  reservation: Reservation;
  timingLabel: '오늘 출발' | '내일 출발' | '현지 진행 중';
  timingRank: number;
  targetDate: string;
  relevantSchedules: ScheduleItem[];
}

interface MissingAssignmentItem {
  reservation: Reservation;
  dDay: number;
  missingGolfItems: string[];
  missingNoteItems: string[];
}

interface FinanceAlertItem {
  reservation: Reservation;
  depositUnpaid: boolean;
  balanceUnpaid: boolean;
  unpaidCostCount: number;
  unpaidCostTotalKrw: number;
  unpaidCostByCurrency: Record<CostCurrency, number>;
  earliestUnpaidServiceDate: string;
}

interface FollowupItem {
  reservation: Reservation;
  dDay: number | null;
  daysSinceCreated: number | null;
}

export const NotificationDashboardView: React.FC<NotificationDashboardViewProps> = ({
  reservations,
  role,
  onOpenReservationDetail,
}) => {
  const hcmTodayIso = useMemo(() => getHoChiMinhTodayIso(), []);
  const hcmTomorrowIso = useMemo(() => addDaysIso(hcmTodayIso, 1), [hcmTodayIso]);

  const [selectedManager, setSelectedManager] = useState<string>('ALL');
  const [activeSection, setActiveSection] = useState<SectionKey>('all');

  const urgentRef = useRef<HTMLElement | null>(null);
  const missingRef = useRef<HTMLElement | null>(null);
  const financeRef = useRef<HTMLElement | null>(null);
  const followupRef = useRef<HTMLElement | null>(null);

  const safeReservations = useMemo(
    () => (Array.isArray(reservations) ? reservations.filter(Boolean) : []),
    [reservations]
  );

  // 담당자 드롭다운 목록 추출
  const managerOptions = useMemo(() => {
    const set = new Set<string>();
    safeReservations.forEach((res) => {
      const name = (res.managerName || '').trim();
      if (name) set.add(name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ko-KR'));
  }, [safeReservations]);

  // 담당자 필터 적용된 예약 목록
  const managerFilteredReservations = useMemo(() => {
    if (selectedManager === 'ALL') return safeReservations;
    return safeReservations.filter(
      (res) => (res.managerName || '').trim() === selectedManager
    );
  }, [safeReservations, selectedManager]);

  // ① [긴급/당일 브리핑] 오늘 & 내일 출발 + 현지 진행 중 행사
  const urgentItems = useMemo<UrgentItem[]>(() => {
    const items: UrgentItem[] = [];

    managerFilteredReservations.forEach((res) => {
      const status = resolveEffectiveBookingStatus(res, hcmTodayIso);
      if (status !== '예약확정' && status !== '행사완료') return;

      const start = (res.startDate || '').trim();
      const end = (res.endDate || start).trim();
      if (!start) return;

      const isTodayDeparture = start === hcmTodayIso;
      const isTomorrowDeparture = start === hcmTomorrowIso;
      const isOngoing = start <= hcmTodayIso && end >= hcmTodayIso;

      if (!isTodayDeparture && !isTomorrowDeparture && !isOngoing) return;

      const timingLabel: UrgentItem['timingLabel'] = isTodayDeparture
        ? '오늘 출발'
        : isOngoing
          ? '현지 진행 중'
          : '내일 출발';
      const timingRank = isTodayDeparture ? 0 : isOngoing ? 1 : 2;
      const targetDate = isTomorrowDeparture ? hcmTomorrowIso : hcmTodayIso;

      const allSchedules = Array.isArray(res.scheduleItems) ? res.scheduleItems : [];
      const daySchedules = allSchedules.filter((sch) => sch?.date === targetDate);
      const relevantSchedules =
        daySchedules.length > 0
          ? daySchedules
          : allSchedules.filter((sch) => sch?.date === start).slice(0, 3);

      items.push({
        reservation: res,
        timingLabel,
        timingRank,
        targetDate,
        relevantSchedules,
      });
    });

    return items.sort((a, b) => {
      if (a.timingRank !== b.timingRank) return a.timingRank - b.timingRank;
      return (a.reservation.startDate || '').localeCompare(b.reservation.startDate || '');
    });
  }, [managerFilteredReservations, hcmTodayIso, hcmTomorrowIso]);

  // ② [수배 및 배정 누락 경고] 출발 임박(D-7 이내) 미확인 건
  const missingItems = useMemo<MissingAssignmentItem[]>(() => {
    const items: MissingAssignmentItem[] = [];

    managerFilteredReservations.forEach((res) => {
      const status = resolveEffectiveBookingStatus(res, hcmTodayIso);
      if (status !== '예약확정') return;

      const start = (res.startDate || '').trim();
      const dDay = diffDaysIso(start, hcmTodayIso);
      if (dDay === null || dDay < 0 || dDay > 7) return;

      const schedules = Array.isArray(res.scheduleItems) ? res.scheduleItems : [];
      const missingGolfItems: string[] = [];
      const missingNoteItems: string[] = [];

      schedules.forEach((sch) => {
        if (!sch) return;
        const dateTag = formatShortDate(sch.date);
        const titleLabel = sch.golfCourseName || sch.title || '일정';
        if (sch.type === 'GOLF' && sch.golfBookingStatus !== '확정') {
          missingGolfItems.push(`${dateTag} ${titleLabel} (${sch.golfBookingStatus || '대기'})`);
        }
        if (!String(sch.vehicleGuideNote || '').trim()) {
          missingNoteItems.push(`${dateTag} ${sch.title || '일정'}`);
        }
      });

      if (missingGolfItems.length > 0 || missingNoteItems.length > 0) {
        items.push({
          reservation: res,
          dDay,
          missingGolfItems,
          missingNoteItems,
        });
      }
    });

    return items.sort((a, b) => a.dDay - b.dDay);
  }, [managerFilteredReservations, hcmTodayIso]);

  // ③ [자금 및 정산 알림] 미입금 및 현지 지출 미지급 건
  const financeItems = useMemo<FinanceAlertItem[]>(() => {
    const items: FinanceAlertItem[] = [];

    managerFilteredReservations.forEach((res) => {
      const status = resolveEffectiveBookingStatus(res, hcmTodayIso);
      if (status === '예약취소') return;

      const depositUnpaid = !res.depositPaid && (Number(res.depositAmountUsd) || 0) > 0;
      const start = (res.startDate || '').trim();
      const dDay = diffDaysIso(start, hcmTodayIso);
      const balanceDueReached = dDay !== null && dDay <= 7;
      const balanceUnpaid =
        balanceDueReached && !res.balancePaid && (Number(res.balanceAmountUsd) || 0) > 0;

      const krwRate = Number(res.exchangeRate) > 0 ? Number(res.exchangeRate) : DEFAULT_KRW_RATE;
      const vndRate =
        Number(res.vndExchangeRate) > 0 ? Number(res.vndExchangeRate) : DEFAULT_VND_RATE;

      const costs = Array.isArray(res.costItems) ? res.costItems : [];
      let unpaidCostCount = 0;
      let unpaidCostTotalKrw = 0;
      const unpaidCostByCurrency: Record<CostCurrency, number> = { USD: 0, VND: 0, KRW: 0 };
      let earliestUnpaidServiceDate = '';

      costs.forEach((cost) => {
        if (!cost || cost.paid) return;
        const rawServiceDate = String(
          cost.serviceDate || (cost as { service_date?: string }).service_date || ''
        ).trim();
        const effectiveDate = /^\d{4}-\d{2}-\d{2}$/.test(rawServiceDate)
          ? rawServiceDate
          : start;

        if (!effectiveDate || effectiveDate > hcmTodayIso) return;

        const currency = getCostItemCurrency(cost);
        const originalAmount = getCostItemOriginalAmount(cost);
        const converted = convertCostAmount(originalAmount, currency, krwRate, vndRate);

        unpaidCostCount += 1;
        unpaidCostTotalKrw += converted.costKrw;
        unpaidCostByCurrency[currency] += originalAmount;
        if (!earliestUnpaidServiceDate || effectiveDate < earliestUnpaidServiceDate) {
          earliestUnpaidServiceDate = effectiveDate;
        }
      });

      if (depositUnpaid || balanceUnpaid || unpaidCostCount > 0) {
        items.push({
          reservation: res,
          depositUnpaid,
          balanceUnpaid,
          unpaidCostCount,
          unpaidCostTotalKrw,
          unpaidCostByCurrency,
          earliestUnpaidServiceDate,
        });
      }
    });

    return items.sort((a, b) => {
      const aUrgency = (a.balanceUnpaid ? 2 : 0) + (a.unpaidCostCount > 0 ? 2 : 0) + (a.depositUnpaid ? 1 : 0);
      const bUrgency = (b.balanceUnpaid ? 2 : 0) + (b.unpaidCostCount > 0 ? 2 : 0) + (b.depositUnpaid ? 1 : 0);
      if (aUrgency !== bUrgency) return bUrgency - aUrgency;
      return (a.reservation.startDate || '').localeCompare(b.reservation.startDate || '');
    });
  }, [managerFilteredReservations, hcmTodayIso]);

  // ④ [영업 팔로업] 견적 대기 장기 미확정 건
  const followupItems = useMemo<FollowupItem[]>(() => {
    const items: FollowupItem[] = [];

    managerFilteredReservations.forEach((res) => {
      const status = resolveEffectiveBookingStatus(res, hcmTodayIso);
      if (status !== '견적대기') return;

      const dDay = diffDaysIso(res.startDate || '', hcmTodayIso);
      const createdIso = String(res.createdAt || '').slice(0, 10);
      const createdDiff = diffDaysIso(hcmTodayIso, createdIso);
      const daysSinceCreated = createdDiff !== null && createdDiff >= 0 ? createdDiff : null;

      items.push({
        reservation: res,
        dDay,
        daysSinceCreated,
      });
    });

    return items.sort((a, b) => {
      const aStart = a.reservation.startDate || '9999-12-31';
      const bStart = b.reservation.startDate || '9999-12-31';
      if (aStart !== bStart) return aStart.localeCompare(bStart);
      return (a.reservation.createdAt || '').localeCompare(b.reservation.createdAt || '');
    });
  }, [managerFilteredReservations, hcmTodayIso]);

  const totalAlertsCount =
    urgentItems.length + missingItems.length + financeItems.length + followupItems.length;

  const handleKpiClick = (section: Exclude<SectionKey, 'all'>) => {
    const nextSection = activeSection === section ? 'all' : section;
    setActiveSection(nextSection);
    const refMap = {
      urgent: urgentRef,
      missing: missingRef,
      finance: financeRef,
      followup: followupRef,
    };
    if (nextSection !== 'all') {
      setTimeout(() => {
        refMap[nextSection].current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    }
  };

  const showSection = (section: Exclude<SectionKey, 'all'>) =>
    activeSection === 'all' || activeSection === section;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Top Control Bar: Ho Chi Minh Local Date + Manager Filter + Section Reset */}
      <div className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#065F46] shrink-0">
            <Bell className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                호치민 운영 알림 센터
              </h2>
              <span className="text-xs font-mono font-semibold text-[#065F46]">
                {formatDateWithWeekday(hcmTodayIso)} (UTC+7)
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              당일 출발·수배 누락·미수/미지급·견적 팔로업 {totalAlertsCount}건을 자동 분석했습니다.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {activeSection !== 'all' && (
            <button
              type="button"
              onClick={() => setActiveSection('all')}
              className="px-3 py-2 text-xs font-semibold text-[#065F46] bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              전체 4개 영역 보기
            </button>
          )}

          <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl flex-1 sm:flex-initial">
            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <label htmlFor="dashboard-manager-filter" className="text-xs font-semibold text-slate-600 whitespace-nowrap">
              담당자:
            </label>
            <select
              id="dashboard-manager-filter"
              value={selectedManager}
              onChange={(e) => setSelectedManager(e.target.value)}
              className="text-xs font-semibold text-slate-900 bg-transparent focus:outline-none cursor-pointer w-full sm:w-auto"
            >
              <option value="ALL">전체 보기</option>
              {managerOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 px-3 sm:px-0">
        {/* KPI 1: 긴급/당일 브리핑 */}
        <button
          type="button"
          onClick={() => handleKpiClick('urgent')}
          className={`text-left bg-white border rounded-xl sm:rounded-2xl p-4 sm:p-5 transition-colors cursor-pointer ${
            activeSection === 'urgent'
              ? 'border-[#065F46] ring-1 ring-[#065F46]/30 bg-emerald-50/20'
              : 'border-slate-200 hover:border-[#065F46]/60'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#065F46]">1. 긴급 / 당일 브리핑</span>
            <PlaneTakeoff className="w-4 h-4 text-[#065F46] shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {urgentItems.length}
            </span>
            <span className="text-xs text-slate-500">건</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 truncate">
            오늘·내일 출발 및 현지 진행 중 행사
          </p>
        </button>

        {/* KPI 2: 수배 및 배정 누락 경고 */}
        <button
          type="button"
          onClick={() => handleKpiClick('missing')}
          className={`text-left bg-white border rounded-xl sm:rounded-2xl p-4 sm:p-5 transition-colors cursor-pointer ${
            activeSection === 'missing'
              ? 'border-[#F59E0B] ring-1 ring-[#F59E0B]/40 bg-amber-50/20'
              : missingItems.length > 0
                ? 'border-amber-200 hover:border-[#F59E0B]'
                : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#B45309]">2. 수배 / 배정 누락 (D-7)</span>
            <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                missingItems.length > 0 ? 'text-[#D97706]' : 'text-slate-900'
              }`}
            >
              {missingItems.length}
            </span>
            <span className="text-xs text-slate-500">건</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 truncate">
            골프 부킹 대기 또는 차량·가이드 미배정
          </p>
        </button>

        {/* KPI 3: 자금 및 정산 알림 */}
        <button
          type="button"
          onClick={() => handleKpiClick('finance')}
          className={`text-left bg-white border rounded-xl sm:rounded-2xl p-4 sm:p-5 transition-colors cursor-pointer ${
            activeSection === 'finance'
              ? 'border-red-500 ring-1 ring-red-400/30 bg-red-50/20'
              : financeItems.length > 0
                ? 'border-amber-200 hover:border-[#F59E0B]'
                : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800">3. 자금 / 정산 알림</span>
            <Wallet className="w-4 h-4 text-[#D97706] shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                financeItems.length > 0 ? 'text-red-600' : 'text-slate-900'
              }`}
            >
              {financeItems.length}
            </span>
            <span className="text-xs text-slate-500">건</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 truncate">
            예약금·잔금 미입금 및 도래 원가 미지급
          </p>
        </button>

        {/* KPI 4: 영업 팔로업 (견적대기) */}
        <button
          type="button"
          onClick={() => handleKpiClick('followup')}
          className={`text-left bg-white border rounded-xl sm:rounded-2xl p-4 sm:p-5 transition-colors cursor-pointer ${
            activeSection === 'followup'
              ? 'border-[#065F46] ring-1 ring-[#065F46]/30 bg-emerald-50/20'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-700">4. 영업 팔로업 (견적대기)</span>
            <Clock className="w-4 h-4 text-slate-500 shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {followupItems.length}
            </span>
            <span className="text-xs text-slate-500">건</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 truncate">
            리마인드 연락이 필요한 견적 대기 건
          </p>
        </button>
      </div>

      {/* Section ①: [긴급/당일 브리핑] */}
      {showSection('urgent') && (
        <section
          ref={urgentRef}
          className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl overflow-hidden"
        >
          <div className="px-4 sm:px-6 py-4 border-b border-slate-200 bg-emerald-50/40 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <PlaneTakeoff className="w-4 h-4 text-[#065F46] shrink-0" />
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                1. 긴급 / 당일 브리핑 — 오늘·내일 출발 및 현지 진행 중
              </h3>
            </div>
            <span className="text-xs font-mono font-semibold text-[#065F46]">
              총 {urgentItems.length}건
            </span>
          </div>

          {urgentItems.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
              <CheckCircle2 className="w-6 h-6 text-emerald-500" />
              <span>오늘({hcmTodayIso}) 및 내일({hcmTomorrowIso}) 출발하거나 진행 중인 확정 행사가 없습니다.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {urgentItems.map(({ reservation, timingLabel, targetDate, relevantSchedules }) => {
                const timingBadgeClass =
                  timingLabel === '오늘 출발'
                    ? 'bg-[#065F46] text-white border-[#065F46]'
                    : timingLabel === '현지 진행 중'
                      ? 'bg-emerald-50 text-[#065F46] border-emerald-200'
                      : 'bg-amber-50 text-[#B45309] border-amber-200';

                return (
                  <div
                    key={reservation.id}
                    onClick={() => onOpenReservationDetail(reservation.id)}
                    className="px-4 sm:px-6 py-4 hover:bg-slate-50/80 transition-colors cursor-pointer space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 text-[11px] font-bold border rounded-md whitespace-nowrap ${timingBadgeClass}`}
                          >
                            {timingLabel}
                          </span>
                          <span className="text-sm font-bold text-slate-900">
                            {reservation.customerName} ({reservation.customerCount || 1}인)
                          </span>
                          <span className="text-xs font-mono text-slate-400">
                            {reservation.bookingCode}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                          <span className="font-semibold text-slate-800">{reservation.productName}</span>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="font-mono">
                            {reservation.startDate} ~ {reservation.endDate}
                          </span>
                          {reservation.destination && (
                            <>
                              <span aria-hidden="true" className="text-slate-300">·</span>
                              <span>{reservation.destination}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="px-2 py-1 text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 rounded-lg whitespace-nowrap">
                          담당 {reservation.managerName || '미지정'}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenReservationDetail(reservation.id);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#065F46] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          <span>상세보기</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* Day Schedule Summary */}
                    <div className="bg-slate-50 border border-slate-200/70 rounded-xl px-3.5 py-2.5 space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-500 font-mono">
                        {formatShortDate(targetDate)} 세부 일정 요약 ({relevantSchedules.length}건)
                      </div>
                      {relevantSchedules.length === 0 ? (
                        <p className="text-xs text-slate-400">
                          해당 일자에 등록된 세부 일정이 없습니다. 상세보기에서 일정을 확인하세요.
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-200/60">
                          {relevantSchedules.map((sch) => {
                            const isGolf = sch.type === 'GOLF';
                            const timeStr = isGolf ? sch.teeOffTime || sch.time : sch.time;
                            return (
                              <div
                                key={sch.id}
                                className="py-1.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs"
                              >
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                                  <span className="font-mono font-bold text-slate-700 whitespace-nowrap">
                                    {timeStr || '--:--'}
                                  </span>
                                  <span
                                    className={`font-semibold whitespace-nowrap ${
                                      isGolf ? 'text-[#065F46]' : 'text-[#B45309]'
                                    }`}
                                  >
                                    {isGolf ? '[골프]' : '[일정]'}
                                  </span>
                                  <span className="font-medium text-slate-900">
                                    {sch.golfCourseName ? `${sch.title} (${sch.golfCourseName})` : sch.title}
                                  </span>
                                  {isGolf && (
                                    <span className="text-[11px] font-mono text-slate-500">
                                      · 부킹 {sch.golfBookingStatus || '대기'}
                                    </span>
                                  )}
                                </div>
                                <span className="text-[11px] text-slate-600">
                                  {sch.vehicleGuideNote?.trim()
                                    ? `배정: ${sch.vehicleGuideNote}`
                                    : '차량·가이드 메모 미입력'}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Section ②: [수배 및 배정 누락 경고] */}
      {showSection('missing') && (
        <section
          ref={missingRef}
          className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl overflow-hidden"
        >
          <div className="px-4 sm:px-6 py-4 border-b border-slate-200 bg-amber-50/50 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0" />
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                2. 수배 및 배정 누락 경고 — 출발 임박(D-7 이내) 미확인 건
              </h3>
            </div>
            <span className="text-xs font-mono font-semibold text-[#D97706]">
              경고 {missingItems.length}건
            </span>
          </div>

          {missingItems.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
              <CheckCircle2 className="w-6 h-6 text-emerald-500" />
              <span>출발 7일 이내 확정 예약 중 골프 부킹이나 차량·가이드 배정이 누락된 건이 없습니다.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {missingItems.map(({ reservation, dDay, missingGolfItems, missingNoteItems }) => (
                <div
                  key={reservation.id}
                  onClick={() => onOpenReservationDetail(reservation.id)}
                  className="px-4 sm:px-6 py-4 hover:bg-amber-50/20 transition-colors cursor-pointer space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 text-[11px] font-bold font-mono bg-amber-100 text-amber-900 border border-amber-300 rounded-md whitespace-nowrap">
                          {formatDdayBadge(dDay)}
                        </span>
                        <span className="px-2 py-0.5 text-[11px] font-bold bg-red-50 text-red-700 border border-red-200 rounded-md whitespace-nowrap">
                          수배/배정 누락
                        </span>
                        <span className="text-sm font-bold text-slate-900">
                          {reservation.customerName} ({reservation.customerCount || 1}인)
                        </span>
                        <span className="text-xs font-mono text-slate-400">
                          {reservation.bookingCode}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-600">
                        <span className="font-semibold text-slate-800">{reservation.productName}</span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="font-mono">
                          출발 {reservation.startDate} ~ {reservation.endDate}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2 py-1 text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 rounded-lg whitespace-nowrap">
                        담당 {reservation.managerName || '미지정'}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenReservationDetail(reservation.id);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#B45309] bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        <span>상세보기</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                    {missingGolfItems.length > 0 && (
                      <div className="px-3 py-2 rounded-xl bg-amber-50/70 border border-amber-200/80 text-amber-950">
                        <span className="font-bold">골프 부킹 미확정 ({missingGolfItems.length}건): </span>
                        <span className="text-amber-900">{missingGolfItems.join(', ')}</span>
                      </div>
                    )}
                    {missingNoteItems.length > 0 && (
                      <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-700">
                        <span className="font-bold">차량·가이드 배정 메모 누락 ({missingNoteItems.length}건): </span>
                        <span className="text-slate-600">{missingNoteItems.join(', ')}</span>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Section ③: [자금 및 정산 알림] */}
      {showSection('finance') && (
        <section
          ref={financeRef}
          className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl overflow-hidden"
        >
          <div className="px-4 sm:px-6 py-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Wallet className="w-4 h-4 text-[#D97706] shrink-0" />
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                3. 자금 및 정산 알림 — 미입금 및 도래한 거래처 미지급
              </h3>
            </div>
            <span className="text-xs font-mono font-semibold text-red-600">
              확인 필요 {financeItems.length}건
            </span>
          </div>

          {financeItems.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
              <CheckCircle2 className="w-6 h-6 text-emerald-500" />
              <span>미입금된 예약금/잔금 또는 진행일이 도래한 미지급 원가 항목이 없습니다.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {financeItems.map(
                ({
                  reservation,
                  depositUnpaid,
                  balanceUnpaid,
                  unpaidCostCount,
                  unpaidCostTotalKrw,
                  unpaidCostByCurrency,
                  earliestUnpaidServiceDate,
                }) => {
                  const currencyText = formatCurrencyList(
                    unpaidCostByCurrency.USD,
                    unpaidCostByCurrency.VND,
                    unpaidCostByCurrency.KRW
                  );
                  const isAdmin = role === 'admin';

                  return (
                    <div
                      key={reservation.id}
                      onClick={() => onOpenReservationDetail(reservation.id)}
                      className="px-4 sm:px-6 py-4 hover:bg-slate-50/80 transition-colors cursor-pointer space-y-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">
                              {reservation.customerName} ({reservation.customerCount || 1}인)
                            </span>
                            <span className="text-xs font-mono text-slate-400">
                              {reservation.bookingCode}
                            </span>
                            <span className="text-xs font-mono text-slate-500">
                              {reservation.startDate} ~ {reservation.endDate}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 truncate">
                            {reservation.productName}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="px-2 py-1 text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 rounded-lg whitespace-nowrap">
                            담당 {reservation.managerName || '미지정'}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenReservationDetail(reservation.id);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#065F46] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg whitespace-nowrap cursor-pointer"
                          >
                            <span>상세보기</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {/* Alert chips for unpaid deposit / balance / supplier cost */}
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {depositUnpaid && (
                          <div className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 font-medium">
                            <span>예약금 미입금</span>
                            {isAdmin && (
                              <span className="ml-1.5 font-mono font-bold tabular-nums">
                                {formatUsd(reservation.depositAmountUsd)}
                              </span>
                            )}
                          </div>
                        )}
                        {balanceUnpaid && (
                          <div className="px-3 py-1.5 rounded-xl bg-red-50 border border-red-200 text-red-800 font-medium">
                            <span>잔금 미입금 (출발 임박/경과)</span>
                            {isAdmin && (
                              <span className="ml-1.5 font-mono font-bold tabular-nums">
                                {formatUsd(reservation.balanceAmountUsd)}
                              </span>
                            )}
                          </div>
                        )}
                        {unpaidCostCount > 0 && (
                          <div className="px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-800 font-medium">
                            <span>
                              거래처 원가 미지급 {unpaidCostCount}건 (진행일 {earliestUnpaidServiceDate}~)
                            </span>
                            <span className="ml-1.5 font-mono font-bold tabular-nums text-[#D97706]">
                              {formatKrw(unpaidCostTotalKrw)}
                              {currencyText ? ` (${currencyText})` : ''}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                }
              )}
            </div>
          )}
        </section>
      )}

      {/* Section ④: [영업 팔로업] 견적 대기 장기 미확정 건 */}
      {showSection('followup') && (
        <section
          ref={followupRef}
          className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl overflow-hidden"
        >
          <div className="px-4 sm:px-6 py-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <CalendarClock className="w-4 h-4 text-[#065F46] shrink-0" />
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                4. 영업 팔로업 — 견적 대기 미확정 건 (출발 임박순)
              </h3>
            </div>
            <span className="text-xs font-mono font-semibold text-slate-600">
              견적대기 {followupItems.length}건
            </span>
          </div>

          {followupItems.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
              <CheckCircle2 className="w-6 h-6 text-emerald-500" />
              <span>현재 팔로업이 필요한 견적 대기 상태의 예약이 없습니다.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {followupItems.map(({ reservation, dDay, daysSinceCreated }) => {
                const isUrgentStart = dDay !== null && dDay <= 14;
                return (
                  <div
                    key={reservation.id}
                    onClick={() => onOpenReservationDetail(reservation.id)}
                    className="px-4 sm:px-6 py-4 hover:bg-slate-50/80 transition-colors cursor-pointer flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 text-[11px] font-bold font-mono border rounded-md whitespace-nowrap ${
                            isUrgentStart
                              ? 'bg-amber-50 text-[#B45309] border-amber-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {formatDdayBadge(dDay)}
                        </span>
                        <span className="text-sm font-bold text-slate-900">
                          {reservation.customerName} ({reservation.customerCount || 1}인)
                        </span>
                        <span className="text-xs font-mono text-slate-400">
                          {reservation.bookingCode}
                        </span>
                        {daysSinceCreated !== null && (
                          <span className="text-[11px] font-mono text-slate-500">
                            · 견적 등록 {daysSinceCreated}일 경과
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-600">
                        <span className="font-semibold text-slate-800">{reservation.productName}</span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="font-mono">
                          희망 일정 {reservation.startDate || '-'} ~ {reservation.endDate || '-'}
                        </span>
                        {role === 'admin' && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="font-mono font-semibold text-slate-700">
                              {formatUsd(reservation.totalPriceUsd)} ({formatKrw(reservation.totalPriceKrw)})
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2 py-1 text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 rounded-lg whitespace-nowrap">
                        담당 {reservation.managerName || '미지정'}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenReservationDetail(reservation.id);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#065F46] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        <span>상세보기</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
