# Ollama Chat — Architecture

Chrome MV3 extension: a React 19 + TypeScript chat page for a local (or LAN)
Ollama server, with web search, tab/file context, and local RAG over large PDFs.
Built with Vite + `vite-plugin-web-extension`; styling via Tailwind.

## System Overview

```
┌────────────────────────────┐         ┌─────────────────────────────┐
│  Extension page (React)    │         │  Background service worker  │
│                            │         │                             │
│  components/  UI           │         │  background/messageRouter   │
│  hooks/       state logic  │ ──────► │  background/ollamaService   │
│  services/    abstractions │ chrome. │                             │
│  utils/       pure logic   │ runtime │  (DNR rules strip Origin/   │
│                            │ messages│   Referer for /api/*)       │
└────────────────────────────┘         └──────────────┬──────────────┘
                                                      │
                                           api/ (pure HTTP, no Chrome APIs)
                                                      │
                                        ┌─────────────┴─────────────┐
                                        ▼                           ▼
                                  Ollama server               Bing / DuckDuckGo
                                  (chat, embed, pull)         (HTML search)
```

The page never calls `fetch` against Ollama directly: all server traffic goes
through the background worker, which owns host permissions, streaming ports,
and header rules. The message protocol is a typed discriminated union in
`shared/messaging.ts`: requests, stream events, and a `ResponseByRequestType`
map that types both the page-side sender and every router handler.

## Source Layout

```
src/
├── api/                  Pure HTTP. No chrome.* imports; usable anywhere.
│   ├── ollama/client.ts    fetchModels, checkConnection, streamChat, show, embed, pull
│   ├── search.ts           HTML search: one transport, per-engine parser map
│   ├── ndjson.ts           the one NDJSON stream reader
│   └── utils.ts            ApiError, toApiError/safeFetch, buildApiUrl, withDeadline
├── background/           Service worker: routing, stream jobs (start/cancel/release), DNR setup
├── shared/               Typed messaging protocol + embed contract (page ↔ worker)
├── services/             Page-side abstractions over the messaging layer
│   ├── portStream.ts       worker-stream transport: keepalive, watchdog, abort
│   ├── turnContext.ts      one turn's prompt: attachments, excerpts, history
│   ├── chatTurn.ts         one user turn: stream, run tools, repeat
│   ├── ollama.ts           chatStream over portStream; request/response helpers
│   ├── webSearch.ts, toolExecutor.ts, contextProcessor.ts
│   └── rag/                ingest, embedding, embedClient, retrieve, capability,
│                           documentRoute (assess + stuff/index/defer), embedModelProvision
├── hooks/                useChat (state + per-turn abort; assembly is in services),
│                         useHostConnection, useRagIndex, useEmbedModel,
│                         useModelSelection (capability cache + gated toggles),
│                         useAnchoredPopover (popover lifecycle)
├── components/
│   ├── composer/         useAttachments (single attachment store), useAttachmentMenu,
│   │                     submission (draft → message contract), AttachmentChips,
│   │                     AttachmentMenu, types
│   ├── header/           ModelPicker, HostConnectionControl, ModeToggles
│   ├── message/          MarkdownContent, ReferencedAttachments, MessageSection,
│   │                     ThinkingSection, ToolProgressSection
│   └── *.tsx             App-level components compose the above (Header is layout only)
├── utils/                Pure helpers (host URL/permissions, error reading, PDF/text extraction, …)
│   └── rag/              chunker, cjk, vectorStore (in-memory), blocks, pdfText,
│                         pdfPages (page walk shared with the eval harness),
│                         scriptCensus, glyphLoss, tokenCost
├── dev/                  Dev-only harness (RAG self-check); nothing imports it
│                         except main.tsx behind a debug flag
├── constants/            One definition per constant (endpoints, RAG budgets, DNR)
└── types/                api.ts, messages.ts, search.ts, rag.ts, tabs.ts
                          (`index.ts` is the only import surface; lint rejects
                          deep imports so a shape never has two paths)
```

## Key Flows

### Streaming chat
`useChat` → `services/ollama.chatStream` → `OLLAMA_CHAT_STREAM` → worker →
`api/ollama.streamChat`. Chunks return as `OLLAMA_STREAM_CHUNK` messages matched
by `requestId`; a long-lived port with keepalive pings keeps the worker alive
during model loads. Tool rounds loop in `services/chatTurn` (tools executed via
`toolExecutor` → `WEB_SEARCH`). The result count is clamped by
`utils/search.clampResultCount` to the same `SEARCH_CONFIG` range the tool
schema advertises.

### Attachments and local RAG
`useAttachments` owns one chronological attachment list (tabs, images, PDFs,
text files) — the single source of truth; per-type views are derived. Small
PDFs are stuffed into the prompt; large or text-lossy PDFs are chunked,
embedded with `all-minilm` via the worker (`OLLAMA_EMBED`), and held in an
in-memory vector store. Indexed PDFs stay attached across turns with empty
content and a `docId`; `services/rag/retrieve` searches per question. If no
embedding model exists yet, the document is deferred behind an install dialog
and indexed once the pull (`OLLAMA_PULL`) completes. Budgets throughout are
token budgets (CJK-weighted), not raw character counts.

### Model capabilities
`hooks/useModelSelection` owns the whole protocol: the per-model capability
cache, the selected model, and the thinking/web-search toggles gated by the
selection. `App` only reads the result; `pickDefaultModel`
(`utils/modelSelection.ts`) is the one rule for which model starts selected.
No duplicated capability state.

### Colour roles
Every colour role is a CSS variable in `styles/globals.css` with its light and
dark values; Tailwind exposes them as semantic utilities (`surface-*`, `text-*`,
`border-*`, `status-*`, `link*`, `surface-destructive*`). The files that write
class names may not use Tailwind's palette or hand-write `dark:` variants —
`eslint.config.js` rejects both, so dark mode cannot grow a second set of
colours.

## Verification

Every change must keep this gate green. The list lives once, in `package.json`'s
`verify` script; CI runs it on every push to `main` and every pull request, and
the release workflow runs it before packaging, so a tag cannot ship an
unverified bundle:

```
npm run verify
```

What it runs, in order:

```
npm run lint        # eslint .: layer direction, framework-free lower layers, logger-only console, token-only colour (no palette or dark: variants)
npm test            # node:test baselines (tests/*.test.ts)
npm run build       # tsc -b (app, worker, tests; strict everywhere) then the Vite bundle
npm run rag:selfcheck
```

`tests/verifyGate.test.ts` keeps the two workflows calling `verify` instead of
restating the commands, and keeps the release artifact set to the installable
zip with `fail_on_unmatched_files: true`.

Layer direction is machine-checked, not just documented — see
`docs/governance/decisions/0001-layering-and-verification.md`.

## Principles

1. **Separation of concerns** — api/ is Chrome-agnostic; background/ owns
   chrome.* side effects; components render, hooks own stateful logic.
2. **Single source of truth** — one type per shape, one implementation per API
   call, one store per domain (attachments, capability cache, vector index).
3. **Type safety** — strict TypeScript, no `any`; messages are discriminated
   unions so illegal payloads fail at compile time.
4. **Behavior over mechanics in the UI** — the composer shows attachments and
   their state, never internal machinery.