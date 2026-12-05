import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { CSSProperties } from 'react';
import Header from './components/Header';
import MessageList from './components/MessageList';
import NoticeBanner from './components/NoticeBanner';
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
    pageReadingEnabled,
    togglePageReading,
    pageReadingError,
    dismissPageReadingError,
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
      // Page reading is only meaningful while search is on; the worker re-checks
      // the broad grant before fetching anything.
      enablePageReading: webSearchEnabled && pageReadingEnabled,
    });
  };

  const handleHostUrlChange = (url: string) => {
    // Changing the address already resets the connection state in the hook; the
    // selected model belongs to the previous host, so it is cleared here.
    setHostUrl(url);
    setSelectedModel('');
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
        modelPicker={{
          models,
          selectedModel,
          onModelChange: setSelectedModel,
          modelCapabilitiesCache: allModelCapabilities,
        }}
        connection={{
          hostUrl,
          hostHistory,
          onHostUrlChange: handleHostUrlChange,
          isConnected,
          isConnecting,
          onConnect: connect,
        }}
        modes={{
          thinkingEnabled,
          onThinkingToggle: setThinkingEnabled,
          webSearchEnabled,
          onWebSearchToggle: setWebSearchEnabled,
          pageReadingEnabled,
          onPageReadingToggle: () => void togglePageReading(),
          supportsTools: modelCapabilities.supportsTools,
          supportsThinking: modelCapabilities.supportsThinking,
          hasModels: models.length > 0,
        }}
        hasMessages={messages.length > 0}
        onNewChat={handleNewChat}
      />
      
      <main className="absolute inset-0 flex flex-col overflow-hidden">
        {/* Stacked so simultaneous notices do not overlap on the same line. */}
        <div className="fixed top-[var(--header-height)] left-0 right-0 z-30 flex flex-col">
          {connectionError && (
            <NoticeBanner tone="warning">{connectionError}</NoticeBanner>
          )}

          {pageReadingError && (
            <NoticeBanner tone="warning" onDismiss={dismissPageReadingError}>
              {pageReadingError}
            </NoticeBanner>
          )}

          {embedModelInstall.status === 'error' && (
            <NoticeBanner tone="warning" onDismiss={dismissEmbedModelError}>
              Embedding model install failed: {embedModelInstall.error}
            </NoticeBanner>
          )}

          {chatError && (
            <NoticeBanner tone="error">Chat error: {chatError}</NoticeBanner>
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
