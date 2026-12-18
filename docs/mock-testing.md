# Testigo mock testing acceptance guide

The goal is to rehearse a QA release cycle using an entirely fictional booking application, without a real service, payments, user data, credentials, external API, paid provider or public deployment. Fixture results are never prepopulated. The regression behavior is intentionally broken and is confined to synthetic data.

## 1. Start the system

Use Node.js 24 or later and install Chromium:

```bash
npm install
npm run setup:browsers
npm run build
npm start
```

Open http://127.0.0.1:4317. Keep the terminal running. If using Windows PowerShell, the same commands work. Ports 4317–4320 are reserved for this local instance: dashboard, simple demo, healthy fixture, regression fixture. The development UI is also available with `npm run dev` at port 5173.

The two booking fixtures are:
- Healthy baseline: http://127.0.0.1:4319
- Regression build: http://127.0.0.1:4320

Both are read-only HTTP fixtures; the browser form calculates a preview locally. They never contact a real booking system or create a reservation. Run against the intended loopback instance only. Stop the server and free any conflicting port if startup fails; do not expose it publicly.

## 2. Create the lab

1. Select **+ Create mock workspace** (in authenticated team mode, sign in as owner).
2. A fresh project, two authorized fixture environments, six mandatory requirements, nine test cases and two release plans appear. Existing projects and evidence are preserved.
3. Open **Planning**, select **Healthy baseline plan**, and inspect its pinned environment and case list.
4. Confirm that this fixture is authorized and select **Run automated plan**. Eight automated cases are submitted to the bounded queue; the manual case stays unexecuted.
5. Wait for the executions to finish. The plan should show **8/9** passes and **Not ready**, because the manual keyboard check is still pending.

## 3. Validate the baseline

| Case | Kind | Baseline expectation | Regression expectation |
| --- | --- | --- | --- |
| Booking service health | API | Pass | Pass |
| Available seats match inventory | API | Pass (4) | Fail (0) |
| Two-seat quote includes one fee | API | Pass (PHP 320) | Fail (PHP 340) |
| Invalid seat quantity is rejected | API | Pass (422) | Pass (422) |
| Concurrent inventory stays consistent | Concurrent API | Pass, 8/8 requests | Fail, 0/8 requests |
| Booking preview calculates correct fare | Browser | Pass (PHP 320) | Fail (PHP 340) |
| Empty passenger name displays validation | Browser | Pass | Pass |
| Last-seat reservation is atomic | Disposable race fixture | Pass | Pass |
| Keyboard navigation through booking form | Manual | Verify | Verify |

The race case operates independently of the two HTTP fixtures. It asserts that exactly one synthetic actor succeeds and confirms fixture cleanup.

Open the healthy application, press Tab through the passenger name, seat count and preview button, check visible focus, and press Enter on the button. Verify the feedback rather than assuming success. On the plan, select **Record plan result**, record the observed outcome and add notes. If every check passed and there are no unresolved high/critical project defects, the healthy plan shows **9/9** and **Ready for review**. This is not a deployment approval.

## 4. Detect the intentional regressions

1. Open **Regression build plan** and run the eight automated cases. The expected result is four automated passes and four failures; the ninth manual check remains pending. Actual outcomes could vary if a local dependency is unavailable; investigate unexpected failures rather than manually overriding them.
2. Open failed executions using **Evidence**. Review API status/metrics and browser logs/screenshots/traces (when captured).
3. From the failed browser fare check, select **Create bug from failure**. A suggested bug:
   - Title: Booking preview charges the service fee twice
   - Expected: PHP 320 for two seats (2 × 150 + 20)
   - Actual: PHP 340 on the regression fixture
   - Severity: critical, or adjust to your project's policy.
4. Verify the bug is linked to the failed run. The release remains **Not ready**. Open high/critical defects block all plans in this project; the earlier healthy result is retained, but not a guarantee of present release readiness.
5. Open **Insights** and download the report. Compare plan evidence directly for the two environments; the insights engine deliberately does not combine different environments as a single comparable history.

## 5. CLI and CI evidence (optional)

After confirming the target, export a plan from Planning using **Download CI manifest**. Save it on your machine. With the fixture servers still running, execute exactly that exported file:

```bash
npm run test:plan -- --authorized --manifest path/to/testigo-plan-1.json --out data/ci
```

Adjust the path to the actual downloaded file. The command generates a unique report directory with `report.json`, `junit.xml`, and available browser evidence. A healthy plan's automated cases should exit 0; the regression plan should exit 1 because assertions failed. The manual exclusions are explicitly counted.

Back in the same plan, choose **CI report JSON**, select the generated `report.json`, acknowledge that it is externally supplied, and import. Testigo verifies the normalized manifest hash, unique plan binding, pinned origin, case revisions, complete case coverage, verdicts/durations and report ID; re-importing the same ID is rejected. The hash is a matching mechanism, not a digital signature. The report is stored separately from locally executed results and does not satisfy the release gate. A `--demo` report or an old report without a plan binding will not import.

## 6. Automated acceptance

```bash
npm test
npm run build
npm run test:browser
npm run test:mock
```

The mock acceptance command creates disposable databases and HTTP fixtures, exercises the dashboard and real Chromium, checks the baseline, manually verifies keyboard behavior, imports real CLI output, detects the four intentional regression failures, verifies a screenshot and creates a linked defect. It passes when the expected regressions are correctly detected; the application under test is expected to fail selected assertions.

## Known limits

- Local loopback targets, bounded read-only HTTP requests, constrained browser actions, and the separate disposable race fixture only.
- No real booking mutations, payments, customer identities, external target crawling or production load testing.
- SQLite and optional local accounts are retained. No remote team hosting, automated issue writes, external secret vault, or PostgreSQL migration is included.
- CI report imports are supplied by the operator, not cryptographically attested and not automatically synchronized from GitHub.
- Mock QA readiness is not production security or performance certification.
