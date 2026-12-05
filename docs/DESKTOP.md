# PDF Probe desktop

Free and open source under Apache-2.0. Desktop downloads bundle Chromium,
the application and its PDF/Word engines. Users do not need Node.js, Python,
Microsoft Word, a browser install, or separate library downloads. Document
processing works offline, including the first launch. The 0.2.0 release candidate
bundles OCR and ten language models for searchable PDFs and editable scanned
text or Word output. See [OCR release notes](OCR-RELEASE.md).

## Build from source

On a development machine with Node.js 22.13 or newer:

```sh
npm ci
npm run desktop:build
```

Installers are written to `releases/`. `npm run desktop` opens the last built
application. Run `npm run test:desktop` after `npm run build` to check local
navigation, PDF-to-Word modes, bundled OCR and the absence of external document requests.
Build tools download dependencies during development; installed users do not.

## Downloads and releases

The **Build desktop downloads** GitHub Actions workflow builds each platform
on its own runner. Run it manually to download the workflow artifacts, or push
a `v` version tag to collect installers in a draft GitHub Release. Review and
publish that draft to give users a public download page.

| Platform | Downloads |
| --- | --- |
| Windows | `.exe` installer and portable `.exe` |
| macOS | `.dmg` installer and `.zip` app |
| Linux | `.AppImage` portable app and `.deb` package |

The default workflow builds each runner's native CPU architecture. Other CPU
architectures require matching build runners or explicit builder architecture
flags. macOS and Linux artifacts must be built and checked on their respective
systems; a Windows build does not verify them.

These initial builds are unsigned. Windows and macOS may show publisher
verification warnings. Public trusted releases need signing credentials and
macOS notarization; none are stored in this repository. Linux still requires
a compatible desktop OS and system graphics libraries, as other desktop apps do.

## Local runtime

The sandboxed renderer has no Node.js access. A restricted preload handles
generated-file downloads through a native Save dialog. It reads only
the packaged `dist/` files over the secure `app://pdf-probe` protocol, with
path containment checks and a content security policy. External network
requests, external navigation, popups and permission requests are blocked.
The desktop app does not run a web server or download processing engines.
The website's service worker is disabled in desktop builds because all assets
are already bundled. Downloads use the operating system's normal save flow.
Third-party web library notices ship in `dist/licenses.txt`; Electron also
ships its own runtime notices in the packaged distribution.
