# Ollama Chat

A Chrome (Manifest V3) extension that turns your local Ollama server into a full chat workspace: streaming conversations, capability-aware tools, web search with optional full-page reading, tab and file attachments, and private retrieval-augmented generation over large PDFs.

![Ollama Chat Screenshot](screenshot.png)

## Project Overview

Ollama Chat connects to an Ollama server running on the same machine or on your local network. Chat traffic, embeddings and model downloads go only to that server; web search queries go to Bing or DuckDuckGo. There is no backend service.

The extension detects each model's capabilities from `/api/show` (vision, tools, thinking, embeddings, context length), gates the UI on them, and assembles every turn — attachments, retrieved excerpts and history — in one page-side pipeline. Large documents are chunked in the browser, embedded locally with `all-minilm`, and searched in memory: no vector database and no document persistence.

## Key Features

### Core chat
- **Streaming responses** — token-by-token output over a long-lived worker port, with keepalive pings and an inactivity watchdog.
- **Model management** — lists models from `/api/tags`, selects a sensible default, keeps an in-memory per-host capability cache, and re-detects capabilities when the host changes.
- **Capability-gated controls** — web search, full-page reading, and thinking toggles turn off automatically for models that do not support tools or thinking; image attachment is only offered to vision models.
- **Multi-turn history** — previous turns are replayed with the prompt; Stop and New Chat abort the active stream and any in-flight retrieval.
- **Rich rendering** — GitHub-flavored Markdown, tables, external links, and LaTeX math rendered with KaTeX. Code blocks render in a monospace, scrollable surface.
- **Host management** — address box with history; loopback hosts work out of the box, LAN hosts request an optional host permission.

### Search and tools
- **Web search tool** — models can call `web_search`; results come from Bing (default) or DuckDuckGo via HTML parsing, and tool rounds are capped at three.
- **Result contract** — the tool schema and the executor share one result range (1–10, default 5), so a model cannot request more than the transport enforces.
- **Opt-in full-page reading** — with web search on, a second toggle reads the top three results of each search, up to six pages per turn. The worker fetches and extracts the text, trims it to a CJK-weighted 15% of the context window, and fences it in the tool result as untrusted content. The chat shows a per-page status line (`Page: 8,432 chars read (truncated)`, `Page: not read (timeout)`) instead of the text; a denied permission, failed fetch, unsupported type, or near-empty page leaves that result on its snippet.

