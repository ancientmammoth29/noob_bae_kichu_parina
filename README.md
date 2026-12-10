# Night Watch

Real-time fraud rule service for **Byte City Bank** (RUET CSE Fest 2K27 — Mission 01).

It reads fraud rules written in plain English, keeps track of each session's balances and event history, and returns a synchronous decision for every incoming banking event.

## Endpoints

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Health check (`{"status":"ok"}`) |
| `POST` | `/decide` | Evaluate a single event and return the decision |

## What it handles

- **Live rule updates** — parses English rules on `SESSION_START` and `RULES_UPDATE`.
- **Session state** — tracks account balances, holds, freezes, and analyst verdicts per `session_id`.
- **Messy delivery** — orders out-of-sequence events, handles missing slots after timeout, and replays duplicate requests identically.

## Getting started

Run the local server:

```bash
npm start
```

Run the test suite:

```bash
npm test
```

## Deploying

Install dependencies and deploy with Wrangler:

```bash
npm install
npm run cf:deploy
```

## Project structure

```text
src/
  worker.js       Worker entrypoint and session durable object
  do_core.js      Request routing and SQLite session storage
  server.js       Local HTTP server
  service.js      Session routing, ordering, and retries
  session.js      Balances, holds, freezes, and rule evaluation
  features.js     Time-window features and built-in facts
  compiler.js     English rule parser
  phrases.js      Fact phrase patterns
  keywords.js     Supported fields, features, and enums
  factmap.js      Extracts facts referenced by active rules
  validation.js   Request validation and error codes
tests/            Unit, integration, and replay tests
wrangler.jsonc    Cloudflare configuration
package.json      Scripts and dependencies
```
