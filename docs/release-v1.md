# Testigo v1.0.1 — install, upgrade, recover

This version is a local-first QA release, not a hosted service or standalone
executable. The v1.0.1 patch fixes a stale sidebar version label by binding it to package metadata, and adds a separate static homepage. It includes the full QA workspace, automated Chromium runner, CI
manifest runner, mock booking labs, developer integrations and evidence tools.

## Install

Download the versioned release ZIP, extract to a new directory and verify its
SHA-256 against the separate SHA256SUMS.txt. On Windows, compare the value
printed by `Get-FileHash .\Testigo-v1.0.1.zip -Algorithm SHA256` in PowerShell.
On macOS/Linux, use `shasum -a 256 Testigo-v1.0.1.zip`.

Install Node.js 24 or later. Windows: run Setup-Testigo.cmd and then
Start-Testigo.cmd. For manual/API-only testing, pass --no-browser to the setup
script. On other platforms, use `npm ci`, `npm run setup:browsers`,
`npm run build`, and `npm start`. Linux Playwright may require OS dependencies
(`npx playwright install --with-deps chromium`). Open 127.0.0.1:4317.
The release bundle has a compiled UI but dependencies and browsers must be
installed; internet access is needed for initial setup. No cloud account is
required for local QA.

## Upgrade an existing installation

1. Stop all Testigo servers, including development processes.
2. Copy the existing data directory to a secure location while stopped
   (for older releases) or use the v1 backup command below in a v1 installation.
3. Extract the new release into a new directory. Copy the existing data
   directory into the new root while both copies are stopped. Do not copy
   node_modules or overwrite the original installation.
4. Run setup and start. Schema version 0 databases are migrated additively
   inside a SQLite transaction; newer unsupported versions are rejected.
   Keep the old directory and backup until the upgrade is verified. Do not
   open a migrated database with an older app.
5. Verify projects, cases, runs and evidence before recording new results.

## Verify and restore

Stop Testigo first. From its root directory:

```bash
npm run data:backup
npm run data:backup -- --out backups/before-upgrade
npm run data:verify -- --from backups/before-upgrade
npm run data:restore -- --from backups/before-upgrade --confirm
```

The default backup creates a timestamped folder. The folder must not exist.
The manifest covers a consistent SQLite snapshot plus the evidence/*.png and
evidence/*.zip files; unknown evidence entries cause the backup to fail.
It does not copy .env, node_modules, build output, or separate CLI/CI
report folders. Keep those reports separately where needed.

Restore verifies hashes, SQLite integrity and foreign keys and checks the
schema before applying it. It copies to a staging directory and verifies again;
the previous live directory is renamed to data.pre-restore-<id> rather than
deleted. Saved team session tokens are revoked. To reverse a restore, stop
Testigo, rename the current data directory out of the way and bring back the
preserved directory. Backups are unencrypted; protect them with OS permissions
or encrypted storage. Never use backups from untrusted sources.

The server and data commands share a data.testigo.lock file. If a hard crash
leaves it behind, inspect its recorded PID, verify in Task Manager or your
process list that no Testigo process is running, and only then remove the lock.
Do not remove a live lock. Windows forced termination may leave this marker.

## Verification commands

- npm test — unit, API, safety, migration and recovery checks
- npm run build — production UI
- npm run test:browser — full Chromium acceptance
- npm run test:mock — reservation fixture baseline/regression acceptance
- npx playwright install chromium firefox webkit, then npm run test:cross-browser
  — UI smoke only; the automation engine itself is Chromium
- npm run test:performance — coarse in-memory regression guard with 1,003
  synthetic cases and 2,000 runs, not a production throughput benchmark
- node scripts/startup-check.js — production startup/API/workspace lock smoke
- npm run test:plan -- --demo --manifest examples/demo-plan.json --out data/ci-demo
- npm audit --audit-level=high — dependency advisory scan

GitHub Actions gates the release on Linux and Windows acceptance. Browser builds
are tested under Linux; macOS and physical devices are not certified. Real
GitHub issue writes need user-authorized credentials and are not exercised
against a live repository in automated tests. The dependency scan and targeted
security tests do not warrant a security certification.
