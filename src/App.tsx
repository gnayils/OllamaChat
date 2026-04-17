import { useState, useEffect } from 'react';
import Header from './components/Header';
import MessageList from './components/MessageList';
import InputArea from './components/InputArea';
import { useOllamaModels } from './hooks/useOllamaModels';
import { useChat } from './hooks/useChat';
import { getModelCapabilities } from './services/ollama';
import './styles/globals.css';
import type { ModelCapabilities } from './types';

function App() {
  const { models, isLoading: isModelsLoading, error: modelsError } = useOllamaModels();
  const { messages, isLoading: isChatLoading, error: chatError, sendMessage } = useChat();
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [thinkingEnabled, setThinkingEnabled] = useState<boolean>(false);
  const [webSearchEnabled, setWebSearchEnabled] = useState<boolean>(false);
  const [modelCapabilities, setModelCapabilities] = useState<ModelCapabilities>({
    supportsImages: false,
    supportsTools: false,
    supportsThinking: false,
  });

  // Auto-select first model when models are loaded
  useEffect(() => {
    if (models.length > 0 && !selectedModel) {
      setSelectedModel(models[0].name);
    }
  }, [models, selectedModel]);

  // Check model capabilities when model changes
  useEffect(() => {
    if (selectedModel) {
      getModelCapabilities(selectedModel).then(capabilities => {
        setModelCapabilities(capabilities);
        // Reset web search if model doesn't support tools
        if (!capabilities.supportsTools) {
          setWebSearchEnabled(false);
        }
        // Reset thinking if model doesn't support thinking
        if (!capabilities.supportsThinking) {
          setThinkingEnabled(false);
        }
      });
    }
  }, [selectedModel]);

  const handleSendMessage = (content: string, images?: string[]) => {
    if (!selectedModel) {
      console.error('No model selected');
      return;
    }
    // Don't send images if model doesn't support vision
    if (images && images.length > 0 && !modelCapabilities.supportsImages) {
      console.error('Selected model does not support image processing');
      return;
    }
    sendMessage(content, selectedModel, thinkingEnabled, webSearchEnabled, images);
  };

  const handleModelChange = (model: string) => {
    setSelectedModel(model);
  };

  const handleThinkingToggle = (enabled: boolean) => {
    setThinkingEnabled(enabled);
  };

  const handleWebSearchToggle = (enabled: boolean) => {
    setWebSearchEnabled(enabled);
  };

  return (
    <div className="w-screen h-screen flex flex-col bg-white">
      <Header
        models={models}
        selectedModel={selectedModel}
        onModelChange={handleModelChange}
        isLoading={isModelsLoading}
        thinkingEnabled={thinkingEnabled}
        onThinkingToggle={handleThinkingToggle}
        webSearchEnabled={webSearchEnabled}
        onWebSearchToggle={handleWebSearchToggle}
        supportsTools={modelCapabilities.supportsTools}
        supportsThinking={modelCapabilities.supportsThinking}
        hasModels={models.length > 0}
      />
      
      <main className="flex-1 flex flex-col overflow-hidden">
        {modelsError && (
          <div className="bg-red-50 border-b border-red-200 px-4 py-3">
            <div className="max-w-4xl mx-auto flex items-center justify-center gap-2 text-red-700">
              <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <p className="text-sm">Failed to load models: {modelsError}</p>
            </div>
          </div>
        )}
        
        {chatError && (
          <div className="bg-red-50 border-b border-red-200 px-4 py-3">
            <div className="max-w-4xl mx-auto flex items-center justify-center gap-2 text-red-700">
              <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <p className="text-sm">Chat error: {chatError}</p>
            </div>
          </div>
        )}
        
        <MessageList messages={messages} />
        <InputArea 
          onSendMessage={handleSendMessage} 
          isLoading={isChatLoading}
          supportsImages={modelCapabilities.supportsImages}
          hasModel={models.length > 0 && !modelsError}
        />
      </main>
    </div>
  );
}

export default App;
