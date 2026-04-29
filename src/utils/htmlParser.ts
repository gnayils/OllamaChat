/**
 * HTML Parser Utilities
 */

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

/**
 * Clean HTML entities and tags from text
 * 
 * @param text - HTML text to clean
 * @returns Cleaned plain text
 */
export function cleanHtmlText(text?: string): string {
  if (!text) return '';
  
  return text
    .replace(/<[^>]+>/g, '') // Remove HTML tags
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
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
  
  // DuckDuckGo result selectors
  const resultRegex = /<div class="result[^"]*"[^>]*>([\s\S]*?)<div class="clear"><\/div>/g;
  const titleRegex = /<a[^>]*class="result__a"[^>]*>([\s\S]*?)<\/a>/i;
  const urlRegex = /<a[^>]*class="result__url"[^>]*>([\s\S]*?)<\/a>/i;
  // Snippet can be in <a> or other elements with result__snippet class
  const snippetRegex = /class="result__snippet[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>/i;
  
  let match;
  let count = 0;
  
  while ((match = resultRegex.exec(html)) !== null && count < maxResults) {
    const resultHtml = match[1];
    
    const titleMatch = resultHtml.match(titleRegex);
    const urlMatch = resultHtml.match(urlRegex);
    const snippetMatch = resultHtml.match(snippetRegex);
    
    if (titleMatch) {
      const title = cleanHtmlText(titleMatch[1]);
      const url = urlMatch ? cleanHtmlText(urlMatch[1]) : '';
      const snippet = snippetMatch ? cleanHtmlText(snippetMatch[1]) : '';
      
      console.log(`[HTML Parser] Parsed result ${count + 1}:`, { 
        title, 
        url, 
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
  
  console.log(`[HTML Parser] Total results parsed: ${results.length}`);
  return results;
}
