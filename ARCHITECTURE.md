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
│  services/    domain logic │ chrome. │                             │
│  utils/       leaf helpers │ runtime │  (DNR rules strip Origin/   │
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
through the background worker, which owns stream jobs and the DNR header rules
and serves the long-lived streaming ports. Host permission prompts are issued
page-side before a host or tab is used. The message protocol is a typed
discriminated union in `shared/messaging.ts`: requests, stream events, and a
`ResponseByRequestType` map that types both the page-side sender and every
router handler.

## Source Layout

```
src/
├── api/                  Pure HTTP. No chrome.* imports; usable anywhere.
│   ├── ollama/client.ts    fetchModels, checkConnection, getModelCapabilities,
│   │                       embedBatch (legacy fallback), pullModel, streamChat
│   ├── search.ts           HTML search: one transport, per-engine parser map
│   ├── pageContent.ts      page fetch (SSRF guard, byte cap, charset) and HTML→text
│   ├── ndjson.ts           the one NDJSON stream reader
│   └── utils.ts            ApiError, toApiError/safeFetch, buildApiUrl, withDeadline
├── background/           Service worker: routing, stream jobs, page reads, DNR setup
├── shared/               Typed messaging protocol (WEB_SEARCH, READ_PAGES, …),
│                         stream-port naming, and embed contract (page ↔ worker)
├── services/             Page-side domain: turn assembly, tools, context, RAG
│   ├── portStream.ts       worker-stream transport: keepalive, watchdog, abort
│   ├── turnContext.ts      one turn's prompt: attachments, excerpts, history
│   ├── chatTurn.ts         one user turn: stream, run tools, repeat
│   ├── ollama.ts           chatStream over portStream; request/response helpers
│   ├── webSearch.ts, toolExecutor.ts, contextProcessor.ts, pageReader.ts
│   │                       (READ_PAGES → mapped, budgeted page extracts)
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
├── utils/                Leaf helpers (host URL/permissions, PDF/text extraction, …)
│   ├── pageBudget.ts     CJK-weighted context share and fair-share page trimming
│   ├── searchUrl.ts      result href → fetchable URL (duckduckgo uddg, bing ck/a)
│   └── rag/              chunker, cjk, vectorStore (in-memory), blocks, pdfText,
│                         pdfPages (page walk shared with the eval harness),
│                         scriptCensus, glyphLoss, tokenCost, embedModelSelector
├── dev/                  Dev-only harness (RAG self-check); nothing imports it
│                         except main.tsx behind a debug flag
├── constants/            One definition per constant (endpoints, timeouts,
│                         search, page reading, RAG, tabs, DNR, UI)
└── types/                api.ts, messages.ts, search.ts, rag.ts, tabs.ts
                          (`index.ts` is the only import surface; lint rejects
                          deep imports so a shape never has two paths)
```

Supporting code outside `src/`:

```
scripts/
├── rag-eval/             Harness; loads production modules through Vite SSR
├── copy-cmaps.mjs        Populates public/cmaps from pdfjs-dist before dev/build
└── run-tests.mjs         Bundles tests/*.test.ts with esbuild and runs node:test
tests/                  node:test behavior and contract tests
```

`utils/pdfConfig.ts` points pdf.js at the bundled worker and the extension's
`cmaps/` directory; `scripts/copy-cmaps.mjs` populates `public/cmaps` from the
installed `pdfjs-dist` on every dev run and build. Without those files a CID
font that carries no `ToUnicode` map — how much Chinese is typeset — decodes to
nothing, so they belong to the extraction path rather than being an optional
asset.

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
in-memory vector store. Children are the embedding unit and parents are the
reading unit: retrieval searches child vectors and injects deduped parent
sections. Indexed PDFs stay attached across turns with empty content and a
`docId`; `services/rag/retrieve` searches per question. A readable document
with no embedding model is deferred behind an install dialog and indexed once
the pull (`OLLAMA_PULL`) completes; a document whose extraction is blocked is
registered with the reason alone, so retrieval and the UI report it as not
searchable instead of showing a green badge. The thresholds that gate stuffing
and injection are CJK-weighted token budgets rather than raw character counts;
chunk ceilings are script-specific character bands capped by an estimated token
budget. The measured retrieval design, its evaluation history, and the limits
that remain are in `docs/rag-retrieval-strategy.md`.

### Model capabilities
`hooks/useModelSelection` owns the whole protocol: the per-host capability
cache keyed by model, the selected model, and the thinking/web-search/page-read
toggles gated by the selection. `App` only reads the result; `pickDefaultModel`
(`utils/modelSelection.ts`) is the one rule for which model starts selected.
No duplicated capability state.

### Search page reading
The page-reading toggle requests the optional `https://*/*` and `http://*/*`
origins directly in its click handler (`utils/hostPermission`), because Chrome
only shows that prompt inside a user gesture; a denial keeps the toggle off and
shows a notice instead of failing. With the toggle on, `useChat` passes
`readPages` and `contextLength` into `chatTurn`, which spends a per-turn cap of
six pages and hands `toolExecutor` the remaining budget. `toolExecutor` calls
`WEB_SEARCH`, then `services/pageReader` sends `READ_PAGES` with the top three
URLs. The worker (`background/pageReader`) re-checks the grant, filters private
and non-html targets, fetches in parallel under per-page and total deadlines,
and returns text per URL; `api/pageContent` does the chrome-free fetch and
extraction, `utils/pageBudget` trims extracts to a CJK-weighted 15% of the
context window. `webSearch.formatSearchResultsForLLM` fences the extracts in
`<untrusted_web_page>` and `formatSearchResultsForDisplay` reduces them to a
per-page character count for the chat UI, so page text never reaches the
renderer, the logs, or a persisted message. Any failure — permission, fetch,
content type, empty page — leaves that result on its snippet.

### Color roles
Every color role is a CSS variable in `styles/globals.css` with its light and
dark values; Tailwind exposes them as semantic utilities (`surface-*`, `text-*`,
`border-*`, `accent*`, `status-*`, `link*`, `code-*`, `table-*`,
`surface-destructive*`). The files that write class names may not use
Tailwind's palette or hand-write `dark:` variants — `eslint.config.js` rejects
both, so dark mode cannot grow a second set of colors.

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
npm run lint            # eslint .: layer direction, framework-free lower layers, logger-only console, token-only color (no palette or dark: variants)
npm test                # node:test baselines (tests/*.test.ts)
npm run build           # tsc -b (app, worker, tests; strict everywhere) then the Vite bundle
npm run rag:selfcheck   # shared retrieval invariants; no server required
```

`tests/verifyGate.test.ts` keeps the two workflows calling `verify` instead of
restating the commands, and keeps the release artifact set to the installable
zip with `fail_on_unmatched_files: true`. `tests/moduleGraph.test.ts` pins the
module graph: every module must stay reachable from an entry point, and the
import graph must stay acyclic.

`npm run rag:eval` loads the same production modules through Vite's SSR
pipeline for the fixture and a real PDF against a local Ollama; `--json`,
`--two-doc` and `--probe-contract` cover snapshots, cross-document ranking and
the embedding contract. Its committed baselines sit beside the harness in
`scripts/rag-eval`.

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