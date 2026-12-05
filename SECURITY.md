# Security and threat model

Imported files cross a trust boundary. Likely threats include malformed parsers, resource exhaustion, active PDF actions, unsafe filenames, cross-origin requests and compromised dependencies. PDF parsing runs in background workers where supported. The passive preview uses canvas and plain text. It does not instantiate the PDF scripting sandbox, HTML annotation layer or XFA. The production host must enforce the supplied CSP on pages and workers.

Validate file signatures and parameter ranges before processing. Reject encrypted and recognized interactive or signed inputs for PDF rewriting. Embedded content may survive normal document manipulation and should remain untrusted in other viewers. This product does not provide sanitization or redaction through page cropping.

Keep one processing job active per tab, validate canvas allocations and terminate processing on cancel. Runtime/browser memory limits still apply. A worker cannot guarantee recovery from an operating-system memory kill or bound every internal decompression step. Fuzz and stress parsers before release, and repeat advisory scans at dependency upgrades.

Writer accepts a subset of DOCX and HTML. It reads the bounded main XML part and skips package relationships and executable objects. HTML is parsed into an inert template, then rebuilt from a fixed set of tags and text without attributes. Drafts can persist when enabled. The PDF Editor adds new PDF drawing operators and leaves existing underlying content in the file.

Word package editing keeps archives in a dedicated worker and verifies the expanded contents after output. It preserves the contents of unedited parts, including relationships and embedded objects. Treat the exported document as carrying the source document's existing content and risks. The editor does not load Office relationships, execute embedded content or write over the input. Signed, macro-containing and recognised protected or revision-tracked Word packages are read-only.

When a public repository is configured, report vulnerabilities privately through its security advisories. Avoid attaching confidential documents and use synthetic reproduction files.
