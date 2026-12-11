# BriefReady

BriefReady turns informal client project requests into a structured starting
point for project planning. It uses Google Gemini to extract and organize
requirements while keeping the original request available for comparison and
human review.

## The problem

Early client requests often mix goals, features, constraints, and unanswered
questions in unstructured text. Teams can miss requirements or mistake
assumptions for agreed scope. BriefReady helps project teams review that source
material in a more consistent format before committing to a plan.

## Who it is for and how it works

BriefReady is designed for student project teams, developers, and other people
who need to turn a client's informal request into a reviewable project brief.

1. Create an account or sign in.
2. Submit the client's request for analysis.
3. Review the generated project brief, classified requirements, deliverables,
   and clarification questions alongside the original request.
4. Accept, reject, or edit extracted requirement candidates, and update
   deliverable checklist items as work progresses.
5. Invite clients through expiring, revocable links to answer clarification
   questions, then review their responses and request changes when needed.
6. Return to saved analyses from the account's history, search and filter across
   saved requests, copy analysis sections, or open the browser print dialog to
   save a PDF.

Gemini output is a starting point for review, not a substitute for confirming
scope with the client. Source quotations and offsets are checked against the
submitted text, but a matching quotation alone does not prove that an
interpretation is semantically correct.

## Implemented features

- Gemini-backed extraction that retains the original client request.
- A versioned Project Brief with objective, scope, target users, key
  capabilities, and supported constraints.
- Functional and non-functional requirements, labeled as facts or
  interpretations, with evidence references and human-review indicators.
- Supported deliverables with individual completion states that persist
  independently.
- Specific clarification questions for material ambiguities and missing
  information.
- An AI Quality Report that flags potential omissions, conflicting statements,
  missing information, and inconsistencies across analysis sections. Every
  finding is a suggestion requiring human review; no findings do not guarantee
  completeness.
- Candidate requirement review: accept, reject, and edit.
- Append-only candidate decision history with the acting account, timestamp,
  before/after status, and description changes. Older records are identified as
  having no available history rather than being backfilled.
- Secure client collaboration: invitation tokens are stored as hashes, links
  expire and can be revoked, and each portal is limited to its invited
  analysis. Clients submit clarification answers separately from AI content;
  owners can mark responses reviewed, accept them, or request changes with a
  note.
- Account signup and login, with saved analyses and analysis operations scoped
  to the signed-in owner.
- Paginated analysis history with server-side search and status filtering
  across the account's saved requests.
- Dark and light themes.
- For v1 analyses, individual copy actions for all four sections and a
  complete-analysis copy; the AI Quality Report has its own copy action when
  available. Complete exports include available candidate decision history and
  client clarification answers/status/owner notes. Legacy analyses copy only
  the saved content.
- PDF export containing the original request, available analysis sections,
  candidate decisions, and client clarification responses through the
  browser's print dialog. Invitation links and controls are excluded. Choose
  **Save as PDF** in the browser to create the file.
- Legacy candidate-only analyses remain supported: saved candidates can still be reviewed and edited, and missing v1 sections are not fabricated.

## Technology and architecture

- **Client:** React 18, TypeScript, Vite, Tailwind CSS 3, Lucide React, and
  Vitest.
- **Server:** Node.js 22.13+, Express 4, TypeScript, Zod, and Node's built-in
  SQLite API (`node:sqlite`).
- **AI:** Google Gemini through the `@google/genai` SDK. Gemini credentials are
  read by the backend and must never be placed in client code or client
  environment variables.
- **Authentication:** Argon2id password hashing and opaque, seven-day
  HttpOnly session cookies.
- **Persistence:** SQLite stores accounts, sessions, analyses, candidate review
  decisions, and deliverable checklist states. Versioned migrations add schema
  changes.

The repository contains two separate applications: `client/` for the
React interface and `server/` for the Express API. The Vite `/api` proxy is for
local development; production hosting must provide API routing separately.

## Prerequisites

- Node.js 22.13 or later
- npm
- A Google Gemini API key to run analysis requests

## Install

From the repository root, install each application's dependencies:

```powershell
cd client
npm install
cd ..\server
npm install
```

## Configure and run locally

Open two terminals from the repository root.

**Terminal 1 — backend**

```powershell
cd server
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Set `GEMINI_API_KEY` in `server/.env` to your own key, then start the server:

```powershell
npm run dev
```

**Terminal 2 — frontend**

```powershell
cd client
npm run dev
```

Open `http://localhost:5173`. The Vite development server proxies `/api`
requests to `http://localhost:3000`; the backend health endpoint is
`http://localhost:3000/api/health`.

The backend reads these settings from `server/.env` (defaults are shown):

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Backend listening port |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Allowed client origin for credentialed CORS |
| `GEMINI_API_KEY` | Unset | Backend-only key required for Gemini analysis |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model |
| `DATABASE_PATH` | `./data/briefready.sqlite` | SQLite database file path |

