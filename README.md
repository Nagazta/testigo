# Testigo

**Evidence before assumptions.** A local-first software quality engineering workspace for QA testers, developers and small local teams. Testigo is Filipino for a witness: quality claims should be backed by repeatable tests and evidence.

## Start locally (Windows, macOS or Linux)

Install Node.js 24 or later. On Windows, run **Setup-Testigo.cmd** (or `Setup-Testigo.cmd --no-browser` for manual/API testing), then **Start-Testigo.cmd**. No administrator access is required by these scripts.

Alternatively, in a terminal:

```bash
npm ci
npm run setup:browsers
npm run dev
```

Open **http://127.0.0.1:5173**. Testigo's API listens on port 4317 and its intentionally simple demo target on port 4318, and the synthetic booking fixtures on ports 4319 (healthy) and 4320 (regression). Leave the terminal running. To stop, use Ctrl+C.

For the bundled production build (still local only):

```bash
npm run build
npm start
```

Open **http://127.0.0.1:4317**. Browser installation is optional for manual/API testing; browser tests will report a failure with instructions if Chromium is missing.

## Project homepage

The independently built product homepage lives in [website/](website/README.md).
It uses actual synthetic QA screenshots and can be deployed separately as
static files. It does not change the QA workspace's interface or expose its
local API/database.

## What's in v1.0.1

The v1.0.1 patch binds the sidebar version label to package metadata. It also
introduces the separate, independently verified homepage.

- Reproducible dependency installation, Windows setup/start helpers and a versioned source bundle with a prebuilt interface.
- Offline verified SQLite/evidence backups, non-destructive restore, schema compatibility checks and a workspace lock.
- HTTP request hardening, cross-browser interface smoke tests and bounded synthetic performance checks.
- [Release and upgrade guide](docs/release-v1.md), [security boundaries](SECURITY.md) and [license](LICENSE).

- Professional quality engineering interface using Testigo’s own logo and brand; responsive navigation and light, dark or system theme (saved locally).
- Real-data quality priorities with direct links to unexecuted cases, unresolved defects and active runs.
- Search, combined filters, accessible sortable headers and pagination for test cases, runs and bug reports.
- Reference-only custom API headers, bound to the exact authorized loopback origin and header name.
- Disposable record lifecycle lab with real CRUD, duplicate-rejection assertions and independently verified cleanup.
- Project evidence inventory with downloads, explicit removal, age-based cleanup preview and removal history.
- Opt-in repository-bound GitHub issue creation, status refresh and confirmed pull/push synchronization, with durable recovery locks for uncertain creates.
- Downloadable manual GitHub Actions presets for synthetic demos and pinned self-hosted release plans.
- Markdown/JSON release snapshots and same-manifest comparisons of independently imported CI regression/recovery evidence.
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
- Release test plans pin exact case revisions and intended environment, with plan-specific results and requirement coverage.
- Release readiness review signals for coverage gaps, outdated cases, failed/unexecuted cases and unresolved high/critical defects.
- Headless CI plan manifest execution with JSON and JUnit reports, and GitHub issue draft/link handoff.
- Optional authenticated team mode with an owner, per-project lead/tester/viewer roles, account management, test assignments, run attribution and local audit history.
- One-click synthetic mock booking workspaces with healthy and intentionally defective versions, nine sample cases, six requirements and two release plans.
- Batch execution for authorized automated plan cases, and manifest-bound CI report import as separate (unverified) evidence.
- Persistent SQLite database under `data/`; no mandatory AI, cloud service or credentials.
- Included demo test cases with **no** fabricated execution history.

## Ready for mock testing

Use **+ Create mock workspace** in the sidebar to generate a fresh synthetic booking QA project. No fake outcomes are seeded. Open **Healthy baseline plan**, confirm its authorized local target, and select **Run automated plan**. Eight automated cases are expected to pass; verify and record the ninth keyboard case manually. Then open **Regression build plan** and run the same automated cases: four assertions should pass and four should fail (inventory, price quote, concurrent inventory and browser fare preview). Open a failed run, inspect its real logs/metrics or screenshot, and create a bug.

The fixture is fictional and read-only. The browser preview does not create a payment or reservation; the race check uses a separate disposable in-process fixture. No employer or customer data is required. Creating a new mock workspace does not delete previous evidence.

See [the complete mock QA walkthrough](docs/mock-testing.md) for setup, acceptance criteria, test matrix, CI imports and troubleshooting.

To reproduce the full mock acceptance test, including actual Chromium browser interactions, run:

```bash
npm run build
npm run test:mock
```

## Authenticated team mode (optional)

