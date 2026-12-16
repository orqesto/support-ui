# How the frontend talks to the backend

<!-- docs-status
verified-on: 2026-12-16
verified-against: FE staging 7b0d6abe
status: corrected
scope: FE side only. Each endpoint path below is taken from the FE code; it was not checked
  against the backend's routes.
-->

The frontend uses the backend's REST API under `/api` and one Socket.IO connection. This page
says where that code lives and the rules it follows. For one endpoint, grep the path in `src/`:
an endpoint list in a doc goes stale, the code does not.

## Where API calls live

- **App-wide API modules:** `src/services/` (`*.service.ts`, plus `src/services/message/*.api.ts`
  for the inbox).
- **Feature API modules:** `src/features/<x>/services/`. Code outside the feature imports them only
  through the feature's index or shell (see [`ARCHITECTURE.md`](./ARCHITECTURE.md)).
- Every call goes through `apiClient` from `@/lib/api-client`. No code calls `fetch` directly.
  Some hooks, pages and components still call `apiClient` themselves (about 40 files, for example
  `src/hooks/useSLANotifications.ts`). New calls go in a service module.
- Request and response types: hand-written in the service or in `src/types/`. The generated
  contract types are in `src/types/generated/api.ts`. `npm run gen:types` makes them from
  `../BE-service/openapi.json`, so it needs the backend repo next to this one. CI cannot
  regenerate them; the type-check in `pr-checks.yml` uses the committed file.

## Service map

The BE path prefixes each module calls. Made from the code on 2026-12-16 (grep `'/api/` per
file). Use it to find the module, then read the module.

| BE prefix | FE module |
|---|---|
| `/api/auth` | `services/auth.service.ts`, `services/twoFactor.service.ts`, `services/sso.service.ts`, `features/settings/services/sessions.service.ts` |
| `/api/messages` | `services/message/*.api.ts`, `services/threadsQuery.ts`, `features/messages/services/*`, `features/tickets/services/ticketThreads.service.ts`, `features/custom-api/services/conversationContact.service.ts` |
| `/api/tickets` | `features/tickets/services/*`, `services/assignment.service.ts` |
| `/api/comments`, `/api/attachments` | `features/tickets/services/comments.service.ts`, `services/attachmentFile.service.ts` |
| `/api/assignments` | `services/assignment.service.ts` |
| `/api/knowledge-base`, `/api/learning` | `features/kb/services/*`, `services/learning.service.ts` |
| `/api/documentation` | `features/kb/services/documentation.service.ts`, `services/documentFile.service.ts`, `services/message/messageAi.api.ts` |
| `/api/integrations`, `/api/ticketing-systems` | `services/integrations.service.ts`, `services/importProgress.service.ts`, `services/countJobApi.ts`, `services/kbRangeApi.ts`, `services/mailboxCountApi.ts`, `services/bedrockDiscovery.service.ts`, `features/settings/services/telegramBotSettings.service.ts`, `features/messages/services/messageSourceOptions.service.ts` |
| `/api/oauth/gmail`, `/api/oauth/microsoft` | `features/settings/services/gmail-oauth.service.ts`, `microsoft-oauth.service.ts` |
| `/api/ingestion` | `features/dashboard/services/ingestion.service.ts` |
| `/api/organizations` | `services/organization.service.ts`, `services/autoReplyRules.service.ts`, `services/onboarding.service.ts`, `services/notificationSettingsService.ts`, `services/managedAiUsage.service.ts`, `services/sso.service.ts`, `features/settings/services/slaConfig.service.ts`, `features/subscription/services/budgets.service.ts` |
| `/api/users` | `services/user.service.ts`, `services/notificationSettingsService.ts` |
| `/api/departments` | `services/department.service.ts`, `features/settings/services/teamBuilder.service.ts` |
| `/api/invitations` | `features/settings/services/invitation.service.ts` |
| `/api/settings`, `/api/labels` | `services/settings.service.ts`, `features/settings/services/detectionRule.service.ts`, `features/tickets/services/category.service.ts` |
| `/api/routing-rules`, `/api/priority-rules` | `features/settings/services/routingRule.service.ts`, `priorityRule.service.ts`, `services/routingReplay.service.ts` |
| `/api/reply-templates`, `/api/bot-texts` | `services/replyTemplates.service.ts`, `services/botTexts.service.ts` |
| `/api/chat-widgets` | `features/settings/services/chatWidget.service.ts` |
| `/api/custom-apis` | `features/custom-api/services/*` |
| `/api/contacts` | `services/contact.service.ts` |
| `/api/statistics`, `/api/sla` | `features/statistics/services/statistics.service.ts`, `sla.service.ts` |
| `/api/billing` | `features/subscription/services/billing.service.ts` |
| `/api/subscriptions`, `/api/usage` | `services/subscription.service.ts`, `services/department.service.ts` |
| `/api/notifications` | `services/notificationsByKind.service.ts`, `features/settings/services/slackNotifications.service.ts` |
| `/api/presence` | `features/messages/services/presenceMembers.service.ts` |
| `/api/audit-logs` | `services/auditLog.service.ts` |
| `/api/spam-logs` | `services/spamLog.service.ts`, `services/system.service.ts` |
| `/api/ai` | `services/ai.service.ts`, `services/organization.service.ts`, `services/platformSettings.service.ts` |
| `/api/feature-flags` | `services/featureFlags.service.ts` |
| `/api/imports/zendesk` | `features/settings/services/zendeskImport.service.ts` |
| `/api/scim-admin` | `features/settings/services/scim.service.ts` |
| `/api/system` | `services/system.service.ts`, `services/maintenance.service.ts` |
| `/api/health/status` | `features/dashboard/services/health.service.ts` |
| `/api/client-errors` | `services/clientError.service.ts` |
| `/api/admin` (platform console) | `services/platform.service.ts`, `services/platformSettings.service.ts`, `services/database.service.ts`, `services/jobActivity.service.ts`, `services/license.service.ts`, `services/searchDiagnostics.service.ts`, `services/featureFlags.service.ts`, `features/rule-library/services/*`, and other `*.settings.ts` modules |
| `/api/alliances` | `services/alliance-*.service.ts`, `services/platform.service.ts`, `features/subscription/services/budgets.service.ts` |

