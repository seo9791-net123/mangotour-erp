import { isSupabaseConfigured, supabase } from '../lib/supabase';

export type PartnerCurrency = 'VND' | 'USD' | 'KRW';

export const PARTNER_CURRENCIES: PartnerCurrency[] = ['VND', 'USD', 'KRW'];

export const DEFAULT_PARTNER_CATEGORIES = [
  '호텔',
  '차량',
  '가이드',
  '골프장',
  '식당/기타',
] as const;

export const PARTNER_REGIONS = [
  '호치민',
  '붕따우',
  '무이네',
  '나트랑',
  '달랏',
] as const;
export type PartnerRegion = (typeof PARTNER_REGIONS)[number];

export interface PartnerRateItem {
  id: string;
  itemName: string;
  currency: PartnerCurrency;
  normalPrice: number;
  netPrice: number;
}

export interface Partner {
  id: string;
  createdAt: string;
  updatedAt?: string;
  region: string;
  name: string;
  category: string;
  contactPerson: string;
  phone: string;
  kakao: string;
  zalo: string;
  rates: PartnerRateItem[];
  notes: string;
}

const PARTNERS_LOCAL_KEY = 'mango_tour_erp_partners_v1';
const PARTNER_CATEGORIES_LOCAL_KEY = 'mango_tour_erp_partner_categories_v1';
const PARTNER_REGIONS_LOCAL_KEY = 'mango_tour_erp_partner_regions_v1';

export const PARTNERS_SETUP_SQL = `-- 협력사 관리(partners) 테이블 생성
CREATE TABLE IF NOT EXISTS public.partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  region text DEFAULT '',
  name text NOT NULL,
  category text NOT NULL DEFAULT '식당/기타',
  contact_person text DEFAULT '',
  phone text DEFAULT '',
  kakao text DEFAULT '',
  zalo text DEFAULT '',
  rates jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text DEFAULT ''
);

-- 기존 테이블에 지역(region) 컬럼 추가
ALTER TABLE public.partners
ADD COLUMN IF NOT EXISTS region text DEFAULT '';

-- RLS 및 anon/authenticated 권한 허용
ALTER TABLE public.partners ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.partners TO anon, authenticated;
DROP POLICY IF EXISTS "Allow all on partners" ON public.partners;
CREATE POLICY "Allow all on partners"
  ON public.partners FOR ALL
  USING (true)
  WITH CHECK (true);`;

interface SupabasePartnerRow {
  id: string;
  created_at?: string | null;
  updated_at?: string | null;
  region?: string | null;
  name?: string | null;
  partner_name?: string | null;
  category?: string | null;
  contact_person?: string | null;
  contact_name?: string | null;
  phone?: string | null;
  kakao?: string | null;
  kakao_id?: string | null;
  zalo?: string | null;
  zalo_id?: string | null;
  rates?: unknown;
  rate_items?: unknown;
  notes?: string | null;
  note?: string | null;
}

export function generatePartnerId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function normalizeCurrency(raw: unknown): PartnerCurrency {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'USD' || upper === 'KRW') return upper;
  return 'VND';
}

function normalizeRates(raw: unknown): PartnerRateItem[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }

  return list
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) => ({
      id: String(entry.id || generatePartnerId()),
      itemName: String(entry.itemName ?? entry.item_name ?? entry.name ?? '').trim(),
      currency: normalizeCurrency(entry.currency),
      normalPrice: Math.max(0, Number(entry.normalPrice ?? entry.normal_price ?? 0) || 0),
      netPrice: Math.max(0, Number(entry.netPrice ?? entry.net_price ?? 0) || 0),
    }));
}

function loadLocalPartnerRegionMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(PARTNER_REGIONS_LOCAL_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function setLocalPartnerRegion(id: string, region: string): void {
  try {
    const map = loadLocalPartnerRegionMap();
    if (region) {
      map[id] = region;
    } else {
      delete map[id];
    }
    localStorage.setItem(PARTNER_REGIONS_LOCAL_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function isMissingColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code || '';
  const msg = (error.message || '').toLowerCase();
  return (
    code === 'PGRST204' ||
    code === '42703' ||
    msg.includes('column') ||
    msg.includes('schema cache')
  );
}

export function mapRowToPartner(
  row: SupabasePartnerRow,
  fallbackRegionMap?: Record<string, string>
): Partner {
  const id = String(row?.id || generatePartnerId());
  const dbRegion = String(row?.region || '').trim();
  const fallbackRegion = fallbackRegionMap ? String(fallbackRegionMap[id] || '').trim() : '';
  return {
    id,
    createdAt: row?.created_at || new Date().toISOString(),
    updatedAt: row?.updated_at || undefined,
    region: dbRegion || fallbackRegion,
    name: String(row?.name ?? row?.partner_name ?? '').trim(),
    category: String(row?.category || '식당/기타').trim() || '식당/기타',
    contactPerson: String(row?.contact_person ?? row?.contact_name ?? '').trim(),
    phone: String(row?.phone || '').trim(),
    kakao: String(row?.kakao ?? row?.kakao_id ?? '').trim(),
    zalo: String(row?.zalo ?? row?.zalo_id ?? '').trim(),
    rates: normalizeRates(row?.rates ?? row?.rate_items),
    notes: String(row?.notes ?? row?.note ?? '').trim(),
  };
}

export function loadLocalPartners(): Partner[] {
  try {
    const raw = localStorage.getItem(PARTNERS_LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const fallbackRegionMap = loadLocalPartnerRegionMap();
    return parsed.map((item) => mapRowToPartner(item as SupabasePartnerRow, fallbackRegionMap));
  } catch {
    return [];
  }
}

export function saveLocalPartners(items: Partner[]): void {
  try {
    localStorage.setItem(PARTNERS_LOCAL_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCustomPartnerCategories(): string[] {
  try {
    const raw = localStorage.getItem(PARTNER_CATEGORIES_LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => String(item || '').trim())
      .filter((item) => item.length > 0);
  } catch {
    return [];
  }
}

export function saveCustomPartnerCategories(categories: string[]): void {
  try {
    const unique = Array.from(
      new Set(
        categories
          .map((c) => c.trim())
          .filter(
            (c) =>
              c.length > 0 &&
              !(DEFAULT_PARTNER_CATEGORIES as readonly string[]).includes(c)
          )
      )
    );
    localStorage.setItem(PARTNER_CATEGORIES_LOCAL_KEY, JSON.stringify(unique));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatPartnerSupabaseError(
  action: string,
  error: { code?: string; message?: string }
): string {
  const code = error?.code || '';
  const msg = error?.message || '알 수 없는 오류';
  if (code === '42P01' || code === 'PGRST205' || msg.includes('Could not find the table')) {
    return 'Supabase에 partners 테이블이 아직 생성되지 않아 임시 로컬 모드로 동작 중입니다.';
  }
  if (code === '42501' || msg.toLowerCase().includes('permission denied')) {
    return 'partners 테이블 권한(RLS/GRANT) 설정이 필요합니다. 임시 로컬 모드로 동작 중입니다.';
  }
  return `협력사 ${action} 중 오류가 발생하여 로컬 저장소로 동작합니다: ${msg}`;
}

export async function fetchPartners(): Promise<{
  items: Partner[];
  warning?: string;
  isLocalFallback: boolean;
}> {
  const localCached = loadLocalPartners();
  if (!isSupabaseConfigured || !supabase) {
    return {
      items: localCached,
      warning: 'Supabase 미연결 상태입니다. 로컬 저장소에 임시 저장됩니다.',
      isLocalFallback: true,
    };
  }

  const { data, error } = await supabase
    .from('partners')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    return {
      items: localCached,
      warning: formatPartnerSupabaseError('조회', error),
      isLocalFallback: true,
    };
  }

  const fallbackRegionMap = loadLocalPartnerRegionMap();
  const mapped = (Array.isArray(data) ? data : []).map((row) =>
    mapRowToPartner(row as SupabasePartnerRow, fallbackRegionMap)
  );
  saveLocalPartners(mapped);
  return { items: mapped, isLocalFallback: false };
}

export async function createPartner(partner: Partner): Promise<{
  item: Partner;
  warning?: string;
  isLocalFallback: boolean;
}> {
  const region = String(partner.region || '').trim();
  const normalizedPartner: Partner = { ...partner, region };
  setLocalPartnerRegion(normalizedPartner.id, region);

  const currentLocal = loadLocalPartners();
  saveLocalPartners([
    normalizedPartner,
    ...currentLocal.filter((p) => p.id !== normalizedPartner.id),
  ]);

  if (!isSupabaseConfigured || !supabase) {
    return {
      item: normalizedPartner,
      warning: 'Supabase 미연결 상태입니다. 로컬 저장소에 저장되었습니다.',
      isLocalFallback: true,
    };
  }

  const basePayload = {
    id: normalizedPartner.id,
    created_at: normalizedPartner.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString(),
    name: normalizedPartner.name,
    category: normalizedPartner.category,
    contact_person: normalizedPartner.contactPerson || '',
    phone: normalizedPartner.phone || '',
    kakao: normalizedPartner.kakao || '',
    zalo: normalizedPartner.zalo || '',
    rates: normalizedPartner.rates,
    notes: normalizedPartner.notes || '',
  };

  const first = await supabase
    .from('partners')
    .insert({ ...basePayload, region })
    .select('*')
    .single();

  if (!first.error) {
    const saved = mapRowToPartner(
      (first.data || { ...basePayload, region }) as SupabasePartnerRow,
      { [normalizedPartner.id]: region }
    );
    saveLocalPartners([saved, ...currentLocal.filter((p) => p.id !== saved.id)]);
    return { item: saved, isLocalFallback: false };
  }

  if (isMissingColumnError(first.error)) {
    const retry = await supabase
      .from('partners')
      .insert(basePayload)
      .select('*')
      .single();

    if (!retry.error) {
      const saved = mapRowToPartner(
        (retry.data || basePayload) as SupabasePartnerRow,
        { [normalizedPartner.id]: region }
      );
      saveLocalPartners([saved, ...currentLocal.filter((p) => p.id !== saved.id)]);
      return { item: saved, isLocalFallback: false };
    }

    return {
      item: normalizedPartner,
      warning: formatPartnerSupabaseError('등록', retry.error),
      isLocalFallback: true,
    };
  }

  return {
    item: normalizedPartner,
    warning: formatPartnerSupabaseError('등록', first.error),
    isLocalFallback: true,
  };
}

export async function updatePartner(partner: Partner): Promise<{
  item: Partner;
  warning?: string;
  isLocalFallback: boolean;
}> {
  const region = String(partner.region || '').trim();
  const updatedLocal: Partner = {
    ...partner,
    region,
    updatedAt: new Date().toISOString(),
  };
  setLocalPartnerRegion(partner.id, region);

  const currentLocal = loadLocalPartners();
  saveLocalPartners(
    currentLocal.some((p) => p.id === partner.id)
      ? currentLocal.map((p) => (p.id === partner.id ? updatedLocal : p))
      : [updatedLocal, ...currentLocal]
  );

  if (!isSupabaseConfigured || !supabase) {
    return {
      item: updatedLocal,
      warning: 'Supabase 미연결 상태입니다. 로컬 저장소에 수정되었습니다.',
      isLocalFallback: true,
    };
  }

  const basePayload = {
    updated_at: new Date().toISOString(),
    name: partner.name,
    category: partner.category,
    contact_person: partner.contactPerson || '',
    phone: partner.phone || '',
    kakao: partner.kakao || '',
    zalo: partner.zalo || '',
    rates: partner.rates,
    notes: partner.notes || '',
  };

  const first = await supabase
    .from('partners')
    .update({ ...basePayload, region })
    .eq('id', partner.id)
    .select('*')
    .single();

  if (!first.error) {
    const saved = mapRowToPartner(
      (first.data || { ...basePayload, region, id: partner.id }) as SupabasePartnerRow,
      { [partner.id]: region }
    );
    saveLocalPartners(currentLocal.map((p) => (p.id === saved.id ? saved : p)));
    return { item: saved, isLocalFallback: false };
  }

  if (isMissingColumnError(first.error)) {
    const retry = await supabase
      .from('partners')
      .update(basePayload)
      .eq('id', partner.id)
      .select('*')
      .single();

    if (!retry.error) {
      const saved = mapRowToPartner(
        (retry.data || { ...basePayload, id: partner.id }) as SupabasePartnerRow,
        { [partner.id]: region }
      );
      saveLocalPartners(currentLocal.map((p) => (p.id === saved.id ? saved : p)));
      return { item: saved, isLocalFallback: false };
    }

    return {
      item: updatedLocal,
      warning: formatPartnerSupabaseError('수정', retry.error),
      isLocalFallback: true,
    };
  }

  return {
    item: updatedLocal,
    warning: formatPartnerSupabaseError('수정', first.error),
    isLocalFallback: true,
  };
}

export async function deletePartner(id: string): Promise<{
  warning?: string;
  isLocalFallback: boolean;
}> {
  setLocalPartnerRegion(id, '');
  const currentLocal = loadLocalPartners();
  saveLocalPartners(currentLocal.filter((p) => p.id !== id));

  if (!isSupabaseConfigured || !supabase) {
    return {
      warning: '로컬 저장소에서 삭제되었습니다.',
      isLocalFallback: true,
    };
  }

  const { error } = await supabase.from('partners').delete().eq('id', id);
  if (error) {
    return {
      warning: formatPartnerSupabaseError('삭제', error),
      isLocalFallback: true,
    };
  }

  return { isLocalFallback: false };
}
