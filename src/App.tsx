import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Bell,
  Building2,
  CalendarCheck,
  CalendarDays,
  Database,
  FileSpreadsheet,
  FileUp,
  Loader2,
  LogOut,
  Menu,
  Sheet,
  Sparkles,
  Tags,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { BackupModal } from './components/BackupModal';
import { BookingDetailModal } from './components/BookingDetailModal';
import { BookingsView } from './components/BookingsView';
import { CrmView } from './components/CrmView';
import { DailyExpenseView } from './components/DailyExpenseView';
import { ExcelSheetView } from './components/ExcelSheetView';
import { FinanceView } from './components/FinanceView';
import { LoginView } from './components/LoginView';
import { MasterPricesView } from './components/MasterPricesView';
import { NotificationDashboardView } from './components/NotificationDashboardView';
import { PartnersView } from './components/PartnersView';
import { ProfitLossView } from './components/ProfitLossView';
import { ScheduleView } from './components/ScheduleView';
import { StaffManageView } from './components/StaffManageView';
import { VisitorAnalyticsView } from './components/VisitorAnalyticsView';
import { isSupabaseConfigured, supabaseConfigError } from './lib/supabase';
import {
  createAppUser,
  deleteAppUser,
  fetchAppUsers,
  updateAppUser,
  USER_ROLE_META,
} from './services/appUsersService';
import {
  createBooking,
  deleteBooking,
  fetchBookings,
  subscribeToBookingsRealtime,
  updateBooking,
  upsertBookingsBatch,
} from './services/bookingsService';
import {
  createMasterPrice,
  deleteMasterPrice,
  fetchMasterPrices,
  loadLocalMasterPrices,
  saveLocalMasterPrices,
  updateMasterPrice,
} from './services/masterPricesService';
import {
  createMonthlyFixedExpense,
  deleteMonthlyFixedExpense,
  fetchMonthlyFixedExpenses,
  updateMonthlyFixedExpense,
} from './services/monthlyFixedExpensesService';
import {
  createTaxInvoice,
  deleteTaxInvoice,
  fetchTaxInvoices,
  loadLocalTaxInvoices,
  saveLocalTaxInvoices,
  updateTaxInvoice,
} from './services/taxInvoicesService';
import {
  fetchTaxSettings,
  loadLocalTaxSettings,
  saveLocalTaxSettings,
  upsertTaxSettings,
} from './services/taxSettingsService';
import type {
  AuthUser,
  ExcelSheetRow,
  MasterPrice,
  MonthlyFixedCost,
  Reservation,
  ScheduleItem,
  StaffAccount,
  TaxInvoice,
  TaxSettings,
  UserRole,
} from './types/erp';
import {
  exportReservationsToCsv,
  loadAuthUser,
  loadExcelSheetRows,
  loadMonthlyFixedCosts,
  loadStaffAccounts,
  saveAuthUser,
  saveExcelSheetRows,
  saveMonthlyFixedCosts,
  saveStaffAccounts,
} from './utils/storage';
import { useBodyScrollLock } from './utils/useBodyScrollLock';

type MenuTab =
  | 'dashboard'
  | 'visitor-analytics'
  | 'schedule'
  | 'bookings'
  | 'daily-expenses'
  | 'finance'
  | 'pnl'
  | 'master-prices'
  | 'partners'
  | 'crm'
  | 'excel'
  | 'staff';

const ROLE_ALLOWED_TABS: Record<UserRole, MenuTab[]> = {
  admin: ['dashboard', 'visitor-analytics', 'schedule', 'bookings', 'daily-expenses', 'finance', 'pnl', 'master-prices', 'partners', 'crm', 'excel', 'staff'],
  staff: ['dashboard', 'visitor-analytics', 'bookings', 'daily-expenses', 'pnl', 'master-prices', 'partners', 'crm'],
  guide: ['daily-expenses'],
  accountant: ['pnl', 'daily-expenses'],
};

