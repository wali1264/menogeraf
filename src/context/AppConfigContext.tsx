import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { FACULTIES, MODULE_REGISTRY, ROLE_LABELS } from '../config/modules.ts';
import { apiFetch } from '../services/api.ts';
import type { AppBootstrapConfig, FacultyItem, RoleItem } from '../types/library.ts';

const DEFAULT_CONFIG: AppBootstrapConfig = {
  faculties: FACULTIES.map((name, idx) => ({
    id: idx + 1,
    name,
    is_active: 1,
    sort_order: idx + 1,
  })),
  roles: [
    {
      slug: 'manager',
      label: ROLE_LABELS.manager,
      is_admin: true,
      is_system: true,
      sort_order: 1,
      default_modules: MODULE_REGISTRY.map((m) => m.id),
      default_permissions: {
        create: true,
        edit: true,
        delete: true,
        waive_fines: true,
        manage_staff: true,
        manage_settings: true,
      },
    },
    {
      slug: 'librarian',
      label: ROLE_LABELS.librarian,
      is_admin: false,
      is_system: true,
      sort_order: 2,
      default_modules: [
        'dashboard',
        'books',
        'reservations',
        'visitors',
        'shifts',
        'loans',
        'members',
        'fines',
        'reports',
      ],
      default_permissions: {
        create: true,
        edit: true,
        delete: false,
        waive_fines: false,
        manage_staff: false,
        manage_settings: false,
      },
    },
    {
      slug: 'assistant',
      label: ROLE_LABELS.assistant,
      is_admin: false,
      is_system: true,
      sort_order: 3,
      default_modules: ['dashboard', 'books', 'reservations', 'visitors', 'loans', 'members'],
      default_permissions: {
        create: true,
        edit: false,
        delete: false,
        waive_fines: false,
        manage_staff: false,
        manage_settings: false,
      },
    },
  ],
  settings: {
    library_name: 'کتابخانه مرکزی پوهنتون غرجستان',
    daily_fine_afn: '20',
    max_loan_days: '14',
    reservation_hold_hours: '48',
    default_renew_days: '7',
    default_member_validity_days: '365',
    default_max_loans_student: '3',
    default_max_loans_professor: '6',
    default_max_loans_staff: '4',
    library_phone: '',
    library_address: '',
    print_footer_note: 'سیستم مدیریت کتابخانه مرکزی',
  },
  lists: {
    book_languages: ['فارسی / دری', 'انگلیسی', 'پشتو', 'عربی'],
    shift_halls: ['سالن مطالعه عمومی', 'میز امانت مرکزی', 'بخش منابع دیجیتال', 'سالن مطالعه اساتید'],
    fine_reasons: [
      'تاخیر در بازگشت کتاب',
      'آسیب جزئی / پارگی صفحات کتاب',
      'مفقود شدن کتاب و دریافت جبران خسارت',
      'جریمه انضباطی سالن مطالعه',
      'سایر موارد',
    ],
    visitor_purposes: ['مطالعه سالن', 'تحقیق و مونوگراف', 'امانت و بازگشت', 'منابع دیجیتال', 'رزرو کتاب'],
  },
};

interface AppConfigContextValue {
  config: AppBootstrapConfig;
  faculties: FacultyItem[];
  activeFacultyNames: string[];
  roles: RoleItem[];
  settings: AppBootstrapConfig['settings'];
  lists: AppBootstrapConfig['lists'];
  getRoleLabel: (slug: string) => string;
  refreshConfig: () => Promise<void>;
  applyBootstrapConfig: (next: AppBootstrapConfig) => void;
}

const AppConfigContext = createContext<AppConfigContextValue>({
  config: DEFAULT_CONFIG,
  faculties: DEFAULT_CONFIG.faculties,
  activeFacultyNames: DEFAULT_CONFIG.faculties.map((f) => f.name),
  roles: DEFAULT_CONFIG.roles,
  settings: DEFAULT_CONFIG.settings,
  lists: DEFAULT_CONFIG.lists,
  getRoleLabel: (slug: string) => ROLE_LABELS[slug] || slug,
  refreshConfig: async () => {},
  applyBootstrapConfig: () => {},
});

export function AppConfigProvider({
  authenticated,
  children,
}: {
  authenticated: boolean;
  children: React.ReactNode;
}) {
  const [config, setConfig] = useState<AppBootstrapConfig>(DEFAULT_CONFIG);

  const applyBootstrapConfig = useCallback((next: AppBootstrapConfig) => {
    setConfig(next);
  }, []);

  const refreshConfig = useCallback(async () => {
    try {
      const data = await apiFetch<AppBootstrapConfig>('/api/extended/bootstrap-config');
      if (data && Array.isArray(data.faculties) && Array.isArray(data.roles)) {
        setConfig(data);
      }
    } catch {
      // Retain last valid config on transient errors
    }
  }, []);

  useEffect(() => {
    if (authenticated) {
      refreshConfig();
    } else {
      setConfig(DEFAULT_CONFIG);
    }
  }, [authenticated, refreshConfig]);

  const value = useMemo<AppConfigContextValue>(() => {
    const activeFacultyNames = config.faculties.filter((f) => f.is_active === 1).map((f) => f.name);
    const fallbackNames = activeFacultyNames.length > 0 ? activeFacultyNames : config.faculties.map((f) => f.name);
    const roleMap = new Map(config.roles.map((r) => [r.slug, r.label]));

    return {
      config,
      faculties: config.faculties,
      activeFacultyNames: fallbackNames.length > 0 ? fallbackNames : [...FACULTIES],
      roles: config.roles,
      settings: config.settings,
      lists: config.lists,
      getRoleLabel: (slug: string) => {
        if (slug === 'system') return 'سیستم';
        return roleMap.get(slug) || ROLE_LABELS[slug] || slug;
      },
      refreshConfig,
      applyBootstrapConfig,
    };
  }, [config, refreshConfig, applyBootstrapConfig]);

  return <AppConfigContext.Provider value={value}>{children}</AppConfigContext.Provider>;
}

export function useAppConfig() {
  return useContext(AppConfigContext);
}
