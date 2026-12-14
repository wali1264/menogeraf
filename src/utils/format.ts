const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

const AFGHAN_SHAMSI_MONTHS = [
  'حمل',
  'ثور',
  'جوزا',
  'سرطان',
  'اسد',
  'سنبله',
  'میزان',
  'عقرب',
  'قوس',
  'جدی',
  'دلو',
  'حوت',
];

export function toEnDigits(value: string | number): string {
  return String(value)
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
}

export function sanitizeNumericInput(value: string): string {
  return toEnDigits(value).replace(/[^\d]/g, '');
}

export function toFaDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d);
}

export function formatFaNumber(value: number): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '۰';
  return toFaDigits(new Intl.NumberFormat('en-US').format(num));
}

export function getInitials(fullName: string): string {
  const cleaned = fullName.replace(/^(استاد|دکتر|داکتر)\s+/i, '').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ک';
  if (parts.length === 1) return parts[0].slice(0, 1);
  return `${parts[0].slice(0, 1)} ${parts[parts.length - 1].slice(0, 1)}`;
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

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function extractYmdTime(
  input?: string | Date | null
): { gy: number; gm: number; gd: number; timePart?: string } | null {
  if (!input) return null;
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return {
      gy: input.getFullYear(),
      gm: input.getMonth() + 1,
      gd: input.getDate(),
      timePart: `${pad2(input.getHours())}:${pad2(input.getMinutes())}`,
    };
  }

  const trimmed = input.trim();
  if (!trimmed) return null;

  // Handle ISO timestamp with Z / offset (e.g. from fs stats or UTC strings)
  if (trimmed.includes('T')) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return {
        gy: parsed.getFullYear(),
        gm: parsed.getMonth() + 1,
        gd: parsed.getDate(),
        timePart: `${pad2(parsed.getHours())}:${pad2(parsed.getMinutes())}`,
      };
    }
  }

  // Handle plain YYYY-MM-DD or SQLite 'YYYY-MM-DD HH:MM:SS'
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}))?/);
  if (!match) return null;
  const gy = Number(match[1]);
  const gm = Number(match[2]);
  const gd = Number(match[3]);
  if (!gy || gm < 1 || gm > 12 || gd < 1 || gd > 31) return null;
  return { gy, gm, gd, timePart: match[4] };
}

export function formatShamsiDate(input?: string | Date | null, longFormat = false): string {
  const parts = extractYmdTime(input);
  if (!parts) return typeof input === 'string' && input.trim() ? toFaDigits(input) : '—';
  const [jy, jm, jd] = gregorianToJalali(parts.gy, parts.gm, parts.gd);
  if (longFormat) {
    const monthName = AFGHAN_SHAMSI_MONTHS[jm - 1] ?? '';
    return `${toFaDigits(jd)} ${monthName} ${toFaDigits(jy)}`;
  }
  return toFaDigits(`${jy}/${pad2(jm)}/${pad2(jd)}`);
}

export function formatShamsiDateTime(input?: string | Date | null): string {
  const parts = extractYmdTime(input);
  if (!parts) return typeof input === 'string' && input.trim() ? toFaDigits(input) : '—';
  const dateStr = formatShamsiDate(input, false);
  return parts.timePart ? `${dateStr} · ${toFaDigits(parts.timePart)}` : dateStr;
}

export function getLocalIsoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addLocalDaysIso(days: number, baseDate: Date = new Date()): string {
  const d = new Date(baseDate.getTime());
  d.setDate(d.getDate() + days);
  return getLocalIsoDate(d);
}
