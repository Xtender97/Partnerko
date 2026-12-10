import type { Language } from '@/constants/translations';
import { formatTaskDateTime } from '@/utils/tasks';

const MAX_AUTHOR_NAME_LENGTH = 40;

export function normalizeAuthorName(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const collapsed = value.trim().replace(/\s+/g, ' ');
  if (!collapsed) {
    return null;
  }

  return collapsed.slice(0, MAX_AUTHOR_NAME_LENGTH).trim() || null;
}

export function deriveDisplayNameFromEmail(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) {
    return null;
  }

  const atIndex = trimmed.indexOf('@');
  const localPart = (atIndex > 0 ? trimmed.slice(0, atIndex) : trimmed).trim();
  const segments = localPart.split(/[._+-]+/).filter((segment) => segment.length > 0);
  const rawName = segments[0] ?? (localPart || trimmed);
  const capitalized = rawName.charAt(0).toUpperCase() + rawName.slice(1);
  return normalizeAuthorName(capitalized);
}

export function formatCreatedMeta(
  createdBy: string | null,
  createdAt: string,
  language: Language,
  labels: {
    today: string;
    tomorrow: string;
    yesterday: string;
    addedPrefix: string;
  },
  now = new Date(),
): string {
  const formattedDate = formatTaskDateTime(createdAt, language, labels, {
    includeTime: true,
    now,
  });
  const author = normalizeAuthorName(createdBy);

  if (author && formattedDate) {
    return `${author} · ${formattedDate}`;
  }
  if (author) {
    return author;
  }
  if (formattedDate) {
    return `${labels.addedPrefix} ${formattedDate}`;
  }
  return '';
}
