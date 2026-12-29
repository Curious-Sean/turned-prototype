<p align="center"><img src="docs/logo.png" alt="Turned logo" width="120"></p>

<h1 align="center">Turned</h1>

<p align="center"><strong>Friction is the feature.</strong></p>

<p align="center">
  <a href="https://turned.ch/">Website and demo</a> ·
  <a href="#download">Download</a> ·
  <a href="#guides">Guides</a> ·
  <a href="https://github.com/Curious-Sean/turned-prototype/issues">Report a problem</a>
</p>

Turned is a personalised learning platform for Windows, Mac and the browser. You upload your documents and learn in conversation with Turny, the AI tutor. Turny explains little and asks a lot, so that you work out the material yourself. Every statement about your material links to the page it comes from.

![Session with an answer, its assessment and the cited source](docs/session.png)

*A session: your answer, Turny's assessment with the source in the PDF, and the next question.*

[turned.ch](https://turned.ch/) shows what Turned can do. The demo there needs no account and no language model.

> **Beta version.** Turned can contain errors, and interface, data model and workflows still change without notice. Back up your data.

## Download

Get the newest version under [Releases](https://github.com/Curious-Sean/turned-prototype/releases). "Source code" is not the program.

| Your computer | File | Guide |
|---|---|---|
| Windows 10 or 11, 64-bit, Intel or AMD processor | `Turned-Setup-<version>.exe` | [Windows](docs/windows.md) |
| Mac with Apple chip, macOS 13 or later | `Turned-<version>-Mac-Apple-Chip.zip` | [Mac](docs/mac.md) |
| Mac with Intel processor, macOS 13 or later | `Turned-<version>-Mac-Intel.zip` | [Mac](docs/mac.md) |

Windows and macOS warn you when you open the file, because it has no paid certificate. The guides show each step. Nobody has opened the Mac app on a Mac yet.

The app takes about 2 GB of disk space. It asks you when there is a new version.

## What you need

Turny needs a language model. You can use an API key from Anthropic, OpenAI, Google, Mistral or OpenRouter, a ChatGPT plan, or a Claude subscription through Claude Code. Turned guides you through this when you first open it. The provider charges you, Turned itself is free.

Further services are optional, for example for search by meaning and the microphone. See [Connecting a language model and other services](docs/language-model.md).

## Other ways to run Turned

| You want to | Way |
|---|---|
| Use Linux, or run the code without Node.js | [Docker](docs/docker.md), with a start script |
| Run Turned for a class or an institution | [Your own server](docs/server.md). Nobody has followed this guide on a real server yet. |
| Change the code | [Development](docs/development.md) |

## Guides

| Guide | Content |
|---|---|
| [Windows](docs/windows.md), [Mac](docs/mac.md) | Installing, backing up, updating, uninstalling |
| [Language model and other services](docs/language-model.md) | API keys, ChatGPT plan, Claude Code |
| [Administration](docs/administration.md) | Accounts, cost limit, all settings |
| [Docker](docs/docker.md) | Start script, commands, updating |
| [Server](docs/server.md) | HTTPS, backing up, restoring |
| [Development](docs/development.md) | Starting, checks, structure of the code |

Questions about learning with Turned are answered in the app under "Settings", "Help".

## Privacy and security

Your documents and your learning progress stay on the computer that runs Turned. To answer, Turned sends content from your documents and your answers to the provider of the language model you connect. Optional services receive the content they process.

In the default setup, only your own computer can reach Turned. Do not put it on the internet without HTTPS, follow the [server guide](docs/server.md).

A document from a stranger can contain text that tries to steer Turny, so check surprising answers against the source.

Please report vulnerabilities privately, see [SECURITY.md](SECURITY.md).

## Licence

Copyright (C) 2026 the authors of Turned

Turned is licensed under the GNU Affero General Public License, version 3 (AGPL-3.0-only). The full text is in [LICENSE](LICENSE). An additional permission covers the package `node-tikzjax`, which draws circuit diagrams, see [LICENSE-EXCEPTION.md](LICENSE-EXCEPTION.md).

You may use, change and share Turned. If you share a modified version or offer it as a service over a network, you must publish the source code of that version under the same licence. Turned comes without warranty.
