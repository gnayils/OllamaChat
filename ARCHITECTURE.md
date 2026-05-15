# Ollama Chat - New Architecture Diagram

## System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Chrome Extension                         │
└─────────────────────────────────────────────────────────────────┘
                              │
        ┌─────────────────────┴──────────────────────┐
        │                                            │
┌───────▼────────┐                          ┌────────▼────────┐
│  Popup UI      │                          │  Background     │
│  (React App)   │                          │  Service Worker │
└───────┬────────┘                          └────────┬────────┘
        │                                            │
        │                                            │
┌───────▼────────────────────────────────────────────▼────────┐
│                    Message Passing Layer                    │
│              (chrome.runtime.sendMessage)                   │
└───────┬────────────────────────────────────────────┬────────┘
        │                                            │
        ▼                                            ▼
┌──────────────────┐                      ┌──────────────────────┐
│  Frontend        │                      │  Background Services │
│  Services        │                      │                      │
│                  │                      │  • ollamaService     │
│  • contextProc.  │◄──── messages ──────►│  • webSearchService  │
│  • toolExecutor  │                      │  • messageRouter     │
│  • webSearch.ts  │                      └──────────┬───────────┘
└────────┬─────────┘                                 │
         │                                           │
         │                                           │
         ▼                                           ▼
┌────────────────────────────────────────────────────────────────┐
│                         API Layer                              │
│                                                                │
│  ┌──────────────────────┐          ┌────────────────────────┐  │
│  │  api/ollama/         │          │  api/search/           │  │
│  │                      │          │                        │  │
│  │  • client.ts         │          │  • bing.ts             │  │
│  │    - fetchModels     │          │  • duckduckgo.ts       │  │
│  │    - checkConnection │          │    - searchDuckDuckGo  │  │
│  │    - streamChat      │          └────────────────────────┘  │
│  │    - parseStream     │                                      │
│  └──────────────────────┘          ┌────────────────────────┐  │
│                                    │  api/utils.ts          │  │
│                                    │  - buildApiUrl         │  │
│                                    │  - validateHostUrl     │  │
│                                    └────────────────────────┘  │
└────────────┬─────────────────────────────────┬─────────────────┘
             │                                 │
             │ HTTP Requests                   │ HTTP Requests
             ▼                                 ▼
  ┌──────────────────────┐          ┌──────────────────────┐
  │  Ollama Server       │          │  Search Engines      │
  │  localhost:11434     │          │  (Bing/DDG)          │
  └──────────────────────┘          └──────────────────────┘

## Type System Architecture

src/types/
├── api.ts              # API Request/Response Types
│   ├── ChatMessage
│   ├── ChatRequest
│   ├── ChatResponse
│   ├── ModelInfo
│   ├── Tool
│   ├── ToolCall
│   ├── ModelCapabilities
│   └── ReferencedTab/PDF/TextFile
│
├── messages.ts         # UI Message Types
│   ├── Message
│   ├── ThinkingBlock
│   ├── ToolProgressEntry
│   └── ToolProgressBlock
│
├── search.ts           # Search & Tool Types
│   ├── SearchResult
│   └── ToolResult
│
└── index.ts            # Central Export Point
    └── Re-exports all types


## Data Flow Examples

### 1. Fetching Models
┌──────────┐      ┌──────────────┐      ┌───────────────┐      ┌──────────┐
│ UI Compo │──►   │ useHostConn  │──►   │ services/     │──►   │Background│
│ nent     │      │ tion hook    │      │ ollama.ts     │      │ Service  │
└──────────┘      └──────────────┘      └───────┬───────┘      └────┬─────┘
                                                │                   │
                                                │                   ▼
                                                │            ┌──────────────┐
                                                │            │ api/ollama/  │
                                                │            │ client.ts    │
                                                │            └──────┬───────┘
                                                │                   │
                                                └───────────────────┘
                                                            HTTP GET
                                                            ▼
                                                  ┌─────────────────┐
                                                  │ Ollama /api/tags│
                                                  └─────────────────┘

### 2. Streaming Chat
┌──────────┐      ┌──────────┐      ┌───────────────┐      ┌───────────┐
│ InputArea│──►   │ useChat  │──►   │ services/     │──►   │ Background│
│ Component│      │ hook     │      │ ollama.ts     │      │ Service   │
└──────────┘      └──────────┘      └───────┬───────┘      └────┬──────┘
                                            │                   │
                                            │                   ▼
                                            │            ┌──────────────┐
                                            │            │ api/ollama/  │
                                            │            │ client.ts    │
                                            │            └──────┬───────┘
                                            │                   │
                                            └──────────┬────────┘
                                                       │ HTTP POST (stream)
                                                       ▼
                                              ┌──────────────────┐
                                              │ Ollama /api/chat │
                                              └────────┬─────────┘
                                                       │
                                                       │ Stream chunks
                                                       ▼
                                              ┌──────────────────┐
                                              │ Background sends │
                                              │ chunks via msg   │
                                              └────────┬─────────┘
                                                       │
                                                       ▼
                                              ┌──────────────────┐
                                              │ AsyncGenerator   │
                                              │ yields chunks    │
                                              └────────┬─────────┘
                                                       │
                                                       ▼
                                              ┌──────────────────┐
                                              │ UI updates in    │
                                              │ real-time        │
                                              └──────────────────┘

### 3. Context Processing (Tabs, PDFs, Text Files)
┌──────────────────┐
│ User Input       │
│ (with @mentions) │
└────────┬─────────┘
         │
         ▼
┌──────────────────┐
│ useChat hook     │
└────────┬─────────┘
         │
         ▼
┌──────────────────┐    ┌───────────────┐    ┌──────────┐
│ services/        │──► │ Background    │──► │ Content  │
│ contextProcessor │    │ Message Router│    │ Script   │
└────────┬─────────┘    └───────────────┘    └────┬─────┘
         │                                        │
         ▼                                        ▼
┌──────────────────┐                    ┌─────────────────┐
│ pdfProcessor/    │                    │ Tab Content     │
│ textFileProcessor│                    │ Extraction      │
└──────────────────┘                    └─────────────────┘



## Key Architectural Principles

1. **Separation of Concerns**
   - API Layer: Pure HTTP communication
   - Background Services: Chrome-specific logic
   - Frontend Services: UI-facing abstractions
   - Types: Centralized and organized

2. **Single Source of Truth**
   - One definition per type
   - One implementation per API call
   - One configuration per constant

3. **Context Awareness**
   - API layer: Context-agnostic (works anywhere)
   - Background layer: Chrome API access
   - UI layer: React component logic

4. **Message-Based Communication**
   - Frontend ↔ Background via chrome.runtime
   - Standardized message format
   - Proper error handling

5. **Type Safety**
   - No `any` types
   - Strict TypeScript compilation
   - Compile-time error detection


## Benefits of New Architecture

✅ **Maintainability**: Clear file organization, easy to find code
✅ **Testability**: Pure functions can be unit tested independently
✅ **Scalability**: Easy to add new features without modifying existing code
✅ **Type Safety**: 100% TypeScript coverage
✅ **Reusability**: API layer can be used in any extension context
✅ **Security**: Input validation, prepared for permission restrictions
