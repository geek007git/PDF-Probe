# Contributing

## Run the checks

Use Node.js 22.13 or newer.

```sh
npm ci
npx playwright install chromium firefox webkit
npm test
npm run build
npm run test:e2e
```

If you change the desktop app, also run `npm run test:desktop`. For Android changes, say whether you tested on a physical device, emulator, or in a browser.

## Make a change

Keep operations independent of the UI. When adding a tool, define its registry schema, test output with synthetic or explicitly licensed fixtures, update its capability entry, and account for errors, cancellation and resource use. Use strict TypeScript and accessible native controls.

Good first issues include fixture coverage, usage copy, keyboard interaction and compatibility documentation. Maintainers can apply the good first issue label after confirming scope. See [governance](GOVERNANCE.md) for review and release responsibilities.

## Before you submit

- Describe what changed, the commands you ran, and any checks you skipped. For UI work, include a screenshot made with a synthetic document.
- Never attach customer, student, or personal documents. Use synthetic fixtures where possible. If you add external fixtures, fonts, or OCR data, record the source, version, license, and required notices.
- Keep the project's [Apache-2.0 license](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md) intact. See [SECURITY.md](SECURITY.md) before reporting a security issue.
