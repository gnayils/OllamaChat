# Ollama Chat

A powerful Chrome browser extension that provides a seamless chat interface for interacting with locally-hosted Ollama language models, enhanced with web search tools and document context processing.

![Ollama Chat Screenshot](screenshot.png)

## Project Overview

Ollama Chat bridges the gap between your browser and local Large Language Models (LLMs). It allows you to leverage the power of Ollama directly within Chrome, offering features like real-time streaming responses, automated web searches via Bing or DuckDuckGo, and the ability to analyze PDFs, text files, and active browser tabs as context for your conversations.

## Key Features

### Core Capabilities
- **Real-time Streaming**: Receive token-by-token responses from Ollama models for immediate feedback.
- **Model Management**: Automatically detect and switch between locally available Ollama models.
- **Markdown & Code Support**: Full rendering of Markdown content with syntax highlighting for code blocks using `highlight.js`.
- **Conversation History**: Maintains multi-turn context for coherent dialogues.

### Advanced Integrations
- **Web Search Tool**: Built-in tool calling support allowing models to fetch up-to-date information from the internet using DuckDuckGo or Bing.
- **Document Processing**: Upload and process PDF documents and text files, which are automatically converted into system context for the LLM.
- **Tab Context Awareness**: Reference open browser tabs in your chat to have the model analyze current web page content.
- **Vision Support**: Upload images for analysis by vision-capable models (e.g., llava).
- **Thinking Mode**: Enable step-by-step reasoning for compatible models to improve complex problem-solving.

### Developer Experience
- **Development Logging**: Integrated logger utility that outputs detailed debug information only in development mode.
- **Type Safety**: Built with strict TypeScript configurations for robust code quality.
- **Hot Reloading**: Fast development workflow using Vite.

## Tech Stack

- **Frontend**: React 19, TypeScript
- **Build Tool**: Vite, `vite-plugin-web-extension`
- **Styling**: Tailwind CSS, PostCSS
- **Rendering**: `react-markdown`, `remark-gfm`, `highlight.js`
- **PDF Processing**: `pdfjs-dist`
- **Browser API**: Chrome Extension Manifest V3 (Service Workers, Declarative Net Request)
- **AI Integration**: Ollama API (`/api/chat`, `/api/tags`, `/api/show`)

## Project Structure

```
src/
├── api/              # Low-level API clients for Ollama and Search engines
├── background/       # Chrome Service Worker logic (message routing, DNR rules)
├── components/       # Reusable React UI components (Header, MessageList, etc.)
├── hooks/            # Custom React hooks for state management (useChat, useHostConnection)
├── services/         # Business logic (webSearch, contextProcessor, toolExecutor)
├── shared/           # Shared types and messaging utilities between UI and Background
├── types/            # Centralized TypeScript type definitions
├── utils/            # Helper functions (logger, pdfProcessor, htmlParser)
└── constants/        # Configuration constants (API endpoints, timeouts, search config)
```

### Key Directories
- **`src/background`**: Handles the extension's service worker, including message routing between the popup and external APIs, and setting up Declarative Net Request rules to manage CORS headers.
- **`src/services`**: Contains the core logic for tool execution, web searching, and processing user-provided context like PDFs and browser tabs.
- **`src/api`**: Pure HTTP communication layers for interacting with the Ollama server and search engine HTML scraping.
- **`src/components`**: The visual building blocks of the extension, including the rich text input area and message bubbles.

## Getting Started

### Prerequisites
- [Ollama](https://ollama.ai/) installed and running locally.
- Node.js 18+ and npm.
- Chrome browser (or Chromium-based browsers).

### Installation & Development

1. **Clone and Install Dependencies**:
   ```bash
   npm install
   ```

2. **Start Development Server**:
   ```bash
   npm run dev
   ```
   This will start the Vite dev server and watch for changes.

3. **Load the Extension**:
   - Open Chrome and go to `chrome://extensions/`.
   - Enable "Developer mode".
   - Click "Load unpacked" and select the `dist/` folder (after running `npm run build`).

4. **Production Build**:
   ```bash
   npm run build
   ```

## Configuration

### Ollama Host
The extension defaults to connecting to `http://127.0.0.1:11434`. You can change this URL directly in the extension's header UI. 
*Note: Using `127.0.0.1` is recommended over `localhost` to avoid potential DNS resolution issues in some network configurations.*

### Constants & Environment
Key configurations are managed in the `src/constants/` directory:
- **`ollama.ts`**: Defines default base URLs and API endpoint paths.
- **`search.ts`**: Configures default search engines and result limits.
- **`timeouts.ts`**: Manages request timeout durations for API calls.

### Logging
The project uses a custom `logger` utility (`src/utils/logger.ts`). Logs are automatically suppressed in production builds to keep the console clean, while errors are always reported for debugging purposes.

## Contributing

Contributions are welcome! Please feel free to submit issues and pull requests to help improve the extension.

## License

This project is open source.