The default database path is resolved from the backend process's working
directory. The commands above run the backend from `server/`, so the default
file is `server/data/briefready.sqlite`. Keep `.env` and database files private;
they should not be committed.

## API overview

All `/api/v1/analyses` routes require a valid signed-in session. Analysis
records, review decisions, and checklist updates are scoped to their owner.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Backend health check |
| `POST` | `/api/v1/auth/signup` | Create an account |
| `POST` | `/api/v1/auth/login` | Sign in |
| `POST` | `/api/v1/auth/logout` | Sign out and revoke the session |
| `GET` | `/api/v1/auth/me` | Get the signed-in account |
| `POST` | `/api/v1/analyses` | Analyze and save a request |
| `GET` | `/api/v1/analyses/latest` | Get the signed-in user's latest saved analysis |
| `GET` | `/api/v1/analyses` | List the signed-in user's history (`limit` and `offset` supported) |
| `GET` | `/api/v1/analyses/:analysisId` | Get one owned analysis |
| `PUT` | `/api/v1/analyses/:analysisId/review` | Save candidate review decisions and edits |
| `GET` | `/api/v1/analyses/:analysisId/review/history` | Read append-only candidate decision events |
| `PATCH` | `/api/v1/analyses/:analysisId/deliverables/:deliverableId` | Update one deliverable's checklist state |
| `POST` | `/api/v1/analyses/:analysisId/client-invitations` | Create an expiring client invitation |
| `GET` | `/api/v1/analyses/:analysisId/client-invitations` | List invitation status and expiry (owner only) |
| `DELETE` | `/api/v1/analyses/:analysisId/client-invitations/:invitationId` | Revoke an invitation (owner only) |
| `GET` | `/api/v1/analyses/:analysisId/clarification-responses` | List client answers (owner only) |
| `PUT` | `/api/v1/analyses/:analysisId/clarification-responses/:responseId/review` | Review a client answer and optionally add a note |
| `GET` | `/api/v1/client-portals/:token` | Read the analysis and clarification questions scoped to a valid invitation |
| `PUT` | `/api/v1/client-portals/:token/clarifications/:clarificationId` | Submit or update an answer using the invitation |

History accepts `limit` and `offset` for pagination and optional `search` and
`status` (`all`, `needs_review`, or `reviewed`) filters. The analysis request body contains an `inputText` string. The API preserves it
as the original client request and returns it with the extraction and saved
analysis. Existing candidate identifiers and review state remain part of the
saved analysis contract. Older candidate-only records remain readable without
inventing the newer analysis sections.

The raw client invitation token is returned only when the invitation is
created, so copy the link at that time. The database stores only its SHA-256
hash. Invitation routes are rate-limited; owners can revoke links or allow
them to expire. Client answers and owner review events are stored separately
from the original AI-generated clarification questions.

## Database and saved data

SQLite migrations create analysis and review storage, account and session
tables, owner association, and separate per-deliverable checklist state.
Additive migrations also store candidate decision events, client invitations,
clarification responses, and response events. Checklist updates and review
decisions survive refresh and subsequent sign-in to the same account.
The database file is git-ignored; back it up and protect it as application data.

Analyses that existed before account ownership was added may remain unowned in
SQLite. They are preserved by the migration but are not returned by the
owner-scoped account APIs, and the application does not automatically assign
them to a user.

## Tests, typechecks, and builds

Run these commands from the relevant application directory.

**Frontend (`client/`)**

```powershell
npm test
npm run typecheck
npm run build
```

**Backend (`server/`)**

```powershell
npm test
npm run typecheck
npm run build
```

The backend test script builds the server before running its Node.js test
suite. The frontend build runs TypeScript project checks and creates the
production bundle in `client/dist`. Start a built backend with `npm start` from
`server/`.

## Deployment considerations

- **Recommended topology:** serve the static frontend and API on one HTTPS
  origin, for example `https://briefready.example`. Host the frontend as static
  files and route `/api/*` through the hosting platform's reverse proxy to one
  long-running Node backend. The client uses relative `/api` URLs; the Vite
  proxy in `client/vite.config.ts` is development-only. Do not strip the `/api`
  prefix when proxying.
- A reverse proxy should route API requests before the SPA fallback. For
  example, an Nginx deployment can use:

  ```nginx
  location /api/ {
      proxy_pass http://127.0.0.1:3000;
  }
  location / {
      try_files $uri $uri/ /index.html;
  }
  ```

  Keep the backend bound to a private interface/network and expose it through
  the TLS proxy only.
- **Frontend build:** use Node.js 22.13+ and run `npm ci` then `npm run build`
  from `client/`. Publish `client/dist`. Configure the static host to serve
  `index.html` for SPA routes such as `/analyses/:id` and `/portal/:token`, while
  keeping static asset 404s as 404s. This fallback is necessary for refreshes
  and invitation links.
