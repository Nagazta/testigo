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

## What's in v0.4.0

- Separate project workspaces and authorized local environments.
- Manual test cases, grouped by suite; priority, steps, expected results and recorded outcomes.
- Read-only API assertions: GET/HEAD, HTTP status, expected response text, exact typed JSON properties, and latency budgets.
- Visual API request and browser step editors: add, move, remove and edit steps without typing JSON.
- Interactive local browser recorder with reviewable click and fill actions, no captured input values, and a bounded session.
- Playwright Chromium execution with a constrained JSON step format, cancellation, logs, and failure screenshots / traces when available.
- Bug reporting and status tracking, including creation from a failed run.
- Actual dashboard metrics derived from latest revisions, version history preserving executions, manual CSV import, case CSV export, and project JSON export.
- Concurrent API workloads (2–10 users, 1–5 rounds) with individual outcomes and p50/p95/max latency.
- Disposable reservation race lab with working atomic and intentionally flawed synthetic fixtures; invariant checks and cleanup evidence.
- Quality insights for comparable runs: regressions, recoveries, potential flakiness, and descriptive latency changes.
- Local synthetic account, numeric boundary and text length data generation with JSON export.
- Optional provider-independent AI draft handoff via copy/paste and reviewable rule-based templates; no automatic network requests or AI verdicts.
- Standalone HTML and real PDF quality reports, rendered locally.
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

Create a browser test from **Test cases → New test case → Browser steps**. Use the visual editor to add Navigate, Click, Fill, Assert visible or Assert text steps, and move or remove steps. The first step navigates; at least one assertion is required before saving. A case that already has execution history cannot be edited; open its details and select **New revision** instead. Earlier revisions and their runs remain viewable.

For recorded steps:

1. Open **Recorder** and choose an authorized local environment.
2. Enter a relative start path (without a query or fragment), confirm authorization, then select **Start recording**.
3. A fresh headed Chromium window opens on the desktop where the local API runs. Interact with the target and return to Testigo to stop recording.
4. Select **Review in visual editor**, review all selectors, explicitly enter synthetic values for recorded fill steps (or choose an intentionally empty value), and add at least one assertion.
5. Save the case, then run it in the existing runner.

The recorder captures supported click and input interactions in the main page, not raw input values, displayed text, credentials or cookies. Selectors can be imperfect and must be reviewed. Popups, iframes, direct address-bar navigation, file uploads, complex gestures and select controls are not reliably recorded. One session can run at a time for up to five minutes or 14 steps (one slot remains for an assertion); the session is temporary until saved as a test case. A graphical desktop and installed Chromium are required for recording. Use the visual editor on headless systems.

## Concurrent testing and the race lab

- Create a **Concurrent API requests** case, configure the request, optional exact JSON assertion and response-time budget, and choose 2–10 users and 1–5 rounds (up to 50 requests). Each round issues real overlapping GET/HEAD requests to the explicitly authorized loopback environment. The result includes status, elapsed time and assertion verdict per request, plus nearest-rank p50/p95 and maximum latency. This is a small regression workload, not an industrial-scale load-testing benchmark.
- Create a **Reservation race lab** case. Choose the atomic fixture to verify one success and all other requests rejected, or the intentionally unsafe demo to see a reproducible double-booking failure. No external target is needed. The isolated fixture and synthetic actors are created for that run only; the runner shuts down the listener and clears its own data even if the invariant fails. Arbitrary mutation requests and cleanup of external data are not supported.
- Use **Import CSV** for up to 100 manual cases per batch. Required headers: `title,suite,priority,steps,expected`. Quote cells with commas or line breaks; priorities are low, medium, high or critical. A failed validation rejects the entire import. **Export cases CSV** includes all revisions and automation configurations; it is a report, not a re-importable template. Use project JSON export for richer data.

## Insights, test data and draft assistance

Open **Insights** to compare the most recent two passed/failed executions of the same current case revision and environment. A regression means pass followed by fail; recovery means fail followed by pass. Blocked, skipped, cancelled, queued and running outcomes are excluded from comparisons. Potential flakiness requires at least four automated verdicts, both pass and fail, and two or more transitions over the last ten verdicts. These are review signals, not proof of a flaky test or root cause. Open the individual runs for evidence. p95 changes are descriptive only.

Use **QA tools** to generate synthetic accounts (seeded, with non-routable example.invalid emails), numeric boundary cases, or text length boundary cases. Export JSON for use in your own fixtures; generation does not mutate any application. The template generator creates generic manual test drafts that require actual requirements and human review.

The optional **AI draft handoff** offers a provider-independent prompt and JSON import for manual case or bug report drafts. Copy a prompt into a provider of your choosing, use sanitized requirements or observations, and paste only its JSON response. Review and edit the draft in the normal form before saving. Testigo does not itself call any AI API, store API keys or transmit project data. Never send proprietary or personal data to third-party tools without permission. Templates and model drafts are suggestions, not test execution evidence.

Download **HTML report** or **PDF report** from Insights. PDF generation uses locally installed Chromium, without remote resources; if Chromium is unavailable, download HTML and print to PDF from your browser. Reports include aggregate counts, up to 100 case/environment comparisons and up to 100 current cases (explicitly labeled), and bug status counts. They exclude raw logs, automation configs and response bodies, but project and test names are still included: review before sharing externally.

## Automation format

API case:
```json
{"method":"GET","path":"/health","status":200,"contains":"healthy","jsonAssertion":{"path":"status","expected":"healthy"},"maxLatencyMs":500}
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

The last command requires installed Chromium. Core tests cover target validation, SQLite durability, real HTTP assertions, API/workspace workflows and cancellation. Core tests cover database upgrades, immutable executed revisions, atomic CSV import, spreadsheet formula protection, real concurrent HTTP requests, JSON assertions, latency limits and disposable race fixture cleanup. Core tests additionally cover recorder state, limits, sanitization, explicit authorization, and redirect policy. The separate browser tests cover the real Chromium runner, recorder capture, visual editor, and application UI workflows.

## Architecture

- `src/` — React dashboard and responsive CSS.
- `server/index.js` — local HTTP API and static production server.
- `server/store.js` — SQLite schema and demo seed.
- `src/automation.jsx` — visual authoring and recorder workspace.
- `server/recorder.js` — local ephemeral recording session and capture.
- `server/browser-safety.js` — shared browser request policy.
- `server/runner.js` — bounded, serial execution queue.
- `server/api-check.js` — read-only HTTP assertions, concurrent workloads and request metrics.
- `server/race-lab.js` — disposable synthetic reservation fixture and invariant checks.
- `server/csv.js` — strict manual case import and formula-safe report export.
- `server/validation.js` — input and target validation.
- `test/` — automated tests.
- `docs/roadmap.md` — development priorities.

This is a single-user, trusted-local development release. Keep the service bound to loopback; do not expose it publicly. A future multi-user edition needs authentication, stronger process/network isolation, permissions, migration tooling and encrypted secret storage. Keep personal and employer-proprietary data out of your development repository.

The brand name is a working choice, not a verified trademark. No license has been selected yet.
