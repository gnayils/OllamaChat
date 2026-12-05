/**
 * Display formatting helpers.
 */

/** Human-readable byte size, e.g. "2.3 KB". Unit is included. */
export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B';

  const units = ['B', 'KB', 'MB', 'GB'];
  const unitIndex = Math.floor(Math.log(bytes) / Math.log(1024));
  const unitValue = bytes / Math.pow(1024, unitIndex);

  return `${Math.round(unitValue * 10) / 10} ${units[unitIndex]}`;
}
