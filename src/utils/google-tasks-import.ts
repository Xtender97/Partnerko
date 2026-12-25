export const GOOGLE_TASKS_SCOPE = 'https://www.googleapis.com/auth/tasks';
export const GOOGLE_TASKS_LISTS_ENDPOINT =
  'https://tasks.googleapis.com/tasks/v1/users/@me/lists';
export const GOOGLE_TASKS_DEFAULT_LIST_ENDPOINT =
  'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks';
export const DEFAULT_GOOGLE_TASKS_PREFIX = 'Partnerko, kupiti, buy';
export const MAX_SHOPPING_ITEM_NAME_LENGTH = 100;
export const MAX_IMPORTED_TASK_IDS = 200;

export function buildGoogleTasksListTasksEndpoint(listId: string): string {
  return `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(listId)}/tasks`;
}

export type GoogleTasksFilterMode = 'all' | 'prefix';

export interface RemoteGoogleTaskList {
  id: string;
  title: string;
}

export interface GoogleTasksImportConfig {
  enabled: boolean;
  accountEmail: string;
  filterMode: GoogleTasksFilterMode;
  prefix: string;
  targetListId: string;
  splitMultiItems: boolean;
  lastImportedAt: string | null;
  lastImportedCount: number;
}

export interface ImportedGoogleTaskRecord {
  taskId: string;
  importedAt: string;
}

export interface RemoteGoogleTask {
  id: string;
  title: string;
  status: string;
  updated?: string;
}

const CYRILLIC_TO_LATIN: Record<string, string> = {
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
  ё: 'e',
  й: 'j',
  щ: 'sc',
  ы: 'y',
  э: 'e',
  ю: 'ju',
  я: 'ja',
  ь: '',
  ъ: '',
};

const LATIN_DIGRAPH_FOLD: Record<string, string> = {
  đ: 'dj',
  Đ: 'dj',
};

