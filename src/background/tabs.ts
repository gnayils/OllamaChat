/**
 * Tab queries and page-text extraction.
 *
 * The service worker owns `chrome.tabs` / `chrome.scripting`, but the rules for
 * which tabs are listable and how a page is reduced to text are domain logic,
 * not routing: they live here so the message router stays a dispatcher.
 */

import { NON_WEB_PROTOCOLS, TAB_CONTENT_MAX_CHARS } from '../constants/tabs';
import { errorMessage } from '../utils/errors';
import type { TabInfo } from '../types';
import type { TabContentResponse } from '../shared/messaging';

export async function listTabs(filter?: string): Promise<TabInfo[]> {
  const tabs = await chrome.tabs.query({});

  const listable = tabs
    .filter((tab) => tab.id && tab.title && tab.url)
    .filter((tab) => !NON_WEB_PROTOCOLS.some((protocol) => tab.url!.startsWith(protocol)))
    .map((tab) => ({
      id: tab.id!,
      title: tab.title!,
      url: tab.url!,
      favIconUrl: tab.favIconUrl,
    }));

  if (!filter) return listable;

  const needle = filter.toLowerCase();
  return listable.filter(
    (tab) => tab.title.toLowerCase().includes(needle) || tab.url.toLowerCase().includes(needle)
  );
}

/**
 * Reduce the target page to plain text.
 *
 * Steps, in order: clone the body (never touch the live page), drop non-visual
 * and interactive elements, drop hidden elements, strip attributes and
 * comments, remove empty wrappers, then flatten to text and decode entities.
 */
export async function extractTabContent(tabId: number): Promise<TabContentResponse> {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      args: [TAB_CONTENT_MAX_CHARS],
      func: (maxChars: number) => {
        const bodyClone = document.body.cloneNode(true) as HTMLElement;

        const elementsToRemove = bodyClone.querySelectorAll(
          'script, style, noscript, iframe, svg, canvas, object, embed, img, ' +
            'nav, footer, aside, header:not(article header), .sidebar, .navigation, .menu, .toolbar'
        );
        elementsToRemove.forEach((el) => el.remove());

        const formElements = bodyClone.querySelectorAll('form, button, input, select, textarea');
        formElements.forEach((el) => el.remove());

        const allElements = bodyClone.querySelectorAll('*');
        allElements.forEach((el) => {
          const computedStyle = window.getComputedStyle(el);
          if (computedStyle.display === 'none' || computedStyle.visibility === 'hidden') {
            el.remove();
          }
        });

        const remainingElements = bodyClone.querySelectorAll('*');
        remainingElements.forEach((el) => {
          while (el.attributes.length > 0) {
            el.removeAttribute(el.attributes[0].name);
          }
        });

        const walker = document.createTreeWalker(bodyClone, NodeFilter.SHOW_COMMENT, null);
        const commentsToRemove: Comment[] = [];
        let commentNode = walker.nextNode() as Comment | null;
        while (commentNode) {
          commentsToRemove.push(commentNode);
          commentNode = walker.nextNode() as Comment | null;
        }
        commentsToRemove.forEach((comment) => comment.parentNode?.removeChild(comment));

        // Nested empty wrappers need repeated passes; stop as soon as one pass
        // removes nothing.
        const voidElements = ['br', 'hr', 'img', 'input', 'meta', 'link'];
        for (let iteration = 0; iteration < 5; iteration++) {
          const elements = Array.from(bodyClone.querySelectorAll('*'));
          let removedCount = 0;

          elements.forEach((el) => {
            if (voidElements.includes(el.tagName.toLowerCase())) return;

            const hasText = (el.textContent?.trim() ?? '').length > 0;
            if (!hasText && el.children.length === 0) {
              el.parentNode?.removeChild(el);
              removedCount++;
            }
          });

          if (removedCount === 0) break;
        }

        const textContent = bodyClone.innerHTML.replace(/<[^>]*>/g, ' ');

        const textarea = document.createElement('textarea');
        textarea.innerHTML = textContent;
        const decodedText = textarea.value;

        const cleanedText = decodedText.replace(/\s{2,}/g, '\n').trim();

        return {
          title: document.title,
          url: window.location.href,
          content: cleanedText.substring(0, maxChars),
        };
      },
    });

    const result = results?.[0]?.result;
    if (result) return result;

    throw new Error('Failed to extract tab content');
  } catch (error) {
    const message = errorMessage(error, 'Unknown error');
    throw new Error(`Failed to extract tab content: ${message}`);
  }
}