const ROLE_DEFAULT_TAB: Record<UserRole, MenuTab> = {
  admin: 'dashboard',
  staff: 'bookings',
  guide: 'daily-expenses',
  accountant: 'pnl',
};

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(() => loadAuthUser());
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [loadingBookings, setLoadingBookings] = useState<boolean>(true);
  const [supabaseError, setSupabaseError] = useState<string>('');
  const [masterPrices, setMasterPrices] = useState<MasterPrice[]>(() => loadLocalMasterPrices());
  const [masterPricesWarning, setMasterPricesWarning] = useState<string>('');
  const [staffAccounts, setStaffAccounts] = useState<StaffAccount[]>(() => loadStaffAccounts());
  const [staffAccountsWarning, setStaffAccountsWarning] = useState<string>('');
  const [excelRows, setExcelRows] = useState<ExcelSheetRow[]>(() => loadExcelSheetRows());
  const [fixedCosts, setFixedCosts] = useState<MonthlyFixedCost[]>(() => loadMonthlyFixedCosts());
  const [fixedCostsWarning, setFixedCostsWarning] = useState<string>('');
  const [taxSettings, setTaxSettings] = useState<TaxSettings>(() => loadLocalTaxSettings());
  const [taxSettingsWarning, setTaxSettingsWarning] = useState<string>('');
  const [taxInvoices, setTaxInvoices] = useState<TaxInvoice[]>(() => loadLocalTaxInvoices());
  const [taxInvoicesWarning, setTaxInvoicesWarning] = useState<string>('');
  const [activeTab, setActiveTab] = useState<MenuTab>(() => {
    const initialUser = loadAuthUser();
    return initialUser ? ROLE_DEFAULT_TAB[initialUser.role] : 'dashboard';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [detailReservationId, setDetailReservationId] = useState<string | null>(null);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string>('');

  const safeReservations = Array.isArray(reservations) ? reservations : [];
  const safeStaffAccounts = Array.isArray(staffAccounts) ? staffAccounts : [];
  const safeExcelRows = Array.isArray(excelRows) ? excelRows : [];

  const reservationsRef = useRef<Reservation[]>(safeReservations);
  reservationsRef.current = safeReservations;

  const pendingTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pendingFixedTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pendingTaxSettingsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useBodyScrollLock(mobileMenuOpen);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? '' : prev));
    }, 3000);
  }, []);

  // Load initial bookings from Supabase & subscribe to realtime updates
  useEffect(() => {
    if (!isSupabaseConfigured) {
      setReservations([]);
      setLoadingBookings(false);
      setSupabaseError(
        supabaseConfigError ||
          'Supabase 환경변수(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)가 설정되지 않았습니다.'
      );
      return;
    }

    let cancelled = false;

    const loadInitial = async () => {
      setLoadingBookings(true);
      setSupabaseError('');
      try {
        const [list, priceRes, fixedRes, usersRes, taxRes, invoicesRes] = await Promise.all([
          fetchBookings(),
          fetchMasterPrices().catch(() => ({ items: loadLocalMasterPrices(), warning: undefined })),
          fetchMonthlyFixedExpenses().catch(() => ({
            items: loadMonthlyFixedCosts(),
            warning: undefined,
          })),
          fetchAppUsers().catch(() => ({ items: loadStaffAccounts(), warning: undefined })),
          fetchTaxSettings().catch(() => ({
            settings: loadLocalTaxSettings(),
            warning: undefined,
          })),
          fetchTaxInvoices().catch(() => ({
            items: loadLocalTaxInvoices(),
            warning: undefined,
          })),
        ]);
        if (!cancelled) {
          setReservations(Array.isArray(list) ? list : []);
          setMasterPrices(Array.isArray(priceRes.items) ? priceRes.items : []);
          setMasterPricesWarning(priceRes.warning || '');
          setFixedCosts(Array.isArray(fixedRes.items) ? fixedRes.items : []);
          setFixedCostsWarning(fixedRes.warning || '');
          if (Array.isArray(usersRes.items) && (usersRes.items.length > 0 || !usersRes.warning)) {
            setStaffAccounts(usersRes.items);
          }
          setStaffAccountsWarning(usersRes.warning || '');
          setTaxSettings(taxRes.settings);
          setTaxSettingsWarning(taxRes.warning || '');
          setTaxInvoices(Array.isArray(invoicesRes.items) ? invoicesRes.items : []);
          setTaxInvoicesWarning(invoicesRes.warning || '');
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setReservations([]);
          const msg = err instanceof Error ? err.message : 'Supabase 데이터를 불러오지 못했습니다.';
          setSupabaseError(msg);
        }
      } finally {
        if (!cancelled) {
          setLoadingBookings(false);
        }
      }
    };

    loadInitial();

    const unsubscribe = subscribeToBookingsRealtime({
      onInsertOrUpdate: (incoming) => {
        if (!incoming?.id) return;
        // Skip echo overwrite while user is actively typing/debouncing on that reservation
        if (pendingTimersRef.current.has(incoming.id)) {
          return;
        }
        setReservations((prev) => {
          const list = Array.isArray(prev) ? prev : [];
          const exists = list.some((r) => r.id === incoming.id);
          if (exists) {
            return list.map((r) => (r.id === incoming.id ? incoming : r));
          }
          return [incoming, ...list];
        });
      },
      onDelete: (deletedId) => {
        if (!deletedId) return;
        setReservations((prev) => (Array.isArray(prev) ? prev.filter((r) => r.id !== deletedId) : []));
        setDetailReservationId((prevId) => (prevId === deletedId ? null : prevId));
      },
    });

    return () => {
      cancelled = true;
      unsubscribe();
      pendingTimersRef.current.forEach((timer) => clearTimeout(timer));
      pendingTimersRef.current.clear();
      pendingFixedTimersRef.current.forEach((timer) => clearTimeout(timer));
      pendingFixedTimersRef.current.clear();
      if (pendingTaxSettingsTimerRef.current) {
        clearTimeout(pendingTaxSettingsTimerRef.current);
        pendingTaxSettingsTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    saveStaffAccounts(safeStaffAccounts);
  }, [safeStaffAccounts]);

  useEffect(() => {
    saveExcelSheetRows(safeExcelRows);
  }, [safeExcelRows]);

  useEffect(() => {
    saveMonthlyFixedCosts(Array.isArray(fixedCosts) ? fixedCosts : []);
  }, [fixedCosts]);

  useEffect(() => {
    saveLocalTaxInvoices(Array.isArray(taxInvoices) ? taxInvoices : []);
  }, [taxInvoices]);

  useEffect(() => {
    if (!user) return;
    const allowed = ROLE_ALLOWED_TABS[user.role] || ROLE_ALLOWED_TABS.staff;
    if (!allowed.includes(activeTab)) {
      setActiveTab(ROLE_DEFAULT_TAB[user.role] || 'bookings');
    }
  }, [user, activeTab]);

  const scheduleSupabaseUpdate = useCallback(
    (reservationId: string, updatedReservation: Reservation) => {
      if (!isSupabaseConfigured) return;

      const existingTimer = pendingTimersRef.current.get(reservationId);
      if (existingTimer) {
        clearTimeout(existingTimer);
      }

      const timer = setTimeout(async () => {
        pendingTimersRef.current.delete(reservationId);
        try {
          await updateBooking(updatedReservation);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Supabase 저장 중 오류가 발생했습니다.';
          showToast(msg);
        }
      }, 300);

      pendingTimersRef.current.set(reservationId, timer);
    },
    [showToast]
  );

  const handleLogin = (authUser: AuthUser) => {
    setUser(authUser);
    saveAuthUser(authUser);
    setDetailReservationId(null);
    setActiveTab(ROLE_DEFAULT_TAB[authUser.role] || 'bookings');
  };

  const handleLogout = () => {
    setUser(null);
    saveAuthUser(null);
    setDetailReservationId(null);
  };

  const handleAddReservation = async (newRes: Reservation) => {
    setReservations((prev) => [newRes, ...(Array.isArray(prev) ? prev : [])]);

    if (!isSupabaseConfigured) {
      showToast('Supabase가 연결되지 않아 임시로 화면에만 표시됩니다.');
      return;
    }

    try {
      const saved = await createBooking(newRes);
      setReservations((prev) =>
        (Array.isArray(prev) ? prev : []).map((r) => (r.id === newRes.id ? saved : r))
      );
      showToast(`${saved.customerName || newRes.customerName} 고객님 예약이 Supabase에 저장되었습니다.`);
    } catch (err: unknown) {
      setReservations((prev) =>
        (Array.isArray(prev) ? prev : []).filter((r) => r.id !== newRes.id)
      );
      const msg = err instanceof Error ? err.message : '예약 저장 실패';
      showToast(msg);
    }
  };

  const handleUpdateReservation = (id: string, updates: Partial<Reservation>) => {
    const current = (reservationsRef.current || []).find((r) => r.id === id);
    if (!current) return;

    const nextReservation: Reservation = { ...current, ...updates };
    setReservations((prev) =>
      (Array.isArray(prev) ? prev : []).map((r) => (r.id === id ? nextReservation : r))
    );
    scheduleSupabaseUpdate(id, nextReservation);
  };

  const handleUpdateScheduleItem = (
    reservationId: string,
    scheduleId: string,
    updates: Partial<ScheduleItem>
  ) => {
    const current = (reservationsRef.current || []).find((r) => r.id === reservationId);
    if (!current) return;

    const currentSchedules = Array.isArray(current.scheduleItems) ? current.scheduleItems : [];
    const nextReservation: Reservation = {
      ...current,
      scheduleItems: currentSchedules.map((s) =>
        s.id === scheduleId ? { ...s, ...updates } : s
      ),
    };
    setReservations((prev) =>
      (Array.isArray(prev) ? prev : []).map((r) => (r.id === reservationId ? nextReservation : r))
    );
    scheduleSupabaseUpdate(reservationId, nextReservation);
  };

  const handleDeleteReservation = async (id: string) => {
    if (user?.role !== 'admin') return;

    const pendingTimer = pendingTimersRef.current.get(id);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimersRef.current.delete(id);
    }

    const backupTarget = (reservationsRef.current || []).find((r) => r.id === id);
    setReservations((prev) => (Array.isArray(prev) ? prev.filter((r) => r.id !== id) : []));
    setDetailReservationId(null);

    if (!isSupabaseConfigured) {
      showToast('예약이 삭제되었습니다.');
      return;
    }

    try {
      await deleteBooking(id);
      showToast('Supabase에서 예약 내역이 삭제되었습니다.');
    } catch (err: unknown) {
      if (backupTarget) {
        setReservations((prev) => [backupTarget, ...(Array.isArray(prev) ? prev : [])]);
      }
      const msg = err instanceof Error ? err.message : '예약 삭제 실패';
      showToast(msg);
    }
  };

  const handleRestoreReservations = async (nextList: Reservation[]) => {
    const safeList = Array.isArray(nextList) ? nextList : [];
    if (!isSupabaseConfigured) {
      setReservations(safeList);
      showToast(`총 ${safeList.length}건의 예약 데이터가 화면에 복원되었습니다.`);
      return;
    }

    try {
      const savedList = await upsertBookingsBatch(safeList);
      const safeSaved = Array.isArray(savedList) ? savedList : [];
      setReservations(safeSaved);
      showToast(`총 ${safeSaved.length}건이 Supabase에 반영되었습니다.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '데이터 복원 실패';
      showToast(msg);
    }
  };

  const handleAddMasterPrice = async (item: MasterPrice) => {
    setMasterPrices((prev) => {
      const next = [item, ...(Array.isArray(prev) ? prev : [])];
      saveLocalMasterPrices(next);
      return next;
    });

    if (!isSupabaseConfigured || masterPricesWarning) {
      showToast(`'${item.keyword}' 표준 단가가 등록되었습니다.`);
      return;
    }

    try {
      const saved = await createMasterPrice(item);
      setMasterPrices((prev) => {
        const next = (Array.isArray(prev) ? prev : []).map((p) =>
          p.id === item.id ? saved : p
        );
        saveLocalMasterPrices(next);
        return next;
      });
      showToast(`'${saved.keyword}' 표준 단가가 Supabase에 저장되었습니다.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '단가표 저장 실패';
      setMasterPricesWarning(msg);
      showToast('로컬 단가표에 저장되었습니다. (Supabase 테이블 설정을 확인해 주세요)');
    }
  };

  const handleUpdateMasterPrice = async (item: MasterPrice) => {
    setMasterPrices((prev) => {
      const next = (Array.isArray(prev) ? prev : []).map((p) =>
        p.id === item.id ? item : p
      );
      saveLocalMasterPrices(next);
      return next;
    });

    if (!isSupabaseConfigured || masterPricesWarning) {
      showToast(`'${item.keyword}' 표준 단가가 수정되었습니다.`);
      return;
    }

    try {
      const saved = await updateMasterPrice(item);
      setMasterPrices((prev) => {
        const next = (Array.isArray(prev) ? prev : []).map((p) =>
          p.id === item.id ? saved : p
        );
        saveLocalMasterPrices(next);
        return next;
      });
      showToast(`'${saved.keyword}' 표준 단가가 수정되었습니다.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '단가표 수정 실패';
      setMasterPricesWarning(msg);
      showToast('로컬 단가표가 수정되었습니다.');
    }
  };

  const handleDeleteMasterPrice = async (id: string) => {
    setMasterPrices((prev) => {
      const next = (Array.isArray(prev) ? prev : []).filter((p) => p.id !== id);
      saveLocalMasterPrices(next);
      return next;
    });

    if (!isSupabaseConfigured || masterPricesWarning) {
      showToast('표준 단가가 삭제되었습니다.');
      return;
    }

    try {
      await deleteMasterPrice(id);
      showToast('Supabase에서 표준 단가가 삭제되었습니다.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '단가표 삭제 실패';
      setMasterPricesWarning(msg);
      showToast('로컬 단가표에서 삭제되었습니다.');
    }
  };

  const handleAddFixedCost = async (item: MonthlyFixedCost) => {
    setFixedCosts((prev) => [item, ...(Array.isArray(prev) ? prev : [])]);

    if (!isSupabaseConfigured || fixedCostsWarning) {
      showToast(`'${item.title}' 고정비가 등록되었습니다.`);
      return;
    }

    try {
      const saved = await createMonthlyFixedExpense(item);
      setFixedCosts((prev) =>
        (Array.isArray(prev) ? prev : []).map((f) => (f.id === item.id ? saved : f))
      );
      showToast(`'${saved.title}' 고정비가 Supabase에 저장되었습니다.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '월간 고정비 저장 실패';
      setFixedCostsWarning(msg);
      showToast('로컬에 저장되었습니다. (Supabase monthly_fixed_expenses 테이블을 확인해 주세요)');
    }
  };

  const handleUpdateFixedCost = (item: MonthlyFixedCost) => {
    setFixedCosts((prev) =>
      (Array.isArray(prev) ? prev : []).map((f) => (f.id === item.id ? item : f))
    );

    if (!isSupabaseConfigured || fixedCostsWarning) return;

    const existingTimer = pendingFixedTimersRef.current.get(item.id);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }
    const timer = setTimeout(async () => {
      pendingFixedTimersRef.current.delete(item.id);
      try {
        await updateMonthlyFixedExpense(item);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '월간 고정비 수정 실패';
        setFixedCostsWarning(msg);
      }
    }, 350);
    pendingFixedTimersRef.current.set(item.id, timer);
  };

  const handleDeleteFixedCost = async (id: string) => {
    const existingTimer = pendingFixedTimersRef.current.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      pendingFixedTimersRef.current.delete(id);
    }

    setFixedCosts((prev) => (Array.isArray(prev) ? prev.filter((f) => f.id !== id) : []));

    if (!isSupabaseConfigured || fixedCostsWarning) {
      showToast('고정비 항목이 삭제되었습니다.');
      return;
    }

    try {
      await deleteMonthlyFixedExpense(id);
      showToast('Supabase에서 고정비가 삭제되었습니다.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '월간 고정비 삭제 실패';
      setFixedCostsWarning(msg);
      showToast('로컬에서 삭제되었습니다.');
    }
  };

  const handleUpdateTaxSettings = useCallback(
    (next: TaxSettings) => {
      const normalized: TaxSettings = {
        ...next,
        id: 1,
        updatedAt: new Date().toISOString(),
      };
      setTaxSettings(normalized);
      saveLocalTaxSettings(normalized);

      if (!isSupabaseConfigured) return;

      if (pendingTaxSettingsTimerRef.current) {
        clearTimeout(pendingTaxSettingsTimerRef.current);
      }

      pendingTaxSettingsTimerRef.current = setTimeout(async () => {
        pendingTaxSettingsTimerRef.current = null;
        try {
          const saved = await upsertTaxSettings(normalized);
          setTaxSettings(saved);
          setTaxSettingsWarning('');
          showToast('세율 설정이 Supabase(tax_settings)에 자동 저장되었습니다.');
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : '세율 설정 저장 실패';
          setTaxSettingsWarning(msg);
        }
      }, 450);
    },
    [showToast]
  );

  const handleAddTaxInvoice = async (item: TaxInvoice) => {
    setTaxInvoices((prev) => [item, ...(Array.isArray(prev) ? prev : [])]);

    if (!isSupabaseConfigured || taxInvoicesWarning) {
      showToast(`세금계산서(${item.invoiceNumber || item.clientCompany})가 등록되었습니다.`);
      return;
    }

    try {
      const saved = await createTaxInvoice(item);
      setTaxInvoices((prev) =>
        (Array.isArray(prev) ? prev : []).map((inv) => (inv.id === item.id ? saved : inv))
      );
      showToast(`세금계산서(${saved.invoiceNumber || saved.clientCompany})가 Supabase에 저장되었습니다.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '세금계산서 저장 실패';
      setTaxInvoicesWarning(msg);
      showToast('로컬 대장에 저장되었습니다. (Supabase tax_invoices 테이블을 확인해 주세요)');
    }
  };

  const handleUpdateTaxInvoice = async (item: TaxInvoice) => {
    setTaxInvoices((prev) =>
      (Array.isArray(prev) ? prev : []).map((inv) => (inv.id === item.id ? item : inv))
    );

    if (!isSupabaseConfigured || taxInvoicesWarning) {
      showToast(`세금계산서(${item.invoiceNumber || item.clientCompany})가 수정되었습니다.`);
      return;
    }

    try {
      const saved = await updateTaxInvoice(item);
      setTaxInvoices((prev) =>
        (Array.isArray(prev) ? prev : []).map((inv) => (inv.id === item.id ? saved : inv))
      );
      showToast(`세금계산서(${saved.invoiceNumber || saved.clientCompany})가 수정되었습니다.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '세금계산서 수정 실패';
      setTaxInvoicesWarning(msg);
      showToast('로컬 대장이 수정되었습니다.');
    }
  };

  const handleDeleteTaxInvoice = async (id: string) => {
    setTaxInvoices((prev) => (Array.isArray(prev) ? prev.filter((inv) => inv.id !== id) : []));

    if (!isSupabaseConfigured || taxInvoicesWarning) {
      showToast('세금계산서 내역이 삭제되었습니다.');
      return;
    }

    try {
      await deleteTaxInvoice(id);
      showToast('Supabase에서 세금계산서 내역이 삭제되었습니다.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '세금계산서 삭제 실패';
      setTaxInvoicesWarning(msg);
      showToast('로컬 대장에서 삭제되었습니다.');
    }
  };

  const handleAddStaff = async (staff: StaffAccount) => {
    if (user?.role !== 'admin') return;
    setStaffAccounts((prev) => [staff, ...(Array.isArray(prev) ? prev : [])]);

    if (!isSupabaseConfigured || staffAccountsWarning) {
      showToast(`${staff.fullName || staff.displayName} (${staff.username}) 계정이 등록되었습니다.`);
      return;
    }

    try {
      const saved = await createAppUser(staff);
      setStaffAccounts((prev) =>
        (Array.isArray(prev) ? prev : []).map((s) => (s.id === staff.id ? saved : s))
      );
      showToast(
        `${saved.fullName || saved.displayName} (${saved.username}) 계정이 Supabase에 저장되었습니다.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '직원 계정 등록 실패';
      setStaffAccountsWarning(msg);
      showToast('로컬 계정에 저장되었습니다. (Supabase app_users 테이블을 확인해 주세요)');
    }
  };

  const handleUpdateStaff = async (
    id: string,
    updates: Partial<
      Pick<
        StaffAccount,
        'role' | 'password' | 'isActive' | 'fullName' | 'displayName' | 'position' | 'phone'
      >
    >
  ) => {
    if (user?.role !== 'admin') return;
    setStaffAccounts((prev) =>
      (Array.isArray(prev) ? prev : []).map((s) => (s.id === id ? { ...s, ...updates } : s))
    );

    if (!isSupabaseConfigured || staffAccountsWarning) {
      showToast('직원 권한/계정 정보가 변경되었습니다.');
      return;
    }

    try {
      const saved = await updateAppUser(id, updates);
      setStaffAccounts((prev) =>
        (Array.isArray(prev) ? prev : []).map((s) => (s.id === id ? saved : s))
      );
      showToast('Supabase 직원 권한/계정 정보가 업데이트되었습니다.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '직원 정보 수정 실패';
      setStaffAccountsWarning(msg);
      showToast('로컬 계정에 반영되었습니다.');
    }
  };

  const handleDeleteStaff = async (id: string) => {
    if (user?.role !== 'admin') return;
    setStaffAccounts((prev) => (Array.isArray(prev) ? prev.filter((s) => s.id !== id) : []));

    if (!isSupabaseConfigured || staffAccountsWarning) {
      showToast('직원 계정이 삭제되었습니다.');
      return;
    }

    try {
      await deleteAppUser(id);
      showToast('Supabase에서 직원 계정이 삭제되었습니다.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '직원 계정 삭제 실패';
      setStaffAccountsWarning(msg);
      showToast('로컬 목록에서 삭제되었습니다.');
    }
  };

  if (!user) {
    return <LoginView staffAccounts={safeStaffAccounts} onLogin={handleLogin} />;
  }

  const isAdmin = user.role === 'admin';
  const allowedTabs = ROLE_ALLOWED_TABS[user.role] || ROLE_ALLOWED_TABS.staff;
  const userRoleMeta = USER_ROLE_META[user.role] || USER_ROLE_META.staff;
  const userDisplayName = user.fullName || user.displayName || user.username;

  const allMenuItems: Array<{
    id: MenuTab;
    label: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { id: 'dashboard', label: '알림 대시보드', icon: Bell },
    { id: 'visitor-analytics', label: '방문자·이동경로 분석', icon: TrendingUp },
    { id: 'schedule', label: '월간 통합 스케줄', icon: CalendarDays },
    { id: 'bookings', label: '견적/예약 관리', icon: FileUp },
    { id: 'daily-expenses', label: '일자별 지출관리', icon: CalendarCheck },
    { id: 'finance', label: '자금 및 정산 관리', icon: Wallet },
    {
      id: 'pnl',
      label: user.role === 'staff' ? '세금계산서(Hóa đơn) 발행' : '재무/손익 관리',
      icon: BarChart3,
    },
    { id: 'master-prices', label: '단가표 관리', icon: Tags },
    { id: 'partners', label: '협력사 관리', icon: Building2 },
    { id: 'crm', label: '고객 성향·추천(CRM)', icon: Sparkles },
    { id: 'excel', label: '엑셀 시트', icon: Sheet },
    { id: 'staff', label: '직원 권한 관리', icon: Users },
  ];

  const menuItems = allMenuItems.filter((item) => allowedTabs.includes(item.id));

  const activeReservation =
    detailReservationId && user.role !== 'guide'
      ? safeReservations.find((r) => r.id === detailReservationId) || null
      : null;

  const pageTitleMap: Record<MenuTab, string> = {
    dashboard: '알림 대시보드',
    'visitor-analytics': '📊 홈페이지 방문자 & 고객 이동경로',
    schedule: '월간 통합 스케줄',
    bookings: '견적/예약 관리',
    'daily-expenses':
      user.role === 'accountant' ? '일자별 지출관리 (증빙 체크 가능)' : '일자별 지출관리',
    finance: '자금 및 정산 관리',
    pnl: user.role === 'staff' ? '세금계산서(Hóa đơn) 발행 대장' : '재무/손익 관리',
    'master-prices': '단가표 관리 (표준 원가)',
    partners: '협력사 관리 (Partners)',
    crm: '고객 성향 분석 & 맞춤 추천(CRM)',
    excel: '엑셀 시트 (관리자 전용)',
    staff: '직원 권한 관리',
  };

  return (
    <div className="pwa-shell bg-slate-50 flex">
      {/* Left Sidebar (Desktop) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200">
        <div className="px-6 py-6 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#065F46] flex items-center justify-center shrink-0">
              <span className="text-base font-bold text-[#F59E0B]">M</span>
            </div>
            <div>
              <span className="block text-base font-bold tracking-tight text-slate-900">
                MANGO TOUR
              </span>
              <span className="block text-[11px] text-slate-400">
                호치민 통합 ERP
              </span>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1.5">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#065F46] text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#F59E0B]' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* User Account Footer */}
        <div className="p-4 border-t border-slate-100">
          <div className="px-3.5 py-3 rounded-xl bg-slate-50 border border-slate-200/80 mb-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 truncate">
                {userDisplayName}
              </span>
              <span
                className={`px-1.5 py-0.5 text-[10px] font-bold border rounded-md whitespace-nowrap shrink-0 ${userRoleMeta.badgeClass}`}
              >
                {userRoleMeta.label}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 font-mono truncate">
              @{user.username}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>로그아웃</span>
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden bg-slate-900/35">
          <aside className="w-64 bg-white min-h-[100dvh] h-full border-r border-slate-200 flex flex-col">
            <div className="px-5 pb-4 pwa-safe-drawer-top border-b border-slate-200 flex items-center justify-between">
              <span className="text-base font-bold text-slate-900">MANGO TOUR</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-4 space-y-1.5">
              {menuItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-semibold transition-colors ${
                      active ? 'bg-[#065F46] text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 pwa-safe-bottom border-t border-slate-100">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>로그아웃 ({user.username})</span>
              </button>
            </div>
          </aside>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col min-h-[100dvh]">
        {/* Top Utility Header */}
        <header className="sticky top-0 z-30 bg-[#ffffff] border-b border-slate-200 px-3 sm:px-6 lg:px-10 pb-3 sm:pb-4 pwa-safe-header flex items-center justify-between gap-2 sm:gap-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="메뉴 열기"
              className="lg:hidden p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
              {pageTitleMap[activeTab]}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    exportReservationsToCsv(reservations, user.role);
                    showToast('CSV 파일이 다운로드되었습니다.');
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#065F46]" />
                  <span className="hidden sm:inline">엑셀(CSV) 내보내기</span>
                  <span className="sm:hidden">CSV</span>
                </button>

                <button
                  type="button"
                  onClick={() => setBackupModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5 text-[#D97706]" />
                  <span className="hidden sm:inline">데이터 백업/복원</span>
                  <span className="sm:hidden">백업</span>
                </button>
              </>
            )}

            {/* Top-Right Logged-in User Name & Role Badge */}
            <div className="inline-flex items-center gap-2 px-2.5 sm:px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl whitespace-nowrap shrink-0">
              <span className="text-xs font-bold text-slate-900 max-w-[96px] sm:max-w-none truncate">
                {userDisplayName}
              </span>
              <span
                className={`px-2 py-0.5 text-[11px] font-bold border rounded-md whitespace-nowrap shrink-0 ${userRoleMeta.badgeClass}`}
              >
                {userRoleMeta.label}
              </span>
            </div>
          </div>
        </header>

        {/* Viewport Content: Edge-to-edge on mobile, generous whitespace on desktop */}
        <main className="flex-1 px-0 pt-3 sm:pt-6 lg:pt-10 sm:px-6 lg:px-10 pwa-safe-bottom max-w-[1380px] w-full mx-auto">
          {supabaseError && (
            <div className="mb-4 mx-3 sm:mx-0 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 text-[#D97706] shrink-0" />
              <span>{supabaseError}</span>
            </div>
          )}

          {loadingBookings ? (
            <div className="bg-white border-y sm:border border-slate-200 rounded-none sm:rounded-2xl p-12 flex flex-col items-center justify-center gap-3 text-slate-500">
              <Loader2 className="w-6 h-6 text-[#065F46] animate-spin" />
              <span className="text-xs font-medium">Supabase 예약 데이터를 불러오는 중...</span>
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && allowedTabs.includes('dashboard') && (
                <NotificationDashboardView
                  reservations={reservations}
                  role={user.role}
                  onOpenReservationDetail={(id) => setDetailReservationId(id)}
                />
              )}

              {activeTab === 'visitor-analytics' && allowedTabs.includes('visitor-analytics') && (
                <VisitorAnalyticsView />
              )}

              {activeTab === 'schedule' && allowedTabs.includes('schedule') && (
                <ScheduleView
                  reservations={reservations}
                  role={user.role}
                  onUpdateScheduleItem={handleUpdateScheduleItem}
                  onOpenReservationDetail={(id) => setDetailReservationId(id)}
                />
              )}

              {activeTab === 'bookings' && allowedTabs.includes('bookings') && (
                <BookingsView
                  reservations={reservations}
                  masterPrices={masterPrices}
                  role={user.role}
                  onAddReservation={handleAddReservation}
                  onUpdateReservation={handleUpdateReservation}
                  onOpenReservationDetail={(id) => setDetailReservationId(id)}
                />
              )}

              {activeTab === 'daily-expenses' && allowedTabs.includes('daily-expenses') && (
                <DailyExpenseView
                  reservations={reservations}
                  readOnly={user.role === 'accountant'}
                  canEditTaxEvidence={user.role !== 'guide'}
                  canOpenTourDetail={user.role !== 'guide'}
                  onUpdateReservation={handleUpdateReservation}
                  onOpenReservationDetail={(id) => setDetailReservationId(id)}
                />
              )}

              {activeTab === 'finance' && allowedTabs.includes('finance') && (
                <FinanceView
                  reservations={reservations}
                  fixedCosts={fixedCosts}
                  onUpdateReservation={handleUpdateReservation}
                />
              )}

              {activeTab === 'pnl' && allowedTabs.includes('pnl') && (
                <ProfitLossView
                  reservations={reservations}
                  fixedCosts={fixedCosts}
                  fixedCostsWarning={fixedCostsWarning}
                  taxSettings={taxSettings}
                  taxSettingsWarning={taxSettingsWarning}
                  taxInvoices={taxInvoices}
                  taxInvoicesWarning={taxInvoicesWarning}
                  userRole={user.role}
                  onUpdateTaxSettings={handleUpdateTaxSettings}
                  onAddFixedCost={handleAddFixedCost}
                  onUpdateFixedCost={handleUpdateFixedCost}
                  onDeleteFixedCost={handleDeleteFixedCost}
                  onAddTaxInvoice={handleAddTaxInvoice}
                  onUpdateTaxInvoice={handleUpdateTaxInvoice}
                  onDeleteTaxInvoice={handleDeleteTaxInvoice}
                  onOpenReservationDetail={(id) => setDetailReservationId(id)}
                />
              )}

              {activeTab === 'master-prices' && allowedTabs.includes('master-prices') && (
                <MasterPricesView
                  masterPrices={masterPrices}
                  tableWarning={masterPricesWarning}
                  onAddMasterPrice={handleAddMasterPrice}
                  onUpdateMasterPrice={handleUpdateMasterPrice}
                  onDeleteMasterPrice={handleDeleteMasterPrice}
                />
              )}

              {activeTab === 'partners' && allowedTabs.includes('partners') && (
                <PartnersView onNotify={showToast} />
              )}

              {activeTab === 'crm' && allowedTabs.includes('crm') && (
                <CrmView
                  reservations={reservations}
                  onOpenReservationDetail={(id) => setDetailReservationId(id)}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'excel' && allowedTabs.includes('excel') && (
                <ExcelSheetView
                  reservations={reservations}
                  excelRows={excelRows}
                  onUpdateReservation={handleUpdateReservation}
                  onAddReservationRow={handleAddReservation}
                  onDeleteReservation={handleDeleteReservation}
                  onUpdateExcelRows={setExcelRows}
                />
              )}

              {activeTab === 'staff' && allowedTabs.includes('staff') && (
                <StaffManageView
                  staffAccounts={staffAccounts}
                  tableWarning={staffAccountsWarning}
                  onAddStaff={handleAddStaff}
                  onUpdateStaff={handleUpdateStaff}
                  onDeleteStaff={handleDeleteStaff}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Reservation Detail Modal */}
      {activeReservation && (
        <BookingDetailModal
          reservation={activeReservation}
          role={user.role}
          onClose={() => setDetailReservationId(null)}
          onUpdateReservation={handleUpdateReservation}
          onUpdateScheduleItem={handleUpdateScheduleItem}
          onDeleteReservation={handleDeleteReservation}
        />
      )}

      {/* Backup & Restore Modal */}
      {backupModalOpen && isAdmin && (
        <BackupModal
          reservations={reservations}
          onRestoreReservations={handleRestoreReservations}
          onClose={() => setBackupModalOpen(false)}
        />
      )}

      {/* Subtle Bottom-Right Feedback Toast */}
      {toastMessage && (
        <div className="fixed pwa-toast-bottom right-4 sm:right-6 z-50 px-4 py-3 rounded-xl bg-slate-900 text-white text-xs font-medium shadow-lg">
          {toastMessage}
        </div>
      )}
    </div>
  );
}
