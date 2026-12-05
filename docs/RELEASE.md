# Public release checklist

This development milestone is available as a local build. The repository has no configured public destination.

1. Update PDF.js to a maintained patched version and repeat renderer, text extraction, security and browser qualification. Run fresh advisory and dependency licence checks with registry access. Review the final bundle and shipped notice texts.
2. Complete the broader fixture corpus and document-integrity comparisons. Run desktop Firefox and WebKit, native Safari, and real Android and iOS devices. On each phone, test the browser and home-screen modes, Files or Downloads picker, download, share sheet, offline reload, print availability, and abandoning resource-heavy jobs. Run keyboard and screen-reader tests and measure low-memory behavior.
3. Recruit 10–20 alpha users and 50–100 beta users. Use synthetic test documents or users' local files with their agreement. Record successful completion, time and errors without collecting document information.
4. Configure a dedicated HTTPS domain and Pages project. Set the repository URL and deployment variables and secrets documented in the README. Use the gated workflow to verify and publish the build. Check headers, direct tool URLs, output downloads and offline behavior on the hosted origin.
5. Publish the changelog, privacy and use documentation, dependency notices and CycloneDX inventory with the release. Record qualified browsers and known limitations.

[Cloudflare Pages continuous integration documentation](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/)
