import type { ParsedIpsBill } from '@/utils/ips-qr';
import {
  roundRsdAmount,
  type BuiltInCategoryId,
  type ParsedFiscalReceipt,
  type ReceiptLineItem,
} from '@/utils/spending';

export interface CategorizationHistoryExpense {
  title: string;
  amount: number;
  categoryId: string;
  spentAt: string;
  receiptInvoiceNumber: string | null;
  receiptMerchant: string | null;
  receiptItems: ReceiptLineItem[] | null;
}

export interface CategorizationIndex {
  byGtin: Map<string, string>;
  byItemName: Map<string, string>;
  byTitle: Map<string, string>;
  byMerchant: Map<string, string>;
}

export const EMPTY_CATEGORIZATION_INDEX: CategorizationIndex = {
  byGtin: new Map(),
  byItemName: new Map(),
  byTitle: new Map(),
  byMerchant: new Map(),
};

export interface ManualCategorizationResult {
  categoryId: string;
  source: 'history' | 'rule' | 'fallback';
}

export interface ReceiptCategorizationResult {
  overallCategoryId: string;
  itemCategoryIds: string[];
  distinctCategoryCount: number;
  hasMixedCategories: boolean;
  hasAutoMatch: boolean;
}

export interface IpsBillCategorizationResult {
  categoryId: string;
  source: 'history' | 'rule' | 'fallback';
  hasAutoMatch: boolean;
}

const CYRILLIC_MAP: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  ђ: 'dj',
  е: 'e',
  ж: 'z',
  з: 'z',
  и: 'i',
  ј: 'j',
  к: 'k',
  л: 'l',
  љ: 'lj',
  м: 'm',
  н: 'n',
  њ: 'nj',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  ћ: 'c',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'c',
  ч: 'c',
  џ: 'dz',
  ш: 's',
};

const LATIN_FOLD_MAP: Record<string, string> = {
  č: 'c',
  ć: 'c',
  š: 's',
  ž: 'z',
  đ: 'dj',
};

