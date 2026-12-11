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
  HttpOnly session cookies. New passwords must be 12–128 characters; signup
  shows a length-and-pattern strength estimate without requiring character
  classes.
  The backend rejects common or easily guessed passwords and checks new
  passwords with the Have I Been Pwned Pwned Passwords range API. It sends only
  the first five characters of a locally computed SHA-1 hash and checks the
  returned suffix locally. If that service is unavailable, signup fails with a
  retry message instead of skipping the check. Passwords and complete hashes
  are not sent to or logged for the lookup.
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
| `RESEND_API_KEY` | Unset | Optional backend-only Resend API secret for password reset email |
| `RESEND_FROM_EMAIL` | Unset | Verified sender address configured in Resend |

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
| `POST` | `/api/v1/auth/password-reset/request` | Request a password reset email (generic response) |
| `POST` | `/api/v1/auth/password-reset/confirm` | Set a new password using a reset token |
| `POST` | `/api/v1/auth/logout` | Sign out and revoke the session |
| `GET` | `/api/v1/auth/me` | Get the signed-in account |
| `POST` | `/api/v1/analyses` | Analyze and save a request |
| `GET` | `/api/v1/analyses/latest` | Get the signed-in user's latest saved analysis |
| `GET` | `/api/v1/analyses` | List the signed-in user's history (`limit`, `offset`, filters, and `sort` supported) |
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
| `GET` | `/api/v1/notifications?limit=10&offset=0` | List the signed-in user's notifications |
| `GET` | `/api/v1/notifications/unread-count` | Get the signed-in user's unread notification count |
| `PATCH` | `/api/v1/notifications/:notificationId/read` | Mark one owned notification as read |
| `POST` | `/api/v1/notifications/read-all` | Mark all of the signed-in user's notifications as read |

History accepts `limit` and `offset` for pagination, optional `search` and
`status` (`all`, `needs_review`, or `reviewed`) filters, and `sort` (`newest`,
`oldest`, `title_asc`, `title_desc`, or `status`). Sorting is applied before
pagination; status sorting places analyses needing review first. The analysis request body contains an `inputText` string. The API preserves it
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
Owner-scoped in-app notifications are also persisted, deduplicated against
their source events, and shown in the authenticated navigation bell. The
notification list refreshes periodically while the session is active.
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

The frontend is hosted on Vercel and the Express backend on Railway. The
browser calls relative `/api` URLs; [`client/vercel.json`](./client/vercel.json)
rewrites API requests to the Railway backend and client-side routes to
`index.html`. The configured API rewrite currently targets
`briefready-production-ada395f1.up.railway.app`. If the Railway backend domain
changes, update that destination while preserving the `/api/:path*` suffix.
This keeps API requests same-origin from the browser, allowing the existing
host-only, `Secure`, `HttpOnly`, `SameSite=Lax` session cookie.

### Vercel project settings

Create a Vercel project from this repository and set:

| Setting | Value |
| --- | --- |
| Root Directory | `client` |
| Framework Preset | Vite |
| Install Command | `npm ci` |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Environment variables | None required |

The client has its own `package-lock.json`. API routing is configured in
`client/vercel.json`, not by a Vite production proxy or a frontend API URL
environment variable. Keep the API rewrite and SPA rewrites in that file so
API requests, page refreshes, and invitation links resolve correctly.

Vercel Git deployments require the commit author email to be verified on the
GitHub account connected to the Vercel project. Set the repository-local
`user.email` to one of that account's verified addresses before committing.

### Railway backend settings

Create a Railway service from this repository and configure:

| Setting | Value |
| --- | --- |
| Root Directory | `/server` |
| Runtime | Node.js 22.13.0 or later |
| Build Command | `npm ci && npm run build` |
| Start Command | `npm start` |
| Health Check Path | `/api/health` |
| Replicas | One |

The server binds to `0.0.0.0` and uses Railway's injected `PORT`. Keep one
backend replica: the application uses SQLite in WAL mode and its database is
not configured for multi-replica writes.

Attach a persistent Railway volume to the backend service:

| Volume setting | Value |
| --- | --- |
| Mount Path | `/var/data` |
| `DATABASE_PATH` | `/var/data/briefready.sqlite` |

The database must be on the persistent volume, not the service's ephemeral
filesystem. The server reads its database location from `DATABASE_PATH` and
requires an absolute path in production.