## The API client (`src/lib/api-client.ts`)

- **Base URL** (`src/lib/config.ts`): `VITE_API_URL` when set. When it is unset or empty, a dev
  server uses `http://localhost:3000` and a built app uses its own origin (the self-hosted image
  proxies `/api` and `/socket.io`, see `nginx.conf`).
- **Cookies, not tokens.** `withCredentials: true`. The session is in httpOnly cookies. The FE never
  stores the access token; `authStore` persists only part of the user and the selected workspace.
- **Request headers** (`applyRequestContext`):
  - `X-Organization-Context`: the selected workspace (`authStore.selectedOrganizationId`). A call can
    name another one with the `organizationContext` option. Platform console calls send none.
  - `X-Alliance-Context`: on `/api/alliances` calls only, and then never `X-Organization-Context`.
  - `X-Department-Context`: comma-separated team ids when the user narrowed the view
    (`departmentContextStore`). A call that must see every team opts out with `EVERY_TEAM_HEADER`
    (`src/lib/everyTeamHeader.ts`).
  - `FormData` bodies drop the JSON `Content-Type` so the browser sets the multipart boundary.
  - The backend authorises from the session and route; these headers only pick the scope.
- **Batching:** the thread header's side reads (labels, tickets, merges, participants, KB
  references) are sent as one request through `src/lib/threadContextBatch.ts`.
