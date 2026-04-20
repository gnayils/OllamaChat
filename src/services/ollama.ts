// Ollama API Base URL - can be overridden by passing hostUrl parameter
const DEFAULT_OLLAMA_BASE_URL = 'http://localhost:11434';

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  images?: string[];
  name?: string;
  tool_calls?: ToolCall[];
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  stream?: boolean;
  think?: boolean | 'low' | 'medium' | 'high';
  tools?: Tool[];
}

export interface ChatResponse {
  model: string;
  created_at: string;
  message: ChatMessage & { thinking?: string; tool_calls?: ToolCall[] };
  done: boolean;
}

import type { Tool, ToolCall } from '../types';

/**
 * Fetch available models from Ollama
 */
export async function fetchModels(hostUrl?: string): Promise<Array<{ name: string; model: string; modified_at: string; size: number; digest: string; details: any }>> {
  const baseUrl = hostUrl || DEFAULT_OLLAMA_BASE_URL;
  try {
    const response = await fetch(`${baseUrl}/api/tags`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch models: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    return data.models || [];
  } catch (error) {
    console.error('Error fetching models:', error);
    throw error;
  }
}

/**
 * Send chat message to Ollama with streaming support
 */
export async function* chatStream(
  request: ChatRequest,
  hostUrl?: string
): AsyncGenerator<ChatResponse, void, unknown> {
  const baseUrl = hostUrl || DEFAULT_OLLAMA_BASE_URL;
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ...request,
      stream: true,
    }),
  });

  if (!response.ok) {
    throw new Error(`Chat request failed: ${response.status} ${response.statusText}`);
  }

  if (!response.body) {
    throw new Error('No response body');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  try {
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();

      if (done) {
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
            console.error('Error parsing JSON:', e, line);
          }
        }
      }
    }

    // Process any remaining buffer
    if (buffer.trim()) {
      try {
        const parsed = JSON.parse(buffer);
        yield parsed;
      } catch (e) {
        console.error('Error parsing final buffer:', e);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Send chat message to Ollama without streaming
 */
export async function chat(request: ChatRequest, hostUrl?: string): Promise<ChatResponse> {
  const baseUrl = hostUrl || DEFAULT_OLLAMA_BASE_URL;
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ...request,
      stream: false,
    }),
  });

  if (!response.ok) {
    throw new Error(`Chat request failed: ${response.status} ${response.statusText}`);
  }

  return await response.json();
}

/**
 * Check if Ollama service is available
 */
export async function checkOllamaConnection(hostUrl?: string): Promise<boolean> {
  const baseUrl = hostUrl || DEFAULT_OLLAMA_BASE_URL;
  
  // Create a timeout promise
  const timeout = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('Connection timeout (5s)')),
    5000);
  });
  
  try {
    // Race between the fetch and the timeout
    const response = await Promise.race([
      fetch(`${baseUrl}/api/tags`, {
        method: 'GET',
      }),
      timeout,
    ]);
    
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Get model details and check if it supports images
 */
export async function getModelCapabilities(modelName: string, hostUrl?: string): Promise<{
  supportsImages: boolean;
  supportsTools: boolean;
  supportsThinking: boolean;
  template?: string;
}> {
  const baseUrl = hostUrl || DEFAULT_OLLAMA_BASE_URL;
  console.log('getModelCapabilities called with:', { modelName, hostUrl, baseUrl });
  try {
    const response = await fetch(`${baseUrl}/api/show`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: modelName,
      }),
    });

    console.log('Response status:', response.status);

    if (!response.ok) {
      throw new Error(`Failed to fetch model details: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    console.log('Model data received:', { 
      capabilities: data.capabilities,
      hasTemplate: !!data.template 
    });
    
    // Check if model supports images by looking at the capabilities array
    const capabilities = data.capabilities || [];
    const supportsImages = capabilities.includes('vision');
    
    // Check if model supports tools by looking at capabilities or template
    const supportsTools = capabilities.includes('tools') || 
                         (data.template && data.template.includes('tools')) ||
                         checkToolSupportByModelName(modelName);

    // Check if model supports thinking by looking at capabilities array
    const supportsThinking = capabilities.includes('thinking') || 
                            checkThinkingSupportByModelName(modelName);

    console.log('Final capabilities:', { supportsImages, supportsTools, supportsThinking });

    return {
      supportsImages,
      supportsTools,
      supportsThinking,
    };
  } catch (error) {
    console.error('Error fetching model capabilities:', error);
    return {
      supportsImages: false,
      supportsTools: false,
      supportsThinking: false,
    };
  }
}

/**
 * Check if model supports tools based on known tool-capable models
 */
function checkToolSupportByModelName(modelName: string): boolean {
  const toolCapableModels = [
    'llama3.1', 'llama3.2', 'llama3.3',
    'qwen2', 'qwen2.5',
    'mistral', 'mistral-nemo',
    'command-r', 'command-r-plus',
    'firefunction-v2',
    'granite3',
    'athene-v2',
    'openthinker',
    'smallthinker',
    'phi4',
    'nemotron',
    'hermes3',
    'gemma3', 'gemma4', 'gemm4',
    'deepseek',
    'glm4',
    'mistral-large',
    'codestral',
  ];
  
  const lowerModelName = modelName.toLowerCase();
  return toolCapableModels.some(model => lowerModelName.includes(model));
}

/**
 * Check if model supports thinking based on known thinking-capable models
 */
function checkThinkingSupportByModelName(modelName: string): boolean {
  const thinkingCapableModels = [
    'deepseek-r1',
    'qwen2.5-coder', 'qwq', 'qwq-32b',
    'openthinker',
    'smallthinker',
    'thinking',
  ];
  
  const lowerModelName = modelName.toLowerCase();
  return thinkingCapableModels.some(model => lowerModelName.includes(model));
}
