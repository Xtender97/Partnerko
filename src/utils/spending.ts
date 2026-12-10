import type { Language } from '@/constants/translations';

export type BuiltInCategoryId =
  | 'groceries'
  | 'bills'
  | 'home'
  | 'dining'
  | 'transport'
  | 'health'
  | 'shopping'
  | 'other';

export interface CategoryIcon {
  ios: string;
  android: string;
  web: string;
}

export interface BuiltInCategoryDefinition {
  id: BuiltInCategoryId;
  sr: string;
  en: string;
  color: string;
  icon: CategoryIcon;
}

export interface ExpenseCategoryOption {
  id: string;
  name: string;
  isBuiltIn: boolean;
  color: string;
  icon: CategoryIcon;
}

export interface CustomCategoryLike {
  id: string;
  name: string;
  color: string;
}

export interface ReceiptLineItem {
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  gtin: string | null;
}

export interface ParsedFiscalReceipt {
  verificationUrl: string;
  invoiceNumber: string;
  merchantName: string;
  locationName: string | null;
  address: string | null;
  city: string | null;
  taxId: string | null;
  spentAt: string;
  totalAmount: number;
  items: ReceiptLineItem[];
}

export interface BudgetProgress {
  spent: number;
  limit: number | null;
  remaining: number | null;
  ratio: number;
  isOverBudget: boolean;
  isNearLimit: boolean;
}

export interface ExpenseDateGroup<T> {
  dateKey: string;
  label: string;
  totalAmount: number;
  expenses: T[];
}

export type FiscalReceiptErrorCode =
  | 'INVALID_QR_URL'
  | 'NETWORK_ERROR'
  | 'INVALID_RECEIPT'
  | 'NO_LINE_ITEMS';

export class FiscalReceiptError extends Error {
  code: FiscalReceiptErrorCode;

  constructor(code: FiscalReceiptErrorCode, message: string) {
    super(message);
    this.name = 'FiscalReceiptError';
    this.code = code;
  }
}

export const BUILT_IN_CATEGORIES: readonly BuiltInCategoryDefinition[] = [
  {
    id: 'groceries',
    sr: 'Namirnice',
    en: 'Groceries',
    color: '#42674F',
    icon: { ios: 'cart', android: 'shopping_cart', web: 'shopping_cart' },
  },
  {
    id: 'bills',
    sr: 'Računi',
    en: 'Bills',
    color: '#B86E52',
    icon: { ios: 'doc.text', android: 'receipt_long', web: 'receipt_long' },
  },
  {
    id: 'home',
    sr: 'Dom',
    en: 'Home',
    color: '#6A7F5E',
    icon: { ios: 'house', android: 'home', web: 'home' },
  },
  {
    id: 'dining',
    sr: 'Kafić i hrana',
    en: 'Dining',
    color: '#C28A48',
    icon: { ios: 'fork.knife', android: 'restaurant', web: 'restaurant' },
  },
  {
    id: 'transport',
    sr: 'Prevoz i gorivo',
    en: 'Transport',
    color: '#4D738A',
    icon: { ios: 'car', android: 'directions_car', web: 'directions_car' },
  },
  {
    id: 'health',
    sr: 'Zdravlje',
    en: 'Health',
    color: '#9F443D',
    icon: { ios: 'cross.case', android: 'medical_services', web: 'medical_services' },
  },
  {
    id: 'shopping',
    sr: 'Kupovina',
    en: 'Shopping',
    color: '#7E6586',
    icon: { ios: 'bag', android: 'shopping_bag', web: 'shopping_bag' },
  },
  {
    id: 'other',
    sr: 'Ostalo',
    en: 'Other',
    color: '#69766B',
    icon: { ios: 'ellipsis.circle', android: 'more_horiz', web: 'more_horiz' },
  },
] as const;

export const CUSTOM_CATEGORY_COLORS: readonly string[] = [
  '#42674F',
  '#B86E52',
  '#4D738A',
  '#C28A48',
  '#7E6586',
  '#9F443D',
  '#5A7D7C',
  '#7D6B5D',
] as const;

export const DEFAULT_CUSTOM_CATEGORY_ICON: CategoryIcon = {
  ios: 'tag',
  android: 'label',
  web: 'label',
};

const BUILT_IN_BY_ID = new Map<string, BuiltInCategoryDefinition>(
  BUILT_IN_CATEGORIES.map((category) => [category.id, category]),
);

export function isBuiltInCategoryId(value: string): value is BuiltInCategoryId {
  return BUILT_IN_BY_ID.has(value);
}

