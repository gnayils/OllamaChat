/**
 * Ollama API Client
 * Handles direct API calls to Ollama server
 */

import { OLLAMA_ENDPOINTS } from '../../constants/ollama';
import { TIMEOUTS } from '../../constants/timeouts';
import { ApiError, buildApiUrl, safeFetch } from '../utils';
import { logger } from '../../utils/logger';
import type {
  ChatRequest,
  ChatResponse,
  EmbedRequest,
  EmbedResponse,
  LegacyEmbedRequest,
  LegacyEmbedResponse,
  ModelInfo,
  ModelsResponse,
  PullProgress,
  PullRequest,
  ShowModelResponse,
  ModelCapabilities,
} from '../../types';

/**
 * Fetch available models from Ollama
 */
export async function fetchModels(hostUrl: string, timeoutMs = TIMEOUTS.API_DEFAULT): Promise<ModelInfo[]> {
  const url = buildApiUrl(hostUrl, OLLAMA_ENDPOINTS.MODELS);
  
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  
  try {
    const response = await safeFetch(url, {
      method: 'GET',
      signal: controller.signal,
    });

    const data: ModelsResponse = await response.json();
    return data.models || [];
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Check if Ollama service is available
 */
export async function checkConnection(hostUrl: string): Promise<boolean> {
  const url = buildApiUrl(hostUrl, OLLAMA_ENDPOINTS.MODELS);
  
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TIMEOUTS.CONNECTION_CHECK);
    
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    return response.ok;
  } catch (error) {
    logger.error('[Ollama API] Connection check failed:', error);
    return false;
  }
}

/**
 * Get model capabilities using Ollama API
 * Uses the /api/show endpoint to determine actual model capabilities
 */
