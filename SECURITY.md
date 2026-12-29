# Security

## Reporting a vulnerability

Please do not open a public issue. On GitHub, open the tab "Security" of this repository and choose "Report a vulnerability". Only the maintainer sees the report.

Describe what an attacker can do and how to reproduce it. Leave out real passwords, API keys and personal documents.

Turned is a prototype maintained by one person. There is no guaranteed response time. Only the latest version receives fixes.

## What Turned is built for

Turned is meant to run on your own computer. By default it only accepts connections from that computer.

An institution can run it on a server for its people, see [docs/server.md](docs/server.md). There Turned is only reachable through a reverse proxy with HTTPS. Whoever runs the server can technically access all data. Do not put Turned on the internet in any other way without HTTPS.

## Updates of the desktop app

The app only offers a new version if its details carry a valid Ed25519 signature. The details are version, file name, size, checksum and system. The maintainer signs them with a secret key that is not on GitHub. The app contains the public main key and, once the maintainer has created it, a second one as a reserve. On Windows it checks the signature, then the checksum of the file, and only then installs.

What this does not cover:

- **Version 0.5.0** does not check signatures and accepts an update without one.
- **The first installation** and files people download themselves. The installation file has no certificate, so the warnings from Windows and macOS remain.
- **Mac:** the browser downloads the file, and the app does not check it.
- **Holding back updates:** whoever controls the GitHub account can remove a new version or offer an older signed one. The app never installs a version lower than its own.
- **A stolen key with its password:** the app accepts what it signs until a version without this key is installed.

## Known limitations

- **PDF.js:** `npm audit` reports [CVE-2026-16633](https://github.com/advisories/GHSA-hq66-cqwq-w95j). The fix needs PDF.js 6, which the PDF viewer Lector does not support yet. Turned does not load the form layer that evaluates scripts in PDFs, and its Content Security Policy only allows scripts from its own server. We have not tested this with a malicious PDF.
- **Text in documents:** a document can contain sentences that try to influence Turny. Only upload documents whose source you trust.
- **No external audit:** no independent person has audited the code.