Page reading is the only part that asks for access to arbitrary sites; tab attachments request just the page you attach. The button appears once web search is enabled and the selected model supports tools, and the prompt is triggered directly by the click. Nothing is read unless the grant exists, and the toggle can be switched off again without losing the grant — see [Full-page search reading](#full-page-search-reading).

### Attachments and context
- **Browser tabs** — attach open tabs from the attachment menu; the worker extracts readable page text with `chrome.scripting` (up to 102,400 characters) and asks for permission when the page is outside the declared host permissions.
- **Text files** — common text, markup, config, and source files (`.txt`, `.md`, `.html`, `.css`, `.json`, `.yaml`, `.csv`, `.js`/`.ts`, `.py`, `.java`, `.c`/`.cpp`, `.go`, `.rs`, `.swift`, `.kt`, and more) are read as UTF-8 and attached as context.
- **PDF attachments** — text is extracted with pdf.js and a per-page script census is recorded; the bundled CMaps let Chinese and other CID fonts decode correctly.
- **Local RAG for large PDFs** — small PDFs are stuffed into the prompt; documents above the retrieval threshold are chunked, embedded with `all-minilm`, and searched per question. Indexed PDFs stay attached across turns, and the most relevant parent sections are injected with page and section citations.
- **Readability gate** — a script census and glyph-loss ratio detect PDFs whose text was only partly extracted. A partly readable document is marked as such; a document that lost too much text is refused rather than presented as searchable.
- **On-demand embedding model** — if `all-minilm` is missing, the extension offers to pull it through Ollama (about 46 MB) and indexes deferred documents once the download completes.
- **Vision and thinking** — images can be attached or pasted for vision models; thinking models can stream their reasoning into a separate section.

### Developer experience
- **Strict TypeScript** across the page, worker, tests, and tooling.
- **Test suite** — behavior tests in `tests/*.test.ts`, bundled with esbuild and run with `node:test`.
- **One verification gate** — `npm run verify` runs lint, tests, the production build, and the RAG self-check; CI and releases invoke the same command.
- **RAG evaluation harness** — a labeled fixture measured with the production chunker, vector store, and ranker, with committed baseline snapshots.
- **Development logging and self-check** — `__DEV__` builds keep detailed logs and run a RAG invariants check on load; production logs only errors.

## Tech Stack

- **Frontend:** React 19, TypeScript (strict)
- **Build:** Vite 8, `vite-plugin-web-extension`; esbuild bundles the test files
- **Styling:** Tailwind CSS 3, PostCSS, semantic color tokens (light/dark)
- **Rendering:** `react-markdown`, `remark-gfm`, `remark-math`, `rehype-katex`, KaTeX
- **PDF:** `pdfjs-dist` 5, with CMap files copied from the installed package at build time
- **Extension platform:** Manifest V3 service worker, typed runtime messaging, long-lived ports, `chrome.scripting`, worker-side page fetching, Declarative Net Request, optional host permissions
- **Ollama API:** `/api/chat`, `/api/tags`, `/api/show`, `/api/embed` (fallback `/api/embeddings`), `/api/pull`
- **Tooling:** Node.js 20+, ESLint 9, `node:test`

## Project Structure

```
src/
├── api/              # Chrome-agnostic HTTP: Ollama client, HTML search, page fetch/extraction, NDJSON
├── background/       # Service worker: message routing, stream jobs, page reads, DNR rules, tab extraction
├── components/       # React UI, grouped as composer/, header/, message/ and shared chrome
├── constants/        # Endpoints, timeouts, search, page reading, RAG budgets, tabs, DNR, UI ceilings
├── dev/              # Development-only RAG self-check (not imported by production code)
├── hooks/            # Stateful React logic: chat, host connection, model selection, indexes
├── services/         # Page-side domain layer: turn assembly, tools, page reads, context, RAG
│   └── rag/          # document routing, ingest, embedding, retrieval, capability, provisioning
├── shared/           # Typed page ↔ worker messaging and the embedding contract
├── styles/           # Global styles and semantic color tokens
├── types/            # Central type definitions (index.ts is the only import surface)
└── utils/            # Leaf helpers: URLs, permissions, PDF/text extraction, search, page budgets, errors
    └── rag/          # chunker, block model, CJK and token budgets, vector store, PDF page walk
scripts/
├── rag-eval/         # Labeled RAG evaluation harness, fixture, and committed baselines
├── copy-cmaps.mjs    # Copies pdf.js CMaps into public/ before every dev run or build
└── run-tests.mjs     # Bundles and runs tests/*.test.ts with node:test
tests/                # Behavior and contract tests
```

### Key directories

- **`src/background`** — The only bridge to Chrome APIs. It owns host traffic, stream lifecycle, DNR header rules that strip `Origin`/`Referer` for Ollama requests, tab text extraction, and the search-result page reads. The page never calls Ollama directly.
- **`src/api`** — Pure HTTP and parsing with no `chrome.*` imports — Ollama requests, search HTML, page bodies and their text extraction — so it can be exercised outside the extension.
- **`src/services`** — Prompt assembly (`turnContext`), the tool loop (`chatTurn`), search/tool execution, page-read orchestration, and the RAG pipeline. These read as domain logic; Chrome communication goes through `shared/messaging`.
- **`src/utils/rag`** — The retrieval mechanics: structure-aware chunking, CJK-aware budgets, glyph-loss measurement, and an in-memory vector store shared with the evaluation harness.
- **`scripts/rag-eval`** — Loads production modules through Vite's SSR pipeline, so a change in the shipped code moves the measured numbers. It is never bundled into `dist/`.

## Getting Started

### Prerequisites

- [Ollama](https://ollama.ai/) running locally or reachable on your LAN.
- Node.js 20 or newer and npm (CI targets Node 20).
- Chrome or a Chromium-based browser.

### Installation and development

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Start the development build**
   ```bash
   npm run dev
   ```
   Vite watches the sources and writes the extension to `dist/`.

3. **Load the extension**
   - Open `chrome://extensions/`.
   - Enable **Developer mode**.
   - Choose **Load unpacked** and select the `dist/` directory.
   - Click the extension icon to open the chat page in a new tab.

4. **Production build**
   ```bash
   npm run build
   ```
   `npm run build:debug` produces an unminified bundle with inline source maps, development logging, and the RAG self-check enabled.

### Releases

Pushing a `v*` tag runs the full verification gate and publishes a draft GitHub release with `ollama-chat-<tag>.zip`. Unzip it and load the extracted directory as an unpacked extension.

## Configuration

### Ollama host

The address box defaults to `localhost:11434` and remembers previously used hosts. Both `localhost` and `127.0.0.1` are pre-granted; any other host triggers an optional-permission prompt the first time it is used. Addresses are normalized to plain HTTP, which is the stated product constraint for LAN servers.

The context length reported by `/api/show` sizes retrieved excerpts; when it is unknown, the extension assumes a 4,096-token window.

### Full-page search reading

The page-reading toggle requests the optional `https://*/*` and `http://*/*` origins when it is clicked. The grant has to be that broad because the result URLs are only known at search time; per-site prompts would interrupt the chat on every new domain. Chrome shows one prompt, denial is not an error (search falls back to snippets and a notice appears), and switching the toggle off stops reading without revoking the grant — broad patterns can overlap what the extension was granted for other reasons.

Every read is re-checked against that grant. The worker refuses loopback, private, link-local, CGNAT and `*.local` targets both before the request and on the final redirect URL, sends no cookies or referrer, accepts only HTML/plain-text responses, and caps each body at 1.5 MiB. Extracted text is treated as untrusted data: it is fenced in the tool result, never rendered in the chat UI, and never logged or persisted. Page URLs and extracts leave the browser only to the configured Ollama host, which is where the assembled prompt goes.

The limits live in `src/constants/pageReader.ts`: three pages per search, six per turn, 12,000 extracted characters per page, 8 s per page and 15 s per call, and a 15% share of the model's context window clamped to 1,000–6,000 weighted characters. Only URLs returned by the current `web_search` call are read; there is no standalone page-read tool.

### Constants

Tunables live under `src/constants/`:

- **`ollama.ts`** — default host, API endpoints, default capabilities.
- **`search.ts`** — default engine, result range, search URLs and user agents.
- **`pageReader.ts`** — page-read permissions, page caps, fetch timeouts, byte and character limits, and the context share given to page extracts.
- **`timeouts.ts`** — request deadlines, stream inactivity, keepalive and embed batch timeouts.
- **`rag.ts`** — every retrieval tunable: thresholds, child/parent sizes, token budgets, score floor and relative window, embedding model and download size, glyph-loss and script gates. Comments record the measurement or trade-off behind each value.
- **`chat.ts`** — tool-round ceiling.
- **`tabs.ts`** — tab list protocol exclusions and extracted-text limit.
- **`dnr.ts`** — Declarative Net Request rule IDs.
- **`ui.ts`** — shared popover size ceiling.

### Local embeddings and documents

`all-minilm` is the only embedding model, so one vector space covers all indexes. It is never bundled: the extension asks Ollama to pull it (about 46 MB) only when a document needs an index and the model is absent. The index is in memory and page-side, built from `Float32Array` vectors; reloading the extension discards it, and re-attaching the PDF rebuilds it. Documents under the 24,000-weighted-character threshold are sent in full unless extraction reported blocking text loss; larger ones are searched instead.

### Logging

`src/utils/logger.ts` is the only console surface. `log`/`info`/`warn`/`debug` are suppressed in production builds; errors are always reported. Use `npm run dev` or `npm run build:debug` for verbose logs.

## Testing and Verification

```bash
npm run lint            # ESLint: layer boundaries, framework-free lower layers, color tokens
npm test                # node:test behavior baselines
npm run build           # tsc -b (page, worker, tests) then the Vite production bundle
npm run rag:selfcheck   # RAG invariants, no server required
npm run verify          # the gate above, in order
```

CI runs `npm run verify` on every push to `main` and every pull request; the release workflow runs it again before packaging.

### RAG evaluation harness

The harness needs a local Ollama with the embedding model:

```bash
ollama pull all-minilm
npm run rag:eval
```

It generates a labeled 10-page fixture, runs extraction → chunking → embedding → ranking with the production modules, and reports hit@1, hit@4, MRR, chunk shape, duplication, coverage, embed-request count, and the score separation band.

Useful options:

```bash
npm run rag:eval -- --pdf path/to/file.pdf --labels labels.json
npm run rag:eval -- --json            # write a committed snapshot (baseline.json)
npm run rag:eval -- --two-doc         # split the fixture into two documents (scenario 13)
npm run rag:eval -- --probe-contract  # verify truncate:false behavior against the server
```

`--host http://host:11434` overrides the server; `OLLAMA_HOST` does the same. The committed snapshots (`scripts/rag-eval/baseline.json`, `two-document.json`) are the evidence behind every threshold change.

## Architecture

`ARCHITECTURE.md` describes the layers, message protocol, streaming path, search page-reading flow, attachment/RAG flow, color roles, and the verification gate. `docs/rag-retrieval-strategy.md` records the measured retrieval design, its phases, and the limits that remain. Changes are expected to keep the module graph and lint boundaries intact — `tests/moduleGraph.test.ts` and `eslint.config.js` enforce them.

## Contributing

Contributions are welcome! Please open an issue or pull request. Run `npm run verify` before submitting; the same gate runs in CI.

## License

This project is open source.