export function getAllCategories(
  customCategories: CustomCategoryLike[],
  language: Language,
): ExpenseCategoryOption[] {
  const builtIn = BUILT_IN_CATEGORIES.map((category) => ({
    id: category.id,
    name: language === 'sr' ? category.sr : category.en,
    isBuiltIn: true,
    color: category.color,
    icon: category.icon,
  }));

  const custom = [...customCategories]
    .sort((first, second) => first.name.localeCompare(second.name))
    .map((category) => ({
      id: category.id,
      name: category.name,
      isBuiltIn: false,
      color: CUSTOM_CATEGORY_COLORS.includes(category.color)
        ? category.color
        : CUSTOM_CATEGORY_COLORS[0],
      icon: DEFAULT_CUSTOM_CATEGORY_ICON,
    }));

  return [...builtIn, ...custom];
}

export function resolveCategory(
  categoryId: string,
  customCategories: CustomCategoryLike[],
  language: Language,
): ExpenseCategoryOption {
  const builtIn = BUILT_IN_BY_ID.get(categoryId);
  if (builtIn) {
    return {
      id: builtIn.id,
      name: language === 'sr' ? builtIn.sr : builtIn.en,
      isBuiltIn: true,
      color: builtIn.color,
      icon: builtIn.icon,
    };
  }

  const custom = customCategories.find((item) => item.id === categoryId);
  if (custom) {
    return {
      id: custom.id,
      name: custom.name,
      isBuiltIn: false,
      color: CUSTOM_CATEGORY_COLORS.includes(custom.color)
        ? custom.color
        : CUSTOM_CATEGORY_COLORS[0],
      icon: DEFAULT_CUSTOM_CATEGORY_ICON,
    };
  }

  const fallback = BUILT_IN_BY_ID.get('other')!;
  return {
    id: fallback.id,
    name: language === 'sr' ? fallback.sr : fallback.en,
    isBuiltIn: true,
    color: fallback.color,
    icon: fallback.icon,
  };
}