function transliterateAndFold(raw: string): string {
  let out = '';
  for (const ch of raw.toLowerCase()) {
    if (CYRILLIC_MAP[ch]) {
      out += CYRILLIC_MAP[ch];
    } else if (LATIN_FOLD_MAP[ch]) {
      out += LATIN_FOLD_MAP[ch];
    } else {
      out += ch;
    }
  }
  return out.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function normalizeExpenseText(raw: string): string {
  return transliterateAndFold(raw)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeItemKey(raw: string): string {
  const folded = transliterateAndFold(raw)
    .replace(/\b\d+(?:[.,]\d+)?\s*%/g, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:kg|gr|g|ml|dl|cl|lit|l|kom|pcs|pak)\b/gi, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b\d+\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return folded;
}

export function tokenizeNormalizedText(normalized: string): string[] {
  return normalized ? normalized.split(/\s+/).filter(Boolean) : [];
}

interface VoteStats {
  score: number;
  latestMs: number;
}

function recordVote(
  buckets: Map<string, Map<string, VoteStats>>,
  key: string,
  categoryId: string,
  weight: number,
  spentAtMs: number,
) {
  if (!key) {
    return;
  }
  let categoryVotes = buckets.get(key);
  if (!categoryVotes) {
    categoryVotes = new Map();
    buckets.set(key, categoryVotes);
  }
  const existing = categoryVotes.get(categoryId);
  if (existing) {
    existing.score += weight;
    if (spentAtMs > existing.latestMs) {
      existing.latestMs = spentAtMs;
    }
  } else {
    categoryVotes.set(categoryId, { score: weight, latestMs: spentAtMs });
  }
}

function finalizeVotes(buckets: Map<string, Map<string, VoteStats>>): Map<string, string> {
  const winners = new Map<string, string>();
  for (const [key, categoryVotes] of buckets.entries()) {
    let bestCategory: string | null = null;
    let bestScore = -1;
    let bestMs = -1;

    for (const [categoryId, stats] of categoryVotes.entries()) {
      if (
        stats.score > bestScore ||
        (stats.score === bestScore && stats.latestMs > bestMs)
      ) {
        bestCategory = categoryId;
        bestScore = stats.score;
        bestMs = stats.latestMs;
      }
    }

    if (bestCategory) {
      winners.set(key, bestCategory);
    }
  }
  return winners;
}

function stripReceiptSplitSuffix(title: string): string {
  const separatorIndex = title.indexOf(' · ');
  return separatorIndex > 0 ? title.slice(0, separatorIndex).trim() : title.trim();
}

export function buildCategorizationIndex(
  expenses: CategorizationHistoryExpense[],
  validCategoryIds: ReadonlySet<string>,
): CategorizationIndex {
  const gtinBuckets = new Map<string, Map<string, VoteStats>>();
  const itemNameBuckets = new Map<string, Map<string, VoteStats>>();
  const titleBuckets = new Map<string, Map<string, VoteStats>>();
  const merchantBuckets = new Map<string, Map<string, VoteStats>>();

  for (const expense of expenses) {
    if (!validCategoryIds.has(expense.categoryId)) {
      continue;
    }

    const parsedMs = Date.parse(expense.spentAt);
    const spentAtMs = Number.isFinite(parsedMs) ? parsedMs : 0;

    if (expense.receiptItems) {
      for (const item of expense.receiptItems) {
        const gtin = item.gtin?.trim();
        if (gtin && gtin.length >= 4) {
          recordVote(gtinBuckets, gtin, expense.categoryId, 1, spentAtMs);
        }
        const itemKey = normalizeItemKey(item.name);
        if (itemKey.length >= 2) {
          recordVote(itemNameBuckets, itemKey, expense.categoryId, 1, spentAtMs);
        }
      }
    }

    if (!expense.receiptInvoiceNumber) {
      const titleKey = normalizeExpenseText(expense.title);
      if (titleKey.length >= 2) {
        recordVote(titleBuckets, titleKey, expense.categoryId, 1, spentAtMs);
      }
    } else {
      const baseTitle = stripReceiptSplitSuffix(expense.title);
      const titleKey = normalizeExpenseText(baseTitle);
      if (titleKey.length >= 2) {
        const weight =
          Number.isFinite(expense.amount) && expense.amount > 0 ? expense.amount : 1;
        recordVote(titleBuckets, titleKey, expense.categoryId, weight, spentAtMs);
      }
    }

    if (expense.receiptMerchant) {
      const merchantKey = normalizeItemKey(expense.receiptMerchant);
      if (merchantKey.length >= 2) {
        const weight =
          Number.isFinite(expense.amount) && expense.amount > 0 ? expense.amount : 1;
        recordVote(merchantBuckets, merchantKey, expense.categoryId, weight, spentAtMs);
      }
    }
  }

  return {
    byGtin: finalizeVotes(gtinBuckets),
    byItemName: finalizeVotes(itemNameBuckets),
    byTitle: finalizeVotes(titleBuckets),
    byMerchant: finalizeVotes(merchantBuckets),
  };
}

interface RuleCategorySpec {
  categoryId: BuiltInCategoryId;
  phrases: readonly string[];
  exactTokens: readonly string[];
  prefixes: readonly string[];
}

const MERCHANT_RULES: readonly RuleCategorySpec[] = [
  {
    categoryId: 'dining',
    phrases: ['skroz dobra pekara', 'burger king'],
    exactTokens: ['kfc', 'wolt', 'glovo', 'bistro', 'kafic'],
    prefixes: [
      'kafeterij',
      'koffein',
      'starbucks',
      'mcdonald',
      'walter',
      'restoran',
      'kafan',
      'picerij',
      'pizzeri',
      'poslasticarnic',
      'dostav',
    ],
  },
  {
    categoryId: 'transport',
    phrases: [
      'nis petrol',
      'knez petrol',
      'parking servis',
      'beograd plus',
      'pink taxi',
      'air serbia',
      'putevi srbije',
    ],
    exactTokens: ['nis', 'omv', 'mol', 'eko', 'shell', 'taxi', 'taksi'],
    prefixes: [
      'gazprom',
      'lukoil',
      'busplus',
      'cargo',
      'yandex',
      'naxis',
      'srbijavoz',
      'putarin',
      'vulkanizer',
      'autoperion',
    ],
  },
  {
    categoryId: 'health',
    phrases: ['dr max', 'dom zdravlja', 'bel medic', 'beo lab'],
    exactTokens: ['benu', 'drmax'],
    prefixes: [
      'apotek',
      'jankovic',
      'galen',
      'medigroup',
      'euromedic',
      'stomatolog',
      'zubar',
      'optik',
      'aqualab',
      'laboratorij',
      'klinik',
      'poliklinik',
    ],
  },
  {
    categoryId: 'home',
    phrases: ['forma ideale', 'uradi sam', 'dm drogerie', 'lilly drogerie', 'woby haus'],
    exactTokens: ['ikea', 'jysk', 'okov', 'dm', 'pepco', 'jumbo'],
    prefixes: ['tehnomanij', 'gigatron', 'emmezet', 'crafter'],
  },
  {
    categoryId: 'bills',
    phrases: [
      'google one',
      'postanska stedionica',
      'eps snabdevanje',
      'objedinjena naplata',
      'poreska uprava',
      'uprava javnih prihoda',
      'gradska uprava',
      'stambena zajednica',
    ],
    exactTokens: [
      'eps',
      'sbb',
      'mts',
      'yettel',
      'yetel',
      'a1',
      'orion',
      'eon',
      'jkp',
      'posta',
      'ddor',
      'wiener',
      'uniqa',
    ],
    prefixes: [
      'elektrodistribucij',
      'elektroprivred',
      'infostan',
      'informatik',
      'komunal',
      'cistoc',
      'telekom',
      'vodovod',
      'grejanj',
      'toplan',
      'srbijagas',
      'kirij',
      'stanarin',
      'predskolsk',
      'upravnik',
      'supernov',
      'telenor',
      'osiguranj',
      'dunav',
      'generali',
      'porez',
      'banka',
      'provizij',
      'netflix',
      'spotify',
      'youtube',
      'icloud',
    ],
  },
  {
    categoryId: 'shopping',
    phrases: [
      'lc waikiki',
      'sport vision',
      'planeta sport',
      'fashion friends',
      'pull bear',
      'massimo dutti',
    ],
    exactTokens: ['zara', 'hm', 'ccc', 'buzz', 'nike', 'aksa'],
    prefixes: [
      'reserved',
      'sinsay',
      'waikiki',
      'deichmann',
      'decathlon',
      'vulkan',
      'lagun',
      'delfi',
      'bershk',
      'stradivarius',
      'adid',
      'dexco',
    ],
  },
  {
    categoryId: 'groceries',
    phrases: ['super vero', 'zdrava hrana'],
    exactTokens: ['maxi', 'lidl', 'idea', 'roda', 'dis', 'aman', 'vero', 'mere', 'sunce'],
    prefixes: [
      'univerexport',
      'arom',
      'gomex',
      'svetofor',
      'mikromarket',
      'pekar',
      'mesar',
      'pijac',
      'piljar',
    ],
  },
];

const ITEM_RULES: readonly RuleCategorySpec[] = [
  {
    categoryId: 'health',
    phrases: ['pasta za zube', 'cetkica za zube', 'gel za tusiranje', 'vlazne maramice'],
    exactTokens: ['lek', 'lekovi', 'cink', 'kapi'],
    prefixes: [
      'sampon',
      'regenerator',
      'sapun',
      'kupk',
      'dezodorans',
      'krem',
      'losion',
      'pelen',
      'tampon',
      'ulosc',
      'brijanj',
      'brijac',
      'vitamin',
      'magnezijum',
      'probiotik',
      'brufen',
      'ibuprofen',
      'paracetamol',
      'aspirin',
      'kafetin',
      'flaster',
      'zavoj',
      'sirup',
      'pregled',
      'analiz',
      'zubar',
      'pharmac',
      'medicin',
      'dentist',
      'shampoo',
      'toothpaste',
      'deodorant',
      'diaper',
    ],
  },
  {
    categoryId: 'home',
    phrases: ['toalet papir', 'kese za smece', 'toilet paper', 'paper towel', 'trash bag'],
    exactTokens: ['cif', 'ajax', 'bref', 'alat', 'sraf', 'bulb'],
    prefixes: [
      'deterdzent',
      'omeksivac',
      'ariel',
      'persil',
      'fairy',
      'domestos',
      'finish',
      'somat',
      'ubrus',
      'maramic',
      'sundjer',
      'sijalic',
      'baterij',
      'farb',
      'peskir',
      'posteljin',
      'jastuk',
      'cebe',
      'tiganj',
      'serp',
      'tanjir',
      'ciscenj',
      'namestaj',
      'detergent',
      'bleach',
      'furnitur',
      'clean',
    ],
  },
  {
    categoryId: 'transport',
    phrases: ['evro dizel', 'mesecna karta', 'servis auta', 'pranje auta', 'tecnost za stakla'],
    exactTokens: ['tng', 'bmb', 'plin', 'voz', 'gas', 'toll', 'uber', 'gume'],
    prefixes: [
      'dizel',
      'benzin',
      'adblue',
      'goriv',
      'parking',
      'putarin',
      'taksi',
      'taxi',
      'prevoz',
      'autobus',
      'avion',
      'registracij',
      'fuel',
      'diesel',
      'petrol',
    ],
  },
  {
    categoryId: 'dining',
    phrases: ['turska kafa'],
    exactTokens: ['pica', 'pizza', 'burger', 'giros', 'lunch', 'dinner'],
    prefixes: [
      'espres',
      'kapucin',
      'cappuccin',
      'latte',
      'makijat',
      'neskaf',
      'limunad',
      'tocen',
      'pljeskavic',
      'cevap',
      'sendvic',
      'burek',
      'rucak',
      'vecera',
      'dorucak',
      'kolac',
      'tort',
      'palacink',
      'restoran',
      'kafic',
      'dostav',
      'coffe',
      'breakfast',
    ],
  },
  {
    categoryId: 'bills',
    phrases: ['voda racun', 'racun za', 'gas racun'],
    exactTokens: ['rent', 'bill'],
    prefixes: [
      'struj',
      'infostan',
      'internet',
      'kablovsk',
      'telefon',
      'kirij',
      'stanarin',
      'grejanj',
      'osiguranj',
      'porez',
      'pretplat',
      'clanarin',
      'vrtic',
      'skolarin',
      'electricit',
      'utilit',
      'subscript',
    ],
  },
  {
    categoryId: 'shopping',
    phrases: [],
    exactTokens: ['ves', 'sat', 'gift', 'toy', 'toys', 'book', 'books'],
    prefixes: [
      'majic',
      'pantalon',
      'farmerk',
      'jakn',
      'duks',
      'haljin',
      'suknj',
      'kosulj',
      'patik',
      'cipel',
      'cizm',
      'sandal',
      'carap',
      'torb',
      'ranac',
      'novcanik',
      'knjig',
      'svesk',
      'igrack',
      'poklon',
      'nakit',
      'parfem',
      'kozmetik',
      'maskar',
      'karmin',
      'cloth',
      'shoe',
      'jacket',
    ],
  },
  {
    categoryId: 'groceries',
    phrases: [],
    exactTokens: ['sir', 'so', 'caj', 'sok', 'pivo', 'vino', 'milk', 'eggs', 'egg', 'tea', 'oil'],
    prefixes: [
      'mlek',
      'jogurt',
      'kefir',
      'pavlak',
      'kackavalj',
      'maslac',
      'puter',
      'hleb',
      'kifl',
      'peciv',
      'jaja',
      'jaje',
      'piletin',
      'junetin',
      'svinjetin',
      'meso',
      'rib',
      'tuna',
      'salam',
      'sunk',
      'prsut',
      'kobasic',
      'paradajz',
      'krastav',
      'krompir',
      'luk',
      'paprik',
      'salat',
      'jabuk',
      'banan',
      'pomorandz',
      'limun',
      'jagod',
      'voce',
      'povrc',
      'ulj',
      'brasn',
      'secer',
      'pirinc',
      'testenin',
      'makaron',
      'spaget',
      'pasulj',
      'kaf',
      'vod',
      'kisel',
      'cokolad',
      'keks',
      'sladoled',
      'cips',
      'grickalic',
      'grocer',
      'bread',
      'chees',
      'chicken',
      'fruit',
      'vegetabl',
      'supermarket',
    ],
  },
];

function matchRuleSpecs(
  normalizedText: string,
  specs: readonly RuleCategorySpec[],
): BuiltInCategoryId | null {
  if (!normalizedText) {
    return null;
  }

  const padded = ` ${normalizedText} `;
  for (const spec of specs) {
    for (const phrase of spec.phrases) {
      if (padded.includes(` ${phrase} `)) {
        return spec.categoryId;
      }
    }
  }

  const tokens = tokenizeNormalizedText(normalizedText);
  if (tokens.length === 0) {
    return null;
  }

  for (const spec of specs) {
    for (const token of tokens) {
      if (spec.exactTokens.includes(token)) {
        return spec.categoryId;
      }
      for (const prefix of spec.prefixes) {
        if (token.startsWith(prefix)) {
          return spec.categoryId;
        }
      }
    }
  }

  return null;
}

export function categorizeManualExpense(
  title: string,
  notes: string,
  index: CategorizationIndex = EMPTY_CATEGORIZATION_INDEX,
): ManualCategorizationResult {
  const normalizedTitle = normalizeExpenseText(title);
  if (normalizedTitle) {
    const titleHistory = index.byTitle.get(normalizedTitle);
    if (titleHistory) {
      return { categoryId: titleHistory, source: 'history' };
    }

    const itemKeyTitle = normalizeItemKey(title);
    const merchantHistory =
      index.byMerchant.get(normalizedTitle) ??
      (itemKeyTitle ? index.byMerchant.get(itemKeyTitle) : undefined);
    if (merchantHistory) {
      return { categoryId: merchantHistory, source: 'history' };
    }

    if (itemKeyTitle) {
      const itemHistory = index.byItemName.get(itemKeyTitle);
      if (itemHistory) {
        return { categoryId: itemHistory, source: 'history' };
      }
    }

    const merchantRule = matchRuleSpecs(normalizedTitle, MERCHANT_RULES);
    if (merchantRule) {
      return { categoryId: merchantRule, source: 'rule' };
    }

    const itemRule = matchRuleSpecs(normalizedTitle, ITEM_RULES);
    if (itemRule) {
      return { categoryId: itemRule, source: 'rule' };
    }
  }

  const normalizedNotes = normalizeExpenseText(notes);
  if (normalizedNotes) {
    const notesMerchantRule = matchRuleSpecs(normalizedNotes, MERCHANT_RULES);
    if (notesMerchantRule) {
      return { categoryId: notesMerchantRule, source: 'rule' };
    }

    const notesItemRule = matchRuleSpecs(normalizedNotes, ITEM_RULES);
    if (notesItemRule) {
      return { categoryId: notesItemRule, source: 'rule' };
    }
  }

  return { categoryId: 'groceries', source: 'fallback' };
}

function resolveMerchantCategory(
  receipt: ParsedFiscalReceipt,
  index: CategorizationIndex,
): string | null {
  const candidates = [receipt.merchantName, receipt.locationName].filter(
    (value): value is string => Boolean(value && value.trim()),
  );

  for (const candidate of candidates) {
    const key = normalizeItemKey(candidate);
    if (key) {
      const historyCategory = index.byMerchant.get(key);
      if (historyCategory) {
        return historyCategory;
      }
    }
    const normalized = normalizeExpenseText(candidate);
    if (normalized) {
      const historyCategory = index.byMerchant.get(normalized);
      if (historyCategory) {
        return historyCategory;
      }
    }
  }

  for (const candidate of candidates) {
    const normalized = normalizeExpenseText(candidate);
    const ruleCategory = matchRuleSpecs(normalized, MERCHANT_RULES);
    if (ruleCategory) {
      return ruleCategory;
    }
  }

  return null;
}

function classifyReceiptItem(
  item: ReceiptLineItem,
  index: CategorizationIndex,
): string | null {
  const gtin = item.gtin?.trim();
  if (gtin) {
    const gtinMatch = index.byGtin.get(gtin);
    if (gtinMatch) {
      return gtinMatch;
    }
  }

  const itemKey = normalizeItemKey(item.name);
  if (itemKey) {
    const itemNameMatch = index.byItemName.get(itemKey);
    if (itemNameMatch) {
      return itemNameMatch;
    }
  }

  const normalized = normalizeExpenseText(item.name);
  return matchRuleSpecs(normalized, ITEM_RULES);
}

function dominantCategoryBySpend(
  items: ReceiptLineItem[],
  categoryIds: (string | null)[],
  tieBreaker: string,
): string | null {
  const totals = new Map<string, number>();
  for (let i = 0; i < items.length; i += 1) {
    const catId = categoryIds[i];
    if (!catId) {
      continue;
    }
    totals.set(catId, roundRsdAmount((totals.get(catId) ?? 0) + items[i].totalPrice));
  }

  let bestCategory: string | null = null;
  let bestSpend = -1;
  for (const [catId, spend] of totals.entries()) {
    if (spend > bestSpend || (spend === bestSpend && catId === tieBreaker)) {
      bestCategory = catId;
      bestSpend = spend;
    }
  }
  return bestCategory;
}

export function categorizeFiscalReceipt(
  receipt: ParsedFiscalReceipt,
  index: CategorizationIndex = EMPTY_CATEGORIZATION_INDEX,
): ReceiptCategorizationResult {
  const merchantCategory = resolveMerchantCategory(receipt, index);
  const pass1Matches = receipt.items.map((item) => classifyReceiptItem(item, index));
  const hasItemMatch = pass1Matches.some((match) => match !== null);

  const dominantPass1 = dominantCategoryBySpend(
    receipt.items,
    pass1Matches,
    merchantCategory ?? 'groceries',
  );
  const itemFallback = merchantCategory ?? dominantPass1 ?? 'groceries';
  const itemCategoryIds = pass1Matches.map((match) => match ?? itemFallback);

  const distinct = new Set(itemCategoryIds);
  const overallCategoryId =
    dominantCategoryBySpend(receipt.items, itemCategoryIds, merchantCategory ?? 'groceries') ??
    itemFallback;

  return {
    overallCategoryId,
    itemCategoryIds,
    distinctCategoryCount: distinct.size,
    hasMixedCategories: distinct.size > 1,
    hasAutoMatch: merchantCategory !== null || hasItemMatch,
  };
}

export function categorizeIpsBill(
  bill: Pick<ParsedIpsBill, 'kind' | 'payeeName' | 'purpose'>,
  index: CategorizationIndex = EMPTY_CATEGORIZATION_INDEX,
): IpsBillCategorizationResult {
  const normalizedPayee = normalizeExpenseText(bill.payeeName);
  const payeeItemKey = normalizeItemKey(bill.payeeName);

  const historyMatch =
    (payeeItemKey ? index.byMerchant.get(payeeItemKey) : undefined) ??
    (normalizedPayee ? index.byMerchant.get(normalizedPayee) : undefined) ??
    (normalizedPayee ? index.byTitle.get(normalizedPayee) : undefined);

  if (historyMatch) {
    return {
      categoryId: historyMatch,
      source: 'history',
      hasAutoMatch: true,
    };
  }

  if (normalizedPayee) {
    const payeeRule =
      matchRuleSpecs(normalizedPayee, MERCHANT_RULES) ??
      matchRuleSpecs(normalizedPayee, ITEM_RULES);
    if (payeeRule) {
      return {
        categoryId: payeeRule,
        source: 'rule',
        hasAutoMatch: true,
      };
    }
  }

  const normalizedPurpose = normalizeExpenseText(bill.purpose ?? '');
  if (normalizedPurpose) {
    const purposeRule =
      matchRuleSpecs(normalizedPurpose, MERCHANT_RULES) ??
      matchRuleSpecs(normalizedPurpose, ITEM_RULES);
    if (purposeRule) {
      return {
        categoryId: purposeRule,
        source: 'rule',
        hasAutoMatch: true,
      };
    }
  }

  if (bill.kind === 'PR') {
    return {
      categoryId: 'bills',
      source: 'fallback',
      hasAutoMatch: true,
    };
  }

  return {
    categoryId: 'other',
    source: 'fallback',
    hasAutoMatch: false,
  };
}
