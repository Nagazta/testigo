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
- [x] Manual GitHub issue draft/link handoff (direct opt-in writes added in v0.10)
- [x] Planning and issue-link activity history
- [ ] Direct GitHub integration
- [x] Validated CI result import as separate evidence (v0.7)
## v0.6 — Local team workspace
- [x] Opt-in owner setup, hashed passwords, expiring hashed sessions, account revocation and first-login password change
- [x] Project membership scopes and owner/lead/tester/viewer access (owner-only local automation)
- [x] Case assignments across revisions and authenticated execution attribution
- [x] Local authenticated API activity history (not tamper-proof)
- [ ] PostgreSQL and migration/export tooling
- [x] Direct GitHub issue synchronization with owner confirmation (v0.10)
- [x] Validated CI result import as separate evidence (v0.7)
- [ ] Hosted collaboration, encrypted secrets, TLS, independent workers, and operational threat modeling


## v0.7 — Mock testing milestone
- [x] Synthetic booking fixture, healthy and intentionally defective versions
- [x] Fresh mock workspace provisioning, requirements, test cases and pinned plans
- [x] Atomic batch queueing, manual exclusions and real execution evidence
- [x] Manifest-bound CLI report import with replay and scope checks; never changes local readiness
- [x] Automated mock acceptance workflow (including genuine browser checks and defect creation)
- [ ] PostgreSQL, encrypted secret storage and hosted execution remain future work


## v0.8 — Professional workspace
- [x] Original Testigo brand assets, consistent typography and semantic status colors
- [x] Local light/dark/system theme, including team sign-in
- [x] Responsive grouped navigation, keyboard focus and skip link
- [x] Actual quality priorities and actionable filtered views
- [x] Search, multiple filters, stable sorting and bounded pagination for cases, runs and bugs
- [x] Unit and browser acceptance coverage for the new interface

## v0.9 — QA workflow hardening
- [x] Runtime reference-only API headers with explicit origin/header binding; no value stored in cases, manifests or generated reports
- [x] Record lifecycle lab with healthy and deliberately defective fixtures, GET/POST/PATCH/DELETE and verified cleanup after failures and cancellation
- [x] Internal lifecycle lab support in local test plans, CLI and separate CI evidence imports
- [x] File inventory across completed project runs, scoped downloads, explicit file removal, confirmed retention cleanup and removal history
- [x] Regression automation for credentials, cleanup, scoped file access, browser UI and existing mock lab
- [ ] Environment editing, full historical run search, arbitrary attachments and additional export formats
- [ ] General external mutation workflows, encrypted credential vault, automatic retention policies and cross-browser verification

## v0.10 — Developer integrations
- [x] Opt-in repository-bound GitHub issue creation, explicit review, conflict-checked pull/push synchronization and durable ambiguous-creation recovery
- [x] Manual-dispatch GitHub Actions presets for hosted synthetic demos and isolated self-hosted pinned plans
- [x] Markdown/JSON release reports; compare exact-manifest unverified CI imports without altering the local gate
- [x] Mock GitHub transport tests, owner authorization, browser UX and regression acceptance
- [ ] Background webhook-driven synchronization, live token validation, GitHub workflow installation and hosted runners

## v1.0 — Local-first release
- [x] Installation and upgrade documentation, dependency lockfile, repeatable package
- [x] Targeted HTTP/storage hardening, licensing, verified backup/restore and schema compatibility
- [x] CI acceptance gates for Linux and Windows, Chromium/Firefox/WebKit UI smoke and synthetic performance
- [ ] Independent penetration testing, production multi-tenant hosting, macOS physical-device acceptance and external integration testing remain future work