function foldCharForMatch(char: string): string {
  const lower = char.toLocaleLowerCase();
  if (Object.prototype.hasOwnProperty.call(CYRILLIC_TO_LATIN, lower)) {
    return CYRILLIC_TO_LATIN[lower]!;
  }
  if (Object.prototype.hasOwnProperty.call(LATIN_DIGRAPH_FOLD, char)) {
    return LATIN_DIGRAPH_FOLD[char]!;
  }
  return lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Folds Serbian Cyrillic, Latin diacritics (including đ -> dj), and case for fuzzy prefix matching.
 */
export function normalizeForPrefixMatch(text: string): string {
  let result = '';
  for (const char of text) {
    result += foldCharForMatch(char);
  }
  return result.replace(/\s+/g, ' ').trim();
}

/**
 * Builds a normalized string while tracking the original character offset for each normalized character,
 * allowing safe slicing back into the original string without altering user casing or script.
 */
function normalizeWithOffsets(text: string): {
  normalized: string;
  starts: number[];
  ends: number[];
} {
  let normalized = '';
  const starts: number[] = [];
  const ends: number[] = [];

  let offset = 0;
  for (const char of text) {
    const folded = foldCharForMatch(char);
    const charLength = char.length;
    for (let i = 0; i < folded.length; i += 1) {
      normalized += folded[i];
      starts.push(offset);
      ends.push(offset + charLength);
    }
    offset += charLength;
  }

  return { normalized, starts, ends };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Splits a raw comma/semicolon/newline-separated prefix list, trims entries, and deduplicates
 * by normalized match form while preserving the user's original spelling.
 */
export function parsePrefixes(rawPrefix: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of rawPrefix.split(/[,;\n]+/)) {
    const trimmed = part.trim();
    if (!trimmed) {
      continue;
    }
    const normalized = normalizeForPrefixMatch(trimmed);
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    result.push(trimmed);
  }

  return result;
}

function stripEdgePunctuation(value: string): string {
  return value
    .replace(/^[\s:,\-–—•*]+/u, '')
    .replace(/[\s:,\-–—]+$/u, '')
    .trim();
}

function isLeadingBoundaryChar(char: string | undefined): boolean {
  if (!char) {
    return false;
  }
  return /[\s:,\-–—]/u.test(char);
}

/**
 * Returns true when a Google Tasks list title itself matches one of the configured prefixes
 * (e.g. a list named "Partnerko" or "Partnerko list" / "Partnerko lista").
 */
export function doesTaskListTitleMatchPrefix(listTitle: string, rawPrefix: string): boolean {
  const normalizedTitle = normalizeForPrefixMatch(listTitle);
  if (!normalizedTitle) {
    return false;
  }

  const prefixes = parsePrefixes(rawPrefix);
  for (const prefix of prefixes) {
    const normPrefix = normalizeForPrefixMatch(prefix);
    if (!normPrefix) {
      continue;
    }
    if (
      normalizedTitle === normPrefix ||
      normalizedTitle === `${normPrefix} list` ||
      normalizedTitle === `${normPrefix} lista` ||
      normalizedTitle === `${normPrefix} spisak`
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Extracts the shopping item text from a Google Task title according to the configured filter mode.
 * Returns null if the task does not match or leaves an empty body after stripping the prefix.
 */
export function extractShoppingBodyFromTaskTitle(
  title: string,
  filterMode: GoogleTasksFilterMode,
  rawPrefix: string,
): string | null {
  const cleaned = title.trim().replace(/^[\s•\-*–—]+/u, '').trim();
  if (!cleaned) {
    return null;
  }

  if (filterMode === 'all') {
    return cleaned;
  }

  const prefixes = parsePrefixes(rawPrefix);
  if (prefixes.length === 0) {
    return null;
  }

  const { normalized, starts, ends } = normalizeWithOffsets(cleaned);

  // Allow optional leading voice command verb before a prefix (e.g. "Add Partnerko: Jaja", "Dodaj kupiti mleko").
  let leadingStartIndex = 0;
  const leadingVerbMatch = /^(?:add|dodaj)\s+/i.exec(normalized);
  if (leadingVerbMatch) {
    leadingStartIndex = leadingVerbMatch[0].length;
  }
  const normalizedForLeading = normalized.slice(leadingStartIndex);

  for (const prefix of prefixes) {
    const normPrefix = normalizeForPrefixMatch(prefix);
    if (!normPrefix) {
      continue;
    }

    // 1. Leading prefix: e.g. "Partnerko: milk and eggs", "Add Partnerko: Jaja", "Kupiti mleko i hleb"
    if (normalizedForLeading.startsWith(normPrefix)) {
      const nextNormalizedIndex = leadingStartIndex + normPrefix.length;
      if (nextNormalizedIndex >= normalized.length) {
        return null;
      }
      const nextOrigOffset = ends[nextNormalizedIndex - 1] ?? cleaned.length;
      const nextOrigChar = cleaned[nextOrigOffset];
      if (isLeadingBoundaryChar(nextOrigChar)) {
        const body = stripEdgePunctuation(cleaned.slice(nextOrigOffset));
        return body.length > 0 ? body : null;
      }
    }

    // 2. Trailing list phrase: e.g. "milk to my Partnerko list", "mleko na Partnerko listu"
    const escapedPrefix = escapeRegExp(normPrefix);
    const trailingPattern = new RegExp(
      `\\s+(?:to\\s+(?:my\\s+)?|in\\s+(?:my\\s+)?|on\\s+(?:my\\s+)?|na\\s+(?:moju\\s+)?|u\\s+(?:moju\\s+)?)${escapedPrefix}(?:\\s+(?:list|listu|spisak))?[\\s.,;:!]*$`,
      'i',
    );
    const trailingMatch = trailingPattern.exec(normalized);
    if (trailingMatch && trailingMatch.index > 0) {
      const origCutOffset = starts[trailingMatch.index] ?? cleaned.length;
      const body = stripEdgePunctuation(cleaned.slice(0, origCutOffset));
      return body.length > 0 ? body : null;
    }
  }

  return null;
}

function formatItemName(raw: string): string | null {
  const collapsed = raw
    .replace(/^[\s•\-*.:,]+/u, '')
    .replace(/[\s•\-*.:,]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!collapsed) {
    return null;
  }

  const capped = collapsed.slice(0, MAX_SHOPPING_ITEM_NAME_LENGTH).trim();
  if (!capped) {
    return null;
  }

  const chars = Array.from(capped);
  const first = chars[0];
  if (!first) {
    return null;
  }

  const upperFirst = first.toLocaleUpperCase();
  const lowerFirst = first.toLocaleLowerCase();
  if (first === lowerFirst && first !== upperFirst) {
    return upperFirst + chars.slice(1).join('');
  }

  return capped;
}

/**
 * Splits a shopping phrase into clean, capped, deduplicated shopping item names.
 * When splitMultiItems is false, returns the whole formatted phrase as a single item.
 */
export function splitShoppingItems(body: string, splitMultiItems: boolean): string[] {
  const trimmed = body.trim();
  if (!trimmed) {
    return [];
  }

  if (!splitMultiItems) {
    const single = formatItemName(trimmed);
    return single ? [single] : [];
  }

  const segments: string[] = [];
  for (const commaPart of trimmed.split(/[,;\n]+/)) {
    const subParts = commaPart.split(/(?:^|(?<=[\s,]))(?:and|i|и)(?=(?:[\s,]|$))/giu);
    segments.push(...subParts);
  }

  const seen = new Set<string>();
  const items: string[] = [];
  for (const segment of segments) {
    const formatted = formatItemName(segment);
    if (!formatted) {
      continue;
    }
    const key = formatted.toLocaleLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    items.push(formatted);
  }

  return items;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parses a Google Tasks tasklists.list JSON payload into usable list metadata.
 */
export function parseGoogleTaskListsResponse(payload: unknown): RemoteGoogleTaskList[] {
  if (!isRecord(payload)) {
    return [];
  }

  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const lists: RemoteGoogleTaskList[] = [];
  for (const raw of rawItems) {
    if (!isRecord(raw)) {
      continue;
    }
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
    if (!id) {
      continue;
    }
    lists.push({ id, title });
  }

  return lists;
}

/**
 * Parses a Google Tasks tasks.list JSON payload into open, visible, non-deleted tasks.
 */
export function parseGoogleTasksListResponse(payload: unknown): {
  items: RemoteGoogleTask[];
  nextPageToken: string | null;
} {
  if (!isRecord(payload)) {
    throw new Error('Google Tasks returned an invalid response.');
  }

  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const items: RemoteGoogleTask[] = [];

  for (const raw of rawItems) {
    if (!isRecord(raw)) {
      continue;
    }
    if (raw.deleted === true || raw.hidden === true) {
      continue;
    }
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
    const status = typeof raw.status === 'string' ? raw.status.trim() : '';
    if (!id || !title || status === 'completed') {
      continue;
    }
    items.push({
      id,
      title,
      status,
      ...(typeof raw.updated === 'string' ? { updated: raw.updated } : {}),
    });
  }

  const nextPageToken =
    typeof payload.nextPageToken === 'string' && payload.nextPageToken.trim()
      ? payload.nextPageToken.trim()
      : null;

  return { items, nextPageToken };
}

/**
 * Converts a Google Tasks HTTP error into an actionable message for users and developers.
 */
export function formatGoogleTasksApiError(status: number, payload: unknown): string {
  let message = '';
  let reasons: string[] = [];

  if (isRecord(payload) && isRecord(payload.error)) {
    const err = payload.error;
    if (typeof err.message === 'string') {
      message = err.message.trim();
    }
    if (Array.isArray(err.errors)) {
      reasons = err.errors
        .map((entry) => (isRecord(entry) && typeof entry.reason === 'string' ? entry.reason : ''))
        .filter(Boolean);
    }
    if (Array.isArray(err.details)) {
      for (const detail of err.details) {
        if (isRecord(detail) && typeof detail.reason === 'string') {
          reasons.push(detail.reason);
        }
      }
    }
  }

  const lowerMessage = message.toLowerCase();
  const isApiDisabled =
    reasons.includes('accessNotConfigured') ||
    reasons.includes('SERVICE_DISABLED') ||
    lowerMessage.includes('has not been used') ||
    lowerMessage.includes('tasks api has not been') ||
    (status === 403 && lowerMessage.includes('disabled'));

  if (isApiDisabled) {
    return 'Google Tasks API is disabled in Google Cloud Console. Enable it for this project, then try again.';
  }

  const isScopeIssue =
    reasons.includes('insufficientPermissions') ||
    reasons.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT') ||
    lowerMessage.includes('insufficient authentication scopes');

  if (status === 401 || (status === 403 && isScopeIssue)) {
    return 'Google Tasks access expired or is missing. Reconnect Google Tasks in Settings.';
  }

  if (message) {
    return `Google Tasks request failed (HTTP ${status}): ${message}`;
  }

  return `Google Tasks request failed (HTTP ${status}).`;
}

/**
 * Keeps only the most recent unique imported Google Task IDs to bound app_settings size.
 */
export function pruneImportedTaskIds(
  records: ImportedGoogleTaskRecord[],
  max = MAX_IMPORTED_TASK_IDS,
): ImportedGoogleTaskRecord[] {
  const byId = new Map<string, ImportedGoogleTaskRecord>();
  for (const record of records) {
    if (!record.taskId) {
      continue;
    }
    const existing = byId.get(record.taskId);
    if (!existing || record.importedAt >= existing.importedAt) {
      byId.set(record.taskId, record);
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => b.importedAt.localeCompare(a.importedAt))
    .slice(0, Math.max(0, max));
}