export async function getModelCapabilities(
  modelName: string,
  hostUrl: string,
  timeoutMs = TIMEOUTS.API_DEFAULT
): Promise<ModelCapabilities> {
  const url = buildApiUrl(hostUrl, OLLAMA_ENDPOINTS.SHOW_MODEL);
  
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  
  try {
    const response = await safeFetch(url, {
      method: 'POST',
      body: JSON.stringify({ name: modelName }),
      signal: controller.signal,
    });

    const data: ShowModelResponse = await response.json();
    
    // Get capabilities from Ollama API response
    const capabilities = data.capabilities || [];
    const supportsImages = capabilities.includes('vision');
    const supportsTools = capabilities.includes('tools');
    const supportsThinking = capabilities.includes('thinking');
    const supportsEmbedding = capabilities.includes('embedding');
    
    // Extract context length from model_info
    // Look for any field ending with .context_length (model-specific)
    let contextLength: number | undefined;
    if (data.model_info) {
      const contextLengthKey = Object.keys(data.model_info).find(key => 
        key.endsWith('.context_length')
      );
      if (contextLengthKey) {
        contextLength = data.model_info[contextLengthKey] as number;
      }
    }

    logger.log(`[Ollama API] Model capabilities for ${modelName}:`, { 
      supportsImages, 
      supportsTools, 
      supportsThinking,
      supportsEmbedding,
      capabilities,
      contextLength
    });

    return { 
      supportsImages, 
      supportsTools, 
      supportsThinking,
      supportsEmbedding,
      capabilities,
      contextLength
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Pull Ollama's real reason out of a failed response.
 * safeFetch discards the body, which is exactly where Ollama puts
 * {"error":"model 'x' not found"} — so embed and pull do not use safeFetch.
 */
function describeOllamaError(body: string): string | undefined {
  if (!body) return undefined;

  try {
    const parsed = JSON.parse(body) as { error?: string };
    if (typeof parsed.error === 'string' && parsed.error.length > 0) {
      return parsed.error;
    }
  } catch {
    // Not JSON; fall through to the raw-text case.
  }

  const trimmed = body.trim();
  return trimmed.length > 0 && trimmed.length <= 500 ? trimmed : undefined;
}

async function toApiError(response: Response, context: string): Promise<ApiError> {
  let bodyText = '';
  try {
    bodyText = await response.text();
  } catch {
    // Body already consumed or unreadable; the status line is still useful.
  }

  const detail = describeOllamaError(bodyText);
  const message = detail ? `${context}: ${detail}` : `${context}: HTTP ${response.status} ${response.statusText}`;
  return new ApiError(message, response.status, bodyText);
}

/**
 * Reject a malformed embedding response rather than silently indexing part of a
 * document. A short vector array would produce confident answers from the first
 * few pages with no indication the rest is missing.
 */
function parseEmbeddings(data: EmbedResponse, expectedCount: number): number[][] {
  const embeddings = data.embeddings;

  if (!Array.isArray(embeddings) || embeddings.length !== expectedCount) {
    const got = Array.isArray(embeddings) ? embeddings.length : 0;
    throw new Error(`Embedding response returned ${got} vectors for ${expectedCount} inputs`);
  }

  const dimension = embeddings[0]?.length ?? 0;
  if (dimension === 0) {
    throw new Error('Embedding response contained an empty vector');
  }

  for (const vector of embeddings) {
    if (!Array.isArray(vector) || vector.length !== dimension) {
      throw new Error(`Embedding response contained inconsistent vector dimensions (expected ${dimension})`);
    }
  }

  return embeddings;
}

/**
 * Embed a batch of texts via /api/embed.
 *
 * Vectors are returned as plain number[][] so they survive
 * chrome.runtime.sendMessage without depending on typed-array serialization.
 * The caller converts to Float32Array page-side.
 */
export async function embedBatch(
  texts: string[],
  model: string,
  hostUrl: string,
  signal?: AbortSignal,
  timeoutMs: number = TIMEOUTS.EMBED_BATCH
): Promise<number[][]> {
  if (texts.length === 0) {
    return [];
  }

  const url = buildApiUrl(hostUrl, OLLAMA_ENDPOINTS.EMBED);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const propagateAbort = () => controller.abort();

  if (signal?.aborted) {
    controller.abort();
  }
  signal?.addEventListener('abort', propagateAbort, { once: true });

  try {
    // `truncate: false` is the contract: an input that will not fit the model's
    // window must come back as a 400 so the caller can split it, instead of a
    // vector of its first characters that looks like a successful embedding.
    // Measured against a local server, the rejection body is
    // {"error":"the input length exceeds the context length"}; the caller that
    // turns it into two smaller children is embedChildren() in
    // src/services/rag/embedding.ts.
    const request: EmbedRequest = { model, input: texts, truncate: false };
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal: controller.signal,
    });

    if (!response.ok) {
      // Only a 404 means the server predates /api/embed; degrade to the
      // deprecated single-text endpoint rather than failing outright.
      if (response.status === 404) {
        return await embedBatchLegacy(texts, model, hostUrl, controller.signal);
      }
      throw await toApiError(response, 'Embedding request failed');
    }

    const data = (await response.json()) as EmbedResponse;
    return parseEmbeddings(data, texts.length);
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', propagateAbort);
  }
}

/**
 * Fallback for Ollama builds without /api/embed. No batch support, so this is
 * one request per text and inherits the caller's deadline — the ingest layer's
 * adaptive batch halving keeps each request small enough to fit.
 *
 * The deprecated endpoint has no `truncate` field, so the contract cannot be
 * stated here. It survives anyway: measured against a local server, it answers an
 * over-long prompt with HTTP 500 and the same
 * `{"error":"the input length exceeds the context length"}` body, and the
 * page-side recovery in src/services/rag/embedding.ts matches that wording rather
 * than the status.
 */
async function embedBatchLegacy(
  texts: string[],
  model: string,
  hostUrl: string,
  signal: AbortSignal
): Promise<number[][]> {
  const url = buildApiUrl(hostUrl, OLLAMA_ENDPOINTS.EMBED_LEGACY);
  const vectors: number[][] = [];

  for (const text of texts) {
    const request: LegacyEmbedRequest = { model, prompt: text };
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal,
    });

    if (!response.ok) {
      if (response.status === 404) {
        throw new ApiError(
          'This Ollama server does not support embeddings. Update Ollama (needs 0.2.6+).',
          response.status
        );
      }
      throw await toApiError(response, 'Legacy embedding request failed');
    }

    const data = (await response.json()) as LegacyEmbedResponse;
    if (!Array.isArray(data.embedding) || data.embedding.length === 0) {
      throw new Error('Legacy embedding response was missing its vector');
    }
    vectors.push(data.embedding);
  }

  return vectors;
}

