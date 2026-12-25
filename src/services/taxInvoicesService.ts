import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { CostCurrency, TaxInvoice } from '../types/erp';

const TAX_INVOICES_STORAGE_KEY = 'mango_tour_erp_tax_invoices_v1';

export const TAX_INVOICES_SETUP_SQL = `-- 매출 세금계산서 발행 대장(tax_invoices) 테이블 생성
CREATE TABLE IF NOT EXISTS public.tax_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz DEFAULT now(),
  booking_id text DEFAULT '',
  issue_date text NOT NULL,
  invoice_number text NOT NULL DEFAULT '',
  client_company text NOT NULL DEFAULT '',
  tax_code text DEFAULT '',
  item_description text DEFAULT '',
  currency text NOT NULL DEFAULT 'VND',
  supply_amount numeric NOT NULL DEFAULT 0,
  vat_amount numeric NOT NULL DEFAULT 0,
  total_amount numeric NOT NULL DEFAULT 0,
  memo text DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_tax_invoices_issue_date
  ON public.tax_invoices (issue_date DESC);

-- RLS / anon 권한 허용
ALTER TABLE public.tax_invoices ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tax_invoices TO anon, authenticated;
DROP POLICY IF EXISTS "Allow all on tax_invoices" ON public.tax_invoices;
CREATE POLICY "Allow all on tax_invoices"
  ON public.tax_invoices FOR ALL
  USING (true)
  WITH CHECK (true);`;

export interface SupabaseTaxInvoiceRow {
  id: string;
  created_at?: string | null;
  booking_id?: string | null;
  issue_date?: string | null;
  invoice_number?: string | null;
  client_company?: string | null;
  tax_code?: string | null;
  item_description?: string | null;
  currency?: string | null;
  supply_amount?: number | null;
  vat_amount?: number | null;
  total_amount?: number | null;
  memo?: string | null;
}

function normalizeCurrency(raw: unknown): CostCurrency {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'KRW' || upper === 'USD') return upper;
  return 'VND';
}

function sanitizeAmount(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return 0;
  return num;
}

export function loadLocalTaxInvoices(): TaxInvoice[] {
  try {
    const raw = localStorage.getItem(TAX_INVOICES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TaxInvoice[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalTaxInvoices(items: TaxInvoice[]): void {
  try {
    localStorage.setItem(TAX_INVOICES_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

function mapRowToTaxInvoice(row: SupabaseTaxInvoiceRow): TaxInvoice {
  const supplyAmount = sanitizeAmount(row?.supply_amount);
  const vatAmount = sanitizeAmount(row?.vat_amount);
  const totalAmount =
    row?.total_amount !== null && row?.total_amount !== undefined
      ? sanitizeAmount(row.total_amount)
      : supplyAmount + vatAmount;

  return {
    id: String(row?.id || ''),
    createdAt: typeof row?.created_at === 'string' ? row.created_at : undefined,
    bookingId: String(row?.booking_id ?? '').trim() || undefined,
    issueDate: String(row?.issue_date ?? '').trim().slice(0, 10),
    invoiceNumber: String(row?.invoice_number ?? '').trim(),
    clientCompany: String(row?.client_company ?? '').trim(),
    taxCode: String(row?.tax_code ?? '').trim(),
    itemDescription: String(row?.item_description ?? '').trim(),
    currency: normalizeCurrency(row?.currency),
    supplyAmount,
    vatAmount,
    totalAmount,
    memo: String(row?.memo ?? '').trim(),
  };
}

export function formatTaxInvoicesSupabaseError(
  action: string,
  error: { code?: string; message?: string }
): string {
  const code = error?.code || '';
  const msg = error?.message || '알 수 없는 오류';
  if (code === '42P01' || code === 'PGRST205' || msg.includes('Could not find the table')) {
    return 'Supabase에 tax_invoices 테이블이 아직 생성되지 않아 임시 로컬 모드로 동작합니다. 아래 SQL로 테이블을 생성하면 DB와 동기화됩니다.';
  }
  if (code === '42501' || msg.toLowerCase().includes('permission denied')) {
    return 'tax_invoices 테이블 권한 거부(42501): Supabase SQL Editor에서 anon 권한 및 RLS 정책을 허용해 주세요.';
  }
  return `세금계산서 ${action} 실패: ${msg}`;
}

export async function fetchTaxInvoices(): Promise<{
  items: TaxInvoice[];
  warning?: string;
}> {
  const localItems = loadLocalTaxInvoices();

  if (!isSupabaseConfigured || !supabase) {
    return { items: localItems };
  }

  const { data, error } = await supabase
    .from('tax_invoices')
    .select('*')
    .order('issue_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    return {
      items: localItems,
      warning: formatTaxInvoicesSupabaseError('조회', error),
    };
  }

  const mapped = (Array.isArray(data) ? data : []).map((row) =>
    mapRowToTaxInvoice(row as SupabaseTaxInvoiceRow)
  );
  saveLocalTaxInvoices(mapped);
  return { items: mapped };
}

export async function createTaxInvoice(item: TaxInvoice): Promise<TaxInvoice> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase 미연결');
  }

  const payload = {
    id: item.id,
    booking_id: item.bookingId || '',
    issue_date: item.issueDate,
    invoice_number: item.invoiceNumber.trim(),
    client_company: item.clientCompany.trim(),
    tax_code: item.taxCode.trim(),
    item_description: item.itemDescription.trim(),
    currency: normalizeCurrency(item.currency),
    supply_amount: sanitizeAmount(item.supplyAmount),
    vat_amount: sanitizeAmount(item.vatAmount),
    total_amount: sanitizeAmount(item.totalAmount),
    memo: (item.memo || '').trim(),
  };

  const { data, error } = await supabase
    .from('tax_invoices')
    .insert(payload)
    .select('*')
    .single();

  if (error) {
    throw new Error(formatTaxInvoicesSupabaseError('등록', error));
  }

  return mapRowToTaxInvoice((data || payload) as SupabaseTaxInvoiceRow);
}

export async function updateTaxInvoice(item: TaxInvoice): Promise<TaxInvoice> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase 미연결');
  }

  const payload = {
    booking_id: item.bookingId || '',
    issue_date: item.issueDate,
    invoice_number: item.invoiceNumber.trim(),
    client_company: item.clientCompany.trim(),
    tax_code: item.taxCode.trim(),
    item_description: item.itemDescription.trim(),
    currency: normalizeCurrency(item.currency),
    supply_amount: sanitizeAmount(item.supplyAmount),
    vat_amount: sanitizeAmount(item.vatAmount),
    total_amount: sanitizeAmount(item.totalAmount),
    memo: (item.memo || '').trim(),
  };

  const { data, error } = await supabase
    .from('tax_invoices')
    .update(payload)
    .eq('id', item.id)
    .select('*')
    .single();

  if (error) {
    throw new Error(formatTaxInvoicesSupabaseError('수정', error));
  }

  return mapRowToTaxInvoice((data || { ...payload, id: item.id }) as SupabaseTaxInvoiceRow);
}

export async function deleteTaxInvoice(id: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase 미연결');
  }

  const { error } = await supabase.from('tax_invoices').delete().eq('id', id);
  if (error) {
    throw new Error(formatTaxInvoicesSupabaseError('삭제', error));
  }
}
