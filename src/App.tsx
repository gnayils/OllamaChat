import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { CSSProperties } from 'react';
import Header from './components/Header';
import MessageList from './components/MessageList';
import RichTextInputArea from './components/RichTextInputArea';
import { useHostConnection } from './hooks/useHostConnection';
import { useChat } from './hooks/useChat';
import { useEmbedModel } from './hooks/useEmbedModel';
import { getModelCapabilities } from './services/ollama';
import { logger } from './utils/logger';
import './styles/globals.css';
import type { ModelCapabilities, PdfAttachmentPayload } from './types';

function App() {
  const {
    hostUrl,
    fullHostUrl,
    setHostUrl,
    isConnected,
    isConnecting,
    connectionError,
    models,
    hostHistory,
    connect,
    refreshModels,
    clearConnectionError,
  } = useHostConnection();
  
  // Memoize chat host URL to prevent unnecessary re-renders
  const chatHostUrl = useMemo(() => isConnected ? fullHostUrl : undefined, [isConnected, fullHostUrl]);
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [thinkingEnabled, setThinkingEnabled] = useState<boolean>(false);
  const [webSearchEnabled, setWebSearchEnabled] = useState<boolean>(false);
  const [modelCapabilities, setModelCapabilities] = useState<ModelCapabilities>({
    supportsImages: false,
    supportsTools: false,
    supportsThinking: false,
    supportsEmbedding: false,
  });
  const [allModelCapabilities, setAllModelCapabilities] = useState<Record<string, ModelCapabilities>>({});
  const composerRef = useRef<HTMLDivElement>(null);
  const [composerHeight, setComposerHeight] = useState(132);

  const {
    embedModel,
    install: embedModelInstall,
    startInstall: startEmbedModelInstall,
    cancelInstall: cancelEmbedModelInstall,
    dismissInstallError: dismissEmbedModelError,
  } = useEmbedModel(models, allModelCapabilities, chatHostUrl, refreshModels);

  const { messages, isLoading: isChatLoading, error: chatError, sendMessage, clearMessages, stopGeneration } = useChat({
    hostUrl: chatHostUrl,
    embedModel,
    contextLength: modelCapabilities.contextLength,
  });

  // Eager load all model capabilities when models are loaded
  useEffect(() => {
    if (models.length === 0 || !isConnected || !fullHostUrl) return;
    
    let cancelled = false;
    
    const loadCapabilities = async () => {
      const updates: Record<string, ModelCapabilities> = {};
      
      await Promise.all(
        models.map(async (model) => {
          if (!allModelCapabilities[model.name]) {
            try {
              const capabilities = await getModelCapabilities(model.name, fullHostUrl);
              updates[model.name] = capabilities;
            } catch (error) {
              logger.error(`Failed to fetch capabilities for ${model.name}:`, error);
            }
          }
        })
      );
      
      if (!cancelled && Object.keys(updates).length > 0) {
        setAllModelCapabilities(prev => ({...prev, ...updates}));
      }
    };
    
    loadCapabilities();
    
    return () => { cancelled = true; };
  }, [models, isConnected, fullHostUrl]);

  // Auto-select first model with text capability when models are loaded
  useEffect(() => {
    if (models.length > 0 && !selectedModel) {
      const textCapableModel = models.find((model) => {
        const capabilities = allModelCapabilities[model.name];
        // Only select if capabilities are loaded AND model has text capability
        return capabilities?.capabilities?.includes('completion');
      });
      if (textCapableModel) {
        setSelectedModel(textCapableModel.name);
      }
    }
  }, [models, selectedModel, allModelCapabilities]);

  // Update model capabilities when selected model changes (using cached data)
  useEffect(() => {
    if (selectedModel && allModelCapabilities[selectedModel]) {
      const capabilities = allModelCapabilities[selectedModel];
      logger.log('Using cached capabilities for:', selectedModel, capabilities);
      setModelCapabilities(capabilities);
      // Reset web search if model doesn't support tools
      if (!capabilities.supportsTools) {
        setWebSearchEnabled(false);
      }
      // Reset thinking if model doesn't support thinking
      if (!capabilities.supportsThinking) {
        setThinkingEnabled(false);
      }
    }
  }, [selectedModel, allModelCapabilities]);

  const handleSendMessage = (content: string, images?: string[], pdfs?: PdfAttachmentPayload[], textFiles?: Array<{ name: string; content: string; size: number }>) => {
    if (!selectedModel) {
      logger.error('No model selected');
      return;
    }
    // Don't send images if model doesn't support vision
    if (images && images.length > 0 && !modelCapabilities.supportsImages) {
      logger.error('Selected model does not support image processing');
      return;
    }
    sendMessage(content, selectedModel, thinkingEnabled, webSearchEnabled, images, pdfs, textFiles);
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

  const handleHostUrlChange = (url: string) => {
    setHostUrl(url);
    clearConnectionError();
    // Reset selected model when host URL changes
    setSelectedModel('');
    // Reset model capabilities
    setModelCapabilities({
      supportsImages: false,
      supportsTools: false,
      supportsThinking: false,
      supportsEmbedding: false,
    });
  };

  const handleConnect = () => {
    connect();
  };

  const handleNewChat = useCallback(() => {
    clearMessages();
  }, [clearMessages]);

  useEffect(() => {
    const composer = composerRef.current;
    if (!composer) return;

    const updateComposerHeight = () => {
      setComposerHeight(Math.ceil(composer.getBoundingClientRect().height));
    };

    updateComposerHeight();
    const resizeObserver = new ResizeObserver(updateComposerHeight);
    resizeObserver.observe(composer);

    return () => resizeObserver.disconnect();
  }, []);

  return (
    <div
      className="w-screen h-screen bg-surface-app overflow-hidden relative"
      style={{ '--composer-height': `${composerHeight}px` } as CSSProperties}
    >
      <Header
        models={models}
        selectedModel={selectedModel}
        onModelChange={handleModelChange}
        isLoading={false}
        thinkingEnabled={thinkingEnabled}
        onThinkingToggle={handleThinkingToggle}
        webSearchEnabled={webSearchEnabled}
        onWebSearchToggle={handleWebSearchToggle}
        supportsTools={modelCapabilities.supportsTools}
        supportsThinking={modelCapabilities.supportsThinking}
        hasModels={models.length > 0}
        hostUrl={hostUrl}
        hostHistory={hostHistory}
        modelCapabilitiesCache={allModelCapabilities}
        onHostUrlChange={handleHostUrlChange}
        isConnected={isConnected}
        isConnecting={isConnecting}
        onConnect={handleConnect}
        hasMessages={messages.length > 0}
        onNewChat={handleNewChat}
      />
      
      <main className="absolute inset-0 flex flex-col overflow-hidden">
        {/* Stacked so simultaneous notices do not overlap on the same line. */}
        <div className="fixed top-[var(--header-height)] left-0 right-0 z-30 flex flex-col">
          {connectionError && (
            <div className="backdrop-blur-md border-b border-status-warning-border px-4 py-3" style={{ backgroundColor: 'color-mix(in srgb, var(--status-warning-surface) 40%, var(--surface-glass))' }}>
              <div className="max-w-4xl mx-auto flex items-center justify-center gap-2 text-status-warning-text">
                <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <p className="text-sm">{connectionError}</p>
              </div>
            </div>
          )}

          {embedModelInstall.status === 'error' && (
            <div className="backdrop-blur-md border-b border-status-warning-border px-4 py-3" style={{ backgroundColor: 'color-mix(in srgb, var(--status-warning-surface) 40%, var(--surface-glass))' }}>
              <div className="max-w-4xl mx-auto flex items-center justify-center gap-2 text-status-warning-text">
                <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <p className="text-sm">Embedding model install failed: {embedModelInstall.error}</p>
                <button
                  type="button"
                  onClick={dismissEmbedModelError}
                  className="flex-shrink-0 hover:opacity-70 transition-opacity"
                  title="Dismiss"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>
          )}

          {chatError && (
            <div className="backdrop-blur-md border-b border-status-error-border px-4 py-3" style={{ backgroundColor: 'color-mix(in srgb, var(--status-error-surface) 40%, var(--surface-glass))' }}>
              <div className="max-w-4xl mx-auto flex items-center justify-center gap-2 text-status-error-text">
                <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <p className="text-sm">Chat error: {chatError}</p>
              </div>
            </div>
          )}
        </div>

        <MessageList messages={messages} isLoading={isChatLoading} />
      </main>

      <div ref={composerRef} className="fixed inset-x-0 bottom-0 z-40">
        <RichTextInputArea 
          onSendMessage={handleSendMessage} 
          onStopMessage={stopGeneration}
          isLoading={isChatLoading}
          supportsImages={modelCapabilities.supportsImages}
          hasModel={models.length > 0}
          isConnected={isConnected}
          rag={{
            hostUrl: chatHostUrl,
            embedModel,
            install: embedModelInstall,
            onStartInstall: startEmbedModelInstall,
            onCancelInstall: cancelEmbedModelInstall,
            onDismissInstallError: dismissEmbedModelError,
          }}
        />
      </div>
    </div>
  );
}

export default App;
