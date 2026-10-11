import { useCallback, useState } from 'react';
import { fetchModels, checkOllamaConnection } from '../services/ollama';
import { normalizeHostUrl } from '../api/utils';
import { requestHostPermission, hasHostPermission } from '../utils/hostPermission';
import { getHostHistory, addHostToHistory, getMostRecentHost } from '../utils/hostHistory';
import type { ModelInfo } from '../types';
import { logger } from '../utils/logger';

interface UseHostConnectionReturn {
  hostUrl: string;
  fullHostUrl: string;
  setHostUrl: (url: string) => void;
  isConnected: boolean;
  isConnecting: boolean;
  connectionError: string | null;
  models: ModelInfo[];
  hostHistory: string[];
  connect: () => Promise<void>;
  /** Re-reads /api/tags without re-running the permission and connection checks. */
  refreshModels: () => Promise<void>;
  clearConnectionError: () => void;
}

const DEFAULT_HOST = 'localhost:11434';

export function useHostConnection(): UseHostConnectionReturn {
  const [hostUrl, setHostUrl] = useState<string>(() => getMostRecentHost() ?? DEFAULT_HOST);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [hostHistory, setHostHistory] = useState<string[]>(() => getHostHistory());

  const handleSetHostUrl = (url: string) => {
    setHostUrl(url);
    // Reset connection state when host URL changes
    setIsConnected(false);
    setConnectionError(null);
    setModels([]);
  };

  // Get full URL with protocol for API calls
  const fullHostUrl = normalizeHostUrl(hostUrl);

  const connect = async () => {
    if (!hostUrl.trim()) {
      setConnectionError('Please enter a valid host URL');
      return;
    }

    try {
      setIsConnecting(true);
      setConnectionError(null);

      // Normalize URL using utility function
      const finalUrl = normalizeHostUrl(hostUrl);

      // Check if we need to request permission for this host
      // Skip permission check for localhost and 127.0.0.1 (already in host_permissions)
      const isLocalhost = finalUrl.includes('localhost') || finalUrl.includes('127.0.0.1');
      
      if (!isLocalhost) {
        const hasPermission = await hasHostPermission(finalUrl);
        
        if (!hasPermission) {
          logger.log('[useHostConnection] Requesting permission for:', finalUrl);
          const granted = await requestHostPermission(hostUrl);
          
          if (!granted) {
            setConnectionError('Permission denied. Please allow access to the Ollama server to continue.');
            setIsConnected(false);
            setModels([]);
            return;
          }
          
          logger.log('[useHostConnection] Permission granted for:', finalUrl);
        }
      }

      const isConnected = await checkOllamaConnection(finalUrl);
      
      if (!isConnected) {
        setConnectionError('Failed to connect to Ollama. Please check the host address and ensure Ollama is running.');
        setIsConnected(false);
        setModels([]);
        return;
      }

      setIsConnected(true);

      // Remember the address once it has been used successfully
      setHostHistory(addHostToHistory(hostUrl));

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
      logger.error('Connection error:', err);
    } finally {
      setIsConnecting(false);
    }
  };

  const clearConnectionError = () => {
    setConnectionError(null);
  };

  const refreshModels = useCallback(async () => {
    if (!isConnected) return;
    try {
      setModels(await fetchModels(fullHostUrl));
    } catch (err) {
      logger.error('[useHostConnection] Failed to refresh models:', err);
    }
  }, [isConnected, fullHostUrl]);

  return {
    hostUrl,
    fullHostUrl,
    setHostUrl: handleSetHostUrl,
    isConnected,
    isConnecting,
    connectionError,
    models,
    hostHistory,
    connect,
    refreshModels,
    clearConnectionError,
  };
}
