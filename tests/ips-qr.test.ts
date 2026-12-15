/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildIpsBillNotes,
  buildIpsBillReference,
  formatSerbianBankAccount,
  IpsQrError,
  isIpsReceiptReference,
  isNbsIpsQrPayload,
  parseNbsIpsQr,
} from '@/utils/ips-qr';

test('distinguishes NBS IPS QR payloads from fiscal URLs and other text', () => {
  assert.equal(
    isNbsIpsQrPayload(
      'K:PR|V:01|C:1|R:840000000009773558|N:EPS SNABDEVANJE BEOGRAD|I:RSD4520,50|SF:289|S:Racun za struju|RO:97123456',
    ),
    true,
  );
  assert.equal(isNbsIpsQrPayload('https://suf.purs.gov.rs/v/?vl=abc123'), false);
  assert.equal(isNbsIpsQrPayload('K:PR'), false);
  assert.equal(isNbsIpsQrPayload('hello world'), false);
});

test('parses standard Serbian utility K:PR bills with comma, dot, integer, and trailing-comma amounts', () => {
  const eps = parseNbsIpsQr(
    'K:PR|V:01|C:1|R:840000000009773558|N:JP EPS BEOGRAD\r\nCARICE MILICE 2|I:RSD4520,50|SF:189|S:Utrosena elektricna energija 11:2026|RO:9788123456789',
  );
  assert.equal(eps.kind, 'PR');
  assert.equal(eps.version, '01');
  assert.equal(eps.charset, '1');
  assert.equal(eps.payeeAccount, '840000000009773558');
  assert.equal(eps.payeeAccountFormatted, '840-0000000097735-58');
  assert.equal(eps.payeeName, 'JP EPS BEOGRAD');
  assert.equal(eps.payeeAddress, 'CARICE MILICE 2');
  assert.equal(eps.amount, 4520.5);
  assert.equal(eps.paymentCode, '189');
  assert.equal(eps.purpose, 'Utrosena elektricna energija 11:2026');
  assert.equal(eps.referenceNumber, '9788123456789');

  const infostan = parseNbsIpsQr(
    'K:PR|V:01|C:1|R:160-0000000123456-78|N:ЈКП ИНФОСТАН ТЕХНОЛОГИЈЕ\nДАНИЈЕЛОВА 33|I:RSD12500,|SF:289|S:OBJEDINJENA NAPLATA|RO:97111222333|',
  );
  assert.equal(infostan.payeeAccount, '160000000012345678');
  assert.equal(infostan.payeeName, 'ЈКП ИНФОСТАН ТЕХНОЛОГИЈЕ');
  assert.equal(infostan.payeeAddress, 'ДАНИЈЕЛОВА 33');
  assert.equal(infostan.amount, 12500);
  assert.equal(infostan.referenceNumber, '97111222333');

  const sbb = parseNbsIpsQr(
    'K:PR|V:01|C:1|R:265110031000445566|N:SBB DOO BEOGRAD|I:RSD3899|SF:289|S:Kablovska i internet|RO:00123456789',
  );
  assert.equal(sbb.amount, 3899);

  const yettel = parseNbsIpsQr(
    'K:PR|V:01|C:1|R:170003001234567890|N:YETTEL DOO BEOGRAD|I:RSD2499.90|SF:289|S:Mobilna telefonija|RL:YT-998877',
  );
  assert.equal(yettel.amount, 2499.9);
  assert.equal(yettel.referenceNumber, 'YT-998877');
});

test('supports K:PT, K:EK, and missing or zero amounts', () => {
  const openSlip = parseNbsIpsQr(
    'K:PR|V:01|C:1|R:840000000001112233|N:STAMBENA ZAJEDNICA BULEVAR 10|SF:289|S:Odrzavanje zgrade|RO:00101',
  );
  assert.equal(openSlip.amount, null);

  const zeroSlip = parseNbsIpsQr(
    'K:PR|V:01|C:1|R:840000000001112233|N:UPRAVA JAVNIH PRIHODA|I:RSD0,00|SF:253',
  );
  assert.equal(zeroSlip.amount, null);

  const posQr = parseNbsIpsQr(
    'K:PT|V:01|C:1|R:205000000012345678|N:KNJIZARA VULKAN|I:RSD1890,00|SF:289|RP:1234567890123456789',
  );
  assert.equal(posQr.kind, 'PT');
  assert.equal(posQr.referenceNumber, '1234567890123456789');

  const ecomQr = parseNbsIpsQr(
    'K:EK|V:01|C:1|R:205000000012345678|N:ANAGRAM SHOP|I:RSD5400,00|SF:289',
  );
  assert.equal(ecomQr.kind, 'EK');
});

test('rejects unsupported kinds, currencies, and malformed IPS QR codes', () => {
  assert.throws(
    () =>
      parseNbsIpsQr(
        'K:PK|V:01|C:1|R:840000000009773558|N:PETAR PETROVIC|I:RSD500,00|SF:289',
      ),
    (err: unknown) => err instanceof IpsQrError && err.code === 'UNSUPPORTED_KIND',
  );

  assert.throws(
    () =>
      parseNbsIpsQr(
        'K:PR|V:01|C:1|R:840000000009773558|N:EPS BEOGRAD|I:EUR45,00|SF:289',
      ),
    (err: unknown) => err instanceof IpsQrError && err.code === 'UNSUPPORTED_CURRENCY',
  );

  assert.throws(
    () =>
      parseNbsIpsQr(
        'K:PR|V:01|C:1|R:12345|N:EPS BEOGRAD|I:RSD4500,00|SF:289',
      ),
    (err: unknown) => err instanceof IpsQrError && err.code === 'INVALID_FORMAT',
  );

  assert.throws(
    () =>
      parseNbsIpsQr(
        'K:PR|V:01|C:1|R:840000000009773558|N:   |I:RSD4500,00|SF:289',
      ),
    (err: unknown) => err instanceof IpsQrError && err.code === 'INVALID_FORMAT',
  );

  assert.throws(
    () => parseNbsIpsQr('https://suf.purs.gov.rs/v/?vl=abc'),
    (err: unknown) => err instanceof IpsQrError && err.code === 'NOT_IPS_QR',
  );
});

test('formats accounts, builds notes, and creates month-scoped IPS bill references', () => {
  assert.equal(formatSerbianBankAccount('840000000009773558'), '840-0000000097735-58');
  assert.equal(formatSerbianBankAccount('12345'), '12345');

  const bill = parseNbsIpsQr(
    'K:PR|V:01|C:1|R:840000000009773558|N:EPS SNABDEVANJE|I:RSD4520,50|SF:189|S:Struja|RO:9788123456',
  );
  const novRef = buildIpsBillReference(bill, '2026-11');
  const novRefRepeat = buildIpsBillReference(bill, '2026-11', 4520.5);
  const decRef = buildIpsBillReference(bill, '2026-12');

  assert.equal(isIpsReceiptReference(novRef), true);
  assert.equal(isIpsReceiptReference('INV-100'), false);
  assert.equal(novRef, novRefRepeat);
  assert.notEqual(novRef, decRef);

  const notes = buildIpsBillNotes(bill, {
    reference: 'Poziv na broj',
    account: 'Račun primaoca',
  });
  assert.equal(
    notes,
    'Struja\nPoziv na broj: 9788123456\nRačun primaoca: 840-0000000097735-58',
  );
});
