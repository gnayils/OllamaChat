# Architecture Governance — Progress

Status: completed — branch `refactor/architecture-governance` was merged into
`main` as `cd1cb12` ("merge: architecture governance refactor") on 2026-12-05;
the worktree and branch were then deleted. This document is retained as the
batch ledger and convergence audit.
Goal: converge the codebase toward one authoritative implementation per business
concept, deep modules with stable interfaces, and machine-enforced boundaries —
without changing user-visible behavior or the Ollama contract.

## Verification baseline

Every batch must keep the one gate green before it is committed; the command
list lives in `package.json` (see ARCHITECTURE.md):

```
npm run verify
```

`npm run build` also exercises `scripts/copy-cmaps.mjs` and the web-extension
manifest, so it is the closest thing to a packaging smoke test.

`.github/workflows/ci.yml` runs the same five commands on every push to `main`
and every pull request, so the baseline cannot silently rot.

## Architecture map (as built, after this branch)

```
types/        shapes only, no runtime code
constants/    one definition per tunable, no duplicated literals
utils/        pure helpers; may not import services/, hooks/, components/
api/          fetch + parsing; Chrome-agnostic, may not import chrome types
shared/       page↔worker protocol (discriminated unions, typed send helpers)
background/   service worker: routing, streaming fan-out, DNR
services/     page-side domain layer over the protocol
hooks/        React state owners
components/   presentation only
```

Dependency direction is enforced by ESLint (`no-restricted-imports`), not by
convention. See `decisions/0001-layering-and-verification.md`.

## State ownership map

| State | Owner | Notes |
| --- | --- | --- |
| attachments (all types) | `composer/useAttachments` | one chronological list; per-type views derived |
| RAG index statuses | `hooks/useRagIndex` | queue of one-at-a-time ingest jobs |
| vector indexes | `utils/rag/vectorStore` | module-level Map, page-side only |
| embed-model install | `hooks/useEmbedModel` | server identity invalidates progress |
| model capability cache + selection | `hooks/useModelSelection` | cache is keyed by host; owns the selected model and the capability-gated toggles |
| chat messages / stream | `hooks/useChat` | prompt assembly is `services/turnContext`; ephemeral turn context never persisted |
| host + model list | `hooks/useHostConnection` | history in localStorage |

## Batch log

| # | Batch | Outcome | Commit |
| --- | --- | --- | --- |
| 0 | Governance baseline | worktree, docs, verified `tsc`/`lint`/`rag:selfcheck` | 08247fe base |
| 1 | Deletion over accumulation | unused barrels + dead exports removed | dd531c3 |
| 2 | Canonical text/format helpers | one cleaner, one size formatter, one accept list | 5578c16 |
| 3 | Host address SSOT | one default host, one origin-pattern builder | 871d32c |
| 4 | Typed message router | exhaustive handler map, zero `as Extract` casts, tab extraction extracted | 0082441 |
| 5 | One NDJSON reader | chat + pull share `readNdjson`; one chat failure path; timeout reaches `fetch` | 31ac5a6 |
| 6 | Stream transport | `AsyncQueue` replaces the 100 ms poll; lossy dedupe removed; `npm test` baseline | d7c0002 |
| 7 | Outgoing message contract | `SendMessageRequest` replaces 7 positional arguments; one text-file payload type | 9debf55 |
| 8 | Structured attachment context | `AttachmentSystemMessage` replaces string-prefix classification | 07e249d |
| 9 | Enforceable architecture | `strict`, import boundaries, `npm test`, CI workflow | f7a2208 |
| 10 | Model capability ownership | capability cache + selection moved out of `App` | 2c775e8 |
| 11 | One notice banner | three `App` banner copies → `NoticeBanner` | 099a885 |
| 12 | Retrieval contracts | 16 cases for `formatRetrievedContext` / `partitionIndexes` | 1ba3925 |
| 13 | One worker-stream transport | `portStream`; the pull 100 ms poll is gone | d6cd235 |
| 14 | One anchored popover | header menus share `useAnchoredPopover` + tested placement math | c5a75f6 |
| 15 | Header split | 424 → 64-line layout; three control components | c282f5b |
| 16 | One chat turn loop | `services/chatTurn`; `useChat` keeps only React state | 9acf712 |
| 17 | Per-host capability cache | `utils/modelCapabilityCache`; no cross-host stale entries | ac8057d |
| 18 | One error reading | `utils/errors`; `isCancellation` deleted, ~20 call sites migrated | 6b52c13 |
| 19 | Composer submission contract | `composer/submission` + `formatTabReferences`; textarea no longer spells `@{id}` or filters payloads | 849c3ec |
| 20 | Document routing | `services/rag/documentRoute`; stuff/index/defer + weighted ceiling + docId in one tested rule | cdd6390 |
| 21 | One origin derivation | composer hands the tab URL to `hostPermission`; `parseHost` contract pinned | 5464d79 |
| 22 | Enforceable properties | lint rejects React below hooks/, `chrome.*` in api/, `console.*` outside the logger | 7c22f47 |
| 23 | One request deadline | `api/utils.withDeadline`; four hand-rolled controllers deleted | a72c07c |
| 24 | Tunable SSOT | search default lives only in `SEARCH_CONFIG`; textarea ceiling named once | 5aa30b5 |
| 25 | Stream job lifecycle | `background/streamJobs`; the router's controller map is gone | dc1143f |
| 26 | One failed-response adapter | `api/utils.toApiError`; `safeFetch` stops discarding Ollama's reason | 42ffb96 |
| 27 | Turn preparation out of React | `services/turnContext`; one per-turn abort signal; dead marker helper deleted | bde8bfe |
| 28 | One extraction assessment | `documentRoute` assesses once; `docId`/`capability` travel into ingest | e8e11c1 |
| 29 | One install owner, one stream cleanup | `useEmbedModel` ownership rule; dead install-abort copy deleted; pull cleanup in `finally` | 3c72ab3 |
| 30 | One chrome for attachment chips | `components/AttachmentChip`; shell tone, remove badge, spinner and warning icon exist once | 1625247 |
| 31 | One anchored-menu surface | `components/PopoverPanel`; portal, panel classes, scroll body and the 400 px ceiling exist once | cdcb108 |
| 32 | One host-disconnect transition | `useHostConnection.markDisconnected`; dead `clearConnectionError` and picker loading branch deleted | c0eafe5 |
| 33 | One id generator | `utils/id.createId`; local `newId`, `Date.now()` message ids and the `+1` assistant offset deleted | 97c0808 |
| 34 | One popover ceiling | `constants/ui.POPOVER_MAX_SIZE`; panel clamp and flip-above fallback read one number | d3acf30 |
| 35 | One request-to-response contract | `shared/messaging.ResponseByRequestType`; 7 dead interfaces revived, 8 inline shapes deleted, sender and handlers typed | 3e0a742 |
| 36 | One document-awaiting-index shape | `PendingRagDoc = Omit<IndexRequest,'embedModel'>`; one mapper; `FileIdentity` names the file fields | 3e91c03 |
| 37 | One stream-start send | `shared/messaging.postExtensionMessage`; the two raw start sends are type-checked | a750a29 |
| 38 | One stream port name | `shared/streamPort` builds and parses `ollama-stream-<id>`; page and worker both import it | 885a470 |
| 39 | Dead surface removed | `useRagIndex.clearStatus` and the never-set `IndexRequest.embedModel` deleted; `PendingRagDoc = IndexRequest` | 10102ec |
| 40 | One search-engine vocabulary | `WebSearchRequest.engine` is `SearchEngine`; one exhaustive map replaces the cast and ternary | a9606d5 |
| 41 | One cancellation representation | `ChatTurnParams.isCancelled` deleted; the turn's signal drives both the stream and the loop checks | 783f74c |
| 42 | One abort link | `utils/abort.linkAbort`; `withDeadline` and both worker jobs share it; 4 cases | 5644397 |
| 43 | One stream union for pulls | `embedClient` consumes `ExtensionStreamResponse`; local `PullStreamMessage` deleted | 02cf839 |
| 44 | Dead exports, second pass | `DEFAULT_OLLAMA_BASE_URL`, `MessageHandler`, `embedOne`, `listIndexes`, `ShowModelRequest`, `TIMEOUTS.EMBED_QUERY` deleted | 0bb9dd4 |
| 45 | One PDF page walk | `utils/rag/pdfPages.readPdfPages`; `extractPdfPages` and the eval harness both call it; 5 cases | 48c9624 |
| 46 | One verification gate | `npm run verify` is the only gate list; CI and release call it; 3 contract cases | d610166 |
| 47 | Semantic colour tokens, finished | palette utilities gone from components; `link*` and `surface-destructive*` added; lint rule | aa2525d |
| 48 | No `dark:` variants | one rule covers palette and `dark:` utilities in every file that writes class names; probe-tested | a26ad07 |
| 49 | Enforced web-search result range | `clampResultCount` + `SEARCH_CONFIG` min/max feed the tool schema; 4 cases | 67365fb |
| 50 | One HTML search transport | `api/search.searchHtml` + exhaustive engine record; `bing.ts`, `duckduckgo.ts` and the router's copy deleted | 963c049 |
| 51 | Release only the installable zip | `dist/*` and the unmatched-file allowance gone; contract test; probe-tested | 738d4c6 |
| 52 | No unused sender plumbing | `Handler`/`dispatch` take the request only; sender validation documented at the listener boundary | 5edd49f |
| 53 | Dead-export audit, two re-export paths deleted | no dead runtime exports, orphan files or import cycles; `ToolCall`/`RagComposerProps` re-exports removed | 7e1b002 |
| 54 | Module graph is a contract test | reachability + Tarjan SCC from the two build entry points, enforced by `npm test`; probe-tested | ec2e117 |
| 55 | One import path for type shapes | `vectorStore` uses the `types` barrel; every layer's lint config bans `**/types/**`; probe-tested | c43ed56 |

