# Ollama Chat

A Chrome browser extension that provides a seamless chat interface for interacting with locally-hosted Ollama language models.

![Ollama Chat Screenshot](screenshot.png)

## Features

### Core Capabilities
- **Real-time Chat**: Stream responses from Ollama models directly in your browser
- **Model Management**: Select from any locally available Ollama model via dropdown
- **Markdown Rendering**: Full markdown support with syntax highlighting for code blocks
- **Conversation History**: Maintains context across multi-turn conversations
- **New Chat**: Start fresh conversations with a single click

### Advanced Features
- **Thinking Mode**: Enable reasoning/thinking for compatible models to see step-by-step reasoning
- **Web Search**: Built-in web search tool to get up-to-date information from the internet
- **Image Processing**: Upload images for vision-capable models to analyze and describe
- **Tool Calling**: Extensible tool execution framework (currently supports web search)
- **Multi-round Tool Calls**: Automatic multi-turn tool calling with up to 3 rounds
- **Model Capabilities Detection**: Automatically detects if a model supports images, tools, or thinking

### User Experience
- **Customizable Host**: Connect to any Ollama instance (default: localhost:11434)
- **Connection Status**: Real-time connection indicator with error handling
- **Responsive UI**: Clean, modern interface optimized for browser extension usage
- **Streaming Responses**: Real-time token streaming for immediate feedback
- **Progress Tracking**: Visual indicators for thinking and tool execution progress

## Prerequisites

- [Ollama](https://ollama.ai/) installed and running locally
- Node.js 18+ and npm
- Chrome browser (or Chromium-based browsers)

## Installation

### 1. Install Dependencies

```bash
npm install
```

### 2. Build the Extension

```bash
npm run build
```

This will create a `dist/` folder containing the built extension files.

### 3. Load in Chrome

1. Open Chrome and navigate to `chrome://extensions/`
2. Enable "Developer mode" (toggle in the top-right corner)
3. Click "Load unpacked"
4. Select the `dist/` folder from this project

## Development

```bash
# Start development server
npm run dev

# Build for production
npm run build

# Preview production build
npm run preview

# Lint code
npm run lint
```

## Usage

1. **Connect to Ollama**: Enter your Ollama host URL (e.g., `localhost:11434`) and click "Connect"
2. **Select a Model**: Choose from available models in the dropdown menu
3. **Start Chatting**: Type your message and press Enter or click the send button
4. **Upload Images**: Click the image icon to upload images for vision-capable models
5. **Enable Features**: Toggle "Thinking" or "Web Search" as needed

## Architecture

### Project Structure

```
├── src/
│   ├── components/          # React UI components
│   │   ├── Header.tsx       # Top bar with controls
│   │   ├── MessageList.tsx  # Chat message container
│   │   ├── MessageBubble.tsx # Individual message display
│   │   └── InputArea.tsx    # Message input with image upload
│   ├── hooks/               # Custom React hooks
│   │   ├── useChat.ts       # Chat logic and streaming
│   │   ├── useHostConnection.ts  # Connection management
│   │   └── useOllamaModels.ts   # Model fetching
│   ├── services/            # API and tool services
│   │   ├── ollama.ts        # Ollama API integration
│   │   ├── toolExecutor.ts  # Tool calling framework
│   │   └── webSearch.ts     # Web search implementation
│   ├── types/               # TypeScript type definitions
│   └── styles/              # Global styles
├── public/                  # Extension static assets
│   ├── manifest.json        # Chrome extension manifest
│   └── background.js        # Extension background worker
└── dist/                    # Built extension (after build)
```

### Key Components

- **Background Worker**: Handles Ollama API calls via Chrome extension messaging
- **Streaming Architecture**: Uses Chrome runtime messaging for efficient streaming responses
- **Type Safety**: Full TypeScript coverage for all components and services

## Technology Stack

- **React 19** - UI framework
- **TypeScript** - Type-safe development
- **Vite** - Build tool and dev server
- **Tailwind CSS** - Utility-first styling
- **React Markdown** - Markdown rendering with GFM support
- **Highlight.js** - Code syntax highlighting
- **Chrome Extension API** - Browser extension functionality

## Configuration

### Ollama Host

By default, the extension connects to `http://localhost:11434`. You can change this in the UI by editing the host URL field.

**Note**: Use `127.0.0.1` instead of `localhost` if you encounter CORS issues in Chrome extensions.

### Model Capabilities

The extension automatically detects model capabilities:
- **Image Support**: Available for vision models (e.g., llava, bakllava)
- **Tool Support**: Models that support function calling
- **Thinking Support**: Models with reasoning capabilities (e.g., o1, thinking models)

## Troubleshooting

### Connection Issues
- Ensure Ollama is running: `ollama serve`
- Verify the host URL is correct (try `127.0.0.1:11434` instead of `localhost:11434`)
- Check that CORS is enabled in your Ollama configuration

### Model Not Loading
- Verify models are downloaded: `ollama list`
- Pull a model if needed: `ollama pull gemma4:2b`

### Streaming Issues
- Check Chrome extension permissions in `manifest.json`
- Ensure background worker is running

## Contributing

Contributions are welcome! Please feel free to submit issues and pull requests.

## License

This project is open source.

## Acknowledgments

- [Ollama](https://ollama.ai/) - Local LLM runtime
- [React](https://react.dev/) - UI framework
- [Vite](https://vitejs.dev/) - Build tool
