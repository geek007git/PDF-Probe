# Contributing

Use Node.js 22.13 or newer. Run npm ci, npm test, npm run build and npm run test:e2e before opening a pull request.

Keep operations independent of the UI. When adding a tool, define its registry schema, test output with synthetic or explicitly licensed fixtures, update its capability entry, and account for errors, cancellation and resource use. Use strict TypeScript and accessible native controls.

Good first issues include fixture coverage, usage copy, keyboard interaction and compatibility documentation. Maintainers can apply the good first issue label after confirming scope. See [governance](GOVERNANCE.md) for review and release responsibilities.