- **Backend build and run:** from `server/`, run `npm ci`, `npm run build`, and
  `npm start`. The process listens on the host-provided `PORT` (default 3000).
  Configure the proxy to send `/api/*` to that process and use `GET /api/health`
  as its readiness/health check.
- **Backend environment:** set these in the backend host's secret/config
  manager. `NODE_ENV` must be `production`; `CLIENT_ORIGIN` must be the exact
  public HTTPS origin with no path; set `GEMINI_API_KEY` as a backend-only
  secret; optionally set `GEMINI_MODEL`; set `DATABASE_PATH` to an absolute
  path on the persistent volume; and set `PORT` only if the host does not inject
  one. Production startup rejects a missing Gemini key, non-HTTPS/non-origin
  client URL, or relative database path. Example values (replace the domain
  and volume mount; never commit them as a production `.env`):

  ```text
  NODE_ENV=production
  PORT=3000
  CLIENT_ORIGIN=https://briefready.example
  GEMINI_API_KEY=<backend-secret>
  GEMINI_MODEL=gemini-3.5-flash-lite
  DATABASE_PATH=/var/lib/briefready/briefready.sqlite
  ```

- **Persistent SQLite:** mount durable, writable local/block storage at the
  chosen database location before starting the backend. The repository creates
  the parent directory and runs additive migrations on startup; back up the
  database before the first production start and before releases that may
  contain migrations. Keep the service to one backend instance/process using
  this SQLite file. Do not deploy it on ephemeral storage, a serverless
  filesystem, or a shared/network filesystem unless SQLite locking and WAL
  semantics are explicitly supported. Use consistent SQLite-aware backups
  (including WAL state), and test restore procedures. For multiple concurrent
  backend instances or unsupported persistent volumes, migrate to a
  server-grade database before scaling; do not copy this SQLite file between
  instances.

- **HTTPS and sessions:** terminate TLS at the hosting platform/reverse proxy
  and redirect HTTP to HTTPS. `NODE_ENV=production` makes session cookies
  `Secure`; cookies are also `HttpOnly`, `SameSite=Lax`, and host-only. Do not
  remove these attributes. If deploying across multiple origins, add a
  same-origin proxy or deliberately configure exact credentialed CORS and
  browser cookie behavior; the current frontend has no configurable API base
  URL, so direct cross-origin API hosting is not supported as-is.

- **Secrets and CORS:** only the backend receives `GEMINI_API_KEY`; never set
  it as a `VITE_*` variable or include it in client build artifacts. Set
  `CLIENT_ORIGIN` to the exact browser origin (no wildcard and no trailing
  route), and restrict the reverse proxy to expected routes. Keep production
  secrets out of source control, build logs, and support screenshots. Rotate
  any key that was accidentally exposed.

- **Invitation URLs:** invitation links use `window.location.origin`, so the
  public origin must serve the SPA route `/portal/:token`. Tokens are bearer
  credentials: share them only with the invited client, keep access logs and
  analytics from recording the token path (including `/api/v1/client-portals/
  :token`), and avoid third-party scripts on portal pages. The app already
  sends a `no-referrer` policy and stores only token hashes in SQLite; links
  expire and can be revoked. Do not place invitation tokens in query strings,
  tickets, public demos, or logs.

- **Release sequence:** provision the HTTPS domain/proxy and durable volume;
  configure backend secrets and environment; build and deploy the backend;
  confirm `/api/health`; build and publish the frontend with SPA fallback and
  `/api/*` routing; then manually test signup/login, session persistence,
  analysis, saved history, and a client invitation from a separate browser.
  Confirm the invitation is unusable after expiry/revocation and that the
  database survives a backend restart. The current repository does not include
  a provider-specific deployment manifest; configure these settings in the
  selected host's dashboard or infrastructure-as-code repository.

## Limitations and responsible use

- Gemini analysis requires network access and a valid backend API key. Provider
  failures, timeouts, or responses that fail validation can prevent an analysis
  from being saved.
- AI output can omit information or misinterpret context. Verify requirements,
  evidence meaning, constraints, and questions with the client before treating
  them as agreed scope. BriefReady does not generate requirement priorities.
- Client request text is sent to Google Gemini for analysis. Do not submit
  passwords, API keys, or sensitive/confidential information unless you are
  authorized to share it and have reviewed the applicable data-handling
  requirements.
- Legacy candidate-only analyses do not contain the complete v1 output; the
  application displays only data that was actually saved.
- Quality reports are generated for new analyses only. Existing saved analyses
  are not reanalyzed, and an empty report is not proof of completeness.
- PDF export uses the browser's print-to-PDF workflow; the application does
  not produce a downloadable PDF independently of the browser. Invitation
  links and collaboration controls are excluded from printed analysis pages.
