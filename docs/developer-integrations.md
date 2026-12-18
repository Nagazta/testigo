# Developer integrations (v0.10)

## Direct GitHub issue connection

Testigo's legacy manual issue draft and URL link remain available without credentials. Direct integration is optional, per project, and owner-only in authenticated team mode. Its sole outbound destination is GitHub's REST API over HTTPS. Tests use an injected mock transport; the project does not ship with a personal access token, create a real issue during testing, or verify your live account automatically.

1. In GitHub, create a fine-grained personal access token restricted to the intended repository and grant **Issues: Read and write**. Choose a short expiration and follow your organization's approval process. See [GitHub's issue REST API documentation](https://docs.github.com/en/rest/issues/issues?apiVersion=2022-11-28), which describes endpoint permissions.
2. Before starting Testigo, supply the credential as process environment variables. Pick a reference such as `QA_REPO`. Bind the token separately to the exact repository. Do not paste a token into Testigo, a case, repository source, or report.
3. Open **Integrations**, enable GitHub, enter the same exact owner/repository and credential reference, then save settings. **Credential available** means the local environment and binding match; it is not a verified network or permission check.
4. On a fresh defect, open the bug details. Review and edit the proposed GitHub title/body, redact private data, check the destination, and confirm **Create GitHub issue**. The returned issue URL is saved locally. A non-sensitive attempt ID is appended as an HTML comment for reconciliation. No screenshots, traces, credentials or other defect fields are automatically attached.
5. Existing issue links can be refreshed and synchronized only when they point to a real issue (not a pull request) in the configured repository.

### Windows PowerShell

```powershell
$env:TESTIGO_GITHUB_QA_REPO_REPOSITORY = 'owner/repository'
$masked = Read-Host 'Repository-restricted GitHub token' -AsSecureString
$env:TESTIGO_GITHUB_QA_REPO_TOKEN = [System.Net.NetworkCredential]::new('', $masked).Password
Remove-Variable masked
npm run dev
```

After stopping the server:

```powershell
Remove-Item Env:TESTIGO_GITHUB_QA_REPO_TOKEN, Env:TESTIGO_GITHUB_QA_REPO_REPOSITORY
```

### Bash

```bash
export TESTIGO_GITHUB_QA_REPO_REPOSITORY=owner/repository
read -rs -p 'Repository-restricted GitHub token: ' TESTIGO_GITHUB_QA_REPO_TOKEN
printf '\n'
export TESTIGO_GITHUB_QA_REPO_TOKEN
npm run dev
```

After stopping the server, unset the variables. Only the repository and reference are stored in SQLite. Values are resolved at runtime and never returned by the local API. This is not an encrypted secret vault; local process inspection or an administrator can access environment values. Revoke a token immediately if exposed. An invalid binding fails before any network request. Never expose Testigo via a tunnel or public API.

### Status synchronization

- **Refresh GitHub status** deliberately retrieves the remote issue state and reported update timestamp.
- **Apply GitHub status locally** maps remote closed to local resolved (retaining an already closed local status), and remote open to local open (retaining in-progress). This changes only the local bug.
- **Push local status to GitHub** maps open/in-progress to open, resolved/closed to closed. It updates only the issue state, never its title, body, labels or assignees. A no-op avoids a remote PATCH.
- Both directions require a reviewed confirmation. The integration re-fetches the remote state and timestamp, rejects stale reviews, and blocks competing local link/status mutations while a GitHub operation is in progress. This is a best-effort preflight check, not an atomic remote lock; other GitHub users can still edit an issue during a network request. Recheck if necessary.
- There is no webhook service, periodic polling, background issue creation, or automatic remote write when a local defect changes.

If issue creation times out, returns an ambiguous response, or the local process stops before saving its response, the database retains a creation attempt lock. Search the configured repository for the corresponding reviewed issue; check the title and Testigo attempt marker. If it exists, paste its URL using the manual handoff. Only clear the lock after explicitly checking that a fresh creation won't produce an unintended duplicate. Known rejected requests may be retried after correcting permissions or validation; remote operations are never silently retried. Local audit is not tamper-proof, and network/file/database operations are not atomic across GitHub and SQLite.

## GitHub Actions presets

**Integrations → Download demo workflow** produces a manual `workflow_dispatch` workflow for GitHub-hosted Linux. It runs Testigo's included synthetic demo plan without real credentials or external targets. Review it and place it in `.github/workflows/testigo-demo.yml` in a repository containing Testigo; no file is automatically installed.

**Planning → open a current automated plan → Download plan workflow** produces a manual workflow for a dedicated self-hosted runner labeled `testigo-qa`. Save the matching manifest under the exact `qa/testigo-plan-<ID>.json` path shown in the interface. The workflow runs only on the repository's default branch, checks out code with read-only contents permission and no persisted checkout credential, installs dependencies and invokes the existing CLI. The authorized application must already be running on that same runner at the pinned loopback address. Provision Node and Chromium OS dependencies as needed. A missing or unavailable application causes genuine test failures; Testigo never provisions an unknown external service.

Self-hosted runners execute repository code on their host. Use an isolated, disposable QA runner in a trusted private repository, never a production or personal workstation runner for untrusted contributors. Review the [GitHub self-hosted runner documentation](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/use-in-a-workflow) before enabling it. These templates intentionally omit push and pull-request triggers. Only trusted maintainers should dispatch approved content from the default branch. Do not grant broad repository or organizational access to the runner.

If the exported plan references request headers, create the corresponding `TESTIGO_HEADER_<REF>` GitHub Actions secrets in the intended repository. The generated YAML contains only secret references and the validated local origin/header name bindings, never the values. An alias used for conflicting header names blocks preset generation; fix the case revisions and plan. Review the exported manifest: it can contain synthetic fill values and other authored data. Do not commit sensitive data or expose private artifacts.

Per-run, per-attempt output directories prevent old reports from being uploaded accidentally. Only JSON/JUnit reports are uploaded for seven days, including failures; screenshots and trace files stay local to the runner. The workflow does not automatically import its report into Testigo or authorize deployment. Manually import the matching authorized `report.json` under Planning, after reviewing it. A synthetic demo report is not eligible for a pinned plan import. A package lockfile is not yet maintained; presets use the repository's existing `npm install` approach.

## Release review reports

Open any plan to see its local readiness and **Release review summary**. Download Markdown for stakeholder review or JSON for downstream tooling. A snapshot includes the generated time, local results and revision IDs, mandatory requirement coverage, unresolved high/critical defects, and references to plan-specific runs. It excludes automation configurations, raw logs, resolved credential values, and binary evidence attachments. Authored titles may still contain sensitive text; review exports before sharing.

The CI comparison uses the two latest **distinct reported generation times** of imported reports that match the exact current manifest (latest import breaks timestamp ties). It ignores different manifests and does not compare an outdated plan to the current configuration. Passed → failed is a regression; failed → passed is a recovery; cancelled or missing verdicts are incomparable. The reports themselves are unverified, and generation timestamps are supplied by the external report. Import order does not define chronology. Nothing changes local readiness until required current local plan cases pass and blocking defects/coverage gaps are addressed. The summary is a review signal, not production deployment authorization.
