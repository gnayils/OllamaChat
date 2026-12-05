# Optimization Task Pool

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

## High value / next

| Status | Task | Notes |
| --- | --- | --- |
| next | `strict: true` | tsconfig.app.json |
| next | Import-boundary lint rules | see `eslint.config.js` |
| next | CI workflow | `.github/workflows/ci.yml` |
| next | Model capability cache out of `App` | `hooks/useModelCapabilities` |

## Later

| Status | Task | Notes |
| --- | --- | --- |
| next | Unify the three anchored-popover implementations (Header ×2, attachment menu) into one hook | behavior-preserving, needs browser check |
| next | Split `Header` into `ModelPicker`, `HostConnectionControl`, `ModeToggles` | 19 props today |
| next | `App` notice banners → one `NoticeBanner` component | three copies of the same markup |
| next | Contract tests for `formatRetrievedContext` and `partitionIndexes` | pure functions, cheap to lock |

## Parked / needs a product decision

| Status | Task | Why |
| --- | --- | --- |
| blocked | HTTPS host support | `normalizeHostUrl` rewrites to `http://`; changing it alters a product constraint |
| blocked | Merge `RAG_THRESHOLD_CHARS` and `STUFFING_CHAR_LIMIT` | small-document path has a stated compatibility requirement |
| parked | Persist chat history across reloads | product scope, not refactoring |
| parked | Split `utils/rag/selfCheck.ts` (843 lines) | it is a test harness by design; moving it needs a decision on invocation |
