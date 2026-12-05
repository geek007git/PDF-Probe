# Roadmap

1. Foundation. Establish strict TypeScript, static architecture, licence inventory, threat model, browser matrix and quality gates.
2. Core PDF. Ship a verified merge path, followed by page transforms, JPG/PNG conversion, text extraction, passive viewing and basic compression.
3. Release qualification. Harden parser resource handling, run the compatibility corpus, fix accessibility issues, complete dependency review and run internal alpha and public beta.
4. Advanced. Evaluate OCR, repair, archival conversion and Office engines. Establish fidelity tests and dedicated verification for signatures, encryption and permanent redaction.
5. Editor and Writer. Add isolated PDF editing primitives and Word import, editing, export and recovery. Gate existing-text editing and complex layout on compatibility.
6. Intelligence and ecosystem. Evaluate local models, reusable workflows and a sandboxed extension protocol. Add translations alongside user testing.

Foundation and the first Core PDF increment are implemented. The development build has 28 local document operations and initial versions of Editor and Writer. Writer supports direct DOCX text editing, section-level page setup and a local paginated preview. Word layout compatibility and broader editing controls remain the priority, followed by the remaining non-AI PDF tools. AI features are deferred. See the [feature inventory](docs/FEATURE-INVENTORY.md) for the full catalogue and the [release checklist](docs/RELEASE.md) for outstanding checks.

Public launch requires at least 15 verified operations, a configured public static host, current security and licence checks, mobile and desktop qualification, user documentation and real-user testing.
