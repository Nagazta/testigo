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

## What's in v0.2.0

- Separate project workspaces and authorized local environments.
- Manual test cases, grouped by suite; priority, steps, expected results and recorded outcomes.
- Read-only API assertions: GET/HEAD, HTTP status and expected response text.
- Visual API request and browser step editors: add, move, remove and edit steps without typing JSON.
- Interactive local browser recorder with reviewable click and fill actions, no captured input values, and a bounded session.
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

For custom targets, start your own application first and add its origin (e.g. `http://127.0.0.1:3000`) as a new environment. This release rejects external domains and the Testigo control plane. Browser requests are restricted to same-origin GET/HEAD, and HTTP redirects and WebSockets are blocked, so login, mutations, redirects and cross-origin assets may not work yet. This is not an isolation boundary for hostile applications; test trusted local development fixtures only. Only test applications you own or are authorized to test. Even GET requests may have side effects in poorly designed applications.

## Visual editor and browser recorder

Create a browser test from **Test cases → New test case → Browser steps**. Use the visual editor to add Navigate, Click, Fill, Assert visible or Assert text steps, and move or remove steps. The first step navigates; at least one assertion is required before saving. A case that already has execution history cannot be edited; create a new case instead.

For recorded steps:

1. Open **Recorder** and choose an authorized local environment.
2. Enter a relative start path (without a query or fragment), confirm authorization, then select **Start recording**.
3. A fresh headed Chromium window opens on the desktop where the local API runs. Interact with the target and return to Testigo to stop recording.
4. Select **Review in visual editor**, review all selectors, explicitly enter synthetic values for recorded fill steps (or choose an intentionally empty value), and add at least one assertion.
5. Save the case, then run it in the existing runner.

The recorder captures supported click and input interactions in the main page, not raw input values, displayed text, credentials or cookies. Selectors can be imperfect and must be reviewed. Popups, iframes, direct address-bar navigation, file uploads, complex gestures and select controls are not reliably recorded. One session can run at a time for up to five minutes or 14 steps (one slot remains for an assertion); the session is temporary until saved as a test case. A graphical desktop and installed Chromium are required for recording. Use the visual editor on headless systems.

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

Supported actions: navigate, click, fill, assertVisible, assertText. At least one assertion is mandatory for saved/executed browser tests. No arbitrary script execution; selectors and values are strings. Text assertions use substring matching. Use synthetic credentials only; configuration and evidence are stored locally, not encrypted.

## Testing

```bash
npm test
npm run build
npm run test:browser
```

The last command requires installed Chromium. Core tests cover target validation, SQLite durability, real HTTP assertions, API/workspace workflows and cancellation. Core tests additionally cover recorder state, limits, sanitization, explicit authorization, and redirect policy. The separate browser tests cover the real Chromium runner, recorder capture, visual editor, and application UI workflows.

## Architecture

- `src/` — React dashboard and responsive CSS.
- `server/index.js` — local HTTP API and static production server.
- `server/store.js` — SQLite schema and demo seed.
- `src/automation.jsx` — visual authoring and recorder workspace.
- `server/recorder.js` — local ephemeral recording session and capture.
- `server/browser-safety.js` — shared browser request policy.
- `server/runner.js` — bounded, serial execution queue and API/browser adapters.
- `server/validation.js` — input and target validation.
- `test/` — automated tests.
- `docs/roadmap.md` — development priorities.

This is a single-user, trusted-local development release. Keep the service bound to loopback; do not expose it publicly. A future multi-user edition needs authentication, stronger process/network isolation, permissions, migration tooling and encrypted secret storage. Keep personal and employer-proprietary data out of your development repository.

The brand name is a working choice, not a verified trademark. No license has been selected yet.
