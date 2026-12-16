# Frontend architecture: stack, structure and module boundaries

<!-- docs-status
verified-on: 2026-12-16
verified-against: FE staging 7b0d6abe
status: corrected
-->

How `src/` is organised and the rules CI enforces. How the app talks to the backend is in
[`FE_BE_CONNECTIONS.md`](./FE_BE_CONNECTIONS.md); how to build UI is in
[`UI_CONVENTIONS.md`](./UI_CONVENTIONS.md).

## Stack

Versions are the ranges in `package.json`.

| Concern | Library |
|---|---|
| UI | React 18, TypeScript 5 |
| Build | Vite 6 (`npm run build` = `type-check` + `vite build`) |
| Routing | React Router 7, `BrowserRouter` in `src/App.tsx` |
| Server state | TanStack Query 5 (`src/lib/queryClient.ts`: `retry: 1`, `refetchOnWindowFocus: false`, `staleTime` 30 s by default) |
| Client state | Zustand 5 |
| HTTP | Axios, one client: `src/lib/api-client.ts` |
| Real time | Socket.IO client, one socket: `src/lib/socketManager.ts` |
| Styling | Tailwind CSS 3 with colour tokens in `src/index.css` |
| Rich text | Tiptap 3 |
| Charts | Recharts 3 |
| Drag and drop | dnd-kit |
| HTML sanitising | DOMPurify (a hook in `src/main.tsx` makes every link open in a new tab with `rel="noopener noreferrer"`) |
| Tests | Vitest 4 + Testing Library (`npm test`) |
| Lint / format | ESLint 8 flat config (`eslint.config.js`), Prettier 3 |

## Folders

```
src/
├── App.tsx, main.tsx   app root, routes, providers
├── pages/              route pages (thin) and route groups (*Routes.tsx, teamPages.tsx)
├── routes/             legacy URL redirects (legacyRedirects.tsx)
├── features/<x>/       feature code (see below)
├── components/
│   ├── ui/             design system
│   ├── shared/         generic UI used by 2+ features
│   ├── layout/         app shell: sidebar, header
│   ├── processing/     the processing indicator in the shell
│   └── admin, auth, common, console, onboarding, routing   app-wide screens and guards
├── services/           app-wide API modules (feature-owned ones live in features/<x>/services)
├── stores/             app-wide Zustand stores
├── hooks/              app-wide hooks
├── lib/                helpers, api-client, socketManager, session clock
├── contexts/           ThemeContext, WorkspaceScopeContext
├── types/, utils/      shared types and helpers
├── styles/             extra CSS (index.css holds the tokens)
└── test/               test setup, helpers and repo-wide guard tests
```

## Routing

`src/App.tsx` declares the routes. Pages load lazily through `lazyWithReload`
(`src/lib/lazyWithReload.ts`), inside a `Suspense`. Signed-in routes are wrapped in
`ProtectedRoute` (`src/components/auth/ProtectedRoute.tsx`), which can also require a permission
or a role. Route groups live next to the pages (`customApiRoutes.tsx`, `kbConsolidationRoutes.tsx`,
`organisationConsoleRoutes.tsx`, `teamRoutes.tsx`). Old URLs (for example `/messages/*`, now
`/threads`) redirect through `src/routes/legacyRedirects.tsx`. To find a route, grep `path=` in
`src/App.tsx` and `src/pages/*Routes.tsx`.

## State

- **Server data:** TanStack Query hooks (`useQuery` in 60+ files), or a service call in a hook.
- **Client state:** Zustand stores. App-wide ones are in `src/stores/`, feature ones in
  `src/features/<x>/stores/`. Stores that persist to `localStorage` use the `persist` middleware:
  `authStore` (never the token or the role), `departmentContextStore`, `openTabsStore`,
  `sidebarStore`, `messagesStore`, `ticketsStore`.
- **React context:** only `ThemeContext` and `WorkspaceScopeContext`.

## Layers

| Layer | Folders | May import |
|---|---|---|
| App shell | `src/App.tsx`, `src/main.tsx`, `pages/*Routes.tsx`, `components/layout`, `components/processing` | everything below, but features only through `@/features/<x>/shell` |
| Pages | `src/pages` (thin: route + composition) | features (index or shell), shared, lower layers |
| Features | `src/features/<x>/{components,hooks,services,stores,lib,utils}` | other features through their public entries, shared, lower layers |
| Shared UI | `components/ui` (design system), `components/shared` (generic UI used by 2+ features, no data owner) | lower layers |
| Lower layers | `lib`, `hooks`, `services`, `stores`, `types`, `utils`, `contexts` | each other only — never a feature, page or component above them |

