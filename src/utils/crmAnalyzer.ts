import type { CostCategory, Reservation } from '../types/erp';
import {
  DEFAULT_KRW_RATE,
  formatKrw,
  formatUsd,
  isBookingCancelled,
  resolveEffectiveBookingStatus,
} from './storage';

export const CRM_TAGS = [
  '#골프투어',
  '#가족휴양',
  '#VIP단독투어',
  '#재방문유력',
  '#가성비자유여행',
] as const;

export type CrmTag = (typeof CRM_TAGS)[number];

export interface CrmTagMeta {
  tag: CrmTag;
  label: string;
  color: string;
  description: string;
}

export const CRM_TAG_META: Record<CrmTag, CrmTagMeta> = {
  '#골프투어': {
    tag: '#골프투어',
    label: '골프 라운딩 중심',
    color: '#065F46',
    description: '골프장 라운딩 일정 또는 그린피·카트비 비중이 높은 고객',
  },
  '#가족휴양': {
    tag: '#가족휴양',
    label: '가족 · 휴양형',
    color: '#D97706',
    description: '리조트·풀빌라·관광·마사지 등 동반 휴양 중심 고객',
  },
  '#VIP단독투어': {
    tag: '#VIP단독투어',
    label: 'VIP 단독 · 고단가',
    color: '#0F172A',
    description: '리무진·5성급·고액 패키지(객단가/총액 상위) 이용 고객',
  },
  '#재방문유력': {
    tag: '#재방문유력',
    label: '재방문 · 충성 고객',
    color: '#0284C7',
    description: '2회 이상 재방문했거나 정산·행사가 깔끔히 완료된 고객',
  },
  '#가성비자유여행': {
    tag: '#가성비자유여행',
    label: '실속 · 자유여행',
    color: '#64748B',
    description: '합리적 예산 또는 단품·에어텔·자유 일정 선호 고객',
  },
};

export interface CustomerBookingSummary {
  id: string;
  bookingCode: string;
  productName: string;
  destination: string;
  startDate: string;
  endDate: string;
  customerCount: number;
  status: string;
  amountUsd: number;
  amountKrw: number;
}

export interface CustomerCrmProfile {
  key: string;
  customerName: string;
  tags: CrmTag[];
  primaryTag: CrmTag;
  totalSpentUsd: number;
  totalSpentKrw: number;
  visitCount: number;
  completedCount: number;
  cancelledCount: number;
  avgGroupSize: number;
  lastVisitDate: string;
  preferredOptions: string[];
  topCategories: CostCategory[];
  golfRoundsCount: number;
  bookings: CustomerBookingSummary[];
  tagReasons: string[];
}

export interface CrmTagDistribution {
  tag: CrmTag;
  label: string;
  color: string;
  count: number;
  percent: number;
}

export interface TravelProductCatalogItem {
  id: string;
  title: string;
  region: string;
  duration: string;
  targetTags: CrmTag[];
  estimatedPriceUsd: number;
  estimatedPriceKrw: number;
  priceUnit: string;
  highlights: string[];
  keywords: string[];
  pitchSummary: string;
}

export interface RecommendedProduct extends TravelProductCatalogItem {
  matchReason: string;
  matchScore: number;
}

