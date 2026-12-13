# Vercel synthetic UI review

The Vercel deployment is for **isolated frontend review only**. The Vercel root is repository root, framework Vite, install `pnpm install --frozen-lockfile`, build `pnpm exec vite build --mode preview`, output `dist`. Do not use a production project's credentials, data, API rewrites, or backend functions. Do not promote this to a production deployment.

The build mode switches the app's existing API adapter to a browser-memory-only fixture. It opens the normal editor, supports ordinary document edits and temporary save/read/delete within that browser tab, and resets to the starter document on reload. The banner discloses these restrictions. Asset upload/import, AI configuration and execution, reference fetching, and WeChat publishing are unavailable; no requests are forwarded to a real backend. Vercel additionally denies connections and external image sources with CSP. Do not enter real data.

`vite build` (normal local product build) does not include the preview transport or banner. The preview is not a substitute for desktop/backend end-to-end acceptance or the quality gates.

Verify locally after dependency installation:

```sh
pnpm exec vitest run tests/unit/staticPreview.test.ts
pnpm exec playwright install chromium
pnpm exec playwright test --config tests/preview/playwright.config.ts
```
