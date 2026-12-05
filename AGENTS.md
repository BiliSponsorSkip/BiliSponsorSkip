# AGENTS.md

## Project

A Manifest V3 Chrome extension (no background worker, no popup) that runs one content script on
Bilibili video pages. It fetches danmaku, extracts obscure timestamps, clusters them into
"skyjump" pairs, draws ranges on the progress bar, and offers a pre-skip prompt.

`README.md` (Chinese) is the product/behaviour reference. Keep it in sync when behaviour changes.

## Commands

```bash
npm install
npm run build       # REQUIRED before "Load unpacked": manifest.json loads dist/content.js
npm run watch       # esbuild rebuild loop for src/content/main.ts
npm run typecheck   # tsc --noEmit (src + test)
npm test            # vitest run
npx vitest run test/cluster.test.ts                  # one file
npx vitest run -t "keeps only the shortest-duration" # one test by name
```

- No lint/format script exists. Do not invent one.
- `dist/` is gitignored but the manifest points into it, so a fresh clone needs `npm run build`.
- `npm run watch` copies `src/content/styles.css` only once at startup and does not watch it.
  Restart watch after CSS edits, or the loaded extension keeps stale styles.

## Architecture

- Single bundle entry: `src/content/main.ts`. Anything reachable from it is bundled;
  `scripts/e2e-probe.ts` is a dev-only probe and is not part of the extension.
- `src/algorithm/` is pure, unit-testable logic (no DOM/network/chrome):
  `timestamp.ts` extracts candidates, `cluster.ts` builds pairs. Keep it pure.
- `src/content/` is the browser side: `main.ts` orchestrates the pipeline, `api.ts` fetches
  danmaku, `player.ts` locates the video/resolves IDs, `node`-dependent code stays out.
- Fetch path: unsigned `api.bilibili.com/x/v2/dm/web/seg.so` (360s segments) with
  `credentials: 'include'`; segment count comes from `x/v2/dm/web/view` with a duration
  fallback. Concurrency/retry exist to avoid Bilibili risk control (`-352`/`-412`); do not raise
  `segmentConcurrency` without reason.
- Danmaku are cached in `chrome.storage.local` keyed by `${bvid ?? 'av'+aid}+${cid}`, with TTL.
- Video IDs resolve in order: `window.player.getManifest()` → `__INITIAL_STATE__` → URL bvid →
  `x/web-interface/view` API. Multi-part videos select the part via `?p=`.
- It is an SPA: `main.ts` uses a 1s poll plus Navigation API/`popstate` and calls `teardown()`
  on URL change. Any new listener/timer/observer must be removed in `teardown()`/`destroy()`.

## Conventions and gotchas

- All tunables live in `src/config.ts` (`CONFIG`, `as const`). Tests pass options explicitly,
  so changing defaults does not necessarily change tests.
- Tests run in Vitest's `node` environment. The DOM/UI modules (`src/content/ui/*`) and the
  content-script pipeline have no automated tests; verify them manually in an unpacked extension.
- `tsconfig.json` sets `types: []`, and there is no `@types/chrome`. The small ambient `chrome`
  and page-global typings are hand-written in `src/globals.d.ts`; extend that file when using a
  new browser/chrome API.
- `scripts/` is not in `tsconfig.include`, so the e2e probe is not typechecked.
- `reference/` is vendored third-party code (BiliSponsorBlock, pakku.js), gitignored and excluded
  from Vitest. Read it for ideas; never edit it, import it, or treat it as project code.
- UI depends on Bilibili player DOM selectors (`.bpx-player-*`, `#bilibili-player video`).
  Bilibili redesigns break these; keep selector changes localized to `player.ts`/`ui/`.
- Timestamp parsing is intentionally permissive (recall first) and uses each danmaku's timeline
  position to reject false matches. Tightening regexes without tests can regress the deliberate
  bare-number, slash, repeated-digit, and model-number exclusions documented in `timestamp.ts`.

## Verification

- Pure logic changes: run `npm test`; add cases in `test/*.test.ts`.
- Type changes or new APIs: run `npm run typecheck` (this is the only compile check; `build` only
  bundles).
- Protobuf decoder changes: `test/proto.test.ts` constructs fixtures with tiny inline encoders;
  update those fixtures if the decoded fields change.
- Live data-layer check (needs network and reaches Bilibili):
  `npx esbuild scripts/e2e-probe.ts --bundle --platform=node --format=esm --outfile=dist/e2e-probe.mjs && node dist/e2e-probe.mjs`