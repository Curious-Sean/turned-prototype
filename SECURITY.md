# Security

## Reporting a vulnerability

Please do not open a public issue. On GitHub, open the tab "Security" of this repository and choose "Report a vulnerability". Only the maintainer sees the report.

Describe what an attacker can do and how to reproduce it. Leave out real passwords, API keys and personal documents.

Turned is a prototype maintained by one person. There is no guaranteed response time. Only the latest version receives fixes.

## What Turned is built for

Turned is meant to run on your own computer. By default it only accepts connections from that computer.

An institution can run it on a server for its people, see [docs/server.md](docs/server.md). There Turned is only reachable through a reverse proxy with HTTPS. Whoever runs the server can technically access all data. Do not put Turned on the internet in any other way without HTTPS.

## Known limitations

- **PDF.js:** `npm audit` reports [CVE-2026-16633](https://github.com/advisories/GHSA-hq66-cqwq-w95j). The fix needs PDF.js 6, which the PDF viewer Lector does not support yet. Turned does not load the form layer that evaluates scripts in PDFs, and its Content Security Policy only allows scripts from its own server. We have not tested this with a malicious PDF.
- **Text in documents:** a document can contain sentences that try to influence Turny. Only upload documents whose source you trust.
- **No external audit:** no independent person has audited the code.