- **Errors** (`handleResponseError`). The caller gets an `Error` with `status` and `data`:
  - **401:** renew the session once (single-flight), then replay the request once. If renewal fails
    with a 4xx, sign out and go to the login page. Login-time endpoints (`SESSION_ESTABLISHING_PATHS`)
    are never renewed: a 401 there means wrong credentials.
  - **402:** opens the app-wide subscription gate (`subscriptionGateStore`), except for the codes in
    `NOT_A_SUBSCRIPTION_GATE`.
  - **403:** forgets unsent drafts of a workspace the user lost.
  - **429:** a GET, or a POST marked `readOnly: true`, waits the time the server names and retries.
    Never set `readOnly` on a write.
  - **503** with a database-pause code: sets `databaseStatusStore`.
  - **5xx:** the message becomes "A server error occurred. Please try again later.", except codes in
    `SHOWN_5XX_CODES`, whose text is written for the user.
  - **An HTML page instead of JSON** (a proxy error page): an `HtmlResponseError`.

## Session renewal

Access tokens are short-lived. The FE renews them against `POST /api/auth/refresh`:

- **Before expiry** (`src/lib/sessionRenewal.ts`, `src/lib/sessionClock.ts`): about 60 s before the
  token expires, never sooner than 30 s from now, with 10 % jitter so tabs do not renew together.
  The lifetime comes from the server's `expiresIn`. Until the server states one,
  `FALLBACK_ACCESS_TTL_MS` (10 min) is used. A failed early renewal does not sign the user out.
- **Single-flight:** all renewals share one request. Two rotations of one refresh token look like
  token reuse to the backend, which revokes the whole session family. A **409** means another tab
  renewed first, and counts as success.
- **Refused for rate (429):** renewal is not retried until the server's wait is over (at most 60 s).
  The user is not signed out.

## Sign-in

1. `POST /api/auth/check-email` (with a Turnstile token when `VITE_TURNSTILE_SITE_KEY` is set). SSO
   workspaces are found with `POST /api/auth/sso/resolve` and start at
   `/api/auth/sso/<workspace>/start`.
2. `POST /api/auth/login`.
3. A user in more than one workspace picks one: `POST /api/auth/select-organization`.
4. Two-factor: `POST /api/auth/2fa/authenticate`, or for a forced setup
   `POST /api/auth/2fa/forced-setup` then `POST /api/auth/2fa/forced-enable`.

Code: `src/services/auth.service.ts`, `src/services/twoFactor.service.ts`,
`src/services/sso.service.ts`, `src/pages/LoginPage.tsx`.

## Real time (`src/lib/socketManager.ts`)

- One Socket.IO connection, shared by reference count: `getSocket()` / `releaseSocket()`.
  `withCredentials: true`; it reconnects without limit.
- Subscribe with `subscribeToEvent(event, callback)` and `unsubscribeFromEvent`. The manager keeps
  one socket listener per event and fans out to the callbacks. Do not call `socket.on` yourself.
- Workspace rooms: `joinOrganizationRoom(id)` emits `join-organization`; the manager joins again on
  reconnect.
- After a reconnect the manager raises the local event `app:socket-reconnected`
  (`src/lib/socketEvents.ts`). Events sent while the socket was down are lost, so a listener
  reads its data again.
- An auth error on connect: the manager renews the session once (the same single-flight as the
  API client), then reconnects. It goes to the login page only if that fails.

Events the FE subscribes to today (grep `subscribeToEvent(` for the handlers; three use named
constants in `src/features/messages/hooks/`): `comment:created`,
`comment:updated`, `comment:deleted`, `conv:notes_changed`, `conv:status_changed`, `conversation:new`, `conversation:ai_reanalysis`,
`conversation:routed`, `conversation:updated`, `email:processing`, `kb:progress`, `kb:completed`,
`message:replied`, `notification:new`, `notification:read`, `notification:read-all`,
`notification:removed`, `notification:resolved`, `notification:unread`, `presence:summary`,
`presence:thread`, `provider_disabled`, `send-failed`, `sla_breach`, `stats:update`,
`telegram:processing`, `thread:message`, `ticket:comments:updated`, `ticket:created`, `ticket:updated`.

## FE and BE release skew

The FE and BE ship separately, so for a while the FE can meet an older or newer backend. Read new
fields defensively in the service module, so both response shapes work. `RELEASING.md` says which
side ships first.
