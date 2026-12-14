export function toEnDigits(value: string): string {
  return value
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
}

export function cleanString(value: unknown, maxLength = 255): string {
  if (typeof value !== 'string') return '';
  return toEnDigits(value).trim().slice(0, maxLength);
}

export function requireNonEmptyString(value: unknown, fieldLabel: string, maxLength = 255): string {
  const cleaned = cleanString(value, maxLength);
  if (!cleaned) {
    throw new ValidationError(`فیلد «${fieldLabel}» الزامی است.`);
  }
  return cleaned;
}

export function parsePositiveInt(value: unknown, fieldLabel: string, min = 0, max = 1000000): number {
  if (value === null || value === undefined) {
    throw new ValidationError(`مقدار «${fieldLabel}» باید یک عدد صحیح معتبر باشد.`);
  }
  const normalized = toEnDigits(String(value)).trim();
  if (!normalized || !/^-?\d+$/.test(normalized)) {
    throw new ValidationError(`مقدار «${fieldLabel}» باید یک عدد صحیح معتبر باشد.`);
  }
  const num = Number(normalized);
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    throw new ValidationError(`مقدار «${fieldLabel}» باید بین ${min} تا ${max} باشد.`);
  }
  return num;
}

export function parseEnum<T extends string>(value: unknown, allowed: readonly T[], fieldLabel: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new ValidationError(`مقدار انتخاب‌شده برای «${fieldLabel}» معتبر نیست.`);
  }
  return value as T;
}

export function isValidIsoDate(value: string): boolean {
  const normalized = toEnDigits(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return false;
  const [yStr, mStr, dStr] = normalized.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTimeHHMM(value: string): boolean {
  const normalized = toEnDigits(value).trim();
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(normalized);
}

export function getLocalIsoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalTimeHHMM(date: Date = new Date()): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function getLocalDateTime(date: Date = new Date()): string {
  const s = String(date.getSeconds()).padStart(2, '0');
  return `${getLocalIsoDate(date)} ${getLocalTimeHHMM(date)}:${s}`;
}

export function addLocalDaysIso(days: number, baseDate: Date = new Date()): string {
  const d = new Date(baseDate.getTime());
  d.setDate(d.getDate() + days);
  return getLocalIsoDate(d);
}

export function addLocalDaysToIso(baseIso: string, days: number): string {
  const candidate = isValidIsoDate(baseIso) ? toEnDigits(baseIso).trim() : getLocalIsoDate();
  const [y, m, d] = candidate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export class ValidationError extends Error {
  status = 400;
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}
