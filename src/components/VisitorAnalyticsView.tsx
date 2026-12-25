import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BarChart2,
  CalendarRange,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Flame,
  Footprints,
  Globe,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  computeVisitorAnalyticsInsights,
  fetchVisitorJourneys,
  fetchVisitorStats,
  subscribeToVisitorAnalyticsRealtime,
  VISITOR_ANALYTICS_SETUP_SQL,
} from '../services/visitorAnalyticsService';
import type { VisitorJourneySession, VisitorStatsSummary } from '../types/erp';

function formatSessionDateTime(isoStr: string): string {
  if (!isoStr) return '-';
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) {
    return isoStr.slice(0, 16).replace('T', ' ');
  }
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${mm}.${dd} ${hh}:${min}`;
}

function getSourceBadgeClass(sourceLabel: string): string {
  if (sourceLabel.includes('네이버')) {
    return 'bg-emerald-50 text-[#065F46] border-emerald-200';
  }
  if (sourceLabel.includes('구글')) {
    return 'bg-sky-50 text-sky-800 border-sky-200';
  }
  if (sourceLabel.includes('카카오')) {
    return 'bg-amber-50 text-amber-900 border-amber-300';
  }
  if (sourceLabel.includes('인스타') || sourceLabel.includes('유튜브')) {
    return 'bg-orange-50 text-orange-900 border-orange-200';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

export const VisitorAnalyticsView: React.FC = () => {
  const [visitorStats, setVisitorStats] = useState<VisitorStatsSummary>({
    todayVisitors: 0,
    totalVisitors: 0,
    statDate: '',
    recent7DaysTrend: [],
  });
  const [sessions, setSessions] = useState<VisitorJourneySession[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [showSqlBox, setShowSqlBox] = useState<boolean>(false);
  const [copiedSql, setCopiedSql] = useState<boolean>(false);

  // Filters & expansion state
  const [onlyHighIntent, setOnlyHighIntent] = useState<boolean>(false);
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expandedSessionKeys, setExpandedSessionKeys] = useState<Set<string>>(() => new Set());

  const loadAnalyticsData = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    else setRefreshing(true);

    try {
      const [statsRes, journeysRes] = await Promise.all([
        fetchVisitorStats(),
        fetchVisitorJourneys(),
      ]);

      setVisitorStats(statsRes.stats);
      setSessions(journeysRes.sessions);

      const nextWarnings = [statsRes.warning, journeysRes.warning].filter(
        (w): w is string => Boolean(w && w.trim())
      );
      setWarnings(nextWarnings);

      if (isInitial && journeysRes.sessions.length > 0) {
        setExpandedSessionKeys(
          new Set(journeysRes.sessions.slice(0, 5).map((s) => s.sessionKey))
        );
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadAnalyticsData(true);

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeToVisitorAnalyticsRealtime(() => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        loadAnalyticsData(false);
      }, 400);
    });

    return () => {
      unsubscribe();
      if (debounceTimer) clearTimeout(debounceTimer);
    };
  }, [loadAnalyticsData]);

  const insights = useMemo(() => computeVisitorAnalyticsInsights(sessions), [sessions]);

  const trendSummary = useMemo(() => {
    const points = visitorStats.recent7DaysTrend || [];
    const total7Days = points.reduce((sum, p) => sum + p.count, 0);
    const avg7Days = points.length > 0 ? total7Days / points.length : 0;
    const maxCount = points.reduce((max, p) => Math.max(max, p.count), 0);
    return { points, total7Days, avg7Days, maxCount };
  }, [visitorStats.recent7DaysTrend]);

  const sourceOptions = useMemo(() => {
    const set = new Set<string>();
    sessions.forEach((s) => {
      if (s.sourceLabel) set.add(s.sourceLabel);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ko-KR'));
  }, [sessions]);

  const highIntentTotalCount = useMemo(
    () => sessions.filter((s) => s.hasQuoteOrTelegram).length,
    [sessions]
  );

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sessions.filter((s) => {
      if (onlyHighIntent && !s.hasQuoteOrTelegram) return false;
      if (sourceFilter !== 'ALL' && s.sourceLabel !== sourceFilter) return false;
      if (q) {
        const stepsText = s.steps.map((st) => `${st.label} ${st.path || ''}`).join(' ');
        const hay = `${s.visitorCode} ${s.sessionKey} ${s.sourceLabel} ${s.referrerRaw || ''} ${stepsText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sessions, onlyHighIntent, sourceFilter, searchQuery]);

  const toggleExpandSession = (sessionKey: string) => {
    setExpandedSessionKeys((prev) => {
      const next = new Set(prev);
      if (next.has(sessionKey)) next.delete(sessionKey);
      else next.add(sessionKey);
      return next;
    });
  };

  const allVisibleExpanded =
    filteredSessions.length > 0 &&
    filteredSessions.every((s) => expandedSessionKeys.has(s.sessionKey));

  const handleToggleExpandAll = () => {
    if (allVisibleExpanded) {
      setExpandedSessionKeys(new Set());
    } else {
      setExpandedSessionKeys(new Set(filteredSessions.map((s) => s.sessionKey)));
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(VISITOR_ANALYTICS_SETUP_SQL);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Optional Supabase setup guidance if visitor_stats / visitor_journeys tables are missing */}
      {warnings.length > 0 && (
        <div className="mx-3 sm:mx-0 bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              {warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-2 text-xs text-amber-900">
                  <AlertCircle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowSqlBox((prev) => !prev)}
              className="px-3 py-1.5 text-xs font-semibold text-amber-900 bg-white border border-amber-300 rounded-xl hover:bg-amber-100/50 transition-colors whitespace-nowrap cursor-pointer"
            >
              {showSqlBox ? 'SQL 닫기' : 'Supabase 연동 SQL 보기'}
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
              <pre className="pr-24 whitespace-pre-wrap">{VISITOR_ANALYTICS_SETUP_SQL}</pre>
            </div>
          )}
        </div>
      )}

      {/* Top Header Strip */}
      <div className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#065F46] shrink-0">
            <BarChart2 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              📊 홈페이지 방문자 &amp; 고객 이동경로
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              www.mangotour.co.kr 홈페이지 Supabase(<code className="font-mono">visitor_stats</code> ·{' '}
              <code className="font-mono">visitor_journeys</code>) 실시간 연동
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={refreshing}
          onClick={() => loadAnalyticsData(false)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#065F46] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? '새로고침 중...' : '🔄 새로고침'}</span>
        </button>
      </div>

      {/* 1. Top Core Metrics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 px-3 sm:px-0">
        {/* KPI 1: 오늘 일일 방문자 수 */}
        <div className="bg-white border border-slate-200 rounded-xl sm:rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#065F46]">오늘 일일 방문자 수</span>
              <Users className="w-4 h-4 text-[#065F46] shrink-0" />
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900">
                {visitorStats.todayVisitors.toLocaleString()}
              </span>
              <span className="text-xs text-slate-500">명</span>
            </div>
          </div>
          <p className="mt-2.5 text-[11px] text-slate-500 font-mono">
            기준일 {visitorStats.statDate || '-'} · 오늘 이동경로 {insights.todaySessionsCount}세션
          </p>
        </div>

        {/* KPI 2: 전체 누적 방문자 수 (전체 daily_count 합산) */}
        <div className="bg-white border border-slate-200 rounded-xl sm:rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700">전체 누적 방문자 수</span>
              <Globe className="w-4 h-4 text-slate-500 shrink-0" />
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900">
                {visitorStats.totalVisitors.toLocaleString()}
              </span>
              <span className="text-xs text-slate-500">명</span>
            </div>
          </div>
          <p className="mt-2.5 text-[11px] text-slate-500 font-mono">
            전체 daily_count 합산 · 누적 경로 {sessions.length}세션
          </p>
        </div>

        {/* KPI 3: 인기 상품/메뉴 TOP 3 */}
        <div className="bg-white border border-amber-200/80 rounded-xl sm:rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-bold text-[#B45309]">
                {insights.todaySessionsCount > 0
                  ? '오늘 인기 상품/메뉴 TOP 3'
                  : '인기 상품/메뉴 TOP 3'}
              </span>
              <TrendingUp className="w-4 h-4 text-[#D97706] shrink-0" />
            </div>

            {insights.topViewedToday.length === 0 ? (
              <p className="text-xs text-slate-400 py-2">집계된 조회 내역이 없습니다.</p>
            ) : (
              <div className="space-y-1.5">
                {insights.topViewedToday.map((item, idx) => (
                  <div
                    key={item.name}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`inline-flex items-center justify-center w-4 h-4 rounded text-[10px] font-mono font-bold shrink-0 ${
                          idx === 0
                            ? 'bg-[#D97706] text-white'
                            : 'bg-amber-50 text-amber-900 border border-amber-200'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <span className="font-semibold text-slate-800 truncate">{item.name}</span>
                    </div>
                    <span className="font-mono font-bold text-slate-600 whitespace-nowrap shrink-0">
                      {item.count}회
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* KPI 4: 견적/문의 전환 도달률 (%) */}
        <div className="bg-white border border-emerald-200 rounded-xl sm:rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#065F46]">견적/문의 전환 도달률</span>
              <Sparkles className="w-4 h-4 text-[#065F46] shrink-0" />
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#065F46]">
                {insights.quoteReachRatePercent.toFixed(1)}%
              </span>
            </div>
          </div>
          <p className="mt-2.5 text-[11px] text-slate-500 font-mono">
            {insights.isTodayScopeForRate ? '오늘' : '전체'} 견적·문의 전환 {insights.quoteReachedSessions} /{' '}
            {insights.totalEvaluatedSessions}세션
          </p>
        </div>
      </div>

      {/* Recent 7-Day Daily Visitor Trend */}
      <section className="mx-3 sm:mx-0 bg-white border border-slate-200 rounded-xl sm:rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <CalendarRange className="w-4 h-4 text-[#065F46] shrink-0" />
            <h3 className="text-xs sm:text-sm font-bold text-slate-900">
              최근 7일간 일별 방문자 추이
            </h3>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500">
            <span>
              7일 합계 <strong className="text-slate-800">{trendSummary.total7Days.toLocaleString()}명</strong>
            </span>
            <span>·</span>
            <span>
              일평균 <strong className="text-slate-800">{trendSummary.avg7Days.toFixed(1)}명</strong>
            </span>
          </div>
        </div>

        {trendSummary.points.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">일별 방문자 데이터가 없습니다.</p>
        ) : (
          <div className="grid grid-cols-7 gap-2 sm:gap-3 items-end pt-2">
            {trendSummary.points.map((pt) => {
              const heightPercent =
                trendSummary.maxCount > 0
                  ? Math.max(pt.count > 0 ? 12 : 4, Math.round((pt.count / trendSummary.maxCount) * 100))
                  : 4;
              return (
                <div key={pt.date} className="flex flex-col items-center gap-1.5">
                  <span
                    className={`text-[11px] font-mono font-bold tabular-nums ${
                      pt.isToday ? 'text-[#065F46]' : 'text-slate-600'
                    }`}
                  >
                    {pt.count.toLocaleString()}
                  </span>
                  <div className="w-full h-24 sm:h-28 bg-slate-50 border border-slate-100 rounded-lg flex items-end justify-center p-1">
                    <div
                      title={`${pt.date} (${pt.weekday}): ${pt.count.toLocaleString()}명`}
                      style={{ height: `${heightPercent}%` }}
                      className={`w-full max-w-[34px] rounded-md transition-all ${
                        pt.isToday
                          ? 'bg-[#065F46]'
                          : pt.count > 0
                          ? 'bg-emerald-500/75'
                          : 'bg-slate-200'
                      }`}
                    />
                  </div>
                  <div className="text-center leading-tight">
                    <div
                      className={`text-[11px] font-mono font-semibold ${
                        pt.isToday ? 'text-[#065F46]' : 'text-slate-700'
                      }`}
                    >
                      {pt.label}
                    </div>
                    <div
                      className={`text-[10px] ${
                        pt.isToday ? 'text-[#D97706] font-bold' : 'text-slate-400'
                      }`}
                    >
                      {pt.isToday ? '오늘' : `${pt.weekday}요일`}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Customer Journey Real-Time Timeline List */}
      <section className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Footprints className="w-4 h-4 text-[#065F46] shrink-0" />
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  실시간 고객 이동 경로 (Customer Journey) 타임라인 분석
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  <code className="font-mono">session_id</code>별 최신 접속순으로 유입부터 상품 조회·견적 실행·문의 전환까지 화살표 타임라인으로 확인합니다.
                </p>
              </div>
            </div>

            <span className="text-xs font-mono font-semibold text-slate-600">
              표시 {filteredSessions.length}건 / 전체 {sessions.length}세션
            </span>
          </div>

          {/* Filter & Search Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setOnlyHighIntent(false)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
                  !onlyHighIntent
                    ? 'bg-[#065F46] text-white border-[#065F46]'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                전체 방문자 ({sessions.length})
              </button>

              <button
                type="button"
                onClick={() => setOnlyHighIntent(true)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
                  onlyHighIntent
                    ? 'bg-[#065F46] text-white border-[#065F46]'
                    : 'bg-amber-50/80 text-[#B45309] border-amber-200 hover:bg-amber-100/80'
                }`}
              >
                <Flame className="w-3.5 h-3.5 text-[#F59E0B]" />
                <span>🔥 견적 도달 / 문의 전환만 ({highIntentTotalCount})</span>
              </button>

              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                aria-label="유입 경로 필터"
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#065F46] cursor-pointer"
              >
                <option value="ALL">전체 유입 경로</option>
                {sourceOptions.map((src) => (
                  <option key={src} value={src}>
                    {src}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:flex-initial">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="방문자 ID, 상품명, 유입경로 검색..."
                  className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl w-full sm:w-60 focus:outline-none focus:bg-white focus:border-[#065F46]"
                />
              </div>

              {filteredSessions.length > 0 && (
                <button
                  type="button"
                  onClick={handleToggleExpandAll}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl whitespace-nowrap cursor-pointer"
                >
                  {allVisibleExpanded ? '모두 접기' : '모두 펼치기'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Sessions List */}
        {loading ? (
          <div className="py-14 px-4 text-center text-xs text-slate-500">
            홈페이지 방문자 및 이동경로 데이터를 불러오는 중...
          </div>
        ) : filteredSessions.length === 0 ? (
          <div className="py-14 px-4 text-center space-y-2">
            <Footprints className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">
              {sessions.length === 0
                ? '아직 기록된 홈페이지 방문자 이동경로 데이터가 없습니다.'
                : '선택한 필터 조건에 일치하는 방문자가 없습니다.'}
            </p>
            <p className="text-xs text-slate-400">
              www.mangotour.co.kr 홈페이지에서 고객 활동이 발생하면 실시간으로 이곳에 표시됩니다.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredSessions.map((session) => {
              const isExpanded = expandedSessionKeys.has(session.sessionKey);
              return (
                <div
                  key={session.sessionKey}
                  className={`transition-colors ${
                    session.hasQuoteOrTelegram
                      ? 'bg-emerald-50/20 border-l-4 border-l-[#065F46]'
                      : 'bg-white'
                  }`}
                >
                  {/* Summary Row (Click to toggle timeline) */}
                  <button
                    type="button"
                    onClick={() => toggleExpandSession(session.sessionKey)}
                    className="w-full text-left px-4 sm:px-6 py-3.5 hover:bg-slate-50/70 transition-colors flex flex-wrap items-center justify-between gap-2.5 cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="text-xs sm:text-sm font-bold font-mono text-slate-900 whitespace-nowrap">
                        {session.visitorCode}
                      </span>

                      <span
                        className={`px-2 py-0.5 text-[11px] font-semibold border rounded-md whitespace-nowrap ${getSourceBadgeClass(
                          session.sourceLabel
                        )}`}
                      >
                        {session.sourceLabel}
                      </span>

                      <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
                        최초 접속 {formatSessionDateTime(session.startedAt)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {session.hasQuoteOrTelegram && (
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-bold border rounded-md whitespace-nowrap ${
                            session.reachedTelegram
                              ? 'bg-amber-50 text-[#B45309] border-amber-300'
                              : 'bg-emerald-100 text-[#065F46] border-emerald-300'
                          }`}
                        >
                          🔥 견적 도달 / 문의 전환
                        </span>
                      )}

                      <span className="px-2.5 py-1 text-[11px] font-mono font-semibold bg-slate-100 text-slate-700 rounded-lg whitespace-nowrap">
                        총 {session.stepCount}단계
                      </span>

                      <span className="p-1 text-slate-400">
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </span>
                    </div>
                  </button>

                  {/* Expanded Arrow Timeline */}
                  {isExpanded && (
                    <div className="px-4 sm:px-6 pb-4 pt-1">
                      <div className="p-3.5 sm:p-4 rounded-xl bg-slate-50/90 border border-slate-200/80">
                        <div className="flex flex-wrap items-center gap-y-2.5 gap-x-1.5">
                          {session.steps.map((step, idx) => (
                            <React.Fragment key={step.id || idx}>
                              <div
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs ${
                                  step.isHighIntent
                                    ? 'bg-emerald-50 border-emerald-300 text-[#065F46] font-bold shadow-2xs'
                                    : 'bg-white border-slate-200 text-slate-700 font-medium'
                                }`}
                              >
                                <span aria-hidden="true">{step.icon}</span>
                                <span>{step.label}</span>
                                <span className="font-mono text-[11px] opacity-75 whitespace-nowrap">
                                  ({step.timeLabel})
                                </span>
                              </div>
                              {idx < session.steps.length - 1 && (
                                <ArrowRight
                                  aria-hidden="true"
                                  className="w-3.5 h-3.5 text-slate-400 shrink-0 mx-0.5"
                                />
                              )}
                            </React.Fragment>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
