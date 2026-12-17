# Testigo

**Evidence before assumptions.** A local-first software quality engineering workspace for individual QA testers and developers. Testigo is Filipino for a witness: quality claims should be backed by repeatable tests and evidence.

## Start locally (Windows, macOS or Linux)

Install Node.js 24 or later, then:

```bash
npm install
npm run setup:browsers
npm run dev
```

Open **http://127.0.0.1:5173**. Testigo's API listens on port 4317 and its intentionally simple demo target on port 4318. Leave the terminal running. To stop, use Ctrl+C.

For the bundled production build (still local only):

```bash
npm run build
npm start
```

Open **http://127.0.0.1:4317**. Browser installation is optional for manual/API testing; browser tests will report a failure with instructions if Chromium is missing.

## What's in v0.1.0

- Separate project workspaces and authorized local environments.
- Manual test cases, grouped by suite; priority, steps, expected results and recorded outcomes.
- Read-only API assertions: GET/HEAD, HTTP status and expected response text.
- Playwright Chromium execution with a constrained JSON step format, cancellation, logs, and failure screenshots / traces when available.
- Bug reporting and status tracking, including creation from a failed run.
- Actual dashboard metrics derived from latest case results, and project JSON export.
- Persistent SQLite database under `data/`; no mandatory AI, cloud service or credentials.
- Included demo test cases with **no** fabricated execution history.

## Try it

1. Select Sample workspace and open **Test cases**.
2. Run **Check service health**, then select Local demo and confirm authorization.
3. Review execution history. The real HTTP response is checked against the expected status and text.
4. Run **Open demo page** after installing Chromium; the runner checks the real page heading.
5. Record a manual failure, inspect its details and create a bug from that run.

For custom targets, start your own application first and add its origin (e.g. `http://127.0.0.1:3000`) as a new environment. This release rejects external domains and the Testigo control plane. Browser requests are restricted to same-origin GET/HEAD, so login, mutations and cross-origin assets may not work yet. Only test applications you own or are authorized to test. Even GET requests may have side effects in poorly designed applications.

## Automation format

API case:
```json
{"method":"GET","path":"/health","status":200,"contains":"healthy"}
```

Browser case:
```json
[
  {"type":"navigate","path":"/"},
  {"type":"assertVisible","selector":"button"},
  {"type":"click","selector":"button"},
  {"type":"assertText","selector":"button","value":"Clicked"}
]
```

Supported actions: navigate, click, fill, assertVisible, assertText. No arbitrary script execution; selectors and values are strings. Text assertions use substring matching. Use synthetic credentials only; configuration and evidence are stored locally, not encrypted.

## Testing

```bash
npm test
npm run build
npm run test:browser
```

The last command requires installed Chromium. Core tests cover target validation, SQLite durability, real HTTP assertions, API/workspace workflows and cancellation. The separate browser tests cover an actual Chromium runner and the application's UI workflow.

## Architecture

- `src/` — React dashboard and responsive CSS.
- `server/index.js` — local HTTP API and static production server.
- `server/store.js` — SQLite schema and demo seed.
- `server/runner.js` — bounded, serial execution queue and API/browser adapters.
- `server/validation.js` — input and target validation.
- `test/` — automated tests.
- `docs/roadmap.md` — development priorities.

This is a single-user, trusted-local development release. Keep the service bound to loopback; do not expose it publicly. A future multi-user edition needs authentication, stronger process/network isolation, permissions, migration tooling and encrypted secret storage. Keep personal and employer-proprietary data out of your development repository.

The brand name is a working choice, not a verified trademark. No license has been selected yet.