const PRODUCT_CATALOG: TravelProductCatalogItem[] = [
  {
    id: 'prod-hcm-3color-golf',
    title: '호치민 명문 3색 VIP 골프 & 리무진 3박 4일',
    region: '호치민',
    duration: '3박 4일',
    targetTags: ['#골프투어', '#VIP단독투어', '#재방문유력'],
    estimatedPriceUsd: 1180,
    estimatedPriceKrw: 1650000,
    priceUnit: '1인 기준 (4인 출발)',
    highlights: [
      '떤선녓·롱탄·트윈도브스 CC 54홀 우선 티타임',
      '9인승 VIP 솔라티 리무진 & 한국어 전담 매니저',
      '5성급 호텔 조식 + 라운딩 후 전신 아로마 스파',
    ],
    keywords: ['3색', '떤선녓', '롱탄', '트윈도브스', 'VIP 골프'],
    pitchSummary:
      '호치민 접근성이 뛰어난 3대 명문 코스와 9인승 VIP 리무진, 5성급 도심 호텔을 결합한 베스트셀러 골프 패키지',
  },
  {
    id: 'prod-bluffs-hotram-golf',
    title: '호짬 더 블러프스(The Bluffs) 럭셔리 골프 1박 2일',
    region: '붕따우 · 호짬',
    duration: '1박 2일',
    targetTags: ['#골프투어', '#VIP단독투어', '#재방문유력'],
    estimatedPriceUsd: 590,
    estimatedPriceKrw: 826000,
    priceUnit: '1인 기준',
    highlights: [
      '세계 100대 링크스 코스 더 블러프스 CC 36홀',
      '인터컨티넨탈/더 그랜드 호짬 리조트 오션뷰 숙박',
      '호치민 ↔ 호짬 프라이빗 리무진 왕복 픽업',
    ],
    keywords: ['블러프스', '호짬', '붕따우', '링크스'],
    pitchSummary:
      '호치민 근교 최고급 오션 링크스 코스에서 즐기는 1박 2일 프리미엄 골프 휴양 일정',
  },
  {
    id: 'prod-mekong-private-tour',
    title: '메콩강 프라이빗 생태 & 로컬 미식 단독 1일 투어',
    region: '호치민 근교 · 미토',
    duration: '당일 (약 8시간)',
    targetTags: ['#가족휴양', '#가성비자유여행', '#재방문유력'],
    estimatedPriceUsd: 115,
    estimatedPriceKrw: 161000,
    priceUnit: '1인 기준 (단독 차량)',
    highlights: [
      '우리 일행만 탑승하는 프라이빗 보트 & 전용 차량',
      '열대과일 농장 시식 + 코끼리귀 생선 현지 특식',
      '한국어 가이드 동행 & 전신 마사지 연계 가능',
    ],
    keywords: ['메콩강', '메콩', '미토', '생태'],
    pitchSummary:
      '호치민 도심에서 1시간 30분 거리로 부담 없이 다녀오는 단독 VIP 메콩강 힐링 코스',
  },
  {
    id: 'prod-muine-1n2d-jeep',
    title: '무이네 사막 지프 투어 & 비치 풀빌라 1박 2일',
    region: '무이네',
    duration: '1박 2일',
    targetTags: ['#가족휴양', '#VIP단독투어', '#재방문유력'],
    estimatedPriceUsd: 340,
    estimatedPriceKrw: 476000,
    priceUnit: '1인 기준 (4인 단독)',
    highlights: [
      '화이트·레드 샌드듄 선라이즈 프라이빗 지프 투어',
      '무이네 해변 5성급 리조트 또는 프라이빗 풀빌라',
      '고속도로 신설로 호치민 출발 2시간 30분 쾌속 이동',
    ],
    keywords: ['무이네', '사막', '지프', '샌드듄'],
    pitchSummary:
      '새 고속도로 개통으로 훨씬 가까워진 무이네에서 이국적인 사막 투어와 해변 휴양을 동시에 누리는 인기 일정',
  },
  {
    id: 'prod-saigon-cruise-spa',
    title: '사이공강 럭셔리 디너 크루즈 & VIP 스파 풀코스',
    region: '호치민 시내',
    duration: '반일 / 저녁',
    targetTags: ['#VIP단독투어', '#가족휴양', '#가성비자유여행'],
    estimatedPriceUsd: 145,
    estimatedPriceKrw: 203000,
    priceUnit: '1인 기준',
    highlights: [
      '사이공강 야경 선상 코스 디너 (창가석 우선 배정)',
      '전통 아로마 90분 스파 또는 황제 이발소 풀케어',
      '시내 호텔 왕복 VIP 전용 차량 픽업/샌딩',
    ],
    keywords: ['디너 크루즈', '사이공강', '야경', '스파'],
    pitchSummary:
      '호치민의 화려한 야경과 미식, 피로 회복 스파를 하루 저녁에 완성하는 고만족도 단품 코스',
  },
  {
    id: 'prod-dalat-highland-2n3d',
    title: '달랏 고원 힐링 골프 & 랑비앙 프라이빗 2박 3일',
    region: '달랏',
    duration: '2박 3일',
    targetTags: ['#골프투어', '#가족휴양', '#재방문유력'],
    estimatedPriceUsd: 690,
    estimatedPriceKrw: 966000,
    priceUnit: '1인 기준',
    highlights: [
      '연중 선선한 봄 날씨 속 달랏 팰리스/삼 투옌람 CC 라운딩',
      '프렌치 빌라 스타일 리조트 & 감성 카페·야시장 투어',
      '호치민 국내선 연계 또는 리무진 단독 이동 선택 가능',
    ],
    keywords: ['달랏', '고원', '랑비앙', '팰리스'],
    pitchSummary:
      '호치민을 이미 다녀오신 고객분들께 가장 재방문 만족도가 높은 시원한 고원 도시 달랏 맞춤형 코스',
  },
  {
    id: 'prod-nhatrang-villa-family',
    title: '나트랑 오션 풀빌라 가족 휴양 & 호핑 3박 4일',
    region: '나트랑',
    duration: '3박 4일',
    targetTags: ['#가족휴양', '#VIP단독투어'],
    estimatedPriceUsd: 780,
    estimatedPriceKrw: 1092000,
    priceUnit: '1인 기준 (가족/단체)',
    highlights: [
      '프라이빗 풀빌라 3~4베드룸 & 전담 버기 지원',
      '단독 호핑 스노클링 + 머드 온천 스파 힐링',
      '전 일정 전용 차량 및 한국어 케어 매니저 배정',
    ],
    keywords: ['나트랑', '풀빌라', '가족', '호핑'],
    pitchSummary:
      '가족 단위·동반 모임에 최적화된 단독 풀빌라 중심의 여유로운 휴양 패키지',
  },
  {
    id: 'prod-hcm-smart-airtel',
    title: '호치민 실속 자유여행 (공항 패스트트랙 + 차량 + 스파)',
    region: '호치민',
    duration: '자유 일정 (2박~4박)',
    targetTags: ['#가성비자유여행', '#재방문유력'],
    estimatedPriceUsd: 260,
    estimatedPriceKrw: 364000,
    priceUnit: '1인 기준 (차량·케어 세트)',
    highlights: [
      '탄손누트 공항 VIP 패스트트랙 입국 + 픽업/샌딩',
      '원하는 날짜만 선택하는 일일 전용 차량(기사 포함)',
      '망고투어 특약 로컬 맛집·마사지 우선 예약 지원',
    ],
    keywords: ['자유여행', '실속', '패스트트랙', '차량'],
    pitchSummary:
      '항공권과 호텔을 직접 예약하시거나 자유 일정을 선호하시는 분들을 위한 핵심 현지 케어 패키지',
  },
];