### Batch 5 behavior notes

- A failure now reaches the page exactly once, from `handleChatStream`. Before,
  every attempt sent `OLLAMA_STREAM_ERROR` and the router sent another one.
- The 5-minute `CHAT_REQUEST` timeout now aborts the fetch. Previously the
  controller was created and never wired, so a hung request never timed out.
- A retry is only attempted when no chunk was delivered: restarting after part
  of an answer was streamed would append a second answer to the first.
- A non-2xx chat response keeps Ollama's `{"error": "..."}` text instead of
  `404 404 Not Found`.

### Batch 6 behavior notes

- `chatStream` yields chunks in arrival order through `AsyncQueue`; the
  `model-created_at-content.length` dedupe key is gone. That key collapsed every
  thinking-only chunk (empty `content`) with a repeated timestamp, so thinking
  text could be dropped.
- The page-side inactivity guard is now a watchdog that fires after
  `TIMEOUTS.STREAM_INACTIVITY` of silence, instead of a condition polled every
  100 ms. Abort still surfaces as a `DOMException` named `AbortError`, which is
  what `useChat` checks for.
- `npm test` runs `node:test` bundles produced by esbuild; the first baselines
  cover `AsyncQueue` and `readNdjson`.

### Batch 7 behavior notes

- A turn is one `SendMessageRequest` object from the composer to `useChat`; the
  composer produces `ComposerSubmission` and the App adds the model and toggles
  it owns. No behavior change on the wire.
- `TextFileAttachmentPayload` is the single name for the `{name, content, size}`
  tuple that used to be re-declared inline in four files. `ReferencedTextFile`
  stays separate: it is the display record, not the input contract.

### Batch 8 behavior notes

- `processUserContext` returns `AttachmentSystemMessage[]` tagged with
  `source: 'tab' | 'pdf' | 'text-file'` and an `ephemeral` flag. `useChat` no
  longer re-classifies the messages with `content.includes('[Referenced Tab]')`
  and friends, so the prompt wording can change without breaking the history.
  The wire prompt text is unchanged.
- One list replaces the previous `systemMessages` + `transientSystemMessages`
  pair; `ephemeral` is the only thing that separates them, so attachment order
  is preserved across both.
- The `@{id}` tab-reference parser now has contract tests
  (`tests/tabContext.test.ts`).

### Batch 9 behavior notes

- No runtime behavior changed. This batch makes the architecture enforceable:
  - `strict: true` in all three tsconfigs. The code already passed strict with
    zero errors, so this only locks the property in.
  - `TabInfo` moved from `shared/messaging.ts` to `types/tabs.ts`. The protocol
    module is no longer the accidental home of a domain shape, and `utils/` can
    type tab helpers without importing `shared/`.
  - `parseHost`/`normalizeHostUrl`/`isLoopbackHost` moved from
    `hostPermission.ts`/`api/utils.ts`/`useHostConnection.ts` into
    `utils/hostUrl.ts`; the three files imported the same logic from different
    layers before, which inverted dependencies (`hooks → api`).
  - `selfCheck.ts` moved from `utils/rag/` to `dev/`. It is a dev-only harness,
    not library code; living under `utils/` made it import `services/` and
    `utils/rag/` look like it owned the RAG eval path. Both entry points
    (`src/main.tsx` debug flag, `scripts/rag-eval/load-production.js`) are updated.