Feature folders today: contacts, custom-api, dashboard, kb, messages, rule-library, settings,
statistics, subscription, tickets. `rule-library` has no index or shell yet (only `services/` and
`payloadFields.ts`). The boundary ratchet names some areas that are not folders under `features/`
(for example `processing`, `console`): it maps folders to feature names in
`scripts/ci/import-graph.mjs`. Files used by one feature live in it; a file used by 2–3 features goes to the feature
that owns the data (others import it through that feature's entry); a file used by 4+ features, or
by a lower layer, stays app-wide (`lib/`, `hooks/`, `services/`, `stores/`).

## A feature's two public entries

Code outside `src/features/<x>/` imports a feature only through:

- **`@/features/<x>`** (`index.ts`): its UI and everything else it offers. Importing it loads the
  whole feature.
- **`@/features/<x>/shell`** (`shell.ts`): a light entry of leaf files only (never `./index`) for
  the app shell and for other features that need a small piece: a hook, constant, helper,
  service or type, or a tiny leaf component such as a chip or icon (owner, 2026-11-08). Keep a shell leaf free of heavy imports and of top-level work: whatever it
  pulls in lands in every importer, the main bundle included.

Inside a feature, files import each other directly, never through their own index.

Re-exports of types only are written `export type { T } from './x'`. The inline form
`export { type T } from './x'` compiles to `export {} from './x'` and still loads `./x`; in an
index that made a page download its lazy board view eagerly.

Lazy route chunks (`import('…')` in a page, e.g. the thread view, board, contacts view and compose
in `MessagesPage`) keep their deep path, with a one-line lint exception that says so: through the
index they would load with the page.

## What CI checks (`.github/workflows/pr-checks.yml`)

| Check | Script | Fails when |
|---|---|---|
| `npm run lint` | `scripts/eslint/no-upward-imports.js`, `api-only-features.js` (wired in `eslint.config.js`) | a lower layer imports upward; code outside a feature reaches past its index/shell |
| `check:boundaries` | `scripts/ci/check-boundaries.mjs` | feature → feature imports or upward imports grow past `.ci/baselines/boundaries.json` |
| `check:cycles` | `scripts/ci/check-cycles.mjs` | import cycles grow past `.ci/baselines/cycles.json` |
| `check:shell` | `scripts/ci/check-shell-bundle.mjs` | a feature index is reachable from `src/main.tsx` by static imports; an index/shell has an inline type-only re-export |
| `check:bundle` | `scripts/ci/check-bundle.mjs` (after `vite build`) | the main chunk grows past `.ci/baselines/bundle.json` (`mainChunkBytes` + `marginBytes`); a page also imports one of its lazy chunks statically |

The same workflow then runs the tests. On a PR into `staging` it runs only the tests the change can reach
(`scripts/ci/select-tests.mjs`), plus the repo-wide guards in `.ci/smoke-tests.txt`. A change to a
file in `.ci/full-run-triggers.txt`, and every other event, runs the whole suite. The production deploy
(`.github/workflows/deploy-production.yml`) runs the whole suite before it builds.

Ratchets only go down on their own: lock a drop in with `--update`. Moving files into a feature
can make existing imports newly countable; `check:boundaries -- --adopt` records those only when
every edge is proven to have existed before the move (through git renames, the old index or shell,
or a re-export shim the change deleted). Upward imports and cycles are never adoptable.

## Moving code into a feature

1. `git mv` the files (and their tests) into `src/features/<x>/…`.
2. `node scripts/codemod/move-feature-imports.mjs <x>` rewrites import specifiers; it prints the
   names outside code takes, which the index must export.
3. Small non-UI pieces other features or the shell use go in `shell.ts`; UI in `index.ts`.
4. Run type-check, lint, the four `check:*` scripts and the full suite; compare the `vite build`
   main chunk with staging before pushing.

Tests that read source files by path (`readFileSync`) or match import text are not rewritten by
the codemod: move them next to their subject or update the path.