/**
 * Embed a single query at retrieval time.
 */
export async function embedOne(
  text: string,
  model: string,
  hostUrl: string,
  signal?: AbortSignal,
  timeoutMs: number = TIMEOUTS.EMBED_QUERY
): Promise<number[]> {
  const [vector] = await embedBatch([text], model, hostUrl, signal, timeoutMs);
  if (!vector) {
    throw new Error('Embedding request returned no vector');
  }
  return vector;
}

export interface PullOptions {
  signal?: AbortSignal;
  onProgress?: (progress: PullProgress) => void;
}

/**
 * Ask the Ollama server to download a model. The extension never transfers
 * weights itself — Ollama fetches them from its own registry and streams
 * NDJSON progress back.
 *
 * Cancelled pulls resume from where they left off, and concurrent pulls share
 * progress, so aborting here costs nothing.
 */
export async function pullModel(
  model: string,
  hostUrl: string,
  options: PullOptions = {}
): Promise<void> {
  const { signal, onProgress } = options;
  const url = buildApiUrl(hostUrl, OLLAMA_ENDPOINTS.PULL);

  // Both fields: current servers read `model`, older builds read `name`.
  const request: PullRequest = { model, name: model, stream: true };
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  });

  if (!response.ok) {
    throw await toApiError(response, `Failed to pull model ${model}`);
  }
  if (!response.body) {
    throw new Error('No response body from Ollama pull');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let succeeded = false;

  try {
    while (!succeeded) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        let progress: PullProgress;
        try {
          progress = JSON.parse(trimmed) as PullProgress;
        } catch (parseError) {
          logger.error('[Ollama API] Failed to parse pull progress:', parseError, trimmed);
          continue;
        }

        if (progress.error) {
          throw new ApiError(progress.error, 0, JSON.stringify(progress));
        }

        onProgress?.(progress);

        if (progress.status === 'success') {
          succeeded = true;
          break;
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  if (!succeeded) {
    throw new Error(`Pulling ${model} ended without reporting success`);
  }
}

/**
 * Send chat request with streaming response
 * Returns a ReadableStream for processing chunks
 */
export async function streamChat(
  request: ChatRequest,
  hostUrl: string,
  signal?: AbortSignal
): Promise<Response> {
  const url = buildApiUrl(hostUrl, OLLAMA_ENDPOINTS.CHAT);

  const response = await fetch(url, {
    method: 'POST',
    body: JSON.stringify({
      ...request,
      stream: true,
    }),
    signal,
  });

  if (!response.ok) {
    const errorText = `${response.status} ${response.statusText}`;
    throw new Error(`Chat request failed: ${errorText}`);
  }

  if (!response.body) {
    throw new Error('No response body from Ollama server');
  }

  return response;
}

/**
 * Process streaming response and yield parsed chunks
 */
export async function* parseStreamChunks(
  response: Response
): AsyncGenerator<ChatResponse, void, unknown> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();

  try {
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        // Process any remaining buffer
        if (buffer.trim()) {
          try {
            const parsed = JSON.parse(buffer);
            yield parsed;
          } catch (e) {
            logger.error('[Ollama API] Error parsing final buffer:', e);
          }
        }
        break;
      }

      buffer += decoder.decode(value, { stream: true });

      // Process complete lines
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.trim()) {
          try {
            const parsed = JSON.parse(line);
            yield parsed;
            
            if (parsed.done) {
              return;
            }
          } catch (e) {
            logger.error('[Ollama API] Error parsing JSON:', e, line);
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