Testigo starts in the familiar single-user local mode by default. To enable the authenticated workspace, create a verified backup using `npm run data:backup` while Testigo is stopped. Then set a unique, randomly generated setup token (at least 32 characters) and start the **bundled** app:

PowerShell:

```powershell
npm run build
$env:TESTIGO_TEAM_MODE = "1"
$env:TESTIGO_SETUP_TOKEN = (node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))")
$env:TESTIGO_SETUP_TOKEN
npm start
```

Bash:

```bash
npm run build
export TESTIGO_TEAM_MODE=1
export TESTIGO_SETUP_TOKEN="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))")"
printf '%s\n' "$TESTIGO_SETUP_TOKEN"
npm start
```

Visit http://127.0.0.1:4317 and create the first owner with the generated token and a unique password of at least 12 characters. Do not share or commit the token. Once the owner is created, the token is no longer accepted; after stopping the server, remove the setup token from your shell environment. The database remembers team mode across restarts, even if the environment flag is removed. To try it without changing your existing data, use a separate development copy and database directory.

The owner uses **Team** to create accounts with temporary passwords, grant or revoke membership, disable accounts or reset passwords. New users must replace their temporary password at first sign-in. A reset, password change or account disable revokes existing sessions. Session cookies are HttpOnly/SameSite Strict and expire after 12 hours; credentials and session tokens are stored as hashes, not plaintext. Login attempts are throttled within one server process.

| Capability | Owner | Lead | Tester | Viewer |
| --- | --- | --- | --- | --- |
| Read authorized project, exports and evidence | Yes | Yes | Yes | Yes |
| Record manual results; report/update bugs | Yes | Yes | Yes | No |
| Author cases, requirements, plans; assign cases | Yes | Yes | No | No |
| Configure local targets, run automation/recorder, cancel runs | Yes | No | No | No |
| Manage accounts, projects and access | Yes | No | No | No |
| Read project audit history | Yes | Yes | No | No |

The owner can see all projects; other accounts receive only explicit project memberships. Assignments are workload tracking, not exclusive execution permissions; they carry over to new revisions and are cleared when a member loses eligibility. The case list shows the assignee, and new runs record the user who initiated them. Local pre-team runs retain their original evidence without invented identities.

Team mode remains a **single-machine, trusted-local prototype**, not a hosted collaboration service. Do not expose it to the internet, public tunnels or an untrusted network. Only the owner can execute automation against the machine's local targets; review authored cases before running. The audit history records successful authenticated API changes and selected account/session events, not a tamper-proof or transactional forensic trail; users with direct database/filesystem access can alter data. No password recovery email, MFA, TLS reverse proxy configuration, PostgreSQL, remote worker isolation, or live synchronization is included. Treat test data, exports and evidence as sensitive.

## Try it

1. Select Sample workspace and open **Test cases**.
2. Run **Check service health**, then select Local demo and confirm authorization.
3. Review execution history. The real HTTP response is checked against the expected status and text.
4. Run **Open demo page** after installing Chromium; the runner checks the real page heading.
5. Record a manual failure, inspect its details and create a bug from that run.

For custom targets, start your own application first and add its origin (e.g. `http://127.0.0.1:3000`) as a new environment. This release rejects external domains and the Testigo control plane. Browser requests are restricted to same-origin GET/HEAD, and HTTP redirects and WebSockets are blocked, so login, mutations, redirects and cross-origin assets may not work yet. This is not an isolation boundary for hostile applications; test trusted local development fixtures only. Only test applications you own or are authorized to test. Even GET requests may have side effects in poorly designed applications.

## Visual editor and browser recorder

Create a browser test from **Test cases → New test case → Browser steps**. Use the visual editor to add Navigate, Click, Fill, Assert visible or Assert text steps, and move or remove steps. The first step navigates; at least one assertion is required before saving. A case that already has execution history or is pinned in a test plan cannot be edited; open its details and select **New revision** instead. Earlier revisions and their runs remain viewable.

For recorded steps:

1. Open **Recorder** and choose an authorized local environment.
2. Enter a relative start path (without a query or fragment), confirm authorization, then select **Start recording**.
3. A fresh headed Chromium window opens on the desktop where the local API runs. Interact with the target and return to Testigo to stop recording.
4. Select **Review in visual editor**, review all selectors, explicitly enter synthetic values for recorded fill steps (or choose an intentionally empty value), and add at least one assertion.
5. Save the case, then run it in the existing runner.

The recorder captures supported click and input interactions in the main page, not raw input values, displayed text, credentials or cookies. Selectors can be imperfect and must be reviewed. Popups, iframes, direct address-bar navigation, file uploads, complex gestures and select controls are not reliably recorded. One session can run at a time for up to five minutes or 14 steps (one slot remains for an assertion); the session is temporary until saved as a test case. A graphical desktop and installed Chromium are required for recording. Use the visual editor on headless systems.

