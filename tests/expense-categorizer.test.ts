/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildCategorizationIndex,
  categorizeFiscalReceipt,
  categorizeIpsBill,
  categorizeManualExpense,
  EMPTY_CATEGORIZATION_INDEX,
  normalizeExpenseText,
  normalizeItemKey,
} from '@/utils/expense-categorizer';
import { parseNbsIpsQr } from '@/utils/ips-qr';
import { BUILT_IN_CATEGORIES, type ParsedFiscalReceipt } from '@/utils/spending';

const BUILT_IN_IDS = new Set<string>(BUILT_IN_CATEGORIES.map((category) => category.id));

test('normalizes Serbian Cyrillic, Latin diacritics, and POS unit noise', () => {
  assert.equal(normalizeItemKey('МЛЕКО 2,8% 1Л'), 'mleko');
  assert.equal(normalizeExpenseText('АПОТЕКА БЕНУ'), 'apoteka benu');
  assert.equal(normalizeExpenseText('ДЕТЕРЏЕНТ'), 'deterdzent');
  assert.equal(normalizeExpenseText('Četkica za zube'), 'cetkica za zube');
  assert.equal(normalizeExpenseText('Račun za struju'), 'racun za struju');
  assert.equal(normalizeItemKey('IMLEK MLEKO 2.8% 1L'), 'imlek mleko');
  assert.equal(normalizeItemKey('MAXI 0412'), 'maxi');
  assert.equal(normalizeItemKey('A1 Srbija'), 'a1 srbija');
});

test('categorizes manual expenses using built-in Serbian and English rules', () => {
  assert.equal(
    categorizeManualExpense('Infostan', '', EMPTY_CATEGORIZATION_INDEX).categoryId,
    'bills',
  );
  assert.equal(
    categorizeManualExpense('NIS Petrol gorivo', '', EMPTY_CATEGORIZATION_INDEX).categoryId,
    'transport',
  );
  assert.equal(
    categorizeManualExpense('Kafeterija', '', EMPTY_CATEGORIZATION_INDEX).categoryId,
    'dining',
  );
  assert.equal(
    categorizeManualExpense('Benu apoteka', '', EMPTY_CATEGORIZATION_INDEX).categoryId,
    'health',
  );
  assert.equal(
    categorizeManualExpense('IKEA polica', '', EMPTY_CATEGORIZATION_INDEX).categoryId,
    'home',
  );
  assert.equal(
    categorizeManualExpense('Zara jakna', '', EMPTY_CATEGORIZATION_INDEX).categoryId,
    'shopping',
  );
  assert.equal(
    categorizeManualExpense('Mleko i hleb', '', EMPTY_CATEGORIZATION_INDEX).categoryId,
    'groceries',
  );
  assert.equal(
    categorizeManualExpense('Neki trosak', 'Racun za struju', EMPTY_CATEGORIZATION_INDEX).categoryId,
    'bills',
  );

  const fallback = categorizeManualExpense('Nepoznata stavka', '', EMPTY_CATEGORIZATION_INDEX);
  assert.equal(fallback.categoryId, 'groceries');
  assert.equal(fallback.source, 'fallback');
});

test('avoids false positive word collisions such as sirup vs sir and gastritis vs gas', () => {
  assert.equal(
    categorizeManualExpense('Sirup za kasalj', '', EMPTY_CATEGORIZATION_INDEX).categoryId,
    'health',
  );
  assert.equal(
    categorizeManualExpense('Mladi sir', '', EMPTY_CATEGORIZATION_INDEX).categoryId,
    'groceries',
  );
  const gastritis = categorizeManualExpense('Gastritis pregled', '', EMPTY_CATEGORIZATION_INDEX);
  assert.equal(gastritis.categoryId, 'health');
});

