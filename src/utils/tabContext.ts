/**
 * Tab Context Utilities
 * Functions for formatting, parsing, and injecting tab references into chat messages
 */

import type { TabInfo } from '../shared/messaging';
import type { ChatMessage, ReferencedTab } from '../types';
import { logger } from './logger';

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
 * Format tab information into a readable context string
 */
export function formatTabContext(tab: TabInfo): string {
  return `[Referenced Tab]\nTitle: ${tab.title}\nURL: ${tab.url}`;
}

/**
 * Parse content for tab references and extract tab IDs
 * Returns array of unique tab IDs found in the content
 */
export function parseTabReferences(content: string): number[] {
  const regex = new RegExp(TAB_REFERENCE_PATTERN.source, 'g');
  const matches = [...content.matchAll(regex)];
  const tabIds = matches.map(match => parseInt(match[1], 10));
  // Return unique IDs
  return [...new Set(tabIds)];
}

/**
 * Remove tab reference patterns from content
 * Replaces @{tabId} with empty string
 */
export function removeTabReferences(content: string): string {
  return content.replace(TAB_REFERENCE_PATTERN_GLOBAL, '').trim();
}

/**
 * Build system messages from tab references
 * Creates a system message for each referenced tab with formatted context
 */
export function buildTabContextMessages(
  tabIds: number[],
  availableTabs: TabInfo[]
): ChatMessage[] {
  const messages: ChatMessage[] = [];

  for (const tabId of tabIds) {
    const tab = availableTabs.find(t => t.id === tabId);
    if (tab) {
      messages.push({
        role: 'system',
        content: `The user is referencing this browser tab:\n\n${formatTabContext(tab)}`
      });
    }
  }

  return messages;
}

/**
 * Process user message content:
 * 1. Extract tab references
 * 2. Build system messages for tab contexts
 * 3. Clean user message by removing tab reference patterns
 * 4. Resolve tab IDs to tab details for UI display
 * 
 * Returns object with cleaned content, system messages, and referenced tab details
 */
export function processTabReferences(
  content: string,
  availableTabs: TabInfo[]
): {
  cleanedContent: string;
  systemMessages: ChatMessage[];
  referencedTabs: ReferencedTab[];
} {
  logger.log('[tabContext] Processing content:', content);
  logger.log('[tabContext] Available tabs count:', availableTabs.length);
  logger.log('[tabContext] Available tabs:', availableTabs);
  
  const tabIds = parseTabReferences(content);
  logger.log('[tabContext] Extracted tab IDs:', tabIds);
  
  const systemMessages = buildTabContextMessages(tabIds, availableTabs);
  logger.log('[tabContext] Built system messages:', systemMessages);
  logger.log('[tabContext] System messages count:', systemMessages.length);
  
  const cleanedContent = removeTabReferences(content);
  logger.log('[tabContext] Cleaned content:', cleanedContent);

  // Resolve tab IDs to full tab details for UI display
  const referencedTabs: ReferencedTab[] = tabIds
    .map(tabId => {
      const tab = availableTabs.find(t => t.id === tabId);
      return tab ? { id: tab.id, title: tab.title, url: tab.url } : null;
    })
    .filter((tab): tab is ReferencedTab => tab !== null);

  logger.log('[tabContext] Resolved referenced tabs:', referencedTabs);
  logger.log('[tabContext] Referenced tabs count:', referencedTabs.length);

  return {
    cleanedContent,
    systemMessages,
    referencedTabs
  };
}

/**
 * Check if content contains any tab references
 */
export function hasTabReferences(content: string): boolean {
  // Use a fresh regex instance to avoid lastIndex state issues from .test()
  return new RegExp(TAB_REFERENCE_PATTERN.source).test(content);
}