### Railway environment variables and security

Set these in Railway's backend service variables; do not put secret values in
the repository, frontend, or Vercel build environment:

| Variable | Requirement and purpose |
| --- | --- |
| `NODE_ENV` | Set to `production` |
| `NODE_VERSION` | Optional runtime pin; use a supported Node.js version, such as `22.23.5` |
| `CLIENT_ORIGIN` | Required: exact HTTPS origin of the Vercel site, with no path or trailing slash |
| `GEMINI_API_KEY` | Required secret for backend Gemini requests |
| `DATABASE_PATH` | Required: `/var/data/briefready.sqlite` |
| `GEMINI_MODEL` | Optional; defaults to `gemini-3.5-flash-lite` |
| `RESEND_API_KEY` | Required only to enable password-reset email; keep this backend secret in Railway |
| `RESEND_FROM_EMAIL` | Required with `RESEND_API_KEY`; sender address on a domain verified with Resend |
| `PORT` | Leave unset; Railway provides it |

The project validates production mode, the Gemini key, HTTPS origin, and
absolute database path at startup. `CLIENT_ORIGIN` must match the Vercel
production domain, including any custom domain used by clients. CORS allows
credentials only for that configured origin.

`NODE_ENV=production` enables `Secure` session cookies; they remain host-only,
`HttpOnly`, and `SameSite=Lax`. TLS is provided by Vercel and Railway. Gemini
and Resend secrets belong only in Railway's backend variables; never add them
to Vercel environment variables, `VITE_*` settings, client source, or build
output.

### Password reset email setup

Password reset links are sent only when both `RESEND_API_KEY` and
`RESEND_FROM_EMAIL` are configured on the Railway backend. Verify your sender
domain with Resend, publish the DNS records Resend provides, and use a sender
address on that verified domain. Keep the API key in Railway's backend
variables; never set it in Vercel or a `VITE_*` variable. The backend must also
run with `NODE_ENV=production` to enable delivery; email is disabled during
development and tests. If email settings are missing or Resend delivery fails,
the request endpoint still returns the same generic response used for unknown
accounts.

Password reset rate-limit counters are stored in SQLite and are shared by
processes using the same database file. Keep the backend at one replica;
independently mounted database files cannot share rate-limit state.

Reset tokens are single-use, expire after 20 minutes, and are stored only as
SHA-256 hashes. The email link places its token in the URL fragment; the
browser removes the fragment before submitting the token to the backend. A
successful reset changes the password and revokes all active sessions in one
database transaction.

### Existing SQLite data and invitations

The repository currently has a local SQLite database at
`server/data/briefready.sqlite`, which is git-ignored. Setting `DATABASE_PATH`
to `/var/data/briefready.sqlite` uses the database on the Railway volume; it
does not transfer local data. Before production startup, decide whether
existing data must be retained and arrange a SQLite-consistent backup and
restore without overwriting the source file. Do not copy a live SQLite database
file by itself while WAL writes may be pending. Versioned migrations run at
application startup; take a consistent backup before deploying a release with
pending migrations and confirm any restored data before inviting clients.

Client invitation links are based on `window.location.origin`, so links point
to Vercel and the `/portal/:token` rewrite serves the SPA. Tokens are bearer
credentials: avoid exposing token paths in Railway/Vercel access logs or
analytics, and share links only with the intended client. The client already
sets `no-referrer`; the server stores invitation token hashes only.

### Deployment order

1. Create the Vercel project with root directory `client` and the settings
   above. Confirm the API rewrite in `client/vercel.json` points to the
   production Railway backend.
2. Create the Railway backend service with root directory `/server`, the build
   and start commands above, and health check `/api/health`.
3. Attach a persistent volume mounted at `/var/data`, set the required
   environment variables, and keep the service at one replica.
4. If existing data must be retained, restore it to
   `/var/data/briefready.sqlite` using a SQLite-consistent backup procedure
   before starting the service. Do not reset or overwrite the source database.
5. Deploy and verify the backend health endpoint, then verify login, analysis,
   history, password-reset email configuration, and a client invitation
   through the Vercel domain. Confirm the database remains available after a
   Railway restart or redeploy.

Do not expose public preview deployments to production data unless their access
is protected. The project does not define a separate staging backend or staging
database.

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
