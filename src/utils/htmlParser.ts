/**
 * HTML Parser Utilities
 */

import type { SearchResult } from '../types';
import { logger } from './logger';

/**
 * HTML entity map for common named entities
 */
const HTML_ENTITIES: Record<string, string> = {
  // Spacing entities
  '&nbsp;': '\u00A0',
  '&ensp;': '\u2002',
  '&emsp;': '\u2003',
  '&thinsp;': '\u2009',
  
  // Basic entities
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  
  // Punctuation and symbols
  '&middot;': '\u00B7',
  '&bull;': '\u2022',
  '&hellip;': '\u2026',
  '&ndash;': '\u2013',
  '&mdash;': '\u2014',
  '&lsquo;': '\u2018',
  '&rsquo;': '\u2019',
  '&ldquo;': '\u201C',
  '&rdquo;': '\u201D',
  '&copy;': '\u00A9',
  '&reg;': '\u00AE',
  '&trade;': '\u2122',
  '&deg;': '\u00B0',
  '&times;': '\u00D7',
  '&divide;': '\u00F7',
  '&plusmn;': '\u00B1',
};

/**
 * Clean HTML entities and tags from text
 * 
 * Handles all HTML entities including:
 * - Named entities (like &ensp;, &amp;, &middot;)
 * - Numeric character references (like &#0183; for middle dot)
 * - Hex character references (like &#x2002; for en-space)
 * 
 * @param text - HTML text to clean
 * @returns Cleaned plain text
 */
export function cleanHtmlText(text?: string): string {
  if (!text) return '';
  
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, code) => {
      const num = Number(code);
      return num > 0 && num < 0x10FFFF ? String.fromCharCode(num) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const num = Number.parseInt(hex, 16);
      return num > 0 && num < 0x10FFFF ? String.fromCharCode(num) : '';
    })
    .replace(/&([a-zA-Z0-9]+);/g, (_, entity) => {
      const fullEntity = `&${entity};`;
      return HTML_ENTITIES[fullEntity] || fullEntity;
    })
    .trim();
}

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
      const url = cleanHtmlText(titleMatch[1]);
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
      // Extract URL from DuckDuckGo result (decode HTML entities)
      const url = urlMatch ? cleanHtmlText(urlMatch[1]) : '';
      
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
