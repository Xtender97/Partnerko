import type { Language } from '@/constants/translations';
import type { ShoppingItem } from '@/storage/database';

export const BOUGHT_VISIBLE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface BoughtDateSection {
  dateKey: string;
  label: string;
  items: ShoppingItem[];
}

function toLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDateLabel(
  date: Date,
  dateKey: string,
  todayKey: string,
  yesterdayKey: string,
  language: Language,
  labels: { today: string; yesterday: string },
): string {
  if (dateKey === todayKey) {
    return labels.today;
  }
  if (dateKey === yesterdayKey) {
    return labels.yesterday;
  }

  try {
    const locale = language === 'sr' ? 'sr-Latn-RS' : 'en-US';
    const formatted = new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(date);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  } catch {
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    return `${day}.${month}.`;
  }
}

/**
 * Sorts bought items newest-first, hides items bought more than 7 days ago from the UI,
 * and groups visible items into localized local-calendar date sections.
 */
export function getVisibleBoughtSections(
  items: ShoppingItem[],
  language: Language,
  labels: { today: string; yesterday: string },
  now = new Date(),
): BoughtDateSection[] {
  const nowMs = now.getTime();
  const visibleBought = items
    .map((item) => {
      if (!item.boughtAt) {
        return null;
      }
      const boughtMs = Date.parse(item.boughtAt);
      if (!Number.isFinite(boughtMs) || nowMs - boughtMs > BOUGHT_VISIBLE_WINDOW_MS) {
        return null;
      }
      return { item, boughtMs };
    })
    .filter((entry): entry is { item: ShoppingItem; boughtMs: number } => entry !== null)
    .sort((first, second) => {
      if (first.boughtMs !== second.boughtMs) {
        return second.boughtMs - first.boughtMs;
      }
      const firstUpdated = Date.parse(first.item.updatedAt);
      const secondUpdated = Date.parse(second.item.updatedAt);
      if (Number.isFinite(firstUpdated) && Number.isFinite(secondUpdated) && firstUpdated !== secondUpdated) {
        return secondUpdated - firstUpdated;
      }
      return first.item.id < second.item.id ? -1 : first.item.id > second.item.id ? 1 : 0;
    });

  const todayKey = toLocalDateKey(now);
  const yesterdayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yesterdayKey = toLocalDateKey(yesterdayDate);

  const sections: BoughtDateSection[] = [];
  const sectionsByKey = new Map<string, BoughtDateSection>();

  for (const { item, boughtMs } of visibleBought) {
    const boughtDate = new Date(boughtMs);
    const dateKey = toLocalDateKey(boughtDate);
    let section = sectionsByKey.get(dateKey);
    if (!section) {
      section = {
        dateKey,
        label: formatDateLabel(boughtDate, dateKey, todayKey, yesterdayKey, language, labels),
        items: [],
      };
      sectionsByKey.set(dateKey, section);
      sections.push(section);
    }
    section.items.push(item);
  }

  return sections;
}
