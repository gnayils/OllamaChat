# Optimization Task Pool

Archived 2026-12-05 — the refactor landed on `main` (`cd1cb12`) and this pool
is no longer a working ledger. The "Done" table is kept as the historical
record; only "Parked / needs a product decision" remains live.

Status values: `done`, `next`, `blocked`, `parked`.
A task is only `done` when its old implementation is deleted and all callers are
migrated — never when a parallel abstraction merely exists.

## Done

| Status | Task | Where it landed |
| --- | --- | --- |
| done | Remove unused barrel files | deleted in dd531c3 |
| done | Delete dead exports (`getTextFileType`, `getDefaultOllamaUrl`, `validateHostUrl`, `removeHostPermission`, `parseStreamChunks`, tool registry) | dd531c3, verified with grep |
| done | One `cleanAndFormatText` implementation | `utils/text.ts` (5578c16) |
| done | One `formatFileSize` home | `utils/format.ts` (5578c16) |
| done | One text-file accept list | `textFileProcessor.ts` export (5578c16) |
| done | One default host constant | `constants/ollama.ts` (871d32c) |
| done | One host-origin-pattern builder | `utils/hostPermission.ts` (871d32c) |
| done | Typed, exhaustive message router | `background/messageRouter.ts`, no `as Extract` casts (0082441) |
| done | Tab DOM extraction out of `messageRouter` | `background/tabs.ts` (0082441) |
| done | One NDJSON streaming reader | `api/ndjson.ts`; chat + pull use it (this batch) |
| done | One place decides chat retry/error reporting | `handleChatStream`; timeout actually reaches `fetch` (this batch) |
| done | Async queue replaces the 100 ms poll in `chatStream` | `utils/asyncQueue.ts`, `tests/asyncQueue.test.ts` |
| done | `npm test` runner + first baselines | `scripts/run-tests.mjs`, `tsconfig.test.json`, `tests/` |
| done | Parameter object for `sendMessage` | `SendMessageRequest` / `ComposerSubmission` in `types/messages.ts` |
| done | One text-file attachment payload type | `TextFileAttachmentPayload` replaces four inline tuples |
| done | Structured attachment context | `AttachmentSystemMessage`; no `content.includes(...)` in `useChat` |
| done | Attachment prompt wordings live only in `contextProcessor` | `tabContext` now parses, never writes prompts |
| done | Contract tests for `@{id}` tab references | `tests/tabContext.test.ts` |
| done | `strict: true` in all tsconfigs | code already passed; locked in via tsconfig (f7a2208) |
| done | Layer boundaries enforced by lint | `eslint.config.js`; probe-tested both directions (f7a2208) |
| done | CI workflow running the local baseline | `.github/workflows/ci.yml` (f7a2208) |
| done | `TabInfo` out of the protocol module | `types/tabs.ts` (f7a2208) |
| done | One host-URL module | `utils/hostUrl.ts`; removes the `hooks → api` import (f7a2208) |
| done | Dev harness out of library code | `selfCheck.ts` → `src/dev/` (f7a2208) |
| done | Capability cache + model selection out of `App` | `hooks/useModelSelection`; `pickDefaultModel` tested (2c775e8) |
| done | One notice banner | `components/NoticeBanner`; three `App` copies deleted (099a885) |
| done | Contract tests for `formatRetrievedContext` and `partitionIndexes` | `tests/ragContext.test.ts`, 16 cases (1ba3925) |
| done | One worker-stream transport | `services/portStream.ts`; chat + pull use it, 100 ms poll gone (d6cd235) |
| done | One anchored-popover hook for the header dropdowns | `hooks/useAnchoredPopover` + `utils/popoverPosition`, 7 cases (c5a75f6); attachment menu keeps its flip-above rule |
| done | `Header` split by control group | `header/ModelPicker`, `HostConnectionControl`, `ModeToggles`; 424 → 64 lines (c282f5b) |
| done | One chat turn loop outside React | `services/chatTurn.runChatTurn`; 7 contract cases with fake stream/tools (9acf712) |
| done | Capability cache keyed by host | `utils/modelCapabilityCache`; late responses cannot cross hosts (ac8057d) |
| done | One way to read a thrown value | `utils/errors`; `isCancellation` deleted, ~20 sites migrated (6b52c13) |
| done | Composer submission contract | `components/composer/submission`; one producer for `@{id}`; 6 cases (849c3ec) |
| done | One routing rule for extracted documents | `services/rag/documentRoute`; `PendingRagDoc` carries its `docId`; 6 cases (cdd6390) |
| done | One origin derivation for tab permissions | composer passes `tab.url`; `parseHost` contract tested (5464d79) |
| done | Enforce framework-free lower layers, chrome-free api, logger-only console | three lint rules, probe-tested (7c22f47) |
| done | One request deadline in `api/` | `withDeadline`; four hand-rolled controllers deleted; 4 cases (a72c07c) |
| done | One home for the search default and the textarea ceiling | `SEARCH_CONFIG` only; stale `runChatTurn` reference fixed (5aa30b5) |
| done | One lifecycle for fire-and-forget stream jobs | `background/streamJobs.StreamJobs`; router controller map deleted; 6 cases (dc1143f) |
| done | One failure description for HTTP responses | `api/utils.toApiError` + `safeFetch` context; `NetworkError` deleted; 8 cases (42ffb96) |
| done | Turn preparation outside React | `services/turnContext`; one per-turn abort signal; dead `isRetrievedContextMessage` deleted; 8 cases (bde8bfe) |
| done | One extraction assessment and one `docId` | `documentRoute` assesses; `capability`/`docId` travel to ingest; `totalChars` deleted from the requests (e8e11c1) |
| done | Audit the embed-model install path | `useEmbedModel` has one ownership rule; unreachable cancellation copy deleted from `embedModelProvision` (3c72ab3) |
| done | One attachment-chip chrome | `components/AttachmentChip`; tone map, remove badge, spinner and warning icon exist once (1625247) |
| done | One anchored-menu surface | `components/PopoverPanel`; three inline portal bodies deleted (cdcb108) |
| done | One host-disconnect transition | `useHostConnection.markDisconnected`; `clearConnectionError` and the picker's dead loading branch deleted (c0eafe5) |
| done | Audit the attachment extractors for shared validation | judged not duplicate: PDF and text results and checks differ; only the accept lists and ceilings are shared, and those are already constants |
| done | One id generator | `utils/id.createId`; assistant no longer offsets by 1 ms; 2 cases (97c0808) |
| done | One popover ceiling | `constants/ui.POPOVER_MAX_SIZE`; the panel and the flip-above maths read one number (d3acf30) |
| done | One request-to-response contract | `shared/messaging.ResponseByRequestType`; sender and router handlers typed by the map; guard probe-tested (3e0a742) |
| done | One document-awaiting-index shape | `PendingRagDoc = Omit<IndexRequest,'embedModel'>`; one mapper; `FileIdentity` (3e91c03) |
| done | One stream-start send | `shared/messaging.postExtensionMessage`; both raw start sends typed (a750a29) |
| done | One stream port name | `shared/streamPort`; producer and parser share the prefix; 3 cases (885a470) |
| done | Remove dead surface from `useRagIndex` | `clearStatus` and `IndexRequest.embedModel` deleted; `PendingRagDoc = IndexRequest` (10102ec) |
| done | One search-engine vocabulary | `WebSearchRequest.engine` is `SearchEngine`; one exhaustive `SEARCH_ENGINES` map; probe-tested (a9606d5) |
| done | One cancellation representation per turn | `ChatTurnParams.isCancelled` deleted; the signal is the only source (783f74c) |
| done | One way to link a caller's abort | `utils/abort.linkAbort`; `withDeadline` and both jobs share it; 4 cases (5644397) |
| done | One stream message union for pulls | `embedClient` uses `ExtensionStreamResponse`; local shape deleted (02cf839) |
| done | Delete dead exports, second pass | five unused exports and `TIMEOUTS.EMBED_QUERY` deleted (0bb9dd4) |
| done | One PDF page walk for production and the eval harness | `utils/rag/pdfPages.readPdfPages`; `extractPdfPages` and the harness keep only their transports; 5 cases (48c9624) |
| done | One verification gate for local runs, CI and releases | `npm run verify` in package.json; both workflows call it; 3 contract cases (d610166) |
| done | Finish the semantic color-token migration | 58 palette classes replaced by tokens; `ExternalLink` is the one link chrome; palette banned by lint (aa2525d) |
| done | Ban `dark:` variants beside the colour tokens | zero uses today; one lint rule covers palette and `dark:` in App, components and icons; probe-tested (a26ad07) |
| done | Make the web-search result count one enforced contract | `clampResultCount` and the tool schema both read `SEARCH_CONFIG` min/max; 4 cases (67365fb) |
| done | One HTML search transport | `api/search.searchHtml` + exhaustive engine record; `bing.ts`, `duckduckgo.ts` and the router's copy deleted (963c049) |
| done | Release only the installable zip | `dist/*` and the unmatched-file allowance gone; `fail_on_unmatched_files: true`; contract test (738d4c6) |
| done | Remove the unused sender plumbing | `Handler`/`dispatch` take the request only; no route read Chrome's sender (5edd49f) |
| done | Third dead-export pass | audit: no dead runtime exports, orphan files or import cycles; two redundant re-exports deleted (7e1b002) |
| done | Enforce the module graph | `tests/moduleGraph.test.ts`: reachability from both build entries + Tarjan SCC; probe-tested (ec2e117) |
| done | One import path for type shapes | `types/index.ts` barrel only; deep `types/*` imports rejected in every layer; probe-tested (c43ed56) |

## High value / next

No unblocked task remains: the batch 55 import-surface rule closed the last
outlier and the convergence audit in PROGRESS.md re-checked every acceptance
criterion against the tree. Everything left below is parked or needs a product
decision.

## Later

| Status | Task | Notes |
| --- | --- | --- |
| next | Give the attachment menu the shared popover lifecycle | deliberately not merged in c5a75f6: flip-above is a different placement rule; revisiting needs a browser check |

## Parked / needs a product decision

| Status | Task | Why |
| --- | --- | --- |
| blocked | HTTPS host support | `normalizeHostUrl` rewrites to `http://`; changing it alters a product constraint |
| blocked | Merge `RAG_THRESHOLD_CHARS` and `STUFFING_CHAR_LIMIT` | small-document path has a stated compatibility requirement |
| blocked | DuckDuckGo search path | type, config, parser and manifest permission exist and README advertises it, but nothing selects `duckduckgo`; choose engine UI/fallback or delete the path |
| parked | Persist chat history across reloads | product scope, not refactoring |
| parked | Split `src/dev/selfCheck.ts` (843 lines) | dev harness by design; splitting it needs a decision on invocation, not more refactoring |
