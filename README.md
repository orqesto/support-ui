# Odly — Frontend (`support-ticket-ui`)

<!-- docs-status
verified-on: 2026-12-16
verified-against: FE staging 7b0d6abe
status: corrected
-->

The web app for **Odly**, a shared inbox and request hub: mail, chat and messenger channels,
tickets, a knowledge base and AI drafts. React + TypeScript + Vite. The backend is a separate
repository.

## Docs

- [`CLAUDE.md`](./CLAUDE.md) — the rules for writing code here (design system, public-repo rules,
  module boundaries).
- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — stack, folders, routing, state, and the
  import rules CI enforces.
- [`docs/UI_CONVENTIONS.md`](./docs/UI_CONVENTIONS.md) — design-system components, colour and type.
- [`docs/FE_BE_CONNECTIONS.md`](./docs/FE_BE_CONNECTIONS.md) — the API client, session renewal,
  sockets, and which module calls which backend path.
- [`RELEASING.md`](./RELEASING.md) — staging and production releases.

## Run it locally

You need Node 22 (the version the CI test jobs use; the production build job still uses Node 20) and
the backend running.

```bash
npm install
cp .env.example .env     # set VITE_API_URL to your backend
npm run dev              # http://localhost:5173
```

`VITE_API_URL` is the backend origin. `.env.example` points at `http://localhost:3001`. If it is
unset, `npm run dev` uses `http://localhost:3000` and a built app uses its own origin
(`src/lib/config.ts`). Other variables: `VITE_TURNSTILE_SITE_KEY` (captcha; leave it out to turn
captcha off), `VITE_MARKETING_URL`.

To sign in, create a user with the backend's seed (see the backend's setup docs).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | dev server with hot reload |
| `npm run build` | type-check, then `vite build` into `dist/` |
| `npm test` | the whole Vitest suite |
| `npm run type-check` / `npm run lint` / `npm run format:check` | the checks; `npm run validate` runs all three |
| `npm run check:boundaries` / `check:cycles` / `check:shell` / `check:bundle` | module and bundle ratchets (see `docs/ARCHITECTURE.md`; `check:bundle` needs a build first) |
| `npm run gen:types` | regenerate `src/types/generated/api.ts` from `../BE-service/openapi.json` |

## Releasing

Base pull requests on **`staging`**. `main` is production and deploys on push. The full flow is in
[`RELEASING.md`](./RELEASING.md):

```bash
npm run ship:rc        # new version → staging.odly.ai
npm run ship:staging   # re-deploy staging, same version
npm run ship:prod      # release that version to production (hub.odly.ai)
```
