import { useState } from 'react';
import { fetchModels, checkOllamaConnection } from '../services/ollama';
import type { OllamaModel } from '../types';

interface UseHostConnectionReturn {
  hostUrl: string;
  fullHostUrl: string;
  setHostUrl: (url: string) => void;
  isConnected: boolean;
  isConnecting: boolean;
  connectionError: string | null;
  models: OllamaModel[];
  isLoadingModels: boolean;
  modelsError: string | null;
  connect: () => Promise<void>;
  clearConnectionError: () => void;
}

const DEFAULT_HOST = 'localhost:11434';

export function useHostConnection(): UseHostConnectionReturn {
  const [hostUrl, setHostUrl] = useState<string>(DEFAULT_HOST);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [models, setModels] = useState<OllamaModel[]>([]);
  const [isLoadingModels, setIsLoadingModels] = useState<boolean>(false);
  const modelsError: string | null = null;

  const handleSetHostUrl = (url: string) => {
    setHostUrl(url);
    // Reset connection state when host URL changes
    setIsConnected(false);
    setConnectionError(null);
    setModels([]);
  };

  // Get full URL with protocol for API calls
  const fullHostUrl = `http://${hostUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;

  const connect = async () => {
    if (!hostUrl.trim()) {
      setConnectionError('Please enter a valid host URL');
      return;
    }

    // Normalize URL - remove trailing slashes and protocol prefix
    let normalizedUrl = hostUrl.trim().replace(/\/+$/, '');
    normalizedUrl = normalizedUrl.replace(/^https?:\/\//, '');
    
    // Always use HTTP protocol
    const finalUrl = `http://${normalizedUrl}`;

    try {
      setIsConnecting(true);
      setConnectionError(null);
      setIsLoadingModels(true);

      const isConnected = await checkOllamaConnection(finalUrl);
      
      if (!isConnected) {
        setConnectionError('Failed to connect to Ollama. Please check the host address and ensure Ollama is running.');
        setIsConnected(false);
        setModels([]);
        return;
      }

      setIsConnected(true);
      
      // Load models after successful connection
      const modelsData = await fetchModels(finalUrl);
      setModels(modelsData);
    } catch (err) {
      const errorMessage = err instanceof Error 
        ? err.message 
        : 'Failed to connect to Ollama';
      setConnectionError(errorMessage);
      setIsConnected(false);
      setModels([]);
      console.error('Connection error:', err);
    } finally {
      setIsConnecting(false);
      setIsLoadingModels(false);
    }
  };

  const clearConnectionError = () => {
    setConnectionError(null);
  };

  return {
    hostUrl,
    fullHostUrl,
    setHostUrl: handleSetHostUrl,
    isConnected,
    isConnecting,
    connectionError,
    models,
    isLoadingModels,
    modelsError,
    connect,
    clearConnectionError,
  };
}