test('categorizes mixed Serbian supermarket receipt per line item and suggests split', () => {
  const receipt: ParsedFiscalReceipt = {
    verificationUrl: 'https://suf.purs.gov.rs/v/?vl=abc',
    invoiceNumber: 'INV-100',
    merchantName: 'LIDL SRBIJA 104',
    locationName: 'LIDL BEOGRAD',
    address: 'Bulevar 1',
    city: 'Beograd',
    taxId: '123456789',
    spentAt: '2026-12-10T12:00:00.000Z',
    totalAmount: 4200,
    items: [
      { name: 'МЛЕКО 2,8% 1Л', quantity: 2, unitPrice: 150, totalPrice: 300, gtin: '86001' },
      { name: 'Domaci hleb 500g', quantity: 1, unitPrice: 120, totalPrice: 120, gtin: '86002' },
      { name: 'ARIEL DETERDZENT 3KG', quantity: 1, unitPrice: 1400, totalPrice: 1400, gtin: '86003' },
      { name: 'Pasta za zube', quantity: 1, unitPrice: 380, totalPrice: 380, gtin: '86004' },
      { name: 'ARTIKAL XYZ', quantity: 1, unitPrice: 2000, totalPrice: 2000, gtin: null },
    ],
  };

  const result = categorizeFiscalReceipt(receipt, EMPTY_CATEGORIZATION_INDEX);
  assert.deepEqual(result.itemCategoryIds, [
    'groceries',
    'groceries',
    'home',
    'health',
    'groceries',
  ]);
  assert.equal(result.hasMixedCategories, true);
  assert.equal(result.distinctCategoryCount, 3);
  assert.equal(result.overallCategoryId, 'groceries');
  assert.equal(result.hasAutoMatch, true);
});

test('learned household history overrides built-in rules for GTIN, item name, title, and merchant', () => {
  const validIds = new Set([...BUILT_IN_IDS, 'custom-baby', 'custom-pet']);
  const index = buildCategorizationIndex(
    [
      {
        title: 'Maxi · Beba',
        amount: 2200,
        categoryId: 'custom-baby',
        spentAt: '2026-12-01T10:00:00.000Z',
        receiptInvoiceNumber: 'INV-1',
        receiptMerchant: 'MAXI 0412',
        receiptItems: [
          {
            name: 'PAMPERS PELENE 60KOM',
            quantity: 1,
            unitPrice: 2200,
            totalPrice: 2200,
            gtin: '4015400999',
          },
        ],
      },
      {
        title: 'Maxi · Namirnice',
        amount: 5400,
        categoryId: 'groceries',
        spentAt: '2026-12-02T10:00:00.000Z',
        receiptInvoiceNumber: 'INV-1',
        receiptMerchant: 'MAXI 0412',
        receiptItems: [
          {
            name: 'BANANE 1KG',
            quantity: 1,
            unitPrice: 5400,
            totalPrice: 5400,
            gtin: '860999',
          },
        ],
      },
      {
        title: 'Veterinar',
        amount: 3500,
        categoryId: 'custom-pet',
        spentAt: '2026-12-03T10:00:00.000Z',
        receiptInvoiceNumber: null,
        receiptMerchant: null,
        receiptItems: null,
      },
    ],
    validIds,
  );

  // Manual title match to custom category.
  const vetResult = categorizeManualExpense('Veterinar', '', index);
  assert.equal(vetResult.categoryId, 'custom-pet');
  assert.equal(vetResult.source, 'history');

  // GTIN match overrides built-in 'health' rule for diapers ('pelene'),
  // and split-receipt merchant weights Maxi to 'groceries' (5400 > 2200).
  const receipt: ParsedFiscalReceipt = {
    verificationUrl: 'https://suf.purs.gov.rs/v/?vl=xyz',
    invoiceNumber: 'INV-200',
    merchantName: 'MAXI 0999',
    locationName: null,
    address: null,
    city: null,
    taxId: null,
    spentAt: '2026-12-10T12:00:00.000Z',
    totalAmount: 3000,
    items: [
      {
        name: 'PELENE NEPOZNATE',
        quantity: 1,
        unitPrice: 2200,
        totalPrice: 2200,
        gtin: '4015400999',
      },
      {
        name: 'BANANE 2KG',
        quantity: 1,
        unitPrice: 800,
        totalPrice: 800,
        gtin: '999999',
      },
    ],
  };

  const receiptResult = categorizeFiscalReceipt(receipt, index);
  assert.deepEqual(receiptResult.itemCategoryIds, ['custom-baby', 'groceries']);
  assert.equal(receiptResult.overallCategoryId, 'custom-baby');
});

