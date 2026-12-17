# Testigo roadmap

## v0.1 — Local testing foundation
- [x] Projects, environments, test suites (grouping field) and manual outcomes
- [x] Local API assertions and constrained Playwright steps
- [x] Execution queue, cancellation, local evidence and bug lifecycle
- [x] SQLite persistence and project JSON export
- [ ] Generate and commit the npm lockfile on an online development machine
- [ ] Complete real-browser acceptance tests in CI and review evidence behavior

## v0.2 — Usability and coverage
- [ ] Versioned test cases and audited edits
- [x] Structured visual editor for API and browser tests
- [x] Local interactive recorder prototype with explicit review and no recorded input values
- [ ] Verify full interactive recorder against diverse real Chromium fixtures and desktop environments
- [ ] Import/export CSV, attachments, test plans and dedicated suite management
- [ ] Stronger target controls; isolated runner process; configurable evidence retention
- [ ] Richer API assertions, headers and schema validation with secure secret references

## v0.3 — Advanced quality engineering
- Authorized mutation tests with tracked test data and cleanup
- Concurrent workflows and race-condition scenarios against disposable fixtures
- Bounded performance testing with an independent local load runner
- Flaky test analysis and reliable regression comparisons

## v0.4 — Optional AI assistance
- Provider-independent test suggestions, reviewable automation drafts and bug analysis
- Human review required; AI does not decide pass/fail
- Secrets redacted before any optional provider request; opt-in only

## v0.5 — Collaboration
- GitHub integration, CI reports and review workflow
- Authentication, roles, audit logs, synchronization, encrypted secrets
- Threat modeling and operational hardening before any hosted release
