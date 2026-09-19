import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { ModelInfo, ModelCapabilities } from '../types';
import { ThinkingIcon, WebSearchIcon, NewChatIcon } from '../assets/icons';

interface HeaderProps {
  models: ModelInfo[];
  selectedModel: string;
  onModelChange: (model: string) => void;
  isLoading: boolean;
  thinkingEnabled: boolean;
  onThinkingToggle: (enabled: boolean) => void;
  webSearchEnabled: boolean;
  onWebSearchToggle: (enabled: boolean) => void;
  supportsTools: boolean;
  supportsThinking: boolean;
  hasModels: boolean;
  hostUrl: string;
  hostHistory: string[];
  modelCapabilitiesCache: Record<string, ModelCapabilities>;
  onHostUrlChange: (url: string) => void;
  isConnected: boolean;
  isConnecting: boolean;
  onConnect: () => void;
  hasMessages: boolean;
  onNewChat: () => void;
}

const isSameHost = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const Header: React.FC<HeaderProps> = ({ 
  models, 
  selectedModel, 
  onModelChange, 
  isLoading, 
  thinkingEnabled, 
  onThinkingToggle,
  webSearchEnabled,
  onWebSearchToggle,
  supportsTools,
  supportsThinking,
  hasModels,
  hostUrl,
  hostHistory,
  modelCapabilitiesCache,
  onHostUrlChange,
  isConnected,
  isConnecting,
  onConnect,
  hasMessages,
  onNewChat,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const dropdownButtonRef = useRef<HTMLButtonElement>(null);
  const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0 });

  const [isHostDropdownOpen, setIsHostDropdownOpen] = useState(false);
  const hostInputRef = useRef<HTMLInputElement>(null);
  const hostDropdownRef = useRef<HTMLDivElement>(null);
  const [hostDropdownPosition, setHostDropdownPosition] = useState({ top: 0, left: 0 });

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Calculate dropdown position after it opens
  useEffect(() => {
    if (!isOpen || !dropdownButtonRef.current) return;

    requestAnimationFrame(() => {
      if (!dropdownButtonRef.current || !dropdownRef.current) return;

      const buttonRect = dropdownButtonRef.current.getBoundingClientRect();
      const viewportHeight = window.innerHeight;
      const viewportWidth = window.innerWidth;
      
      // Get dropdown dimensions
      const dropdownRect = dropdownRef.current.getBoundingClientRect();
      const dropdownHeight = dropdownRect.height || 300;
      const dropdownWidth = dropdownRect.width || 200;
      
      // Calculate position
      let top = buttonRect.bottom + 4;
      let left = buttonRect.right - dropdownWidth;
      
      // Ensure it stays within viewport
      if (top + dropdownHeight > viewportHeight - 8) {
        top = Math.max(8, viewportHeight - dropdownHeight - 8);
      }
      
      if (left < 8) {
        left = 8;
      }
      if (left + dropdownWidth > viewportWidth - 8) {
        left = viewportWidth - dropdownWidth - 8;
      }
      
      setDropdownPosition({ top, left });
    });
  }, [isOpen]);

  // Close host history dropdown when clicking outside of the input or the menu
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        hostDropdownRef.current && !hostDropdownRef.current.contains(target) &&
        hostInputRef.current && !hostInputRef.current.contains(target)
      ) {
        setIsHostDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Calculate host history dropdown position after it opens
  useEffect(() => {
    if (!isHostDropdownOpen || !hostInputRef.current) return;

    requestAnimationFrame(() => {
      if (!hostInputRef.current || !hostDropdownRef.current) return;

      const inputRect = hostInputRef.current.getBoundingClientRect();
      const viewportHeight = window.innerHeight;
      const viewportWidth = window.innerWidth;

      // Get dropdown dimensions
      const dropdownRect = hostDropdownRef.current.getBoundingClientRect();
      const dropdownHeight = dropdownRect.height || 300;
      const dropdownWidth = dropdownRect.width || 200;

      // Calculate position
      let top = inputRect.bottom + 4;
      let left = inputRect.left;

      // Ensure it stays within viewport
      if (top + dropdownHeight > viewportHeight - 8) {
        top = Math.max(8, viewportHeight - dropdownHeight - 8);
      }

      if (left < 8) {
        left = 8;
      }
      if (left + dropdownWidth > viewportWidth - 8) {
        left = viewportWidth - dropdownWidth - 8;
      }

      setHostDropdownPosition({ top, left });
    });
  }, [isHostDropdownOpen]);

  const handleSelect = (model: string) => {
    onModelChange(model);
    setIsOpen(false);
  };

  const handleHostDropdownOpen = () => {
    if (hostHistory.length > 0) {
      setIsHostDropdownOpen(true);
    }
  };

  const handleHostSelect = (address: string) => {
    setIsHostDropdownOpen(false);
    // Skip the change when the address is already the one in the box, so the
    // connection state is not needlessly reset
    if (isSameHost(address, hostUrl)) return;
    onHostUrlChange(address);
  };

  const handleConnectClick = () => {
    onConnect();
  };

  const handleNewChatClick = () => {
    onNewChat();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      setIsHostDropdownOpen(false);
      onConnect();
    } else if (e.key === 'Escape') {
      setIsHostDropdownOpen(false);
    }
  };
  return (
    <header className="fixed inset-x-0 top-0 z-50 h-[var(--header-height)] glass border-b border-border-primary px-4 flex items-center justify-between">
      {/* Left Section: Logo + Title */}
      <div className="flex items-center gap-2">
        <div className="w-8 h-8 rounded-lg flex items-center justify-center">
          <svg className="w-8 h-8" viewBox="0 0 1024 1024" fill="currentColor">
            <path d="M287.914667 79.616c-42.410667 25.6-68.821333 117.973333-59.221334 205.568l3.626667 34.816-20.010667 20.010667c-64.810667 64-81.194667 163.2-40.405333 243.2l10.794667 21.205333-9.984 24.746667c-26.026667 65.237333-24.021333 144.042667 4.394666 200.832l11.605334 22.784-7.210667 14.805333c-16.384 33.621333-24.405333 107.605333-14.805333 141.226667l4.010666 15.189333h60.416l-3.2-13.226667c-2.005333-6.784-3.626667-30.762667-3.626666-52.778666 0-37.973333 0.810667-41.6 15.232-71.594667 7.978667-17.194667 14.762667-34.389333 14.762666-37.973333 0-3.626667-5.546667-15.616-12.8-26.837334-35.584-55.594667-36.394667-123.605333-2.773333-190.378666 14.805333-29.610667 14.378667-38.826667-2.005333-58.794667-22.4-26.453333-33.194667-69.205333-26.410667-104.405333 9.6-50.432 40.405333-92.8 82.005333-112.426667 20.010667-9.6 29.184-11.605333 54.784-11.605333h31.232l7.978667-16c18.389333-36.394667 50.389333-61.568 93.610667-73.984 55.594667-16.384 124.416 14.805333 154.794666 70.4l9.6 17.621333 34.005334 1.962667c58.026667 4.010667 93.184 27.221333 118.4 78.037333 25.6 51.968 22.4 107.178667-8.405334 147.584-17.194667 22.4-17.194667 32-2.389333 61.610667 33.578667 66.773333 32.810667 134.826667-2.816 190.378666-7.210667 11.221333-12.8 23.210667-12.8 26.794667 0 3.626667 6.826667 20.821333 14.805333 37.973333 14.421333 30.037333 15.189333 33.621333 15.189334 71.68 0 21.973333-1.578667 45.952-3.584 52.778667l-3.2 13.184h60.416l3.968-14.805333c9.6-34.005333 1.621333-107.989333-14.805334-141.610667l-7.168-14.805333 11.605334-22.784c28.373333-56.789333 30.378667-135.594667 3.968-201.6l-9.984-25.173334 10.794666-22.016c24.021333-49.621333 27.221333-108.8 8.021334-164.821333-10.837333-32-25.216-54.784-50.816-79.189333L792.32 320l3.584-34.816c7.210667-66.005333-8.789333-148.394667-35.584-183.594667-21.205333-27.989333-49.621333-36.394667-79.189333-23.978666-27.221333 11.178667-50.816 51.626667-62.037334 106.368-5.162667 26.026667-7.978667 31.616-12.8 29.610666-33.962667-15.573333-60.373333-21.589333-94.762666-21.589333-35.2 0-53.205333 4.394667-93.226667 21.589333-4.778667 2.005333-7.594667-3.584-12.8-29.610666-11.178667-54.784-34.773333-95.146667-61.994667-106.368-18.389333-8.021333-41.216-6.826667-55.594666 2.005333z m450.389333 173.994667c0-42.794667-7.210667-80.810667-20.010667-105.6-4.394667-8.832-9.6-16-11.562666-16-12.032 0-31.616 56.789333-35.2 99.968-3.626667 48.426667-2.432 50.432 29.568 54.016 14.421333 1.621333 28.8 3.584 32 4.821333 4.010667 1.578667 5.205333-6.4 5.205333-37.205333z m-387.2 24.789333c9.6-14.421333-1.578667-92.416-17.578667-125.184-5.205333-10.026667-11.605333-19.2-13.994666-20.053333-6.4-2.346667-20.053333 25.6-27.221334 55.637333-3.2 13.994667-5.973333 42.794667-5.973333 64.426667 0 35.584 0.768 39.168 7.168 37.162666 3.626667-1.194667 17.621333-3.2 30.805333-4.778666 13.226667-1.621333 25.173333-4.821333 26.794667-7.210667z m16.810667 284.8c10.410667-36.010667 40.789333-65.578667 85.589333-83.626667 15.232-5.973333 27.605333-7.168 62.805333-6.4 40.789333 0.853333 46.421333 1.621333 70.826667 14.037334 50.005333 24.789333 79.189333 70.826667 73.984 117.205333-4.778667 38.4-27.605333 67.2-68.778667 86.4-22.826667 10.368-27.221333 11.178667-80.042666 11.178667-52.778667 0-57.173333-0.810667-80-11.178667-55.978667-26.453333-80-73.6-64.384-127.616z m308.394666-82.389333c-12.8 7.210667-17.578667 16-18.005333 32 0 20.010667 19.626667 43.178667 36.821333 43.178666 23.168 0 38.784-13.994667 39.168-35.2 0-32.768-32-54.784-57.984-39.978666z m-364.373333-0.426667c-18.432 9.216-28.032 44.8-16.426667 60.032 7.210667 9.173333 20.778667 15.573333 34.005334 15.573333 17.194667 0 36.778667-23.168 36.778666-43.178666 0-8.021333-2.389333-17.621333-5.205333-21.205334a40.96 40.96 0 0 0-49.194667-11.221333z m279.978667 60.032c-9.984-8.832-26.410667-18.816-36.394667-22.016-22.784-7.978667-65.621333-7.594667-88.021333 0-9.173333 3.584-24.746667 13.226667-34.773334 22.016-35.2 31.146667-37.973333 68.394667-6.826666 96.768 21.632 19.626667 40.021333 24.832 86.4 24.832 46.421333 0 64.853333-5.205333 86.442666-24.832 31.146667-28.373333 28.373333-65.578667-6.826666-96.768zM485.888 588.8c-7.168-4.778667-10.794667-24.405333-5.162667-29.994667 3.968-3.584 55.168-2.005333 60.8 2.389334 7.594667 5.973333 5.546667 17.621333-4.010666 26.794666-5.589333 5.205333-8.789333 12.8-8.789334 22.826667-0.426667 14.805333-0.853333 15.189333-16.426666 15.189333s-16-0.426667-17.194667-16c-0.810667-9.984-4.394667-17.621333-9.216-21.205333z"></path>
          </svg>
        </div>
        <span className="text-lg font-semibold text-text-primary tracking-tight">Ollama Chat</span>
      </div>
      
      {/* Right Section: All Interactive Controls */}
      <div className="flex items-center gap-3">
        {/* Group 1: New Chat Button */}
        <button
          onClick={handleNewChatClick}
          disabled={!hasMessages}
          className="p-2 text-sm font-medium border rounded-md transition-all
            bg-transparent text-text-primary border-border-primary hover:bg-surface-hover hover:border-border-secondary
            disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:border-border-primary"
          title="Start a new chat"
        >
          <NewChatIcon className="w-4 h-4" />
        </button>
        
        {/* Separator */}
        <div className="w-px h-6 bg-border-primary"></div>
        
        {/* Group 2: Thinking Toggle + Web Search Toggle + Model Selector */}
        <div className="flex items-center gap-2">
          {/* Thinking Toggle - Only show if model supports thinking */}
          {hasModels && supportsThinking && (
            <button
              onClick={() => onThinkingToggle(!thinkingEnabled)}
              className={`p-2 text-sm font-medium transition-all border rounded-md
                ${thinkingEnabled 
                  ? 'bg-surface-active text-text-on-active border-surface-active hover:bg-accent-hover'
                  : 'bg-transparent text-text-primary border-border-primary hover:bg-surface-hover hover:border-border-secondary'
                }`}
              title="Enable thinking mode for step-by-step reasoning"
            >
              <ThinkingIcon className="w-4 h-4" />
            </button>
          )}
          
          {/* Web Search Toggle - Only show if model supports tools */}
          {supportsTools && (
            <button
              onClick={() => onWebSearchToggle(!webSearchEnabled)}
              className={`p-2 text-sm font-medium transition-all border rounded-md
                ${webSearchEnabled 
                  ? 'bg-surface-active text-text-on-active border-surface-active hover:bg-accent-hover'
                  : 'bg-transparent text-text-primary border-border-primary hover:bg-surface-hover hover:border-border-secondary'
                }`}
              title="Enable web search to get up-to-date information"
            >
              <WebSearchIcon className="w-4 h-4" />
            </button>
          )}
          
          {/* Model Selector */}
          <div className="relative">
            <button
              ref={dropdownButtonRef}
              onClick={() => !isLoading && setIsOpen(!isOpen)}
              disabled={isLoading}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-transparent border border-border-primary rounded-lg text-sm font-medium text-text-primary
                         hover:border-border-secondary hover:bg-surface-hover/50 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span className="max-w-min truncate">
                {isLoading ? 'Loading...' : selectedModel || 'Select model'}
              </span>
              <svg 
                className={`w-3.5 h-3.5 text-text-secondary transition-transform ${isOpen ? 'rotate-180' : ''}`} 
                fill="none" 
                stroke="currentColor" 
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            
            {/* Dropdown Menu - Portal to body for backdrop-filter */}
            {isOpen && models.length > 0 && createPortal((
              <div 
                ref={dropdownRef}
                className="fixed glass border border-border-primary rounded-lg shadow-lg overflow-hidden z-50 animate-fade-in min-w-[200px] max-w-[400px] max-h-[400px] flex flex-col"
                style={{ top: dropdownPosition.top, left: dropdownPosition.left }}
              >
                <div className="flex-1 overflow-y-auto">
                  {isLoading ? (
                    <div className="px-3 py-2 text-sm text-text-secondary">Loading models...</div>
                  ) : (
                    models
                      .filter((model) => {
                        const capabilities = modelCapabilitiesCache[model.name];
                        // Show models that have text (completion) capability or don't have capabilities loaded yet
                        return !capabilities?.capabilities || capabilities.capabilities.includes('completion');
                      })
                      .map((model) => {
                        const capabilities = modelCapabilitiesCache[model.name];
                        return (
                          <button
                            key={model.name}
                            onClick={() => handleSelect(model.name)}
                            className={`block w-full text-left px-3 py-2.5 text-sm transition-colors ${
                              selectedModel === model.name
                                ? 'bg-surface-active text-text-on-active'
                                : 'text-text-primary hover:bg-surface-hover'
                            }`}
                          >
                          <div className="flex items-center justify-between gap-2">
                            <div className="font-medium">{model.name}</div>
                            {capabilities?.contextLength && (
                              <span className={`text-xs font-medium whitespace-nowrap ${
                                selectedModel === model.name
                                  ? 'text-text-on-active/70'
                                  : 'text-text-muted'
                              }`}>
                                {capabilities.contextLength >= 1000 
                                  ? `${(capabilities.contextLength / 1000).toFixed(0)}K`
                                  : `${capabilities.contextLength}`
                                }
                              </span>
                            )}
                          </div>
                          {capabilities?.capabilities && capabilities.capabilities.some(c => c !== 'completion') && (
                            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                              {/* Capability chips - hide 'completion' (text) since all models have it */}
                              {capabilities.capabilities
                                .filter((cap) => cap !== 'completion')
                                .map((cap) => {
                                  const capLabels: Record<string, string> = {
                                    'vision': 'vision',
                                    'tools': 'tools',
                                    'thinking': 'thinking',
                                    'audio': 'audio'
                                  };
                                  const label = capLabels[cap] || cap;
                                  return (
                                    <span
                                      key={cap}
                                      className={`inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium ${
                                        selectedModel === model.name
                                          ? 'bg-white/20 text-text-on-active'
                                          : 'bg-surface-hover text-text-secondary'
                                      }`}
                                    >
                                      {label}
                                    </span>
                                  );
                                })}
                            </div>
                          )}
                          </button>
                        );
                      })
                  )}
                </div>
              </div>
            ), document.body)}
          </div>
        </div>
        
        {/* Separator */}
        <div className="w-px h-6 bg-border-primary"></div>
        
        {/* Group 3: Host Connection */}
        <div className="flex items-center gap-2">
          <input
            ref={hostInputRef}
            type="text"
            value={hostUrl}
            onChange={(e) => onHostUrlChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={handleHostDropdownOpen}
            onClick={handleHostDropdownOpen}
            placeholder="localhost:11434"
            className="w-48 px-2 py-1.5 text-sm border border-border-primary rounded-lg bg-transparent text-text-primary
                       placeholder:text-text-muted focus:outline-none focus:border-text-primary transition-all"
          />
          <button
            onClick={handleConnectClick}
            disabled={isConnecting}
            className={`px-3 py-1.5 text-sm font-medium border rounded-md transition-all
              ${isConnected
                ? 'bg-surface-active text-text-on-active border-surface-active hover:bg-accent-hover'
                : 'bg-transparent text-text-primary border-border-primary hover:bg-surface-hover hover:border-border-secondary'
              } disabled:opacity-50 disabled:cursor-not-allowed`}
            title={isConnected ? 'Connected' : 'Connect to Ollama'}
          >
            {isConnecting ? 'Connecting...' : isConnected ? 'Connected' : 'Connect'}
          </button>

          {/* Host History Dropdown - Portal to body for backdrop-filter */}
          {isHostDropdownOpen && hostHistory.length > 0 && createPortal((
            <div
              ref={hostDropdownRef}
              className="fixed glass border border-border-primary rounded-lg shadow-lg overflow-hidden z-50 animate-fade-in min-w-[200px] max-w-[400px] max-h-[400px] flex flex-col"
              style={{ top: hostDropdownPosition.top, left: hostDropdownPosition.left }}
            >
              <div className="flex-1 overflow-y-auto">
                {hostHistory.map((address) => (
                  <button
                    key={address}
                    onClick={() => handleHostSelect(address)}
                    className={`block w-full text-left px-3 py-2.5 text-sm transition-colors ${
                      isSameHost(hostUrl, address)
                        ? 'bg-surface-active text-text-on-active'
                        : 'text-text-primary hover:bg-surface-hover'
                    }`}
                  >
                    <div className="font-medium truncate">{address}</div>
                  </button>
                ))}
              </div>
            </div>
          ), document.body)}
        </div>
      </div>
    </header>
  );
};

export default Header;