- ESLint now enforces the layer matrix in `eslint.config.js`
  (`no-restricted-imports` per layer). Probe files confirmed that an illegal
  `types → utils` import fails while a legal `background → types` import passes.
- `npm test` remains 15 passing baselines; the CI workflow runs the same gate.

### Batch 10 behavior notes

- `useModelSelection` now owns the capability cache, the selected model, and
  the thinking/web-search toggles: they are all answers to "what can the
  selected model do", so they must not diverge. `App` lost four `useState`
  calls and ~70 lines of fetch/auto-select/reset logic; `Header` and
  `useEmbedModel` still receive the cache.
- `pickDefaultModel` is the one rule for the default model ("first with
  completion"), covered by `tests/modelSelection.test.ts` (5 cases).
- Behavior is unchanged, including the render-phase adjustments: a model is
  selected once capabilities land, and a toggle the model cannot honour is
  switched off. One pre-existing limitation is recorded in TASKS.md: the
  cache is keyed by model name, so switching hosts keeps stale entries until
  each fetch returns.

### Batch 11 behavior notes

- The three page-level banners in `App` (connection error, embedding-install
  error, chat error) now render through `NoticeBanner`. Their markup was
  identical apart from tone and the optional dismiss button, so the component
  is now the only place that owns the icon, spacing and color tokens. Rendered
  output is unchanged; the build still emits all four status classes.

### Batch 12 behavior notes

- No production code changed. `formatRetrievedContext` and `partitionIndexes`
  had self-check coverage only inside the 800-line dev harness; the same rules
  (reading order, CJK-weighted budget, whole-chunk skip, schema→model→dimension
  precedence, per-document rejection) now run in `npm test` (16 cases).

### Batch 13 behavior notes

- `services/portStream.ts` owns the page-side half of every worker stream:
  request-id filtering, a long-lived keepalive port, abort, inactivity
  watchdog and teardown. `chatStream` and `pullModelWithProgress` now only map
  message types; each lost roughly 60 lines of protocol code.
- The pull path no longer polls every 100 ms. Progress is delivered through
  `AsyncQueue`, and abort is handled by a listener instead of being checked
  between polls, so cancellation is immediate.
- One deliberate difference: when the worker sends `OLLAMA_PULL_ERROR`, the
  pull now fails immediately instead of draining already-queued progress
  first. The worker sends the error last, so nothing user-visible is lost.
- `tests/portStream.test.ts` (8 cases) uses a `chrome.runtime` stub to lock
  filtering, abort, watchdog reset/expiry and cleanup on early exit.

### Batch 14 behavior notes

- `useAnchoredPopover` owns the open-menu lifecycle that `Header` had twice:
  outside-click close, a rAF measure pass, viewport clamping and teardown.
  `computePopoverPosition` is the pure placement rule and has 7 test cases.
- Behavior is unchanged except that a click on the trigger button no longer
  counts as "outside": the old listeners closed the menu on `mousedown` before
  the button's `click` could toggle it.
- The attachment menu was deliberately left alone. It flips above the trigger
  when there is no room below, which is a different placement rule, not a
  second copy of this one.

### Batch 15 behavior notes

- `Header` is now a 64-line layout taking three prop groups. Each group owns
  its own popover state and markup:
  - `header/ModelPicker`: model list, capability chips, context length.
  - `header/HostConnectionControl`: address input, connect state, history.
  - `header/ModeToggles`: thinking and web-search buttons.
- Both dropdowns already shared `useAnchoredPopover`, so splitting did not
  touch placement. Markup and user-visible behavior are unchanged; the build
  was checked for the header's utility classes.

### Batch 16 behavior notes

- `services/chatTurn.runChatTurn` owns one user turn: stream the reply, run
  the tools the model requested, stream again, and stop after
  `MAX_TOOL_ROUNDS` executions. `useChat` keeps messages, loading, error and
  abort; its only link to the loop is an `onUpdate` callback.
- Behavior is unchanged. Deletion inside the move: an unused
  `assistantMessageId` parameter, an `isDone` flag that only fed a log line,
  end-of-iteration resets that were re-assigned at the top of the next
  iteration, and a cancellation check with no await between it and the one
  before it.
- The loop now takes injectable `stream` and `executeTools` dependencies,
  defaulting to the real services. `tests/chatTurn.test.ts` (7 cases) drives
  content/thinking assembly, the next request's history after a tool call,
  per-call tool failures, cancellation before and during a round, the round
  budget and stream error propagation without a DOM or a server.

### Batch 17 behavior notes

- A capability entry describes a model *on one server*, so
  `utils/modelCapabilityCache` stores the host the cache was filled for.
  Reads for any other host return nothing, and an update for a previous host
  is ignored instead of resurrecting its entries.
- This fixes a stale first render after switching hosts: the model picker and
  the thinking/web-search gates could briefly use the old host's answer, so an
  auto-selected model or an enabled toggle could be wrong until every fetch
  returned. `useModelSelection` resets the cache during render, matching the
  existing derived-state adjustments.
- `tests/modelCapabilityCache.test.ts` (6 cases) covers visibility, merging
  and the late-response race. No other behavior changed.

### Batch 18 behavior notes

- `utils/errors` is the one place that reads a thrown value:
  `errorMessage` (Error message, non-Error stringified, caller fallback only
  for non-Errors), `isAbortError` (by name, so DOMException, Error and queue
  failures agree) and `toError` (the wrap used for logging).
- Roughly twenty call sites migrated. `embedModelProvision.isCancellation` is
  deleted in favour of `isAbortError`. Fallbacks are preserved exactly
  (`'Unknown error'`, `'Failed to connect'`, tool-specific text).
- Two deliberate exceptions: `pdfProcessor`/`textFileProcessor` keep their own
  message-to-copy mapping, and `isOversizeRejection` stays Error-only because
  `selfCheck` asserts that a plain string must not count as an oversize
  rejection.
- `tests/errors.test.ts` (5 cases) covers fallbacks, empty messages, abort
  detection across constructors and `toError` identity.

### Batch 19 behavior notes

- `components/composer/submission.buildComposerSubmission` owns the rules that
  used to live inline in `RichTextInputArea.handleSend`: what counts as a
  sendable draft, which attachments are complete enough to travel, and how the
  message content is assembled. It is a pure function, so
  `tests/composerSubmission.test.ts` (6 cases) runs without a DOM.
- The `@{id}` syntax now has one producer: `formatTabReferences` in
  `utils/tabContext`, next to the parser that recognises it. The textarea passes
  selected tabs instead of writing the token.
- Preserved on purpose: any attached item still makes the draft sendable even
  while it is still extracting; only completed PDFs/text files reach the
  payload; an indexed PDF keeps `content: ''` plus its `docId`; tab references
  are appended after the text in selection order.
- `RichTextInputArea.handleSend` is now four lines; the component keeps only
  focus, resize, paste and file-input concerns.

### Batch 20 behavior notes

- `services/rag/documentRoute.routeExtractedDocument` owns the rule that was
  inline in `useAttachments.addPdf`: small documents are stuffed, large ones
  indexed, a document that lost glyphs is indexed whatever its size, and a
  large document with no embedding model is deferred until install.
- The ceiling is compared against CJK-weighted characters, and the `docId` is
  derived once by the router. `PendingRagDoc` now carries that `docId`, so the
  post-install path cannot disagree with the deferral path.
- A blocked document is still indexed without an embedding model: its index
  holds only the reason, so a download prompt would promise progress that
  cannot happen.
- `tests/documentRoute.test.ts` (6 cases) covers the exclusive ceiling, CJK
  weighting, deferral, blocked-without-model and a non-blocking warning. The
  hook keeps only state and extraction side effects.

### Batch 21 behavior notes

- Tab attachment used to rebuild `scheme://host:port` in the composer before
  asking for permission. `hostOriginPatterns` derives the patterns from
  `parseHost`, and only the hostname and port survive, so the composer now hands
  over `tab.url` and the reconstruction is deleted.
- `requestHostPermission`/`hasHostPermission` document that they accept a host
  address or a page URL. Every existing caller behaved this way already; the
  JSDoc now says so.
- `tests/hostUrl.test.ts` (5 cases) pins the parse contract: scheme-less hosts,
  page URLs, unparsable input, the stated plain-HTTP normalisation and loopback
  detection.

### Batch 22 behavior notes

- Three properties that were only conventions are now lint errors:
  `no-restricted-syntax` rejects React imports below `hooks/`, so `utils/`,
  `services/`, `api/`, `shared/`, `background/`, `types/` and `constants/` stay
  framework-free; `no-restricted-globals` rejects `chrome.*` inside `api/`, which
  the architecture describes as plain HTTP; `no-console` allows `console.*` only
  in `utils/logger`.
- Each rule was probe-tested with a temporary violating file and confirmed to
  fire; the probes were deleted before the commit. The existing code already
  satisfied all three, so no production file changed.

### Batch 23 behavior notes

- `api/utils.withDeadline` owns the request deadline: it creates the signal,
  links a caller's signal (including one that aborted before the call), and
  releases the timer and listener. `fetchModels`, `checkConnection`,
  `getModelCapabilities` and `embedBatch` no longer hand-roll controllers.
- Behavior preserved: the deadline still covers response-body parsing, and
  `embedBatch`'s legacy fallback stays inside the same deadline. The timeout
  → abort → `AbortError` path is unchanged for every caller.
- `tests/withDeadline.test.ts` (4 cases) covers the value path, the timeout,
  a caller abort and a pre-aborted caller.

### Batch 24 behavior notes

- `services/webSearch` had a private `{ maxResults: 5 }` beside
  `SEARCH_CONFIG.DEFAULT_MAX_RESULTS`, so the default result count had two
  homes. The private copy is deleted; behavior is identical.
- `RichTextInputArea` named its 200px grow-then-scroll ceiling once.
- `constants/chat` referred to `executeChatRounds`, a function that no longer
  exists after batch 16; the comment now points at `runChatTurn`.
- Follow-up in `ce81adb`: the textarea's `style.maxHeight` was a third copy of
  the 200px ceiling; it now reads `MAX_TEXTAREA_HEIGHT` too.

### Batch 25 behavior notes

- `background/streamJobs.StreamJobs` owns the lifecycle both streaming requests
  had inlined: one controller per `requestId`, the job started on a microtask so
  the acknowledgement is answered first, a failure reported exactly once
  through the caller's reporter, and the map entry released on completion or
  cancellation. `messageRouter` lost its module-level `streamControllers` map
  and both `start`/`cancel` scaffolding blocks.
- Behavior preserved: chat and pull still acknowledge before streaming, still
  report `OLLAMA_STREAM_ERROR` / `OLLAMA_PULL_ERROR` with the same text, and a
  port disconnect still aborts only that request. A cancel after completion is
  a no-op instead of aborting a signal nobody reads.
- `tests/streamJobs.test.ts` (6 cases) covers the acknowledgement, cancellation,
  release after completion, single failure report, synchronous throws and two
  concurrent jobs.

### Batch 26 behavior notes

- `api/utils.toApiError` is the one adapter from a non-2xx response to an
  `ApiError`; it was private to `ollama/client.ts` while chat, pull and embed
  used it and `safeFetch` threw a bare `HTTP 500: ...` instead. `safeFetch` now
  takes the operation label and goes through the same adapter, so
  `fetchModels`, `getModelCapabilities` and both search engines keep Ollama's /
  the server's reason text.
- User-visible change, in the same direction as batch 5: a failed model refresh
  now reads `Failed to fetch models: <reason>` instead of
  `HTTP 500: Internal Server Error`. Search failures read `<engine> search: ...`
  inside the router's existing `Web search failed: ...` wrapper.
- Deleted: `NetworkError`, which no caller constructed or inspected. A network
  failure now reaches the caller as the browser's own `TypeError`
  (`Failed to fetch`) instead of being rewritten to `Network request failed`;
  `toError`/`errorMessage` handle it unchanged.
- `tests/apiErrors.test.ts` (8 cases) pins the JSON-detail, short-text, empty,
  oversized and unreadable bodies plus `safeFetch`'s reject/pass-through/network
  paths.

### Batch 27 behavior notes

- `services/turnContext.prepareTurnContext` now owns the whole prompt assembly
  that was inline in `useChat`: attachment context classification, excerpt
  retrieval (including the previous-user-turn fallback query and the
  context-length budget), the persisted messages, and the conversation history.
  It returns either `{ cancelled: true }` or the two message lists; `useChat`
  keeps React state and the assistant message.
- Cancellation has one representation: the turn's `AbortController`. `useChat`
  no longer keeps an `isCancelledRef`, `runChatTurn` reads
  `() => controller.signal.aborted`, and Stop/New Chat only abort. The controller
  is created before context preparation, so a cancel during tab processing or
  retrieval is now honoured instead of running to completion and being
  discarded.
- Deleted: `isRetrievedContextMessage`, which had no caller; its comment
  claimed filtering that `useChat` had stopped doing. `selfCheck` now asserts
  against `RETRIEVED_CONTEXT_MARKER` instead of a second literal.
- Behavior preserved: attachment system messages persist, indexed-document
  notices and excerpts stay ephemeral, refs ride on the user message, and the
  assistant message is still filtered out on failure when it is empty.
- `tests/turnContext.test.ts` (8 cases) covers persisted-vs-ephemeral ordering,
  refs, the fallback query, processed-content queries, retrieval skips,
  retrieval failure, and cancellation before and during retrieval.

### Batch 28 behavior notes

- `routeExtractedDocument` now owns the extraction assessment as well as the
  stuff / index / defer decision, and returns the `capability` it decided on.
  Previously the composer computed it for the route, `useRagIndex.startIndex`
  recomputed it to register a blocked document, and `ingestDocument`
  recomputed it again for the index record — three judgements on the same
  extract.
- The route's `docId` was also re-derived inside `ingestDocument`; it now
  travels through `IndexRequest` and `IngestRequest`, so the attachment and the
  index cannot disagree about which document they describe.
- `totalChars` left `IndexRequest`, `PendingRagDoc` and `IngestRequest`: the
  assessment was its only reader. The route input still carries it, because
  that is where the assessment reads it.
- Behavior preserved: the same extractions take the same routes, a blocked
  document still registers its reason without an embedding model, and a
  non-blocking warning still rides on the index.
- `tests/documentRoute.test.ts` now builds real extraction profiles (clean,
  no-text, heavy glyph loss, warning) instead of passing a fabricated
  capability, so it exercises the composed route + assessment rule (7 cases).

### Batch 29 behavior notes

- The embed-model install state machine has one ownership rule:
  `useEmbedModel` ignores progress, success and failure from any pull whose
  controller is no longer the current one. Two rapid installs, a host switch
  and unmount are now the same case; before, a superseded pull's late `catch`
  could reset the new pull's visible state to idle. The host-switch cleanup
  also marks its pull superseded.
- Deleted the cancellation copy in
  `embedModelProvision.describeInstallFailure`: its only caller classifies an
  aborted pull as a state reset before asking for copy, so the branch could
  never run. `isAbortError` is no longer imported there.
- `handleChatStream` now aborts its per-attempt controller when the page port
  closed before the attempt, matching `handleModelPull` and `withDeadline`. The
  request still reaches `fetch`, but with an already-aborted signal, so nothing
  goes on the wire and the turn is not retried.
- `handleModelPull` has one cleanup site: the inactivity timer, keepalive
  interval and abort listener are released in `finally`, so success,
  cancellation and failure share it. Message order is unchanged — the terminal
  message still follows the flushed progress backlog.
- Behavior preserved: cancellation still reports nothing, a timeout still says
  how long the server was silent, and a failed pull still reports Ollama's own
  text.
- `tests/streamCancellation.test.ts` (1 case) pins the closed-port contract and
  was probe-tested by removing the pre-abort check (112 pass / 1 fail).

### Batch 30 behavior notes

- `components/AttachmentChip` now owns the chrome every attachment chip shares:
  the status-tinted shell, the four-value `ChipTone` vocabulary
  (`ready`/`busy`/`error`/`degraded`), the hover-revealed remove badge and the
  spinner / warning icons. The file chip, tab chip, PDF chip and image
  thumbnail all render through it; the shell and tone classes previously
  existed twice, byte for byte, in `AttachmentChips` and `RagIndexChip`.
- Each chip still decides its own tone precedence (extraction before error for
  a text file; failure, then degraded, then busy for a PDF), so the refactor
  changes composition, not judgement.
- Visually equivalent by construction: every class string moved verbatim into
  the tone map. The image thumbnail's remove badge gained the `title` and
  `type="button"` its sibling chips already had. No browser check was run; the
  build is the strongest evidence this batch has for layout.
- Deleted: the private `RemoveButton` and inline spinner in
  `AttachmentChips`, and the private `Spinner` and warning icon copy in
  `RagIndexChip`.

### Batch 31 behavior notes

- The model picker, host control and attachment menu now share
  `components/PopoverPanel`: the body portal, the glass panel, the 400×400
  ceiling and the scrolling body exist once. Only the real differences remain
  as props — `minWidth` (200 / 280), `rounding` (`md` / `lg`), `fadeIn`,
  `surfaceRef` and the attachment menu's `onPointerDown` stop.
- Placement stays with each caller (`useAnchoredPopover` for the header
  dropdowns, the attachment menu's own flip-above hook): the panel owns what a
  menu looks like, the hook owns where it goes. `createPortal` now appears only
  in `PopoverPanel` and the install dialog, which is a modal with a backdrop,
  not a menu.
- Every class string moved verbatim; no browser check was run — the build is
  the strongest layout evidence this batch has.
- Deleted: three inline portal bodies in `ModelPicker`, `HostConnectionControl`
  and `AttachmentMenu`.

### Batch 32 behavior notes

- `useHostConnection` has one disconnect transition:
  `markDisconnected(message)` sets `isConnected=false`, empties `models` and
  writes the error. Switching the address, a refused permission, an
  unreachable host and a thrown request all call it, so the three-part reset
  cannot drift between paths.
- Deleted `clearConnectionError`: it only nulled the error that `setHostUrl`
  already nulls, and `App` called it immediately after `setHostUrl`. Address
  changes still clear the error, now through the same shared transition.
- Deleted `ModelPicker`'s `isLoading` prop: `App` passed `false`
  unconditionally, so the disabled button, the `disabled:` classes, the
  "Loading..." label and the "Loading models..." branch were unreachable. The
  picker renders from `models` alone, and an empty list still opens nothing.
- The local `isConnected` that `connect()` derived from
  `checkOllamaConnection` is named `reachable`, no longer shadowing the state.
- Behavior preserved: error copy unchanged on all four paths, host history and
  the permission request untouched, and the model list still empties when the
  address changes.

### Batch 33 behavior notes

- Every locally minted id now comes from `utils/id.createId(prefix)`:
  `${prefix}-${crypto.randomUUID()}`. Covers message ids (`user`,
  `assistant`, `ctx-*`), attachment chips (`image`, `pdf`, `textfile`, `tab`)
  and the stream request ids (`chat`, `pull`) that correlate a port.
- Deleted the composer's private `newId` duplicate, the `Date.now()` ids in
  `turnContext` (including the per-index suffix that disambiguated same-ms
  context messages) and the `(Date.now() + 1)` assistant-id offset in
  `useChat` — with a UUID the user and assistant messages of one turn can
  never collide, so the offset has no job left.
- Request ids stay opaque: the worker keys `StreamJobs` by them and echoes them
  back; nothing parses their format.
- `tests/id.test.ts` (2 cases) pins the prefix format and the no-collision
  property for ids minted in one burst.

### Batch 34 behavior notes

- The 400 px menu ceiling now lives once in `constants/ui.POPOVER_MAX_SIZE`.
  `PopoverPanel` clamps with inline style and the attachment menu's
  flip-above fallback reads the same constant; before, the number existed in
  Tailwind arbitrary classes and again as two locals in `useAttachmentMenu`.
- No visual change: the panel's computed max-width and max-height are the same
  400 px it had as classes.

### Batch 35 behavior notes

- `shared/messaging` now owns one request-to-response map.
  `sendExtensionMessage` infers its result from the request's `type`, and the
  router's `Handler<K>` must return `ResponseByRequestType[K]`, so the page and
  the worker meet on the same declaration instead of two inline shapes.
- Deleted: eight anonymous response shapes at call sites; the two identical
  acks merged into `StreamStartAck`; and the optional `error` fields on success
  payloads — the sender rejects an error response, so a resolved value never
  carries one. The runtime guard that produces that rejection stays.
- `EveryRequestHasAResponse` is a compile-time guard: a request type added
  without a response entry fails its constraint. Probe-tested by removing
  `TAB_QUERY` from the map — tsc failed at the guard, the router and both tab
  call sites; restored, all gates pass.
- Callers that defended with `|| []` / `?? []` now return the field directly,
  because the contract makes it non-optional. Behavior preserved: the router
  still answers thrown handlers with `{error}` and the sender still rejects it.

### Batch 36 behavior notes

- `PendingRagDoc` is now `Omit<IndexRequest, 'embedModel'>`: the composer's
  waiting queue and the indexer share one field list, so a field added to one
  fails the other instead of drifting.
- Both `startIndex` call sites build their request through one `toPendingDoc`
  mapper, and neither passes `embedModel` any more. The hook already falls back
  to the installed model (`request.embedModel ?? embedModelRef.current`), which
  is the same value but with one owner; a queued document still drains as soon
  as the install completes.
- `FileIdentity` names the three stable fields `makeDocId`, the route input and
  `IngestRequest` need. `File` is assignable to it, so callers and the plain
  objects in `documentRoute.test.ts` are unchanged.
- Behavior preserved: a blocking assessment still registers an index without an
  embedding model, and the attach/drop install flow is untouched.

### Batch 37 behavior notes

- `shared/messaging.postExtensionMessage` is the one way to fire a request
  whose answer is ignored. `chatStream` and `pullModelWithProgress` used a raw
  `chrome.runtime.sendMessage` for their start request, which bypassed the
  typed protocol: a misspelled field compiled and failed silently at runtime,
  showing up only as a stream that never starts. Both now send through the
  helper; the start message still resolves on the ack, which is still ignored,
  and failures are still reported by the port stream.
- Probe-tested: renaming `requestId` to `requestID` in the chat start message
  fails tsc (TS2561/TS2552); restored, all gates pass.

### Batch 38 behavior notes

- The long-lived port that pairs a page stream with its worker job had its name
  assembled in `services/portStream` and taken apart in
  `background/messageRouter`, each with its own copy of the
  `ollama-stream-` literal. `shared/streamPort` now owns both directions:
  `streamPortName(requestId)` and `streamRequestId(portName)` (null for a port
  this protocol does not own). A renamed prefix is now one edit instead of two
  sides silently disagreeing.
- Behavior preserved: the same port names are opened, and a foreign port still
  causes no listener work. The request id stays opaque.
- `tests/streamPort.test.ts` (3 cases) pins the round-trip, the prefix and the
  foreign-port rejection. Probe-tested by off-by-one in the parser's slice
  (117 pass / 1 fail); restored, all gates pass.

### Batch 39 behavior notes

- `useRagIndex.clearStatus` had no caller; the hook's interface is now exactly
  what the composer uses (`statuses`, `startIndex`, `cancelIndex`).
- `IndexRequest.embedModel` was documented as "set when re-indexing after a
  model switch", but no caller ever set it: both `startIndex` call sites pass
  model-less requests, so the queue always embedded with `embedModelRef.current`.
  The optional field and its two `??` fallbacks are deleted; the current embed
  model stays the one owner of that choice. `PendingRagDoc`, which existed only
  as `Omit<IndexRequest, 'embedModel'>`, is now a plain alias.
- Behavior preserved: a queued document still drains when a model appears, and
  a blocked document still registers with `''` when no model exists.

### Batch 40 behavior notes

- `WebSearchRequest.engine` was `string` in the protocol, so the worker cast it
  before comparing. It is now `SearchEngine`, the same vocabulary the page-side
  service already used, and the cast is gone.
- The worker dispatches through `SEARCH_ENGINES: Record<SearchEngine, {label,
  search}>`: one entry per engine carrying its parser and the name its failure
  copy uses. The record makes the vocabulary exhaustive — a third engine fails
  type-checking until it has an entry (probe: removing `duckduckgo` → TS2741).
- Behavior preserved: the page already sent one of the two names, the default
  engine is unchanged, and the failure copy still names the engine that was
  tried.

### Batch 41 behavior notes

- A turn had two cancellation representations derived from the same
  controller: the signal passed to the stream and an `isCancelled()` predicate
  passed to the loop. `ChatTurnParams` now carries only `signal`; the loop
  reads `signal.aborted` at its checks, exactly as the stream does, so Stop and
  New Chat cannot cancel one without the other. `useChat` no longer passes the
  duplicate predicate.
- The two cancellation tests now abort a real `AbortController` from the update
  callback instead of counting predicate calls; probe-tested by ignoring the
  signal (116 pass / 2 fail).

### Batch 42 behavior notes

- "Cancel this request when the caller cancels, including a caller that
  cancelled before the call" was hand-rolled three times: in `withDeadline`,
  in each `handleChatStream` attempt and in `handleModelPull`. `utils/abort`
  now owns it as `linkAbort(controller, signal)`, which also handles the
  already-aborted case and returns a disposer that is safe to run
  unconditionally in `finally`.
- Behavior preserved: a closed port still prevents an attempt from reaching the
  wire with a live signal, and every cleanup still runs on success, failure and
  cancellation.
- `tests/abort.test.ts` (4 cases) pins propagation, the pre-aborted caller, the
  disposer and the no-signal case. Probe-tested by removing the pre-aborted
  branch (119 pass / 3 fail, including the existing `withDeadline` case).

### Batch 43 behavior notes

- `pullModelWithProgress` consumed a local `PullStreamMessage` whose fields were
  all optional — a parallel copy of the pull members of the shared stream union.
  It now consumes `ExtensionStreamResponse`, the same union `chatStream` uses,
  and the local interface is deleted. `PullProgressUpdate` stays: it is the
  install state's own view of a progress line, not the wire shape.
- The progress switch is now discriminated: a misspelled field fails tsc
  (probe: `message.statuss` → TS2551 on `OllamaPullProgressMessage`) where the
  local shape would have produced `undefined` silently.

### Batch 44 behavior notes

- Second dead-export sweep: every exported name in `src/` was counted outside
  its own file and the barrel. Five had zero callers and were deleted:
  `DEFAULT_OLLAMA_BASE_URL` (a second default-host representation next to
  `normalizeHostUrl`), `MessageHandler` (superseded by the router's typed
  `Handler<K>`), `embedOne` (page-side `embedText` owns single embedding),
  `listIndexes` (exposed store internals no reader used) and
  `ShowModelRequest` (never built a `/api/show` body).
- `TIMEOUTS.EMBED_QUERY` went with `embedOne`: it was the only reader, so the
  "both embed timeouts" comment now describes the one remaining timeout.
- No runtime behavior change; 122 tests, lint, build and self-check green.

### Batch 45 behavior notes

- `scripts/rag-eval/extract.js` hand-copied the page loop of
  `utils/pdfProcessor.extractPdfPages`: join items, skip empty pages, census,
  glyph-loss probe, `cleanup()`. Both loops fed different callers, so they could
  drift silently — and a drifting harness measures something other than what
  ships. The loop is now `utils/rag/pdfPages.readPdfPages(pdf, fileName, ops)`,
  which takes the loaded document and pdf.js's operator map rather than
  importing pdfjs. `extractPdfPages` keeps only the extension's transport and
  error mapping; the harness keeps only its Node transport.
- `load-production.js` no longer exports `pdfText`, `scriptCensus` or
  `glyphLoss` — nothing in the harness read them directly once the loop became
  production's.
- `tests/pdfPages.test.ts` (5 cases) pins page numbering, census and empty-page
  counting, cross-page glyph-loss accumulation, a failing operator list, the
  no-show-ops skip and per-page cleanup. Probe-tested by dropping the
  `showOps.size > 0` guard (126 pass / 1 fail).
- Behavior preserved: `npm run rag:eval -- --pdf scripts/rag-eval/out/fixture.pdf`
  still reports 10 pages / 5569 chars / 0 empty / glyph-loss 0.000.

### Batch 46 behavior notes

- The gate list existed in three places: ARCHITECTURE.md, `ci.yml` and the
  commands developers ran by hand. The release workflow ran none of it, so a
  tag could package an unverified bundle. `package.json` now owns a single
  `verify` script (`lint → test → build → rag:selfcheck`); CI runs it, the
  release runs it before packaging, and ARCHITECTURE.md documents it.
- `tests/verifyGate.test.ts` (3 cases) fails when `verify` stops running a gate
  command, when a workflow restates the commands instead of calling `verify`,
  or when the release packages before verifying. Probe-tested by dropping
  `npm run lint` from `verify` (129 pass / 1 fail).
- `run-tests.mjs` passes `PROJECT_ROOT` to the test process: bundles execute
  from `node_modules`, which a worktree shares through a symlink, so resolving
  the project root from a test's own location found the main checkout.
- Behavior preserved: `npm run verify` runs all four commands green.

### Batch 47 behavior notes

- The design system in `styles/globals.css` has semantic roles with light and
  dark values, yet the chips, the message attachments and the two markdown link
  renderers still used raw Tailwind palette classes with hand-written `dark:`
  variants — 58 occurrences and a second colour vocabulary. They now read
  `surface-header`, `border-primary`, `text-primary`/`text-secondary`,
  `status-error-*`, `status-warning-*` and `text-muted`.
- Two roles had no token: links and the chip remove badge. `--link-text`,
  `--link-text-hover`, `--surface-destructive` and
  `--surface-destructive-hover` were added. Light values are unchanged
  (`blue-600`/`blue-800`, `red-500`/`red-600`); the dark link uses `blue-400`
  because the old `blue-600` measured ~2.9:1 on the dark surface and its
  `blue-800` hover was effectively invisible.
- Both markdown link sites now render one `components/ExternalLink`.
- `eslint.config.js` rejects numbered palette utilities in `src/components` and
  `src/App.tsx` (`Literal` and `TemplateElement` selectors), so the palette
  cannot return. Probe-tested with `bg-red-500` and `text-gray-700` (two
  errors); the migrated tree lints clean.
- Light-mode chip values move to the nearest token (`gray-50`→`surface-header`,
  `gray-200`→`border-primary`); dark mode follows the tokens instead of the
  ad-hoc `dark:` variants. No browser pass was run for this batch.

### Batch 48 behavior notes

- Batch 47 removed the last hand-written `dark:` variant along with the palette
  classes, so the codebase had zero uses. Without a rule, the next chip could
  reintroduce one and grow a second dark scheme beside the CSS variables.
- `eslint.config.js` now rejects `dark:` in the same rule that rejects palette
  utilities, extended to `src/assets/icons` — the icons also write `className`
  and previously escaped the rule. One config object owns both selectors, since
  a second `no-restricted-syntax` block over the same files would replace the
  first one's options.
- Probe-tested three shapes: a literal `className` in `ExternalLink`, a
  template-literal chip class in `ReferencedAttachments`, and the icon default
  prop — one `no-restricted-syntax` error each; restored, then `npm run verify`
  green. No behavior change: no `dark:` existed to remove.

### Batch 49 behavior notes

- The `web_search` tool schema promised “1-10 results, default 5”, but the
  count flowed straight into `performWebSearch`: `0` returned nothing, `50`
  over-fetched, and the description was prose disconnected from any constant.
- `SEARCH_CONFIG` now owns `MIN_RESULTS`/`MAX_RESULTS` beside
  `DEFAULT_MAX_RESULTS`; `utils/search.clampResultCount` is the one normaliser
  (missing/NaN → default, fractions round, out-of-range clamps). The tool
  schema's `minimum`/`maximum` and the description string are derived from the
  same constants, so they cannot drift again.
- Deliberately left `num_results.type` as `number` rather than `integer`: the
  model-facing type is unchanged and the clamp rounds.
- Probe: replacing the clamp body with `value ?? DEFAULT` failed 3 of the 4 new
  cases; restored, `npm run verify` green (134 cases).

### Batch 50 behavior notes

- `src/api/search/bing.ts` and `duckduckgo.ts` were the same 35-line transport
  twice: same headers, same `safeFetch` call, same log shape — only URL, user
  agent, label and parser differed. The router kept a third copy of the engine
  map.
- One `api/search.searchHtml(engine, query, maxResults)` now owns the flow, and
  `SEARCH_ENGINES` is the single engine record (label, URL, user agent, parser);
  `messageRouter` reads its failure-copy label from that record. Both per-engine
  files are deleted.
- Behavior preserved: identical URLs, headers, user agents, parser calls, log
  lines and error copy. No new test: the move has no branches, and the record is
  type-exhaustive; 134 cases stay green.

### Batch 51 behavior notes

- `release.yml` published the zip plus `dist/*` with
  `fail_on_unmatched_files: false`. That glob captured 71 top-level files — 60+
  KaTeX fonts among them — but skipped nested bundle files, so the “extra”
  assets were a non-installable partial copy; the allowance also let a release
  succeed without the zip.
- The release now uploads only `ollama-chat-<tag>.zip` and sets
  `fail_on_unmatched_files: true`, so packaging failure fails the release.
- `tests/verifyGate.test.ts` parses the `files:` line and asserts the flag; a
  probe flipping the flag to `false` failed the case, and the restored workflow
  keeps all 135 cases green.
- Deliberate release-surface change: published assets shrink to the zip. The
  extension is installed from that zip, so no user-facing behavior changes.

### Batch 52 behavior notes

- The router's `Handler` type carried a `chrome.runtime.MessageSender` that no
  route read, and `dispatch` forwarded it at nine call sites. It is removed from
  the type, the dispatch signature and every call; the listener keeps an unused
  `_sender` and the dispatch comment states where sender validation belongs if
  it is ever needed.
- No behavior change: a type-level deletion, green under `tsc` and 135 tests.
- The PROGRESS verification baseline now names `npm run verify` instead of
  repeating the five commands, matching the single gate from batch 46.

### Batch 53 behavior notes

- Third dead-export pass, done as an audit with three checks: an import-graph
  walk from both entry points (`main.tsx`, `background/index.ts`), a scan of
  every `export` declaration against all of `src/`, `tests/` and `scripts/`, and
  a Tarjan SCC pass over the import graph. Result: no unreachable files, no
  import cycles and no dead runtime exports.
- Two redundant re-export paths were found and deleted: `types/messages.ts`
  re-exported `ToolCall` already exported by `types/api.ts`, and
  `RichTextInputArea` re-exported `RagComposerProps` already exported by
  `composer/types.ts`. Neither path had an importer.
- About sixty exports are used only inside their own module (return/parameter
  interfaces, small helpers). They were deliberately kept: they name the
  module's signatures instead of hiding them behind `ReturnType<>`, and
  unexporting was judged cosmetic churn rather than deletion of complexity.

### Batch 54 behavior notes

- The batch 53 import-graph walk and Tarjan pass were one-off scripts. They are
  now `tests/moduleGraph.test.ts`: every `src/**/*.{ts,tsx}` module must be
  reachable from `src/main.tsx` or `src/background/index.ts`, and the strongly
  connected components must all be singletons.
- The entry list mirrors the build inputs in `vite.config.ts`. Adding a third
  entry means updating this list; otherwise its exclusive modules fail the
  reachability test, which is the intended signal.
- Probes: two temporary modules importing each other failed both tests with
  `unreachable modules: src/utils/probeA.ts, src/utils/probeB.ts` and
  `import cycles: src/utils/probeA.ts -> src/utils/probeB.ts`; both files were
  deleted and the suite is green again (137 tests).
- The test only reads files: it runs on the same Node as the rest of the suite
  and adds no dependency.

### Batch 55 behavior notes

- The import-surface audit found one outlier: `utils/rag/vectorStore.ts`
  imported `types/rag` directly while the other forty-nine type imports use
  `types/index.ts`. It now imports the barrel; types are erased at compile time,
  so there is no runtime change.
- `types/index.ts` is now the declared single import surface: each layer's
  `no-restricted-imports` config appends `**/types/**` with its own message.
  Probes at two depths (`src/api` and `src/utils/rag`) each failed lint with
  that message and were deleted.
- `ARCHITECTURE.md` records the rule beside the source layout, and
  `npm run verify` stays green (137 tests).

## Convergence audit (after batch 55)

Checked against the tree at `c300288` (batch 55 tip) with `npm run verify`
green: 137 tests, the build and the RAG self-check. Each acceptance criterion
was re-verified from the current files, not from the batch log.

| Criterion | Evidence in the tree |
| --- | --- |
| One authoritative implementation per concept | `ARCHITECTURE.md` names the owner per flow (protocol, turn, attachments, capabilities, vector store, routing, colour roles); duplicate scans found no duplicate exported type names and only the intentional page/worker legs `fetchModels` and `getModelCapabilities` |
| Clear responsibilities and interfaces per module | Layered `src/` map with per-file header docs; every layer's allowed imports are lint rules, so an interface cannot leak upward |
| No unexplained parallel implementations | Batch 55 removed the last second path (deep type imports); `fetch(` appears only under `src/api/`; the RAG eval harness loads the production modules (`scripts/rag-eval/load-production.js`) instead of reimplementing them |
| No unapproved cycles | `tests/moduleGraph.test.ts` walks the import graph from both build entries and rejects any strongly connected component over size one |
| Business logic decoupled from UI, storage, framework and services | ESLint layer boundaries; React banned below hooks; `chrome` banned in `api/`; `console` only in the logger; colour only through `globals.css` tokens |
| New work fits module boundaries | A request type cannot resolve without its response entry and router handler (typed maps); a search engine is one `SEARCH_ENGINES` entry; a tunable has one constants home |
| Key norms are machine-enforced | `npm run verify` = lint + 137 tests + build + self-check; CI and release call it; `verifyGate`, `moduleGraph` and `webSearch` pin the gate, the graph and the search range |
| Features and contracts preserved | `public/manifest.json`, `index.html` and `vite.config.ts` are unchanged since the baseline commit; tests cover chat turns, streaming, RAG routing, tools and error mapping; build and RAG self-check green |

No unblocked refactor was found in this pass. The only open items are the
product decisions below, each already recorded with the reason it was parked.

## Known product decisions pending user confirmation

1. **HTTPS hosts are silently rewritten to `http://`.** `normalizeHostUrl`
   forces `http://` for every host. This is a product constraint for LAN Ollama,
   but it silently downgrades a user who types `https://`. Deferred: requires a
   product decision (support TLS hosts vs. keep the constraint explicit).
2. **`RAG_THRESHOLD_CHARS` vs `STUFFING_CHAR_LIMIT`.** Two ceilings describe the
   same trade-off. They are not merged because the small-document path has an
   explicit compatibility requirement; documented in `constants/rag.ts`.
3. **DuckDuckGo is unreachable.** Its type member, config, transport entry,
   parser and manifest permission all exist, and README advertises “Bing or
   DuckDuckGo”, but no caller ever passes `engine: 'duckduckgo'`:
   `performWebSearch` always sends the default. Either expose engine choice or a
   fallback (product behavior), or delete the path; parser contract tests depend
   on that decision.