## Local request header references

For API or concurrent cases, add a header reference such as `Authorization` → `QA_TOKEN` in the visual editor. The saved case, exports and CI manifests contain only the header name and reference. Set the three environment variables on the machine running Testigo or the authorized CLI, **before starting it**. Use a disposable test credential, not a production token.

See [v0.9 advanced QA workflows](docs/advanced-workflows.md) for Windows and Bash setup, the workflow lab, evidence retention, and limitations.

## Concurrent testing and the race lab

- Create a **Concurrent API requests** case, configure the request, optional exact JSON assertion and response-time budget, and choose 2–10 users and 1–5 rounds (up to 50 requests). Each round issues real overlapping GET/HEAD requests to the explicitly authorized loopback environment. The result includes status, elapsed time and assertion verdict per request, plus nearest-rank p50/p95 and maximum latency. This is a small regression workload, not an industrial-scale load-testing benchmark.
- Create a **Reservation race lab** case. Choose the atomic fixture to verify one success and all other requests rejected, or the intentionally unsafe demo to see a reproducible double-booking failure. No external target is needed. The isolated fixture and synthetic actors are created for that run only; the runner shuts down the listener and clears its own data even if the invariant fails. Arbitrary mutation requests and cleanup of external data are not supported.
- Create a **Record lifecycle lab** case to exercise a temporary HTTP API: create 1–10 synthetic records, read, update, verify, try a duplicate, then delete and check each record returns HTTP 404. Choose healthy or intentionally defective duplicate behavior. It runs without a project environment and supports release plans and the CLI.
- Use **Import CSV** for up to 100 manual cases per batch. Required headers: `title,suite,priority,steps,expected`. Quote cells with commas or line breaks; priorities are low, medium, high or critical. A failed validation rejects the entire import. **Export cases CSV** includes all revisions and automation configurations; it is a report, not a re-importable template. Use project JSON export for richer data.

## Evidence management

Open **Evidence** to inspect actual screenshot and trace files across the selected project, including older completed runs. Download a file or open its linked run. In team mode, only the owner can remove evidence. To reclaim storage, preview files older than the chosen retention period and confirm the exact preview. No automatic deletion is enabled; file removals preserve execution status, notes, logs, defects and plan readiness. The removal history records up to the last 100 confirmed file deletions in the interface.

## Insights, test data and draft assistance

Open **Insights** to compare the most recent two passed/failed executions of the same current case revision and environment. A regression means pass followed by fail; recovery means fail followed by pass. Blocked, skipped, cancelled, queued and running outcomes are excluded from comparisons. Potential flakiness requires at least four automated verdicts, both pass and fail, and two or more transitions over the last ten verdicts. These are review signals, not proof of a flaky test or root cause. Open the individual runs for evidence. p95 changes are descriptive only.

Use **QA tools** to generate synthetic accounts (seeded, with non-routable example.invalid emails), numeric boundary cases, or text length boundary cases. Export JSON for use in your own fixtures; generation does not mutate any application. The template generator creates generic manual test drafts that require actual requirements and human review.

The optional **AI draft handoff** offers a provider-independent prompt and JSON import for manual case or bug report drafts. Copy a prompt into a provider of your choosing, use sanitized requirements or observations, and paste only its JSON response. Review and edit the draft in the normal form before saving. Testigo does not itself call any AI API, store API keys or transmit project data. Never send proprietary or personal data to third-party tools without permission. Templates and model drafts are suggestions, not test execution evidence.

Download **HTML report** or **PDF report** from Insights. PDF generation uses locally installed Chromium, without remote resources; if Chromium is unavailable, download HTML and print to PDF from your browser. Reports include aggregate counts, up to 100 case/environment comparisons and up to 100 current cases (explicitly labeled), and bug status counts. They exclude raw logs, automation configs and response bodies, but project and test names are still included: review before sharing externally.

## Release planning and CI

Open **Planning** to create mandatory or optional requirements with acceptance criteria. Link requirements to the current cases; links follow the case lineage when a new revision is created. Create a plan of 1–20 current case revisions with a fixed authorized environment if it includes API, browser or concurrent automation. Once included, those revisions are immutable; create a new revision rather than editing a planned case. A superseded revision makes that plan outdated. Record or run each plan case from its plan. Unrelated executions never satisfy the plan.

A plan is **Ready for review** only when all its exact current cases have passed within that plan, every mandatory project requirement has at least one current planned case, and no unresolved high/critical project defects remain. The gate uses live project requirements and defects, not a release authorization or an assurance that software has no defects. Review acceptance criteria and risk with your stakeholders.

