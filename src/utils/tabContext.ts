/**
 * Tab Context Utilities
 * Functions for formatting, parsing, and injecting tab references into chat messages
 */

import type { ReferencedTab, TabInfo } from '../types';

/**
 * Pattern to match tab references in format @{tabId}
 * Note: Don't use global flag here to avoid lastIndex state issues
 */
const TAB_REFERENCE_PATTERN = /@\{(\d+)\}/;

/**
 * Global pattern for replacement operations (needs g flag)
 */
const TAB_REFERENCE_PATTERN_GLOBAL = /@\{(\d+)\}/g;

/**
 * Write tab references in the only syntax the parser recognises. Callers hand
 * over the selected tabs instead of spelling `@{id}` themselves.
 */
export function formatTabReferences(tabs: TabInfo[]): string {
  return tabs.map((tab) => `@{${tab.id}}`).join(' ');
}

/**
 * Parse content for tab references and extract tab IDs.
 * Returns array of unique tab IDs found in the content.
 */
function parseTabReferences(content: string): number[] {
  const regex = new RegExp(TAB_REFERENCE_PATTERN.source, 'g');
  const matches = [...content.matchAll(regex)];
  const tabIds = matches.map(match => parseInt(match[1], 10));
  return [...new Set(tabIds)];
}

/**
 * Remove tab reference patterns from content
 */
function removeTabReferences(content: string): string {
  return content.replace(TAB_REFERENCE_PATTERN_GLOBAL, '').trim();
}

/**
 * Resolve @{tabId} references in the user's message.
 *
 * The tab context message itself is built by `contextProcessor`, which owns the
 * wording sent to the model; this module only parses and resolves.
 */
export function processTabReferences(
  content: string,
  availableTabs: TabInfo[]
): {
  cleanedContent: string;
  referencedTabs: ReferencedTab[];
} {
  const tabIds = parseTabReferences(content);

  const referencedTabs: ReferencedTab[] = tabIds
    .map(tabId => {
      const tab = availableTabs.find(t => t.id === tabId);
      return tab ? { id: tab.id, title: tab.title, url: tab.url } : null;
    })
    .filter((tab): tab is ReferencedTab => tab !== null);

  return {
    cleanedContent: removeTabReferences(content),
    referencedTabs,
  };
}

/**
 * Check if content contains any tab references
 */
export function hasTabReferences(content: string): boolean {
  // Use a fresh regex instance to avoid lastIndex state issues from .test()
  return new RegExp(TAB_REFERENCE_PATTERN.source).test(content);
}