export function roundRsdAmount(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Parses a localized RSD amount string such as "1.234,50", "1234,50",
 * "1,234.50", or "1234.50". Returns null if empty, invalid, or <= 0.
 */
export function parseAmountInput(raw: string): number | null {
  const cleaned = raw
    .trim()
    .replace(/\bRSD\b/gi, '')
    .replace(/[\s\u00A0']/g, '');
  if (!cleaned || !/^[0-9.,]+$/.test(cleaned)) {
    return null;
  }

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  let normalized = cleaned;

  if (lastComma >= 0 && lastDot >= 0) {
    if (lastComma > lastDot) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (lastComma >= 0) {
    const parts = cleaned.split(',');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length > 0)) {
      const decimals = parts.length === 2 && parts[1].length <= 2;
      normalized = decimals ? `${parts[0]}.${parts[1]}` : parts.join('');
    } else {
      normalized = cleaned.replace(',', '.');
    }
  } else if (lastDot >= 0) {
    const parts = cleaned.split('.');
    if (
      parts.length > 2 ||
      (parts.length === 2 && parts[1].length === 3 && parts[0].length > 0 && parts[0] !== '0')
    ) {
      // RSD has at most 2 decimal places, so 3 digits after a separator indicates thousands grouping.
      const lastPart = parts[parts.length - 1];
      if (parts.length > 2 && lastPart.length <= 2) {
        normalized = `${parts.slice(0, -1).join('')}.${lastPart}`;
      } else {
        normalized = parts.join('');
      }
    }
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100_000_000) {
    return null;
  }

  const rounded = roundRsdAmount(parsed);
  return rounded > 0 ? rounded : null;
}

export function formatRsd(amount: number, language: Language): string {
  const safe = Number.isFinite(amount) ? roundRsdAmount(amount) : 0;
  const hasDecimals = Math.abs(safe - Math.round(safe)) >= 0.005;
  try {
    const locale = language === 'sr' ? 'sr-Latn-RS' : 'en-US';
    const formatted = new Intl.NumberFormat(locale, {
      minimumFractionDigits: hasDecimals ? 2 : 0,
      maximumFractionDigits: 2,
    }).format(safe);
    return `${formatted} RSD`;
  } catch {
    const fallback = hasDecimals ? safe.toFixed(2) : String(Math.round(safe));
    return `${fallback} RSD`;
  }
}

export function formatQuantity(quantity: number, language: Language): string {
  if (!Number.isFinite(quantity)) {
    return '0';
  }
  const hasDecimals = Math.abs(quantity - Math.round(quantity)) >= 0.0005;
  try {
    const locale = language === 'sr' ? 'sr-Latn-RS' : 'en-US';
    return new Intl.NumberFormat(locale, {
      minimumFractionDigits: 0,
      maximumFractionDigits: hasDecimals ? 3 : 0,
    }).format(quantity);
  } catch {
    return hasDecimals ? quantity.toFixed(3).replace(/0+$/, '').replace(/\.$/, '') : String(quantity);
  }
}

export function getMonthKey(input: Date | string = new Date()): string {
  const date = typeof input === 'string' ? new Date(Date.parse(input)) : input;
  const safeDate = Number.isFinite(date.getTime()) ? date : new Date();
  const year = safeDate.getFullYear();
  const month = String(safeDate.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function isValidMonthKey(value: string): boolean {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  if (!isValidMonthKey(monthKey)) {
    return getMonthKey(new Date());
  }
  const [yearStr, monthStr] = monthKey.split('-');
  const totalMonths = Number(yearStr) * 12 + (Number(monthStr) - 1) + deltaMonths;
  const year = Math.floor(totalMonths / 12);
  const month = (((totalMonths % 12) + 12) % 12) + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

export function formatMonthLabel(monthKey: string, language: Language): string {
  if (!isValidMonthKey(monthKey)) {
    return monthKey;
  }
  const [yearStr, monthStr] = monthKey.split('-');
  const date = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, 15, 12, 0, 0));
  try {
    const locale = language === 'sr' ? 'sr-Latn-RS' : 'en-US';
    const formatted = new Intl.DateTimeFormat(locale, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  } catch {
    return monthKey;
  }
}

export function getLocalDateKey(isoDate: string): string {
  const parsedMs = Date.parse(isoDate);
  const date = Number.isFinite(parsedMs) ? new Date(parsedMs) : new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatExpenseDateSection(
  isoDate: string,
  language: Language,
  labels: { today: string; yesterday: string },
  now = new Date(),
): string {
  const parsedMs = Date.parse(isoDate);
  if (!Number.isFinite(parsedMs)) {
    return '';
  }

  const date = new Date(parsedMs);
  const dateKey = getLocalDateKey(date.toISOString());
  const todayKey = getLocalDateKey(now.toISOString());
  const yesterdayKey = getLocalDateKey(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toISOString(),
  );

  if (dateKey === todayKey) {
    return labels.today;
  }
  if (dateKey === yesterdayKey) {
    return labels.yesterday;
  }

  try {
    const locale = language === 'sr' ? 'sr-Latn-RS' : 'en-US';
    const includeYear = date.getFullYear() !== now.getFullYear();
    const formatted = new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      ...(includeYear ? { year: 'numeric' } : {}),
    }).format(date);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  } catch {
    return dateKey;
  }
}

export function groupExpensesByDate<
  T extends { spentAt: string; createdAt: string; amount: number },
>(
  expenses: T[],
  language: Language,
  labels: { today: string; yesterday: string },
  now = new Date(),
): ExpenseDateGroup<T>[] {
  const sorted = [...expenses].sort((first, second) => {
    const firstSpent = Date.parse(first.spentAt);
    const secondSpent = Date.parse(second.spentAt);
    if (firstSpent !== secondSpent) {
      return secondSpent - firstSpent;
    }
    return Date.parse(second.createdAt) - Date.parse(first.createdAt);
  });

  const groups = new Map<string, ExpenseDateGroup<T>>();
  for (const expense of sorted) {
    const dateKey = getLocalDateKey(expense.spentAt);
    const existing = groups.get(dateKey);
    if (existing) {
      existing.expenses.push(expense);
      existing.totalAmount = roundRsdAmount(existing.totalAmount + expense.amount);
    } else {
      groups.set(dateKey, {
        dateKey,
        label: formatExpenseDateSection(expense.spentAt, language, labels, now),
        totalAmount: roundRsdAmount(expense.amount),
        expenses: [expense],
      });
    }
  }

  return [...groups.values()];
}

export function calculateBudgetProgress(spent: number, limit: number | null): BudgetProgress {
  const safeSpent = Number.isFinite(spent) ? Math.max(0, roundRsdAmount(spent)) : 0;
  if (limit === null || !Number.isFinite(limit) || limit <= 0) {
    return {
      spent: safeSpent,
      limit: null,
      remaining: null,
      ratio: 0,
      isOverBudget: false,
      isNearLimit: false,
    };
  }

  const safeLimit = roundRsdAmount(limit);
  const ratio = safeSpent / safeLimit;
  const remaining = roundRsdAmount(safeLimit - safeSpent);
  const isOverBudget = safeSpent > safeLimit;
  const isNearLimit = !isOverBudget && ratio >= 0.85;

  return {
    spent: safeSpent,
    limit: safeLimit,
    remaining,
    ratio,
    isOverBudget,
    isNearLimit,
  };
}

const FISCAL_RECEIPT_HOSTS = new Set(['suf.purs.gov.rs', 'tap.suf.purs.gov.rs']);

export function normalizeSerbianFiscalReceiptUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }
  if (!FISCAL_RECEIPT_HOSTS.has(parsed.hostname.toLowerCase())) {
    return null;
  }
  if (!parsed.pathname.startsWith('/v')) {
    return null;
  }

  const vl = parsed.searchParams.get('vl');
  if (!vl || !vl.trim()) {
    return null;
  }

  parsed.protocol = 'https:';
  return parsed.toString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function optionalTrimmedString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function parseFiscalReceiptPayload(
  payload: unknown,
  verificationUrl: string,
): ParsedFiscalReceipt {
  if (!isRecord(payload) || payload.isValid !== true) {
    throw new FiscalReceiptError(
      'INVALID_RECEIPT',
      'The fiscal receipt verification response is invalid.',
    );
  }

  const invoiceRequest = isRecord(payload.invoiceRequest) ? payload.invoiceRequest : null;
  const invoiceResult = isRecord(payload.invoiceResult) ? payload.invoiceResult : null;
  if (!invoiceRequest || !invoiceResult) {
    throw new FiscalReceiptError(
      'INVALID_RECEIPT',
      'The fiscal receipt payload is missing invoice details.',
    );
  }

  const rawItems = Array.isArray(invoiceRequest.items) ? invoiceRequest.items : [];
  const items: ReceiptLineItem[] = [];
  for (const entry of rawItems) {
    if (!isRecord(entry)) {
      continue;
    }
    const name = optionalTrimmedString(entry.name);
    const quantity =
      typeof entry.quantity === 'number' && Number.isFinite(entry.quantity) && entry.quantity > 0
        ? entry.quantity
        : null;
    const unitPrice =
      typeof entry.unitPrice === 'number' && Number.isFinite(entry.unitPrice)
        ? roundRsdAmount(entry.unitPrice)
        : null;
    const totalPrice =
      typeof entry.totalPrice === 'number' && Number.isFinite(entry.totalPrice)
        ? roundRsdAmount(entry.totalPrice)
        : null;

    if (!name || quantity === null || unitPrice === null || totalPrice === null) {
      continue;
    }

    items.push({
      name,
      quantity,
      unitPrice,
      totalPrice,
      gtin: optionalTrimmedString(entry.gtin),
    });
  }

  if (items.length === 0) {
    throw new FiscalReceiptError(
      'NO_LINE_ITEMS',
      'This fiscal receipt does not contain itemized rows.',
    );
  }

  const invoiceNumber = optionalTrimmedString(invoiceResult.invoiceNumber);
  if (!invoiceNumber) {
    throw new FiscalReceiptError(
      'INVALID_RECEIPT',
      'The fiscal receipt is missing an invoice number.',
    );
  }

  const sdcTimeRaw = optionalTrimmedString(invoiceResult.sdcTime);
  const parsedSdcMs = sdcTimeRaw ? Date.parse(sdcTimeRaw) : Number.NaN;
  const spentAt = Number.isFinite(parsedSdcMs)
    ? new Date(parsedSdcMs).toISOString()
    : new Date().toISOString();

  const itemsSum = roundRsdAmount(items.reduce((sum, item) => sum + item.totalPrice, 0));
  const rawTotalAmount =
    typeof invoiceResult.totalAmount === 'number' &&
    Number.isFinite(invoiceResult.totalAmount) &&
    invoiceResult.totalAmount > 0
      ? roundRsdAmount(invoiceResult.totalAmount)
      : itemsSum;

  const businessName = optionalTrimmedString(invoiceRequest.businessName);
  const locationName = optionalTrimmedString(invoiceRequest.locationName);
  const merchantName = locationName ?? businessName ?? invoiceNumber;

  return {
    verificationUrl,
    invoiceNumber,
    merchantName,
    locationName,
    address: optionalTrimmedString(invoiceRequest.address),
    city: optionalTrimmedString(invoiceRequest.city),
    taxId: optionalTrimmedString(invoiceRequest.taxId),
    spentAt,
    totalAmount: rawTotalAmount,
    items,
  };
}
