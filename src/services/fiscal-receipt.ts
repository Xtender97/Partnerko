import {
  FiscalReceiptError,
  normalizeSerbianFiscalReceiptUrl,
  parseFiscalReceiptPayload,
  type ParsedFiscalReceipt,
} from '@/utils/spending';

const RECEIPT_FETCH_TIMEOUT_MS = 15_000;

export async function fetchFiscalReceipt(rawQrData: string): Promise<ParsedFiscalReceipt> {
  const verificationUrl = normalizeSerbianFiscalReceiptUrl(rawQrData);
  if (!verificationUrl) {
    throw new FiscalReceiptError(
      'INVALID_QR_URL',
      'Scanned QR code is not a Serbian fiscal receipt link.',
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RECEIPT_FETCH_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(verificationUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
  } catch {
    throw new FiscalReceiptError(
      'NETWORK_ERROR',
      'Could not reach the fiscal receipt verification service.',
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    throw new FiscalReceiptError(
      'NETWORK_ERROR',
      `Fiscal receipt verification failed (${response.status}).`,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new FiscalReceiptError(
      'INVALID_RECEIPT',
      'The fiscal receipt service did not return JSON data.',
    );
  }

  return parseFiscalReceiptPayload(payload, verificationUrl);
}
