## Font library preview 0.2.0-rc.6

- Automatically recognize PDF font names, weights and italic styles against 1,991 families and 8,088 real font faces.
- Preserve embedded fonts when possible and load a full matching family when a subset lacks newly typed characters.
- Search with **More fonts**, select actual styles, or import a licensed TTF/OTF file.
- Bundle 66 full font files from 19 families, including Hindi, Tamil, Telugu, Bengali and Arabic coverage. Other fonts download when needed and stay cached. Document text is never sent to the font service.
- Embed selected fonts into saved PDFs as selectable text while preserving fractional sizes and horizontal scaling. Proprietary substitutes are labelled.
- Include the earlier phone layout, rendering, touch stability, document editing and offline OCR improvements.

Downloads include Windows x64 installer/portable EXEs, macOS Apple Silicon DMG/ZIP, Linux x64 AppImage/DEB, and an Android debug-signed test APK. SHA-256 checksums accompany the release. Desktop packages are unsigned; this is a prerelease for testing.

Android versionCode is 6. The published APK uses the same local debug signing key as rc.5, allowing updates over that build. It differs from rc.4's key: export drafts and other work before uninstalling an incompatible build, since uninstalling removes app data. Permanent release signing and real-device qualification remain pending. This is not a Play Store release.

Validation: the font changes passed the production build, 43 unit tests, 11 viewer/editor browser tests, the desktop offline processing/OCR check, and the complete GitHub CI browser suite. Packaging checks verify the APK's bundled OCR models and font files. Family-name matches do not guarantee the same historical font version; unavailable proprietary fonts require a licensed import. Complex shaping, mixed styles and arbitrary PDF text transforms are not exact-match guarantees.
