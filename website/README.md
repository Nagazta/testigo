# Testigo homepage

The public-facing project homepage lives here, independent of the QA app.
The built output is `website-dist/`, separate from the app's `dist/`.
The website makes no API calls or contact with the local QA workspace. It does
not expose any test data. Screenshots were captured from an in-memory
synthetic booking lab with real automated checks, not a customer's workspace.

## Development

From the repository root, use Node.js 24+:

```
npm ci
npm run build
npx playwright install chromium
node scripts/website-capture.js
node scripts/website-build.js
node scripts/website-test.js
```

The capture script regenerates screenshots using the actual app. To rebuild
the existing static homepage without recapturing, run
`node scripts/website-build.js`. Deploy only the generated website-dist
directory to a static hosting service; do not deploy the QA server/database.
No deployment is configured. GitHub release and documentation links require
repository access while the repository is private.
