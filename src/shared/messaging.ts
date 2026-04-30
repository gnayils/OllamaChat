/**
 * Chrome Extension Message Helpers
 * Standardized messaging patterns for background/content script communication
 */

/**
 * Send a message to the background service worker with proper error handling
 */
export function sendMessageToBackground<TRequest, TResponse>(
  message: TRequest
): Promise<TResponse> {
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      reject(new Error('Message to background timed out'));
    }, 30000); // 30 second timeout

    try {
      chrome.runtime.sendMessage(message, (response: TResponse) => {
        clearTimeout(timeoutId);
        
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        
        if (response && typeof response === 'object' && 'error' in response && (response as any).error) {
          reject(new Error((response as any).error));
          return;
        }
        
        resolve(response);
      });
    } catch (error) {
      clearTimeout(timeoutId);
      reject(error);
    }
  });
}

/**
 * Send streaming error with delivery confirmation
 */
export async function sendStreamMessage(
  message: any
): Promise<void> {
  await chrome.runtime.sendMessage(message).then(() => {
    console.log('[Stream] Message delivered successfully');
  }).catch(err => {
    console.error('[Stream] Failed to send message:', err);
  });
}