test('ignores deleted custom categories in history and falls back to built-in rules', () => {
  const index = buildCategorizationIndex(
    [
      {
        title: 'Benu apoteka',
        amount: 900,
        categoryId: 'custom-deleted-id',
        spentAt: '2026-12-01T10:00:00.000Z',
        receiptInvoiceNumber: null,
        receiptMerchant: null,
        receiptItems: null,
      },
    ],
    BUILT_IN_IDS,
  );

  const result = categorizeManualExpense('Benu apoteka', '', index);
  assert.equal(result.categoryId, 'health');
  assert.equal(result.source, 'rule');
});

test('categorizes Serbian IPS bills using rules, fallback by kind, and household history', () => {
  const epsBill = parseNbsIpsQr(
    'K:PR|V:01|C:1|R:840000000009773558|N:JP EPS BEOGRAD|I:RSD4520,50|SF:189|S:Utrosena elektricna energija|RO:97123456',
  );
  assert.equal(categorizeIpsBill(epsBill, EMPTY_CATEGORIZATION_INDEX).categoryId, 'bills');

  const informatikaBill = parseNbsIpsQr(
    'K:PR|V:01|C:1|R:840000000001234567|N:JKP INFORMATIKA NOVI SAD|I:RSD6800,00|SF:289|S:Objedinjena naplata',
  );
  assert.equal(
    categorizeIpsBill(informatikaBill, EMPTY_CATEGORIZATION_INDEX).categoryId,
    'bills',
  );

  const sbbBill = parseNbsIpsQr(
    'K:PR|V:01|C:1|R:265110031000445566|N:SBB DOO BEOGRAD|I:RSD3899,00|SF:289|S:Internet i TV',
  );
  assert.equal(categorizeIpsBill(sbbBill, EMPTY_CATEGORIZATION_INDEX).categoryId, 'bills');

  const yettelBill = parseNbsIpsQr(
    'K:PR|V:01|C:1|R:170003001234567890|N:YETTEL DOO BEOGRAD|I:RSD2499,00|SF:289|S:Mobilni racun',
  );
  assert.equal(categorizeIpsBill(yettelBill, EMPTY_CATEGORIZATION_INDEX).categoryId, 'bills');

  // Unknown payee on a printed K:PR bill defaults to bills.
  const unknownPrBill = parseNbsIpsQr(
    'K:PR|V:01|C:1|R:160000000011111111|N:NEPOZNATI DOBAVLJAC DOO|I:RSD1500,00|SF:289',
  );
  const prResult = categorizeIpsBill(unknownPrBill, EMPTY_CATEGORIZATION_INDEX);
  assert.equal(prResult.categoryId, 'bills');
  assert.equal(prResult.source, 'fallback');
  assert.equal(prResult.hasAutoMatch, true);

  // Unknown payee on a K:PT POS QR falls back to other without auto badge.
  const unknownPtBill = parseNbsIpsQr(
    'K:PT|V:01|C:1|R:160000000011111111|N:NEPOZNATA PRODAVNICA|I:RSD1500,00|SF:289',
  );
  const ptResult = categorizeIpsBill(unknownPtBill, EMPTY_CATEGORIZATION_INDEX);
  assert.equal(ptResult.categoryId, 'other');
  assert.equal(ptResult.source, 'fallback');
  assert.equal(ptResult.hasAutoMatch, false);

  // Household history (including custom categories) overrides built-in rules.
  const validIds = new Set([...BUILT_IN_IDS, 'custom-utilities']);
  const index = buildCategorizationIndex(
    [
      {
        title: 'JKP INFORMATIKA NOVI SAD',
        amount: 6800,
        categoryId: 'custom-utilities',
        spentAt: '2026-11-15T10:00:00.000Z',
        receiptInvoiceNumber: 'IPS:2026-11:abcd1234ef567890',
        receiptMerchant: 'JKP INFORMATIKA NOVI SAD',
        receiptItems: null,
      },
    ],
    validIds,
  );
  const historyResult = categorizeIpsBill(informatikaBill, index);
  assert.equal(historyResult.categoryId, 'custom-utilities');
  assert.equal(historyResult.source, 'history');
  assert.equal(historyResult.hasAutoMatch, true);
});
