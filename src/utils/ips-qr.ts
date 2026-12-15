import { roundRsdAmount } from '@/utils/spending';

export const IPS_REFERENCE_PREFIX = 'IPS:';

export type IpsQrCodeKind = 'PR' | 'PT' | 'EK';

export type IpsQrErrorCode =
  | 'NOT_IPS_QR'
  | 'UNSUPPORTED_KIND'
  | 'INVALID_FORMAT'
  | 'UNSUPPORTED_CURRENCY';

export class IpsQrError extends Error {
  code: IpsQrErrorCode;

  constructor(code: IpsQrErrorCode, message: string) {
    super(message);
    this.name = 'IpsQrError';
    this.code = code;
  }
}

export interface ParsedIpsBill {
  kind: IpsQrCodeKind;
  version: string;
  charset: string;
  payeeAccount: string;
  payeeAccountFormatted: string;
  payeeName: string;
  payeeAddress: string | null;
  amount: number | null;
  payerName: string | null;
  paymentCode: string | null;
  purpose: string | null;
  referenceNumber: string | null;
  rawPayload: string;
}

const SUPPORTED_KINDS = new Set<IpsQrCodeKind>(['PR', 'PT', 'EK']);
const MAX_IPS_AMOUNT = 100_000_000;

export function isIpsReceiptReference(value: string | null | undefined): boolean {
  return Boolean(value && value.startsWith(IPS_REFERENCE_PREFIX));
}

export function isNbsIpsQrPayload(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.startsWith('K:') && trimmed.includes('|');
}

