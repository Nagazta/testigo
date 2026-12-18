# Security policy

Testigo v1.0 is a loopback-only local QA workspace. Treat the machine and its
local user account as the security boundary. Team authentication provides
local project roles; it is not designed for a hostile multi-tenant host.
Do not expose ports 4317–4320 or the development server to public networks,
tunnels, or reverse proxies. Only test explicitly authorized local targets.
Use synthetic accounts and data rather than customer or production records.

Keep Node.js 24 and the lockfile's dependencies patched. Run
`npm audit --audit-level=high` periodically. This automated check is limited
to registry advisories; a passing result is not a penetration test.

Backups include database records, credential references, password hashes,
test results and evidence, which may contain sensitive content. Keep them
in access-controlled storage; they are not encrypted by Testigo.
Actual runtime credential values belong in shell environment variables and
are not bundled by the backup command. Never add data, exports, secrets or
backup directories to Git. Restore only backups you trust; SHA-256 detects
accidental corruption, not malicious changes by someone who can rewrite the
manifest. Restoring revokes saved session tokens.

For a suspected vulnerability, privately notify the repository owner
rather than posting credentials, customer data, or exploit details publicly.
Include Testigo version, environment, a minimal synthetic reproduction, and
expected/actual behavior. Rotate affected credentials if exposed.
