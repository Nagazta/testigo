# Testigo roadmap

## v0.1 — Local testing foundation
- [x] Projects, environments, test suites (grouping field) and manual outcomes
- [x] Local API assertions and constrained Playwright steps
- [x] Execution queue, cancellation, local evidence and bug lifecycle
- [x] SQLite persistence and project JSON export
- [ ] Generate and commit the npm lockfile on an online development machine
- [x] Real-browser acceptance tests in CI
- [ ] Broader evidence behavior and retention testing

## v0.2 — Usability and coverage
- [x] Versioned test cases preserving historical runs (v0.3)
- [ ] Complete audit log for edits
- [x] Structured visual editor for API and browser tests
- [x] Local interactive recorder prototype with explicit review and no recorded input values
- [ ] Verify full interactive recorder against diverse real Chromium fixtures and desktop environments
- [x] Manual case CSV import and case report export (v0.3)
- [ ] Attachments, test plans and dedicated suite management
- [ ] Stronger target controls; isolated runner process; configurable evidence retention
- [x] Exact JSON property and latency assertions (v0.3)
- [ ] Custom headers, schema validation and secure secret references

## v0.3 — Advanced quality engineering
- [x] Concurrent read-only API workflows with latency percentiles and per-request outcomes
- [x] Race-condition scenarios against disposable synthetic fixtures, with cleanup evidence
- [ ] Authorized mutation tests against owned applications with tracked data and cleanup
- [ ] Independent load runner for larger workloads
- [ ] Flaky test analysis and reliable regression comparisons

## v0.4 — Optional AI assistance
- Provider-independent test suggestions, reviewable automation drafts and bug analysis
- Human review required; AI does not decide pass/fail
- Secrets redacted before any optional provider request; opt-in only

## v0.5 — Collaboration
- GitHub integration, CI reports and review workflow
- Authentication, roles, audit logs, synchronization, encrypted secrets
- Threat modeling and operational hardening before any hosted release