export function formatSerbianBankAccount(account: string): string {
  const digits = account.replace(/\D/g, '');
  if (digits.length === 18) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 16)}-${digits.slice(16, 18)}`;
  }
  return account.trim();
}

function collapseInlineWhitespace(value: string | undefined): string | null {
  if (!value) {
    return null;
  }
  const collapsed = value.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  return collapsed ? collapsed : null;
}

function parseIpsAmount(rawValue: string | undefined): number | null {
  if (rawValue === undefined) {
    return null;
  }
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return null;
  }

  const match = /^([A-Za-z]{3})(.+)$/.exec(trimmed);
  if (!match) {
    throw new IpsQrError('INVALID_FORMAT', 'IPS amount field is invalid.');
  }

  const currency = match[1].toUpperCase();
  if (currency !== 'RSD') {
    throw new IpsQrError('UNSUPPORTED_CURRENCY', `Unsupported IPS currency: ${currency}.`);
  }

  const numericRaw = match[2].trim();
  if (!/^\d+(?:[.,]\d{0,2})?$/.test(numericRaw)) {
    throw new IpsQrError('INVALID_FORMAT', 'IPS RSD amount format is invalid.');
  }

  const normalized = numericRaw.endsWith(',') || numericRaw.endsWith('.')
    ? numericRaw.slice(0, -1)
    : numericRaw.replace(',', '.');
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_IPS_AMOUNT) {
    throw new IpsQrError('INVALID_FORMAT', 'IPS RSD amount is out of range.');
  }
  if (parsed === 0) {
    return null;
  }

  const rounded = roundRsdAmount(parsed);
  return rounded > 0 ? rounded : null;
}

export function parseNbsIpsQr(raw: string): ParsedIpsBill {
  const trimmed = raw.trim();
  if (!isNbsIpsQrPayload(trimmed)) {
    throw new IpsQrError('NOT_IPS_QR', 'Scanned QR code is not an NBS IPS payment payload.');
  }

  const body = trimmed.endsWith('|') ? trimmed.slice(0, -1) : trimmed;
  const segments = body.split('|');
  const tags = new Map<string, string>();

  for (const segment of segments) {
    const colonIndex = segment.indexOf(':');
    if (colonIndex <= 0) {
      throw new IpsQrError('INVALID_FORMAT', 'IPS QR segment is missing a tag separator.');
    }
    const tag = segment.slice(0, colonIndex).trim().toUpperCase();
    const value = segment.slice(colonIndex + 1);
    if (!tag) {
      throw new IpsQrError('INVALID_FORMAT', 'IPS QR segment has an empty tag.');
    }
    tags.set(tag, value);
  }

  const kindRaw = tags.get('K')?.trim().toUpperCase();
  if (!kindRaw) {
    throw new IpsQrError('NOT_IPS_QR', 'IPS QR code is missing identification code K.');
  }
  if (!SUPPORTED_KINDS.has(kindRaw as IpsQrCodeKind)) {
    throw new IpsQrError('UNSUPPORTED_KIND', `Unsupported IPS QR kind: ${kindRaw}.`);
  }
  const kind = kindRaw as IpsQrCodeKind;

  const version = tags.get('V')?.trim() ?? '';
  const charset = tags.get('C')?.trim() ?? '';
  if (version !== '01' || charset !== '1') {
    throw new IpsQrError('INVALID_FORMAT', 'IPS QR version or character set is invalid.');
  }

  const rawAccount = tags.get('R') ?? '';
  const payeeAccount = rawAccount.replace(/[-\s]/g, '');
  if (!/^\d{18}$/.test(payeeAccount)) {
    throw new IpsQrError('INVALID_FORMAT', 'IPS payee bank account must be 18 digits.');
  }

  const rawPayee = tags.get('N') ?? '';
  const payeeLines = rawPayee
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (payeeLines.length === 0) {
    throw new IpsQrError('INVALID_FORMAT', 'IPS payee name is missing.');
  }
  const payeeName = payeeLines[0];
  const payeeAddress = payeeLines.length > 1 ? payeeLines.slice(1).join(', ') : null;

  const amount = parseIpsAmount(tags.get('I'));
  const payerName = collapseInlineWhitespace(tags.get('P'));
  const paymentCode = collapseInlineWhitespace(tags.get('SF'));
  const purpose = collapseInlineWhitespace(tags.get('S'));
  const ro = collapseInlineWhitespace(tags.get('RO'));
  const rl = collapseInlineWhitespace(tags.get('RL'));
  const rp = collapseInlineWhitespace(tags.get('RP'));

  return {
    kind,
    version,
    charset,
    payeeAccount,
    payeeAccountFormatted: formatSerbianBankAccount(payeeAccount),
    payeeName,
    payeeAddress,
    amount,
    payerName,
    paymentCode,
    purpose,
    referenceNumber: ro ?? rl ?? rp ?? null,
    rawPayload: trimmed,
  };
}

function fnv1aHex32(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function buildIpsBillReference(
  bill: Pick<ParsedIpsBill, 'payeeAccount' | 'referenceNumber' | 'purpose' | 'amount'>,
  monthKey: string,
  amountOverride?: number | null,
): string {
  const rawAmount = amountOverride ?? bill.amount ?? 0;
  const effectiveAmount = Number.isFinite(rawAmount) ? roundRsdAmount(Math.max(0, rawAmount)) : 0;
  const fingerprint = [
    bill.payeeAccount,
    (bill.referenceNumber ?? '').trim().toLowerCase(),
    (bill.purpose ?? '').trim().toLowerCase(),
    effectiveAmount.toFixed(2),
  ].join('|');

  const partA = fnv1aHex32(fingerprint, 0x811c9dc5);
  const partB = fnv1aHex32(`ips-v1:${fingerprint}`, 0x9e3779b1);
  return `${IPS_REFERENCE_PREFIX}${monthKey}:${partA}${partB}`;
}

export function buildIpsBillNotes(
  bill: ParsedIpsBill,
  labels: { reference: string; account: string },
): string {
  const lines: string[] = [];
  if (bill.purpose) {
    lines.push(bill.purpose);
  }
  if (bill.referenceNumber) {
    lines.push(`${labels.reference}: ${bill.referenceNumber}`);
  }
  lines.push(`${labels.account}: ${bill.payeeAccountFormatted}`);
  return lines.join('\n').slice(0, 400);
}
