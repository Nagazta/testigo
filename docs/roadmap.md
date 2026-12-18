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
- [x] Version-pinned test plans (v0.5)
- [ ] Attachments and dedicated suite management
- [ ] Stronger target controls; isolated runner process; configurable evidence retention
- [x] Exact JSON property and latency assertions (v0.3)
- [ ] Custom headers, schema validation and secure secret references

## v0.3 — Advanced quality engineering
- [x] Concurrent read-only API workflows with latency percentiles and per-request outcomes
- [x] Race-condition scenarios against disposable synthetic fixtures, with cleanup evidence
- [ ] Authorized mutation tests against owned applications with tracked data and cleanup
- [ ] Independent load runner for larger workloads
- [x] Comparable-run regression and recovery signals and potential flaky-test detection (v0.4)

## v0.4 — Optional AI assistance
- [x] Deterministic synthetic accounts and boundary data, JSON export
- [x] Rule-based manual test suggestions and provider-independent manual AI JSON handoff for case/bug drafts
- [x] Human review required; AI does not decide pass/fail
- [x] HTML/PDF summary reports
- [ ] Optional direct provider integration with secure secret references and explicit consent; no data transmission in current release
- [ ] Advanced AI automation generation with validation and redaction

## v0.5 — Release planning
- [x] Requirement traceability and release readiness review signals
- [x] Standalone headless CI manifest runner and JSON/JUnit reports
- [x] Manual GitHub issue draft/link handoff; no remote writes
- [x] Planning and issue-link activity history
- [ ] Direct GitHub integration
- [x] Validated CI result import as separate evidence (v0.7)
## v0.6 — Local team workspace
- [x] Opt-in owner setup, hashed passwords, expiring hashed sessions, account revocation and first-login password change
- [x] Project membership scopes and owner/lead/tester/viewer access (owner-only local automation)
- [x] Case assignments across revisions and authenticated execution attribution
- [x] Local authenticated API activity history (not tamper-proof)
- [ ] PostgreSQL and migration/export tooling
- [ ] Direct GitHub issue synchronization
- [x] Validated CI result import as separate evidence (v0.7)
- [ ] Hosted collaboration, encrypted secrets, TLS, independent workers, and operational threat modeling


## v0.7 — Mock testing milestone
- [x] Synthetic booking fixture, healthy and intentionally defective versions
- [x] Fresh mock workspace provisioning, requirements, test cases and pinned plans
- [x] Atomic batch queueing, manual exclusions and real execution evidence
- [x] Manifest-bound CLI report import with replay and scope checks; never changes local readiness
- [x] Automated mock acceptance workflow (including genuine browser checks and defect creation)
- [ ] External GitHub issue writes, PostgreSQL, secrets and hosted execution remain future work


## v0.8 — Professional workspace
- [x] Original Testigo brand assets, consistent typography and semantic status colors
- [x] Local light/dark/system theme, including team sign-in
- [x] Responsive grouped navigation, keyboard focus and skip link
- [x] Actual quality priorities and actionable filtered views
- [x] Search, multiple filters, stable sorting and bounded pagination for cases, runs and bugs
- [x] Unit and browser acceptance coverage for the new interface

## v0.9 — Recommended next: QA workflow hardening
- [ ] Improved environment and run history management
- [ ] Locally managed, redacted secret references and custom API headers
- [ ] Configurable evidence retention, attachment and export improvements
- [ ] Authorized workflow scenarios with explicit cleanup and safety checks
- [ ] Broader accessibility and cross-browser verification
