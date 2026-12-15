export const ALL_MODULES = [
  'dashboard',
  'books',
  'reservations',
  'visitors',
  'employees',
  'shifts',
  'loans',
  'members',
  'fines',
  'reports',
  'settings',
] as const;

export type ModuleId = (typeof ALL_MODULES)[number];

export interface UserPermissions {
  create: boolean;
  edit: boolean;
  delete: boolean;
  waive_fines: boolean;
  manage_staff: boolean;
  manage_settings: boolean;
}

export const FULL_PERMISSIONS: UserPermissions = {
  create: true,
  edit: true,
  delete: true,
  waive_fines: true,
  manage_staff: true,
  manage_settings: true,
};

export const EMPTY_PERMISSIONS: UserPermissions = {
  create: false,
  edit: false,
  delete: false,
  waive_fines: false,
  manage_staff: false,
  manage_settings: false,
};

export const DEFAULT_ROLE_SEED = [
  {
    slug: 'manager',
    label: 'مدیر کتابخانه',
    is_admin: 1,
    is_system: 1,
    sort_order: 1,
    default_modules: [...ALL_MODULES],
    default_permissions: { ...FULL_PERMISSIONS },
  },
  {
    slug: 'librarian',
    label: 'کتابدار مسئول',
    is_admin: 0,
    is_system: 1,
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
    ] as ModuleId[],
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
    label: 'همکار اجرایی',
    is_admin: 0,
    is_system: 1,
    sort_order: 3,
    default_modules: ['dashboard', 'books', 'reservations', 'visitors', 'loans', 'members'] as ModuleId[],
    default_permissions: {
      create: true,
      edit: false,
      delete: false,
      waive_fines: false,
      manage_staff: false,
      manage_settings: false,
    },
  },
] as const;

const MODULE_SET = new Set<string>(ALL_MODULES);

export function sanitizeModuleList(raw: unknown, fallback: ModuleId[] = ['dashboard']): ModuleId[] {
  let arr: unknown[] | null = null;
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      arr = null;
    }
  }
  if (!arr) return [...fallback];

  const unique: ModuleId[] = [];
  for (const item of arr) {
    if (typeof item === 'string' && MODULE_SET.has(item) && !unique.includes(item as ModuleId)) {
      unique.push(item as ModuleId);
    }
  }
  return unique.length > 0 ? unique : [...fallback];
}

export function sanitizePermissions(raw: unknown, fallback: UserPermissions = EMPTY_PERMISSIONS): UserPermissions {
  let obj: Record<string, unknown> | null = null;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        obj = parsed as Record<string, unknown>;
      }
    } catch {
      obj = null;
    }
  }

  if (!obj) return { ...fallback };

  return {
    create: typeof obj.create === 'boolean' ? obj.create : fallback.create,
    edit: typeof obj.edit === 'boolean' ? obj.edit : fallback.edit,
    delete: typeof obj.delete === 'boolean' ? obj.delete : fallback.delete,
    waive_fines: typeof obj.waive_fines === 'boolean' ? obj.waive_fines : fallback.waive_fines,
    manage_staff: typeof obj.manage_staff === 'boolean' ? obj.manage_staff : fallback.manage_staff,
    manage_settings: typeof obj.manage_settings === 'boolean' ? obj.manage_settings : fallback.manage_settings,
  };
}
