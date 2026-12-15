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

export function gregorianToJalali(gy: number, gm: number, gd: number): [number, number, number] {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days =
    355666 +
    365 * gy +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) +
    gd +
    gdm[gm - 1];
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return [jy, jm, jd];
}

export function toJalaliYearMonth(dateInput: string): string {
  const m = toEnDigits(String(dateInput || '')).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  const gy = Number(m[1]);
  const gm = Number(m[2]);
  const gd = Number(m[3]);
  if (!gy || gm < 1 || gm > 12 || gd < 1 || gd > 31) return '';
  const [jy, jm] = gregorianToJalali(gy, gm, gd);
  return `${jy}-${String(jm).padStart(2, '0')}`;
}

export class ValidationError extends Error {
  status = 400;
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}
