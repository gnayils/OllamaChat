import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { CSSProperties } from 'react';
import Header from './components/Header';
import MessageList from './components/MessageList';
import RichTextInputArea from './components/RichTextInputArea';
import { useHostConnection } from './hooks/useHostConnection';
import { useChat } from './hooks/useChat';
import { useEmbedModel } from './hooks/useEmbedModel';
import { useModelSelection } from './hooks/useModelSelection';
import { logger } from './utils/logger';
import './styles/globals.css';
import type { ComposerSubmission } from './types';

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

  // Capability cache, selected model, and capability-gated toggles all live in
  // one hook: they answer the same question (what can this model do?) and must
  // not diverge.
  const {
    selectedModel,
    setSelectedModel,
    thinkingEnabled,
    setThinkingEnabled,
    webSearchEnabled,
    setWebSearchEnabled,
    capabilities: modelCapabilities,
    capabilitiesByModel: allModelCapabilities,
  } = useModelSelection(models, isConnected, fullHostUrl);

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

  const handleSendMessage = (submission: ComposerSubmission) => {
    if (!selectedModel) {
      logger.error('No model selected');
      return;
    }
    // Don't send images if model doesn't support vision
    if (submission.images && submission.images.length > 0 && !modelCapabilities.supportsImages) {
      logger.error('Selected model does not support image processing');
      return;
    }
    sendMessage({
      ...submission,
      model: selectedModel,
      enableThinking: thinkingEnabled,
      enableWebSearch: webSearchEnabled,
    });
  };

  const handleHostUrlChange = (url: string) => {
    setHostUrl(url);
    clearConnectionError();
    // Reset selected model when host URL changes
    setSelectedModel('');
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
        onModelChange={setSelectedModel}
        isLoading={false}
        thinkingEnabled={thinkingEnabled}
        onThinkingToggle={setThinkingEnabled}
        webSearchEnabled={webSearchEnabled}
        onWebSearchToggle={setWebSearchEnabled}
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
