import { useState, useEffect, useCallback } from 'react';
import { fetchModels } from '../services/ollama';
import type { OllamaModel } from '../types';

interface UseOllamaModelsReturn {
  models: OllamaModel[];
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

export function useOllamaModels(): UseOllamaModelsReturn {
  const [models, setModels] = useState<OllamaModel[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchModelsData = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      
      const modelsData = await fetchModels();
      setModels(modelsData);
    } catch (err) {
      const errorMessage = err instanceof Error 
        ? err.message 
        : 'Failed to fetch models from Ollama';
      setError(errorMessage);
      console.error('Error fetching models:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchModelsData();
  }, [fetchModelsData]);

  return {
    models,
    isLoading,
    error,
    refetch: fetchModelsData,
  };
}