function normalizeCustomerKey(name: string): string {
  return String(name || '')
    .replace(/(고객님|고객|님|대표님|선생님|외\s*\d+인|총\s*\d+명)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPreferredOptions(bookings: Reservation[]): {
  options: string[];
  topCategories: CostCategory[];
  golfRounds: number;
} {
  const categoryCount = new Map<CostCategory, number>();
  const optionFlags = new Set<string>();
  let golfRounds = 0;

  bookings.forEach((res) => {
    const schedules = Array.isArray(res.scheduleItems) ? res.scheduleItems : [];
    const costs = Array.isArray(res.costItems) ? res.costItems : [];
    const fullText = `${res.productName || ''} ${res.destination || ''} ${res.memo || ''} ${res.inclusions || ''}`.toLowerCase();

    schedules.forEach((s) => {
      if (s.type === 'GOLF') {
        golfRounds += 1;
        optionFlags.add('골프 라운딩');
      }
      const sText = `${s.title || ''} ${s.detail || ''}`.toLowerCase();
      if (/크루즈|선상/.test(sText)) optionFlags.add('디너 크루즈');
      if (/마사지|스파|이발소/.test(sText)) optionFlags.add('스파/마사지');
      if (/메콩|무이네|붕따우|나트랑|달랏/.test(sText)) {
        const matchedCity = /(메콩|무이네|붕따우|나트랑|달랏)/.exec(sText);
        if (matchedCity) optionFlags.add(`${matchedCity[1]} 투어`);
      }
    });

    costs.forEach((c) => {
      if (c.category) {
        categoryCount.set(c.category, (categoryCount.get(c.category) || 0) + 1);
      }
      const cText = `${c.title || ''} ${c.note || ''}`.toLowerCase();
      if (/5성|럭셔리|풀빌라|롯데|쉐라톤|렉스|인터컨|jw/.test(cText)) {
        optionFlags.add('5성급/풀빌라 숙박');
      }
      if (/리무진|솔라티|카니발|vip/.test(cText)) {
        optionFlags.add('VIP 리무진 차량');
      }
      if (/가이드/.test(cText) || c.category === '가이드') {
        optionFlags.add('한국어 전담 가이드');
      }
      if (c.category === '마사지/옵션' || /마사지|스파|아로마/.test(cText)) {
        optionFlags.add('스파/마사지');
      }
    });

    if (/리무진|솔라티|프라이빗|단독|vip/.test(fullText)) {
      optionFlags.add('프라이빗 단독 수배');
    }
    if (/골프|라운딩|cc/.test(fullText)) {
      optionFlags.add('골프 라운딩');
    }
  });

  const topCategories = Array.from(categoryCount.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([cat]) => cat);

  return {
    options: Array.from(optionFlags).slice(0, 5),
    topCategories,
    golfRounds,
  };
}

function classifyCustomerTags(params: {
  activeBookings: Reservation[];
  totalSpentKrw: number;
  totalSpentUsd: number;
  avgGroupSize: number;
  golfRounds: number;
  topCategories: CostCategory[];
  preferredOptions: string[];
}): { tags: CrmTag[]; primaryTag: CrmTag; reasons: string[] } {
  const {
    activeBookings,
    totalSpentKrw,
    totalSpentUsd,
    avgGroupSize,
    golfRounds,
    topCategories,
    preferredOptions,
  } = params;

  const combinedText = activeBookings
    .map(
      (b) =>
        `${b.productName || ''} ${b.destination || ''} ${b.memo || ''} ${b.inclusions || ''} ${(b.costItems || []).map((c) => c.title).join(' ')}`
    )
    .join(' ')
    .toLowerCase();

  const visitCount = activeBookings.length;
  const avgSpendKrw = visitCount > 0 ? totalSpentKrw / visitCount : 0;
  const avgSpendUsd = visitCount > 0 ? totalSpentUsd / visitCount : 0;
  const avgPerPersonUsd =
    visitCount > 0 && avgGroupSize > 0 ? avgSpendUsd / avgGroupSize : avgSpendUsd;

  const tags: CrmTag[] = [];
  const reasons: string[] = [];

  // 1. #골프투어
  const isGolf =
    golfRounds > 0 ||
    topCategories.includes('골프장') ||
    /골프|라운딩|티오프|그린피|cc\b|컨트리클럽/.test(combinedText);
  if (isGolf) {
    tags.push('#골프투어');
    reasons.push(
      golfRounds > 0 ? `골프 라운딩 일정 ${golfRounds}회 포함` : '골프장 상품·원가 이력 보유'
    );
  }

  // 2. #VIP단독투어
  const isVip =
    avgSpendUsd >= 2000 ||
    avgSpendKrw >= 2800000 ||
    avgPerPersonUsd >= 620 ||
    /vip|리무진|솔라티|프라이빗|단독|럭셔리|5성급|풀빌라/.test(combinedText);
  if (isVip) {
    tags.push('#VIP단독투어');
    reasons.push(
      avgSpendUsd >= 2000
        ? `건당 평균 결제액 ${formatUsd(avgSpendUsd)} 이상 상위 고객`
        : 'VIP 리무진·5성급·단독 수배 선호'
    );
  }

  // 3. #가족휴양
  const isFamily =
    /가족|휴양|리조트|풀빌라|힐링|무이네|나트랑|달랏|붕따우|호핑|관광|크루즈/.test(
      combinedText
    ) ||
    (!isGolf && avgGroupSize >= 3) ||
    (preferredOptions.includes('스파/마사지') && avgGroupSize >= 3);
  if (isFamily) {
    tags.push('#가족휴양');
    reasons.push(
      avgGroupSize >= 3
        ? `평균 ${avgGroupSize}인 동반 · 휴양/옵션 구성`
        : '휴양지·리조트·관광 중심 일정'
    );
  }

  // 4. #재방문유력
  const completedSettledCount = activeBookings.filter((b) => {
    const status = resolveEffectiveBookingStatus(b);
    return status === '행사완료' && b.depositPaid && b.balancePaid;
  }).length;
  const isRepeat = visitCount >= 2 || completedSettledCount >= 1;
  if (isRepeat) {
    tags.push('#재방문유력');
    reasons.push(
      visitCount >= 2
        ? `누적 ${visitCount}회 이용 이력(다회 방문 고객)`
        : '행사 완료 및 입금 정산 완료 고객(후속 제안 적기)'
    );
  }

  // 5. #가성비자유여행
  const isValueFree =
    /자유여행|자유일정|에어텔|실속|가성비|단품|차량만|패스트트랙|시내투어/.test(
      combinedText
    ) ||
    (avgSpendUsd > 0 && avgSpendUsd < 1500 && avgPerPersonUsd < 550);
  if (isValueFree) {
    tags.push('#가성비자유여행');
    reasons.push('실속형 예산 또는 자유일정·단품 선호 패턴');
  }

  // Guarantee at least 1 tag
  if (tags.length === 0) {
    if (avgSpendUsd >= 1500) {
      tags.push('#가족휴양');
      reasons.push('일반 투어 및 휴양 일정 기준 분류');
    } else {
      tags.push('#가성비자유여행');
      reasons.push('합리적 예산대 맞춤 여행 기준 분류');
    }
  }

  const priorityOrder: CrmTag[] = [
    '#골프투어',
    '#VIP단독투어',
    '#가족휴양',
    '#재방문유력',
    '#가성비자유여행',
  ];
  const primaryTag = priorityOrder.find((t) => tags.includes(t)) || tags[0];

  return { tags, primaryTag, reasons };
}

export function buildCustomerCrmProfiles(reservations: Reservation[]): CustomerCrmProfile[] {
  const safeList = Array.isArray(reservations) ? reservations.filter(Boolean) : [];
  const grouped = new Map<string, Reservation[]>();

  safeList.forEach((res) => {
    const cleanedName = normalizeCustomerKey(res.customerName || '');
    const key = cleanedName || '미기재 고객';
    const existing = grouped.get(key) || [];
    existing.push(res);
    grouped.set(key, existing);
  });

  const profiles: CustomerCrmProfile[] = [];

  grouped.forEach((customerBookings, customerName) => {
    const activeBookings = customerBookings.filter((b) => !isBookingCancelled(b));
    const cancelledCount = customerBookings.length - activeBookings.length;
    const analysisSource = activeBookings.length > 0 ? activeBookings : customerBookings;

    let totalSpentUsd = 0;
    let totalSpentKrw = 0;
    let totalPeople = 0;
    let completedCount = 0;

    analysisSource.forEach((b) => {
      const rate = Number(b.exchangeRate) > 0 ? Number(b.exchangeRate) : DEFAULT_KRW_RATE;
      const usd = Number(b.totalPriceUsd) || 0;
      const krw = Number(b.totalPriceKrw) || Math.round(usd * rate);
      if (!isBookingCancelled(b)) {
        totalSpentUsd += usd;
        totalSpentKrw += krw;
      }
      totalPeople += Math.max(1, Number(b.customerCount) || 1);
      if (resolveEffectiveBookingStatus(b) === '행사완료') {
        completedCount += 1;
      }
    });

    const sortedBookings = [...customerBookings].sort((a, b) =>
      String(b.startDate || b.createdAt || '').localeCompare(
        String(a.startDate || a.createdAt || '')
      )
    );

    const lastVisitDate = sortedBookings[0]?.startDate || sortedBookings[0]?.createdAt?.slice(0, 10) || '';
    const avgGroupSize = Math.max(
      1,
      Math.round((totalPeople / Math.max(1, analysisSource.length)) * 10) / 10
    );

    const { options, topCategories, golfRounds } = extractPreferredOptions(analysisSource);
    const { tags, primaryTag, reasons } = classifyCustomerTags({
      activeBookings: analysisSource,
      totalSpentKrw,
      totalSpentUsd,
      avgGroupSize,
      golfRounds,
      topCategories,
      preferredOptions: options,
    });

    const bookingSummaries: CustomerBookingSummary[] = sortedBookings.map((b) => {
      const rate = Number(b.exchangeRate) > 0 ? Number(b.exchangeRate) : DEFAULT_KRW_RATE;
      const usd = Number(b.totalPriceUsd) || 0;
      const krw = Number(b.totalPriceKrw) || Math.round(usd * rate);
      return {
        id: b.id,
        bookingCode: b.bookingCode || '-',
        productName: b.productName || '상품명 미기재',
        destination: b.destination || '베트남 호치민',
        startDate: b.startDate || '',
        endDate: b.endDate || '',
        customerCount: Number(b.customerCount) || 1,
        status: resolveEffectiveBookingStatus(b),
        amountUsd: usd,
        amountKrw: krw,
      };
    });

    profiles.push({
      key: customerName,
      customerName,
      tags,
      primaryTag,
      totalSpentUsd: Number(totalSpentUsd.toFixed(2)),
      totalSpentKrw,
      visitCount: activeBookings.length > 0 ? activeBookings.length : customerBookings.length,
      completedCount,
      cancelledCount,
      avgGroupSize,
      lastVisitDate,
      preferredOptions: options.length > 0 ? options : ['맞춤 전용 수배'],
      topCategories,
      golfRoundsCount: golfRounds,
      bookings: bookingSummaries,
      tagReasons: reasons,
    });
  });

  return profiles.sort((a, b) => {
    if (b.totalSpentKrw !== a.totalSpentKrw) return b.totalSpentKrw - a.totalSpentKrw;
    return b.visitCount - a.visitCount;
  });
}

export function buildTagDistribution(profiles: CustomerCrmProfile[]): CrmTagDistribution[] {
  const counts = new Map<CrmTag, number>();
  CRM_TAGS.forEach((tag) => counts.set(tag, 0));

  profiles.forEach((p) => {
    p.tags.forEach((tag) => {
      counts.set(tag, (counts.get(tag) || 0) + 1);
    });
  });

  const totalTagAssignments = Array.from(counts.values()).reduce((sum, n) => sum + n, 0);

  return CRM_TAGS.map((tag) => {
    const count = counts.get(tag) || 0;
    const percent = totalTagAssignments > 0 ? (count / totalTagAssignments) * 100 : 0;
    return {
      tag,
      label: CRM_TAG_META[tag].label,
      color: CRM_TAG_META[tag].color,
      count,
      percent,
    };
  });
}

export function recommendProductsForCustomer(
  profile: CustomerCrmProfile
): RecommendedProduct[] {
  const pastHistoryText = profile.bookings
    .map((b) => `${b.productName} ${b.destination}`)
    .join(' ')
    .toLowerCase();

  const scored = PRODUCT_CATALOG.map((product) => {
    let score = 0;
    const matchedTags = product.targetTags.filter((t) => profile.tags.includes(t));
    score += matchedTags.length * 30;
    if (product.targetTags.includes(profile.primaryTag)) {
      score += 20;
    }

    // Avoid recommending the exact same recent product unless it's a versatile upgrade
    const alreadyExperienced = product.keywords.some((kw) =>
      pastHistoryText.includes(kw.toLowerCase())
    );
    if (alreadyExperienced) {
      score -= 22;
    } else {
      score += 12; // Fresh cross-sell bonus
    }

    // Group size / preference alignment
    if (profile.avgGroupSize >= 4 && product.id === 'prod-nhatrang-villa-family') {
      score += 12;
    }
    if (profile.tags.includes('#골프투어') && product.id === 'prod-bluffs-hotram-golf') {
      score += alreadyExperienced ? 15 : 22;
    }
    if (profile.tags.includes('#재방문유력') && product.id === 'prod-dalat-highland-2n3d') {
      score += 14;
    }
    if (
      profile.preferredOptions.includes('스파/마사지') &&
      product.id === 'prod-saigon-cruise-spa'
    ) {
      score += 14;
    }

    const reasonParts: string[] = [];
    if (matchedTags.length > 0) {
      reasonParts.push(`${matchedTags.slice(0, 2).join(' · ')} 성향 일치`);
    }
    if (!alreadyExperienced) {
      reasonParts.push('기존 이용 상품과 겹치지 않는 신규 교차 추천');
    } else {
      reasonParts.push('기존 선호 코스의 업그레이드 재방문 제안');
    }

    return {
      ...product,
      matchScore: score,
      matchReason: reasonParts.join(' · '),
    };
  });

  return scored.sort((a, b) => b.matchScore - a.matchScore).slice(0, 2);
}

export function buildCustomerProposalMessage(
  profile: CustomerCrmProfile,
  products: RecommendedProduct[],
  mode: 'single' | 'bundle' = 'single'
): string {
  const recentBooking = profile.bookings[0];
  const pastProductText = recentBooking?.productName
    ? `'${recentBooking.productName}'`
    : '호치민 여행';
  const prefSummary =
    profile.preferredOptions.length > 0
      ? profile.preferredOptions.slice(0, 2).join(' 및 ')
      : '프라이빗 단독 케어';

  if (mode === 'bundle' && products.length >= 2) {
    const [p1, p2] = products;
    return [
      `안녕하세요 ${profile.customerName} 고객님, 베트남 호치민 전문 여행사 망고투어(MANGO TOUR)입니다 😊`,
      '',
      `지난번 ${pastProductText} 이용 시 선호하셨던 [${prefSummary}] 스타일을 바탕으로, 다음 방문 시 가장 만족도가 높을 맞춤 추천 코스 2가지를 준비했습니다.`,
      '',
      `📌 추천 1. ${p1.title}`,
      `· 일정/지역: ${p1.region} (${p1.duration})`,
      `· 예상 금액: ${formatUsd(p1.estimatedPriceUsd)} (약 ${formatKrw(p1.estimatedPriceKrw)} / ${p1.priceUnit})`,
      `· 포인트: ${p1.highlights[0]}`,
      '',
      `📌 추천 2. ${p2.title}`,
      `· 일정/지역: ${p2.region} (${p2.duration})`,
      `· 예상 금액: ${formatUsd(p2.estimatedPriceUsd)} (약 ${formatKrw(p2.estimatedPriceKrw)} / ${p2.priceUnit})`,
      `· 포인트: ${p2.highlights[0]}`,
      '',
      `${profile.customerName} 고객님(기존 ${profile.visitCount}회 이용 VIP) 전용 재방문 특별 우대가 및 원하시는 일정에 맞춘 단독 견적으로 바로 안내 도와드리겠습니다.`,
      '예상 출발일과 인원만 편하게 말씀해 주세요! 감사합니다 🌴',
    ].join('\n');
  }

  const target = products[0];
  if (!target) return '';

  return [
    `안녕하세요 ${profile.customerName} 고객님, 망고투어(MANGO TOUR)입니다 😊`,
    '',
    `지난 ${pastProductText}에서 [${prefSummary}] 위주로 알차게 다녀오셨던 이력을 참고하여, ${profile.customerName} 고객님께 가장 잘 어울리는 다음 호치민/베트남 추천 상품을 안내해 드립니다.`,
    '',
    `✨ [맞춤 추천] ${target.title}`,
    `· 지역 및 기간: ${target.region} · ${target.duration}`,
    `· 예상 견적: ${formatUsd(target.estimatedPriceUsd)} (약 ${formatKrw(target.estimatedPriceKrw)} / ${target.priceUnit})`,
    ...target.highlights.map((h) => `· ${h}`),
    '',
    `기존 이용 고객 우대 조건으로 항공·티타임·전용 차량까지 한 번에 세팅해 드릴 수 있습니다.`,
    '관심 있으시면 예상 출발 날짜만 편하게 답장 부탁드립니다! 감사합니다 🙏',
  ].join('\n');
}
