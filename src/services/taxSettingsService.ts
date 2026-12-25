import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { TaxSettings, VatCalculationBasis } from '../types/erp';

const TAX_SETTINGS_STORAGE_KEY = 'mango_tour_erp_tax_settings_v1';

export const DEFAULT_TAX_SETTINGS: TaxSettings = {
  id: 1,
  vatBasis: 'margin',
  vatRate: 10,
  incomeTaxRate: 20,
};

export const TAX_SETTINGS_SETUP_SQL = `-- 세무 설정(tax_settings) 테이블 생성 및 기본값(id=1) 등록
CREATE TABLE IF NOT EXISTS public.tax_settings (
  id integer PRIMARY KEY DEFAULT 1,
  vat_basis text NOT NULL DEFAULT 'margin',
  vat_rate numeric NOT NULL DEFAULT 10,
  income_tax_rate numeric NOT NULL DEFAULT 20,
  updated_at timestamptz DEFAULT now()
);

INSERT INTO public.tax_settings (id, vat_basis, vat_rate, income_tax_rate)
VALUES (1, 'margin', 10, 20)
ON CONFLICT (id) DO NOTHING;

-- RLS / anon 권한 허용
ALTER TABLE public.tax_settings ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tax_settings TO anon, authenticated;
DROP POLICY IF EXISTS "Allow all on tax_settings" ON public.tax_settings;
CREATE POLICY "Allow all on tax_settings"
  ON public.tax_settings FOR ALL
  USING (true)
  WITH CHECK (true);`;

export interface SupabaseTaxSettingsRow {
  id?: number | null;
  vat_basis?: string | null;
  vat_base?: string | null;
  vat_rate?: number | null;
  income_tax_rate?: number | null;
  updated_at?: string | null;
}

function normalizeVatBasis(raw: unknown): VatCalculationBasis {
  const str = String(raw || '').trim().toLowerCase();
  if (str === 'revenue' || str === 'total_revenue' || str === 'sales' || str === 'gross') {
    return 'revenue';
  }
  return 'margin';
}

function sanitizeRate(raw: unknown, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.min(100, Math.round(num * 100) / 100);
}

export function loadLocalTaxSettings(): TaxSettings {
  try {
    const raw = localStorage.getItem(TAX_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TAX_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<TaxSettings>;
    return {
      id: 1,
      vatBasis: normalizeVatBasis(parsed?.vatBasis),
      vatRate: sanitizeRate(parsed?.vatRate, DEFAULT_TAX_SETTINGS.vatRate),
      incomeTaxRate: sanitizeRate(parsed?.incomeTaxRate, DEFAULT_TAX_SETTINGS.incomeTaxRate),
      updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return { ...DEFAULT_TAX_SETTINGS };
  }
}

export function saveLocalTaxSettings(settings: TaxSettings): void {
  try {
    const normalized: TaxSettings = {
      id: 1,
      vatBasis: normalizeVatBasis(settings.vatBasis),
      vatRate: sanitizeRate(settings.vatRate, DEFAULT_TAX_SETTINGS.vatRate),
      incomeTaxRate: sanitizeRate(settings.incomeTaxRate, DEFAULT_TAX_SETTINGS.incomeTaxRate),
      updatedAt: settings.updatedAt || new Date().toISOString(),
    };
    localStorage.setItem(TAX_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage errors
  }
}

function mapRowToTaxSettings(row: SupabaseTaxSettingsRow | null | undefined): TaxSettings {
  if (!row) return { ...DEFAULT_TAX_SETTINGS };
  return {
    id: 1,
    vatBasis: normalizeVatBasis(row.vat_basis ?? row.vat_base),
    vatRate: sanitizeRate(row.vat_rate, DEFAULT_TAX_SETTINGS.vatRate),
    incomeTaxRate: sanitizeRate(row.income_tax_rate, DEFAULT_TAX_SETTINGS.incomeTaxRate),
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : undefined,
  };
}

export function formatTaxSettingsSupabaseError(
  action: string,
  error: { code?: string; message?: string }
): string {
  const code = error?.code || '';
  const msg = error?.message || '알 수 없는 오류';
  if (code === '42P01' || code === 'PGRST205' || msg.includes('Could not find the table')) {
    return 'Supabase에 tax_settings 테이블이 아직 생성되지 않아 임시 로컬 설정으로 동작합니다. 아래 SQL로 테이블을 생성하면 DB와 동기화됩니다.';
  }
  if (code === '42501' || msg.toLowerCase().includes('permission denied')) {
    return 'tax_settings 테이블 권한 거부(42501): Supabase SQL Editor에서 anon 권한 및 RLS 정책을 허용해 주세요.';
  }
  return `세율 설정 ${action} 실패: ${msg}`;
}

export async function fetchTaxSettings(): Promise<{
  settings: TaxSettings;
  warning?: string;
}> {
  const localSettings = loadLocalTaxSettings();

  if (!isSupabaseConfigured || !supabase) {
    return { settings: localSettings };
  }

  const { data, error } = await supabase
    .from('tax_settings')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  if (error) {
    return {
      settings: localSettings,
      warning: formatTaxSettingsSupabaseError('조회', error),
    };
  }

  if (!data) {
    const seedPayload = {
      id: 1,
      vat_basis: localSettings.vatBasis,
      vat_rate: localSettings.vatRate,
      income_tax_rate: localSettings.incomeTaxRate,
      updated_at: new Date().toISOString(),
    };
    const seeded = await supabase
      .from('tax_settings')
      .upsert(seedPayload, { onConflict: 'id' })
      .select('*')
      .maybeSingle();

    if (seeded.error) {
      return {
        settings: localSettings,
        warning: formatTaxSettingsSupabaseError('초기화', seeded.error),
      };
    }
    const mapped = mapRowToTaxSettings((seeded.data || seedPayload) as SupabaseTaxSettingsRow);
    saveLocalTaxSettings(mapped);
    return { settings: mapped };
  }

  const mapped = mapRowToTaxSettings(data as SupabaseTaxSettingsRow);
  saveLocalTaxSettings(mapped);
  return { settings: mapped };
}

export async function upsertTaxSettings(settings: TaxSettings): Promise<TaxSettings> {
  const normalized: TaxSettings = {
    id: 1,
    vatBasis: normalizeVatBasis(settings.vatBasis),
    vatRate: sanitizeRate(settings.vatRate, DEFAULT_TAX_SETTINGS.vatRate),
    incomeTaxRate: sanitizeRate(settings.incomeTaxRate, DEFAULT_TAX_SETTINGS.incomeTaxRate),
    updatedAt: new Date().toISOString(),
  };

  saveLocalTaxSettings(normalized);

  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase 미연결');
  }

  const payload = {
    id: 1,
    vat_basis: normalized.vatBasis,
    vat_rate: normalized.vatRate,
    income_tax_rate: normalized.incomeTaxRate,
    updated_at: normalized.updatedAt,
  };

  const { data, error } = await supabase
    .from('tax_settings')
    .upsert(payload, { onConflict: 'id' })
    .select('*')
    .single();

  if (error) {
    throw new Error(formatTaxSettingsSupabaseError('저장', error));
  }

  const mapped = mapRowToTaxSettings((data || payload) as SupabaseTaxSettingsRow);
  saveLocalTaxSettings(mapped);
  return mapped;
}
