export function cleanString(value: unknown, maxLength = 255): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

export function requireNonEmptyString(value: unknown, fieldLabel: string, maxLength = 255): string {
  const cleaned = cleanString(value, maxLength);
  if (!cleaned) {
    throw new ValidationError(`فیلد «${fieldLabel}» الزامی است.`);
  }
  return cleaned;
}

export function parsePositiveInt(value: unknown, fieldLabel: string, min = 0, max = 1000000): number {
  const num = Number(value);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new ValidationError(`مقدار «${fieldLabel}» باید یک عدد صحیح معتبر باشد.`);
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
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export class ValidationError extends Error {
  status = 400;
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}
