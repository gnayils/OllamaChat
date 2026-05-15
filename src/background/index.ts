/**
 * Background Service Worker
 * Main entry point for the Chrome extension background script
 */

import { DNR_RULES } from '../constants/dnr';
import { setupMessageRouter } from './messageRouter';
import { logger } from '../utils/logger';

/**
 * Setup declarative net request rules to remove Origin and Referer headers
 * for Ollama requests to bypass 403 Forbidden errors
 */
function setupOllamaRules(): void {
  chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: DNR_RULES.REMOVE_RULE_IDS,
    addRules: [
      {
        id: DNR_RULES.OLLAMA_RULE_ID,
        priority: 1,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "Origin", operation: "remove" },
            { header: "Referer", operation: "remove" }
          ]
        },
        condition: {
          // Matches any request to Ollama's API path regardless of host or port
          urlFilter: "/api/",
          resourceTypes: ["xmlhttprequest", "other"]
        }
      }
    ]
  }).catch((err: unknown) => logger.error('[Background] Failed to setup Ollama rules:', err));
}

/**
 * Setup extension action click handler
 * Opens the extension page in a new tab when clicked
 */
function setupActionHandler(): void {
  chrome.action.onClicked.addListener((_tab) => {
    chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
  });
}

// Initialize background service worker
logger.log('[Background] Service worker starting...');

// Setup rules immediately when service worker starts
setupOllamaRules();

// Also setup on install/update
chrome.runtime.onInstalled.addListener(() => {
  logger.log('[Background] Extension installed/updated');
  setupOllamaRules();
});

// And on browser startup
chrome.runtime.onStartup.addListener(() => {
  logger.log('[Background] Browser startup');
  setupOllamaRules();
});

// Setup action click handler
setupActionHandler();

// Setup message router for handling API calls
setupMessageRouter();

logger.log('[Background] Service worker initialized successfully');
