# Architecture

The web app owns navigation, file selection and accessible controls. The operation registry contains stable IDs, capability metadata and Zod schemas. The PDF engine implements operations without UI dependencies. The worker runtime serializes jobs, owns lifecycle and cancellation, and returns verified outputs for explicit download. Other workspaces can submit the same registry operations.

The processing path is select, validate, configure, execute in a worker, verify, then download through an object URL. Input File objects remain immutable. Browser preferences contain theme and operation IDs only. Parsed documents, filenames and intermediate results stay in working memory.

Output PDFs are reopened for page verification. Structural verification has a narrower scope than independent rendering and geometric comparison, which belong in integration tests. Keep capabilities in the registry and the browser matrix. Future workflow nodes will use the same schemas. External processors and extensions require separate consent and isolation boundaries.

Writer's direct Word editing keeps the original document package in a dedicated worker. The main thread parses the body XML and supported header and footer parts. Export applies selected text, fields, breaks, and section settings, then checks those values after serialization. When a header or footer is added, export also creates its package part, content-type entry, and document relationship. The worker verifies that the new archive retains every unedited expanded part byte-for-byte. The paginated preview passes that same verified package to a browser layout engine loaded on demand. It renders one page at a time without uploading the file.

See [engineering foundation](docs/FOUNDATION.md), [capability matrix](docs/CAPABILITIES.md), [test and performance strategy](docs/QUALITY.md) and [threat model](SECURITY.md).
