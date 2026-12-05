# Optimization Task Pool

Status values: `done`, `next`, `blocked`, `parked`.
A task is only `done` when its old implementation is deleted and all callers are
migrated — never when a parallel abstraction merely exists.

## High value

| Status | Task | Notes |
| --- | --- | --- |
| next | Remove unused barrel files (`shared/index.ts`, `api/ollama/index.ts`, `api/search/index.ts`) | no importer existed |
| next | Delete dead exports: `getTextFileType`, `getDefaultOllamaUrl`, `validateHostUrl`, `removeHostPermission`, `parseStreamChunks`, tool registry helpers | verified with grep |
| next | One `cleanAndFormatText` implementation | was duplicated in pdf/text processors |
| next | One `formatFileSize` home | moved out of `textFileProcessor` |
| next | One default host constant | `constants/ollama.ts` |
| next | One host-origin-pattern builder | `utils/hostPermission.ts` |
| next | Typed, exhaustive message router | no `as Extract<...>` casts left |
| next | Tab DOM extraction out of `messageRouter` | now `background/tabContent.ts` |
| next | One NDJSON streaming reader | chat + pull |
| next | Async queue replaces 100 ms polling in `chatStream` | `utils/asyncQueue.ts`, unit-tested |
| next | Parameter object for `sendMessage` | `OutgoingMessage` |
| next | Structured attachment context | no `content.includes('[Referenced Tab]')` |
| next | `strict: true` | tsconfig.app.json |
| next | Import-boundary lint rules | see `eslint.config.js` |
| next | `npm test` runner + first baselines | `scripts/run-tests.mjs` |
| next | CI workflow | `.github/workflows/ci.yml` |
| next | Model capability cache out of `App` | `hooks/useModelCapabilities` |

## Next

| Status | Task | Notes |
| --- | --- | --- |
| next | Unify the three anchored-popover implementations (Header ×2, attachment menu) into one hook | behavior-preserving, needs browser check |
| next | Split `Header` into `ModelPicker`, `HostConnectionControl`, `ModeToggles` | 19 props today |
| next | `App` notice banners → one `NoticeBanner` component | three copies of the same markup |
| next | Document/extraction wordings: tab/PDF/text prompt strings live in `contextProcessor` and are duplicated in `tabContext` | consolidate after batch 8 |
| next | Add contract tests for `formatRetrievedContext` and `partitionIndexes` | pure functions, cheap to lock |

## Parked / needs a product decision

| Status | Task | Why |
| --- | --- | --- |
| blocked | HTTPS host support | `normalizeHostUrl` rewrites to `http://`; changing it alters a product constraint |
| blocked | Merge `RAG_THRESHOLD_CHARS` and `STUFFING_CHAR_LIMIT` | small-document path has a stated compatibility requirement |
| parked | Persist chat history across reloads | product scope, not refactoring |
| parked | Split `utils/rag/selfCheck.ts` (843 lines) | it is a test harness by design; move under `scripts/` only with a decision on how it is invoked |
