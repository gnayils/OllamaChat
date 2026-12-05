/**
 * HTML Parser Utilities
 */

import type { SearchResult } from '../types';
import { cleanHtmlText } from './htmlText';
import { normalizeResultUrl } from './searchUrl';
import { logger } from './logger';

export { cleanHtmlText } from './htmlText';

/**
 * Parse Bing search results from HTML
 * 
 * @param html - HTML content from Bing search
 * @param maxResults - Maximum number of results to extract
 * @returns Array of search results
 */
export function parseBingResults(html: string, maxResults: number): SearchResult[] {
  const results: SearchResult[] = [];
  
  logger.log(`[HTML Parser] Bing HTML length: ${html.length}`);
  
  // Bing result selectors - updated to be more flexible
  const resultRegex = /<li[^>]*class="[^"]*b_algo[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
  const titleRegex = /<h2[^>]*><a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a><\/h2>/i;
  // More flexible snippet regex to handle various Bing class structures
  const snippetRegex = /<(?:p|div)[^>]*class="[^"]*(?:b_caption|b_lineclamp|b_snippet|b_vlist)[^"]*"[^>]*>([\s\S]*?)<\/(?:p|div)>/i;
  
  let match;
  let count = 0;
  
  while ((match = resultRegex.exec(html)) !== null && count < maxResults) {
    const resultHtml = match[1];
    
    const titleMatch = resultHtml.match(titleRegex);
    const snippetMatch = resultHtml.match(snippetRegex);
    
    if (titleMatch) {
      const url = normalizeResultUrl(titleMatch[1], 'bing');
      if (!url || results.some((result) => result.url === url)) continue;

      const title = cleanHtmlText(titleMatch[2]);
      
      // Extract snippet with multiple fallback strategies
      let snippet = '';
      
      if (snippetMatch) {
        snippet = cleanHtmlText(snippetMatch[1]);
        logger.log(`[HTML Parser] Bing snippet found via class match`);
      } else {
        // Fallback 1: Look for any <p> tag in the result
        const pMatch = resultHtml.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
        if (pMatch) {
          snippet = cleanHtmlText(pMatch[1]);
          logger.log(`[HTML Parser] Bing snippet found via <p> fallback`);
        } else {
          // Fallback 2: Look for any <div> with text content
          const divMatch = resultHtml.match(/<div[^>]*>([\s\S]{20,}?)<\/div>/i);
          if (divMatch) {
            const text = cleanHtmlText(divMatch[1]);
            if (text.length > 10) {
              snippet = text;
              logger.log(`[HTML Parser] Bing snippet found via <div> fallback`);
            }
          }
        }
      }
      
      logger.log(`[HTML Parser] Parsed Bing result ${count + 1}:`, { 
        title, 
        url, 
        snippet,
        snippetLength: snippet.length 
      });
      
      results.push({
        title,
        url,
        snippet,
      });
      count++;
    }
  }
  
  logger.log(`[HTML Parser] Total Bing results parsed: ${results.length}`);
  return results;
}

/**
 * Parse DuckDuckGo search results from HTML
 * 
 * @param html - HTML content from DuckDuckGo search
 * @param maxResults - Maximum number of results to extract
 * @returns Array of search results
 */
export function parseDuckDuckGoResults(html: string, maxResults: number): SearchResult[] {
  const results: SearchResult[] = [];
  
  logger.log(`[HTML Parser] DDG HTML length: ${html.length}`);
  
  // DuckDuckGo result selectors - updated for flexibility
  const resultRegex = /<div[^>]*class="[^"]*result[^"]*"[^>]*>([\s\S]*?)(?:<div class="clear"><\/div>|$)/g;
  const titleRegex = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*>([\s\S]*?)<\/a>/i;
  const urlRegex = /<a[^>]*class="[^"]*result__url[^"]*"[^>]*>([\s\S]*?)<\/a>/i;
  const hrefRegex = /\bhref=["']([^"']+)["']/i;
  // More flexible snippet regex - DDG sometimes wraps snippet in <a>, sometimes in other tags
  const snippetRegex = /<(?:a|div|p)[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|p)>/i;
  
  let match;
  let count = 0;
  
  while ((match = resultRegex.exec(html)) !== null && count < maxResults) {
    const resultHtml = match[1];
    
    const titleMatch = resultHtml.match(titleRegex);
    const urlMatch = resultHtml.match(urlRegex);
    const snippetMatch = resultHtml.match(snippetRegex);
    
    if (titleMatch) {
      const title = cleanHtmlText(titleMatch[1]);
      const hrefMatch = titleMatch[0].match(hrefRegex);
      const displayUrl = urlMatch ? cleanHtmlText(urlMatch[1]) : '';
      const url = normalizeResultUrl(hrefMatch?.[1] ?? displayUrl, 'duckduckgo');
      if (!url || results.some((result) => result.url === url)) continue;

      // Extract snippet with multiple fallback strategies
      let snippet = '';
      
      if (snippetMatch) {
        snippet = cleanHtmlText(snippetMatch[1]);
        logger.log(`[HTML Parser] DDG snippet found via class match`);
      } else {
        // Fallback 1: Look for any <p> tag in the result
        const pMatch = resultHtml.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
        if (pMatch) {
          snippet = cleanHtmlText(pMatch[1]);
          logger.log(`[HTML Parser] DDG snippet found via <p> fallback`);
        } else {
          // Fallback 2: Extract text content directly (more aggressive)
          const textMatch = resultHtml.match(/>[^<]{30,}</);
          if (textMatch) {
            snippet = cleanHtmlText(textMatch[1]);
            logger.log(`[HTML Parser] DDG snippet found via text fallback`);
          }
        }
      }
      
      logger.log(`[HTML Parser] Parsed DDG result ${count + 1}:`, { 
        title, 
        url, 
        snippet,
        snippetLength: snippet.length 
      });
      
      results.push({
        title,
        url,
        snippet,
      });
      count++;
    }
  }
  
  logger.log(`[HTML Parser] Total DDG results parsed: ${results.length}`);
  return results;
}
