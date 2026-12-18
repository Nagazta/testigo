# Advanced QA workflows (v0.9)

## Reference-only API headers

For an API or concurrent case, use **Add header reference**. Specify an application header (Authorization, Accept, Accept-Language or a supported X- header) and an alias, e.g. `QA_TOKEN`. A reference must start with an uppercase letter and contain at most 40 uppercase letters, digits or underscores; names ending in `_ORIGIN` or `_NAME` are reserved. Up to eight distinct header names are supported per case. Cookies, host overrides, forwarding headers, transport headers and literal credential fields are rejected.

The process must receive the value, exact origin and header name as environment variables. The example below assumes an owned test application at `http://127.0.0.1:3000`. Enter the complete synthetic header value (e.g. a test Bearer token including its prefix) when prompted; never paste it into a case, URL, assertion, source file or report.

### Windows PowerShell

```powershell
$env:TESTIGO_HEADER_QA_TOKEN_ORIGIN = 'http://127.0.0.1:3000'
$env:TESTIGO_HEADER_QA_TOKEN_NAME = 'authorization'
$masked = Read-Host 'Synthetic authorization header value' -AsSecureString
$env:TESTIGO_HEADER_QA_TOKEN = [System.Net.NetworkCredential]::new('', $masked).Password
Remove-Variable masked
npm run dev
```

When finished, stop the server and remove the variables from that terminal:

```powershell
Remove-Item Env:TESTIGO_HEADER_QA_TOKEN, Env:TESTIGO_HEADER_QA_TOKEN_ORIGIN, Env:TESTIGO_HEADER_QA_TOKEN_NAME
```

### Bash

```bash
export TESTIGO_HEADER_QA_TOKEN_ORIGIN=http://127.0.0.1:3000
export TESTIGO_HEADER_QA_TOKEN_NAME=authorization
read -rs -p 'Synthetic authorization header value: ' TESTIGO_HEADER_QA_TOKEN
printf '\n'
export TESTIGO_HEADER_QA_TOKEN
npm run dev
```

After stopping Testigo, run `unset TESTIGO_HEADER_QA_TOKEN TESTIGO_HEADER_QA_TOKEN_ORIGIN TESTIGO_HEADER_QA_TOKEN_NAME`.

Create an authorized environment for the same exact origin. Use `Authorization` as the header name and `QA_TOKEN` as the reference, save the case, then confirm the target before executing. Other allowed headers work with a separate alias and separately bound name. A mismatch or absent variable fails the run before sending a request. Restart the server after changing the environment. For an authorized CI manifest, inject the same variables into the CLI process using your CI secret facility; `--demo` deliberately refuses header references.

Only references enter case configuration, SQLite, project/CSV exports and manifests. Tests verify that actual header values are not emitted in generated API logs, metrics or CLI reports. This is **not an encrypted vault** or protection from local administrators, process inspection, or the target application itself. The target necessarily receives the header and may log it. Do not enter secrets in other text fields or browser steps; browser traces and screenshots can contain application data. Use synthetic/local test-only credentials, review cases and exports, and never expose Testigo publicly.

## Record lifecycle lab

1. Create a **Record lifecycle lab** test case.
2. Choose **Healthy duplicate protection** and 1–10 synthetic records.
3. Save and run the case. Confirm the disposable fixture; no environment selection is needed.
4. Inspect the actual create, read, update, verify-update, duplicate rejection and delete/verify-absence HTTP results in Runs.
5. Create a second revision or separate case with the intentionally defective duplicate mode. It should detect a duplicate assertion failure while still verifying cleanup.

Every run opens its own token-protected ephemeral loopback API. It accepts only constrained synthetic records and closes its listener after execution. Writes are disabled before cleanup; cleanup uses an independent deadline, deletes records created by this run (including duplicates) and checks each is absent. A cleanup failure is shown separately from the test verdict. Even if HTTP cleanup cannot be verified, the isolated in-memory fixture is disposed. This is not a general-purpose mutation runner against external applications.

The test kind also participates in pinned release plans and exported CLI manifests without requiring an application origin of its own. The included CI demo runs the healthy lifecycle.

## Evidence retention

- Open **Evidence** to see actual screenshots and traces belonging to completed runs in the selected project. A missing or symlinked file is not treated as evidence.
- Use search, sorting and paging, then download or open the original execution.
- Owners can remove one file after confirmation, or choose a retention period (1–3650 days) and preview eligible files. Both the execution finish time and file modification time must be old enough.
- Confirm the preview explicitly. If the candidate set or file metadata has changed, preview again. No scheduled cleanup occurs.
- Removals are permanent; there is no undo. Results, logs, notes, bug links, and plan readiness are not deleted or rewritten. Screenshot references are cleared only after removal, and confirmed removals are recorded in the local database. Interrupted filesystem/database operations cannot be guaranteed atomic; refresh the file inventory and review removal history if an error occurs.
- The downloadable evidence may include application data. Only project members can list/download evidence in team mode; only the owner can remove it. Logs and SQLite are not pruned by this feature.

Back up any evidence required for audit or reporting before deletion. This is file retention for local development, not tamper-proof compliance storage.
