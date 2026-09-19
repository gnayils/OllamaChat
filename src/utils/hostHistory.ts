import { logger } from './logger';

const STORAGE_KEY = 'ollama-chat:host-history';
const MAX_HISTORY_COUNT = 10;

export function getHostHistory(): string[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];

    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
      .slice(0, MAX_HISTORY_COUNT);
  } catch (error) {
    logger.error('Failed to read host history:', error);
    return [];
  }
}

export function addHostToHistory(host: string): string[] {
  const address = host.trim();
  if (!address) return getHostHistory();

  const deduped = getHostHistory().filter(
    (entry) => entry.toLowerCase() !== address.toLowerCase()
  );
  const updated = [address, ...deduped].slice(0, MAX_HISTORY_COUNT);

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch (error) {
    logger.error('Failed to save host history:', error);
  }

  return updated;
}

export function getMostRecentHost(): string | null {
  return getHostHistory()[0] ?? null;
}