**Download CI manifest** exports automated cases only (manual exclusions are counted; stale plans cannot be exported). It contains target and test configuration, including synthetic fill values: inspect before committing or sharing. The CLI runs an exported manifest against an explicitly authorized local application:

```bash
npm run test:plan -- --manifest path/to/plan.json --authorized --out data/ci
```

To try the included disposable demo without starting an application:

```bash
npm run test:plan -- --demo --manifest examples/demo-plan.json --out data/ci-demo
```

The CLI creates a unique report directory with JSON and JUnit XML, and browser evidence when relevant. Install Chromium before executing browser manifests. It exits 0 only when all automated cases pass, 1 for a failed/interrupted execution, or 2 for invalid configuration. The CI report is standalone evidence, not automatically imported back into the desktop plan. GitHub Actions runs the checked-in synthetic demo and uploads its JSON/JUnit evidence for seven days.

Open a bug to copy its Markdown draft for manual GitHub issue creation or paste an existing issue URL. Owners may also enable a repository-bound direct integration from **Integrations**, using a local environment credential. The owner must review and explicitly confirm issue creation and the chosen synchronization direction. Testigo does not create issues or synchronize in the background. Only the reviewed title/body and a non-sensitive attempt marker are sent on creation. The local planning activity log captures planning, issue-link, synchronization and CI import events; this legacy log does not contain actor identities. In team mode, the separate Team audit history records authenticated API changes, but is not tamper-resistant.

The **Release review summary** in Planning exports Markdown or JSON containing the actual local outcomes, requirement coverage and blockers. It compares the latest two distinct reported generation dates for the same current manifest, labels imports as unverified, and never uses CI evidence to mark the plan ready. Download manual-dispatch CI presets from Integrations (synthetic demo) or the open plan (authorized pinned target).

See [developer integrations](docs/developer-integrations.md) for credential setup, recovery without duplicate issues, status mapping, CI runner prerequisites and release-report limitations.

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
npm run test:mock
```

The browser and mock acceptance commands require installed Chromium. Core tests cover target validation, SQLite durability, real HTTP assertions, API/workspace workflows and cancellation. Core tests cover database upgrades, immutable executed revisions, atomic CSV import, spreadsheet formula protection, real concurrent HTTP requests, JSON assertions, latency limits and disposable race fixture cleanup. Core tests additionally cover recorder state, limits, sanitization, explicit authorization, and redirect policy. The separate browser tests cover the real Chromium runner, recorder capture, visual editor, and application UI workflows, including owner setup, membership, assignments, first-login password changes and tester attribution. Team API tests cover session expiry, revocation, cross-project access denial, role restrictions, and downgrade prevention.

## Architecture

- `src/` — React dashboard and responsive CSS.
- `server/index.js` — local HTTP API and static production server.
- `server/store.js` — SQLite schema and demo seed.
- `server/team.js` — optional local authentication, memberships, assignments and audit history.
- `src/team.jsx` — sign-in/setup and team workspace UI.
- `src/automation.jsx` — visual authoring and recorder workspace.
- `server/recorder.js` — local ephemeral recording session and capture.
- `server/browser-safety.js` — shared browser request policy.
- `server/runner.js` — bounded, serial execution queue.
- `server/api-check.js` — read-only HTTP assertions, concurrent workloads and request metrics.
- `server/request-headers.js` — runtime binding of local reference-only header values.
- `server/workflow-lab.js` — isolated record lifecycle fixture and cleanup verification.
- `server/evidence.js` and `src/evidence.jsx` — scoped file inventory, downloads and explicit retention cleanup.
- `server/github-integration.js` and `src/integrations.jsx` — opt-in fixed-destination GitHub issues, review, sync, recovery.
- `server/ci-presets.js` and `server/release-summary.js` — manual workflow templates and separately labeled release evidence.
- `server/race-lab.js` — disposable synthetic reservation fixture and invariant checks.
- `server/csv.js` — strict manual case import and formula-safe report export.
- `server/validation.js` — input and target validation.
- `server/mock-lab.js` — read-only healthy/regression fixtures and transactional mock workspace provisioning.
- `server/manifest.js` and `server/ci-evidence.js` — normalized plan bindings and validated external report imports.
- `test/` — automated tests.
- `docs/roadmap.md` — development priorities.

This is a trusted-local development release with optional local accounts. Keep the service bound to loopback; do not expose it publicly. A future hosted edition needs stronger process/network isolation, database migration tooling, secure transport, operational access controls and encrypted secret storage. Keep personal and employer-proprietary data out of your development repository.

The brand name is a working choice, not a verified trademark. No license has been selected yet.
