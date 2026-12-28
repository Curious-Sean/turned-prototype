<p align="center"><img src="docs/logo.png" alt="Turned logo" width="120"></p>

# Turned
## Friction is the feature

Turned is a personalised learning platform. It runs as a program on Windows and Mac, or in the browser. Learners upload their documents and learn in conversation with Turny, the AI tutor. Turny explains little and asks a lot, so that learners work out the material themselves: Friction is the feature.

**Status:** Beta version. Turned can contain errors, and interface, data model and workflows still change without notice.

**Download:** Get Turned for Windows or Mac under [Releases](https://github.com/Curious-Sean/turned-prototype/releases), see "Getting started". To try it first, open the demo at [turned.ch](https://turned.ch/). It needs no account.

![Start page with an open session, a list of due reviews, six topics, a date and to-dos](docs/startseite.png)

*Start page: at the top the interrupted session, below it the list of cards to review and finished sessions to retell. Then the topics with the status of their learning goals and the days until the exam. On the right, dates and to-dos.*

![Topic page Cardiology with six learning goals and their status](docs/thema.png)

*Topic page: the learning goals that Turny suggested from the uploaded PDF, each with status and priority. Below them the sessions of the topic.*

![Session with an answer, its assessment and the cited source](docs/session.png)

*Session: on the left the learner's answer, Turny's assessment with assessment points and the source in the PDF ("p. 3"). On the right the next question with the answer field.*

![Plan of a session with five learning goal groups and the learning goals as a graph](docs/lernplan.png)

*Plan: at the top the five learning goal groups of the session, below them the learning goals. An arrow leads from a learning goal to the one that builds on it. The numbers show the order.*

![Session with the viewer open, the cited passage is highlighted in yellow in the PDF](docs/viewer.png)

*Source in the viewer: a click on the quote below the assessment opens the PDF on the right at the cited page, with the passage highlighted in yellow.*

The images show the real app with made-up sample data, as of 26 December 2026. How they are made is described in [scripts/readme-bilder/LIESMICH.md](scripts/readme-bilder/LIESMICH.md) (in German).

## Goal

Many students read through their documents several times and only notice in the exam what is missing. Turned aims to replace reading with retrieval: if you answer a question without help, you see at once what you know and what you don't.
Turned is guided by scientific findings on long-term learning.
This beta version is meant to test to what extent this tool can support long-term learning.

## What this repository contains

The whole app: server, interface, database schema and the packaging for Windows and Mac. If you start it, you have your own Turned instance for yourself or a study group. Documents, accounts and API keys are not included. Each instance needs its own key from a model provider, a ChatGPT plan or Claude Code, see "ChatGPT plan instead of an API key" and "Claude Code instead of an API key".

The interface is available in German and English. Code comments, commands and terminal messages are in German.

## How it works

1. **Create a topic.** You upload PDFs, texts or transcripts. Turny suggests learning goals, you deselect some and add your own.
2. **Start a session.** You choose material, learning goals and how often Turny should quiz you.
3. **Learn step by step.** Turny asks questions at each step. Turny fixes the correct answer before asking and keeps it hidden, with its source in the material. After a wrong answer, Turny gives a hint instead of the solution.
4. **Quiz.** At set intervals Turny asks about earlier content without help before anything new comes up.
5. **Retell.** At the end you freely write or sketch what you have understood.
6. **Handout and flashcards.** The session produces a handout with what you have understood, plus flashcards.
7. **Review.** Turned shows each card again shortly before you would forget it. The FSRS algorithm calculates when.

Every statement Turny makes about the material carries a source. A click opens the page of the document next to it.

Turny can also explain with diagrams, formulas, structural formulas, sheet music and circuit diagrams.

Turned also includes a calendar, an editor for your own notes and sketches, and a way to connect with other learners. Planning spreads your study sessions over the time you have until a date such as an exam. You can look back on a day or a week in a short review. You can turn a topic you have learned into an e-learning and share it with a link and a password.

More detail is available here:

| Where | What you find there |
|---|---|
| [turned.ch](https://turned.ch/) | Introduction to Turned and a demo with made-up sample data, without an account and without a model |
| "Help" view in the running app | Frequently asked questions from learners, with answers |
| [`src/shared/woerterbuch/en.ts`](src/shared/woerterbuch/en.ts) | Every text of the interface, the help under the keys starting with `hilfe.` |
| [`src/server/konfiguration.ts`](src/server/konfiguration.ts) | All settings with an explanation in German |

## Requirements

The Windows or Mac app brings Node.js and Postgres along, and so does Docker. You then only need access to a language model, the second row. If you run the code directly, the first two rows are required. Everything else unlocks a single feature, and Turned runs without it.

| What | Required | Purpose | Without it |
|---|---|---|---|
| Node.js 22.18 or later | Yes | Runs the server and the interface. | Turned does not start. |
| API key from a model provider: Anthropic, OpenAI, Google, Mistral or OpenRouter | Yes, unless Turny runs through a ChatGPT plan or Claude Code | Turny, meaning questions, hints and assessment. The provider charges for usage. | No sessions possible. |
| API key from Cohere | No | Search by meaning: finds passages in the material that are worded differently from the question. | The search only finds the exact wording. |
| API key from Deepgram | No | Speak answers through the microphone. | The microphone reports an error, typing works. |
| API key from TypeSafe | No | Jev, a second model that classifies answers before Turny does. | Turny decides alone. |
| API key from Tavily | No | Web search for external sources when the material contradicts itself. | No web search. |
| Postgres with the `pg_trgm` extension | Only in production | Database. | In development, `npm run dev` starts a bundled database. |

### Memory and disk space

| Setup | Memory | Disk space |
|---|---|---|
| On your own computer, for yourself, from the code | Turned and its database use about 0.5 GB, up to 1.1 GB while reading a very large PDF. Docker Desktop needs memory on top of that. A computer with 8 GB is enough. | About 6 GB with Docker, about 2 GB without, plus your documents. |
| On a server, for other people | At least 4 GB. Several large PDFs read at the same time need up to 2 GB, building the image up to 1.2 GB more. | 10 GB for the system and Turned, plus about the size of everyone's documents, twice if you keep backups on the server. |

Measured without Docker: one PDF of 36 pages, one of 90 MB, and three of 90 MB at the same time. Uploaded documents take about as much space as the files themselves. The figures for Docker Desktop and disk space are estimates.

## Getting started

| You want to | Way |
|---|---|
| Learn with Turned on Windows or Mac | "As a Windows or Mac app" |
| Use Linux, or run Turned from the code | "With the start script" |
| Run Turned for a class or an institution | "On your own server" |
| Change the code | "With Node.js, for development" |

### As a Windows or Mac app

The app needs neither Docker nor Node.js and takes about 2 GB of disk space.

1. **Download the file.** Open [Releases](https://github.com/Curious-Sean/turned-prototype/releases) and choose the file for your computer in the newest version. "Source code" is not the program.

   | Your computer | File |
   |---|---|
   | Windows 10 or 11, 64-bit, Intel or AMD processor | `Turned-Setup-<version>.exe` |
   | Mac with Apple chip, macOS 13 or later | `Turned-<version>-Mac-Apple-Chip.zip` |
   | Mac with Intel processor, macOS 13 or later | `Turned-<version>-Mac-Intel.zip` |

2. **Install it.** Windows and macOS warn you, because the files are not signed with a paid certificate. The guides show each step: [Windows](docs/windows.md#installing), [Mac](docs/mac.md#installing).
3. **Create your account and connect a language model.** Turned guides you through both when you first open it.

**Not yet tested.** Nobody has opened the Mac app on a Mac yet.

### With the start script

The start script runs Turned in Docker, a program that runs other programs in self-contained packages. You need a computer with Windows, macOS or Linux.

1. **Install Docker.** Download [Docker Desktop](https://www.docker.com/products/docker-desktop/), install it and start it. On Linux, [Docker Engine](https://docs.docker.com/engine/install/) with Docker Compose 2.24 or later is enough.
2. **Download Turned.** On the page of this repository, click the green "Code" button and then "Download ZIP". Unpack the file and put the folder where it can stay.
3. **Start the script.**
   - Windows: double-click `start-turned.bat`.
   - macOS and Linux: open a terminal, type `cd` and a space, drag the folder into the window and press Enter. Then type `sh start-turned.sh` and press Enter.
4. **Create your account.** The script builds Turned, which takes several minutes, and asks for a username. It shows your start password ("Startpasswort") once. Write it down.
5. **Sign in.** The browser opens Turned. Sign in, choose your own password and enter an API key, see "Entering API keys", or use your ChatGPT plan, see "ChatGPT plan instead of an API key".

Every later run shows a menu: start, stop, update, create an account, forgotten password.

**Warnings to expect.** The script is not signed, so your computer may warn you about it. You can read it first in a text editor, each step has a comment. It needs no administrator rights and downloads no other scripts.

- Windows can show "Windows protected your PC". Click "More info", then "Run anyway". It can also ask whether you want to open the file.
- macOS can ask whether the terminal may access the folder, for example "Downloads". Allow it. If you double-click the script instead of using the terminal, macOS can block it.

The script runs the commands under "Running with Docker". You can also type them yourself.

### On your own server

To run Turned for a class or an institution, rent a Linux server and follow [docs/server.md](docs/server.md). People then open one address in the browser and install nothing. The guide covers HTTPS, backing up, restoring and updating.

**Not yet tested.** Nobody has followed this guide on a real server yet. Expect gaps and report them as an issue.

For memory and disk space, see "Memory and disk space" under "Requirements".

### With Node.js, for development

```
git clone https://github.com/Curious-Sean/turned-prototype.git
cd turned-prototype
npm ci
npm run dev
```

`npm run dev` starts the database, server and interface and keeps running. The interface is at `http://localhost:5173`. Create the first account in a second terminal in the same folder:

```
npm run konto:anlegen -- <username> --administrator
```

The command shows the start password ("Startpasswort") once.

You create all further accounts in the app, see "Managing accounts".

If you have never worked with a terminal, use the start script or follow the next section.

## Step by step without Docker

You need a computer with Windows, macOS or Linux and about 15 minutes. Afterwards Turned runs only on your computer. Other people cannot reach it there.

1. **Install Node.js.** Node.js is the program that runs Turned. Download the version marked "LTS" from [nodejs.org](https://nodejs.org/) and install it with the suggested settings. Turned needs version 22.18 or later.
2. **Download Turned.** On the page of this repository, click the green "Code" button and then "Download ZIP". A ZIP is a folder packed into a single file.
3. **Unpack the ZIP.** Windows: right-click the file, then "Extract All". macOS: double-click the file.
4. **Open a terminal in the folder.** A terminal is a window in which you type commands and send them with Enter. Open the unpacked folder until you see the file `package.json`.
   - Windows: right-click an empty spot in the folder, then "Open in Terminal".
   - macOS: open the program "Terminal". Type `cd` and a space, drag the folder into the window and press Enter.
5. **Load the packages.** Type `npm ci` and press Enter. The command downloads the building blocks Turned is made of. This takes a few minutes. Lines starting with `npm warn` are notes, not errors.
6. **Start Turned.** Type `npm run dev`. Turned is running as soon as the line `turned läuft auf http://127.0.0.1:3000` appears. Keep this window open: if you close it, Turned stops.
7. **Create an account.** Open a second terminal in the same folder as in step 4. Type `npm run konto:anlegen -- yourname --administrator`, with your username instead of `yourname`. The command shows a start password, called "Startpasswort". Write it down, it appears only once.
8. **Sign in.** Open `http://localhost:5173` in the browser. Sign in with your username and the start password, then choose your own password.
9. **Enter an API key.** An API key is a password that Turned uses to call an AI model at a provider. You create it in your account with the provider. The provider charges for usage. Enter it as described in the next section.

**Stopping and starting again.** Press Ctrl and C together in the first terminal, and Turned stops. To start it again, steps 4 and 6 are enough.

**Your data.** Accounts, documents and learning progress are stored in this folder, in the subfolders `.db` and `daten`. If you delete the folder, they are gone.

**Forgotten your password?** Type `npm run passwort:zuruecksetzen -- yourname` in the second terminal. The command shows a new start password once. Sign in with it and choose your own password. Your documents and learning progress stay.

**If Windows rejects the command.** If the terminal reports that running scripts is disabled, type `npm.cmd` instead of `npm`, so `npm.cmd ci` and `npm.cmd run dev`.

## Managing accounts

Sign in with an administrator account and open "Administration" at the top right, then "Accounts". There you can:

- create an account. Turned shows its start password once. Pass it on to the person, who chooses their own password at the first sign-in.
- reset a forgotten password. The person sees at the next sign-in when an administrator reset it.
- lock an account. The person is signed out everywhere and can no longer sign in. Their data stays.
- make a person an administrator or remove the role. Administrators can also change models and API keys, read the reports and use Claude Code on the computer Turned runs on.

You cannot lock your own account or remove your own role, so one administrator always remains. If the only administrator forgets their password, reset it with the command.

## Entering API keys

1. Sign in with the administrator account and open "Administration" at the top right (`http://localhost:5173/admin`). It shows the path of an input with one station per service.
2. Click the "Language model" station. Enter the key of your model provider there and choose two models: a strong one for Turny's answers and a cheaper one for auxiliary tasks.
3. Optional: enter further keys at the other stations: "Search in the material" (Cohere), "Decider" (Jev by TypeSafe), "Speech recognition" (Deepgram) and "Web search" (Tavily). Turned sends the service a small test request without personal data. If the service rejects the key, Turned does not save it and shows the reason.

A key takes effect immediately, without a restart. Turned stores it encrypted and afterwards shows only the last four characters. If you prefer to set keys as variables, use the table under "Settings". A variable takes precedence over a key entered in the app.

For documents uploaded before the Cohere key was added, the search still only finds the exact wording. Administration offers to catch up on them. This sends their text to Cohere. `npm run embeddings:nachholen` does the same.

### Cost limit

Turned limits model costs to 5 dollars per person and week. When the limit is reached, Turny pauses until Monday 00:00. The limit also applies to the administrator, but not to calls through a person's own key, a ChatGPT plan or Claude Code.

| What you want to change | How |
|---|---|
| Limit for everyone | Variable `KOSTENLIMIT_DOLLAR_WOCHE`, then restart Turned |
| Limit for one person | `npm run kostenlimit:setzen -- <username> <dollars>` |
| Back to the limit for everyone | `npm run kostenlimit:setzen -- <username> start` |

### ChatGPT plan instead of an API key

Turny can run on a ChatGPT plan through "Sign in with ChatGPT". Each person signs in with their own ChatGPT account. This access has not been tried with a real plan yet.

It is only available if Turned runs on your own computer: `BASE_URL` and every address in `VERTRAUTE_URSPRUENGE` must start with `http://localhost` or `http://127.0.0.1`. The port in `BASE_URL` must be the one the browser uses, also in Docker, because OpenAI sends the browser back to `http://127.0.0.1:<port>/api/chatgpt/rueckkehr`.

1. In Turned, open "Settings", "Models and keys", station "Language model".
2. Under "ChatGPT", click "Continue with ChatGPT". A new tab opens at OpenAI.
3. Sign in there and allow the use of your plan. Then return to Turned.
4. Turned checks with short calls what works: text, fixed answer format, tools and image. It shows OpenAI's message for each item that does not work.

Your content goes to OpenAI, and usage counts towards your plan. Turned stores the sign-in encrypted with a key derived from `BETTER_AUTH_SECRET`; if that secret changes, everyone signs in again. "Sign out of ChatGPT" revokes it at OpenAI. Turny and the decisions Jev otherwise makes run on the plan. Search by meaning, the microphone, web search and page recognition still need their own keys.

The sign-in follows the code of [LearnHarness](https://github.com/amosblomqvist/learnharness) (commit b7b325f, AGPL-3.0).

### Claude Code instead of an API key

Turny can run through Claude Code, Anthropic's program for the command line. It then uses the Claude subscription that Claude Code is signed in with. This works only for accounts with the administrator role.

In the Windows or Mac app, Turned finds Claude Code or downloads it for you, see [Windows](docs/windows.md#claude-code) and [Mac](docs/mac.md#claude-code). Otherwise:

1. Install Claude Code 2.1.259 or later on the computer that runs Turned.
2. Run `claude` once in the terminal there and sign in. Turned does not read or store this login.
3. In Turned, open "Settings", "Models and keys", station "Language model".
4. Choose the models under "Claude Code" and click "Switch on".

If Turned runs in Docker, it does not see the Claude Code on your computer. Search by meaning, the microphone, Jev and web search still need their own keys. It is not clearly regulated whether Anthropic allows the subscription to be used in third-party programs. In the worst case, Anthropic suspends your account.

## Settings

The settings are in the file `.env` in the app folder or in the environment. The file contains secrets and never belongs in the repository.

| Variable | Purpose |
|---|---|
| `BETTER_AUTH_SECRET` | Secret for logins and for encrypting stored API keys. If it is missing, Turned creates one at the first start and writes it to `.env`. Back it up, without it the stored keys can no longer be read. |
| `TURNY_ANBIETER`, `TURNY_MODELL` | Provider and model for Turny. The default is Anthropic. |
| `TURNY_ANBIETER_GUENSTIG`, `TURNY_MODELL_GUENSTIG` | Optional. Cheaper model for auxiliary tasks such as image descriptions. By default Turny's model does them. |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `MISTRAL_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `OPENROUTER_API_KEY` | Key of the chosen provider, can also be entered in Administration. |
| `COHERE_API_KEY` | Optional, can also be entered in Administration. Search by meaning. Without it, Turned only searches for the exact wording. |
| `DEEPGRAM_API_KEY` | Optional, can also be entered in Administration. Transcription of the microphone. |
| `TYPESAFE_API_KEY` | Optional, can also be entered in Administration. Jev, the decider before Turny. |
| `TAVILY_API_KEY` | Optional, can also be entered in Administration. Web search. |
| `SCHLUESSEL_GEHEIMNIS` | Secret, at least 32 characters, for encrypting the API keys that people store in their own settings. If it is missing, Turned creates one at the first start and writes it to `.env`. Back it up, without it these keys can no longer be read. |
| `KOSTENLIMIT_DOLLAR_WOCHE` | Cost limit in dollars per person and week, 5 by default. |
| `BETREIBER_NAME`, `BETREIBER_KONTAKT` | Who runs this instance, shown in the legal notice: a name and an email address or web address. Without them, the legal notice says that no operator is entered. If other people use your instance, fill them in. |
| `DATABASE_URL` | Only for production. In development the bundled database applies. |
| `HOST` | Address on which the server accepts connections. The default is `127.0.0.1`, meaning only this computer. In the container the Dockerfile sets `0.0.0.0`. |
| `ENV_DATEI` | Location of the `.env` file if it is not in the app folder. In the container `/daten/.env`. |

## Running with Docker

Docker starts Turned and the database as two containers. A container is a self-contained package of a program and everything it needs to run. The computer only needs Docker, no Node.js and no Postgres. Docker Compose 2.24 or later is required, Docker Desktop includes it.

The start script does the following for you, see "Getting started". To do it by hand, first create a file `.env` in the app folder, if there is none yet. Put your own database password in it, at least 24 characters, only letters and digits:

```
POSTGRES_PASSWORD=<your password>
```

You never have to type it. Docker does not start without this line. If Turned already ran in Docker before, read "Changing the database password" below first.

Then, in the app folder:

```
docker compose up -d --build --wait
docker compose exec turned npm run konto:anlegen -- <username> --administrator
```

The first command builds the image, starts both containers in the background and waits until Turned answers. The second creates the first account and shows its start password. Turned then runs at `http://localhost:3000`.

| Command | Effect |
|---|---|
| `docker compose logs -f turned` | Shows the server's messages. Ctrl+C ends the display, not the server. |
| `docker compose exec turned npm run passwort:zuruecksetzen -- <username>` | Resets a forgotten password and shows a new start password once. |
| `docker compose down` | Stops and removes both containers. The data stays. |
| `docker compose up -d --build` | Starts again, with a new image after a change to the code. |
| `docker compose down -v` | Also deletes the data: all accounts, learning data and uploaded files. |

The data is stored in two volumes, which are storage locations that Docker manages outside the containers: `turned-datenbank` for the database and `turned-daten` for the uploaded files and the container's `.env` file.

As usual, settings and API keys go into a `.env` file next to `compose.yaml`, see "Settings". The file never ends up in the image. If `BETTER_AUTH_SECRET` or `SCHLUESSEL_GEHEIMNIS` is missing, Turned creates it at the first start and stores it in the volume `turned-daten`. If you delete the volume, you lose the secrets and with them the stored API keys.

| Variable in `.env` | Purpose |
|---|---|
| `BASE_URL` | The address at which people open Turned in the browser, for example `https://learn.example.org`. The default is `http://localhost` with the port from `TURNED_PORT`. If it is wrong, signing in can fail. |
| `VERTRAUTE_URSPRUENGE` | Further addresses from which signing in works, separated by commas. The default is `localhost` and `127.0.0.1` with the port from `TURNED_PORT`. |
| `VERTRAUTER_VERMITTLER` | Only behind a reverse proxy. Name or address of this one proxy, whose header `x-forwarded-for` Turned believes when it limits password guessing. By default Turned ignores the header. |
| `HANDY_ADRESSE` | The address at which a phone reaches Turned, for the QR code of "Photo from phone". On the internet the same as `BASE_URL`, on Wi-Fi for example `http://192.168.1.20:3000`. By default the QR code uses the address at which Turned is open on the computer. |
| `TURNED_PORT` | Port on the computer, 3000 by default. |
| `POSTGRES_PASSWORD` | Required. Password of the database, only letters and digits. Only the Turned container can reach the database. Set it before the first start, after that the stored one applies. |

Set up this way, Turned can only be reached from this computer (`127.0.0.1`). To run it for an institution on a server with its own address, see [docs/server.md](docs/server.md). That guide covers HTTPS, backing up, restoring and updating.

### Changing the database password

If Turned already ran in Docker without a password of your own, your database still uses `turned`. To change it and keep your data:

1. Write `POSTGRES_PASSWORD=turned` into `.env` and run `docker compose up -d --build`.
2. Set the new password: `docker compose exec datenbank psql -U postgres -c "ALTER USER postgres PASSWORD '<new password>'"`
3. Replace `turned` in `.env` with the same new password and run `docker compose up -d`.

### Photo from phone

```
docker compose -f compose.yaml -f compose.handy.yaml up -d
```

This lets the phone reach Turned without any change to your firewall or Wi-Fi. A small program by Cloudflare opens the connection to the outside, you don't need an account. Only the upload page can be reached from the internet. The photos travel encrypted through Cloudflare. If a network blocks the outgoing port 7844, it does not work there. Cloudflare gives no guarantee for such tunnels.

`docker compose up -d --remove-orphans` starts Turned without this connection again. If Turned runs at its own address on the internet, set `HANDY_ADRESSE` instead.

## Updating

From version 0.5.0, the desktop app asks when there is a new version. All other ways do not update by themselves, and security fixes only reach you when you update. Stop Turned and back up `.env`, `.db` and `daten` first, then:

| How you got Turned | How you update |
|---|---|
| `git clone` | Run `git pull`, then `npm ci`, then `npm run dev`. |
| ZIP | Download and unpack the new ZIP. Move `.env`, `.db` and `daten` from the old folder into the new one. Then run `npm ci` and `npm run dev` there. Files starting with a dot can be hidden. |
| Windows app | From 0.5.0: click "Update" when Turned asks. Before 0.5.0: download the new file from [Releases](https://github.com/Curious-Sean/turned-prototype/releases), close Turned and open the file. Your data stays, see [docs/windows.md](docs/windows.md). |
| Mac app | From 0.5.0, Turned tells you about a new version. Download the new file from [Releases](https://github.com/Curious-Sean/turned-prototype/releases), close Turned, unpack the file and replace "Turned" in "Applications". Your data stays, see [docs/mac.md](docs/mac.md). |
| Docker | Get the new code as above, keep your `.env`, then choose "Update" in the start script or run `docker compose up -d --build`. The data is in the volumes. With a ZIP, the new folder needs the same name as the old one, otherwise Docker creates new, empty volumes. |

### Versions

A version has three numbers, for example 0.1.0. The middle number goes up for new features, the last one for fixes. The first becomes 1 once Turned is no longer a beta version. The settings show your version under "Help", and [`src/shared/neuerungen.ts`](src/shared/neuerungen.ts) lists what each version brings.

## Security

Turned is meant for your own computer. In the default setup only this computer can reach it. Do not put it on the internet without HTTPS. For a server, follow [docs/server.md](docs/server.md).

Turny reads the documents you upload. A document from a stranger can contain text that tries to steer the model, so check surprising answers against the source.

If you find a vulnerability, please report it privately, see [SECURITY.md](SECURITY.md).

## Checks

| Command | What it checks |
|---|---|
| `npm run pruefen` | Migrations, types, lint, tests and access rules of the database |
| `npm run browser` | Workflows in the browser with Playwright |

## Structure

| Folder | Content |
|---|---|
| `src/server` | Server with Hono, database access with Drizzle, connection to the models |
| `src/web` | Interface with React and Vite |
| `src/shared` | Code for server and interface, such as the texts in German and English |
| `src/schaufenster` | Demo without a server, see [docs/schaufenster.md](docs/schaufenster.md) (in German) |
| `drizzle` | Database migrations |
| `test`, `browser` | Tests |
| `eval` | Sample cases that `npm run eval:entscheider` uses to measure Jev |
| `scripts` | Tools for development and operation |
| `desktop` | Packaging as a Windows and Mac app with Electron, see [docs/windows.md](docs/windows.md) and [docs/mac.md](docs/mac.md) |

## Licence

Copyright (C) 2026 the authors of Turned

Turned is licensed under the GNU Affero General Public License, version 3 (AGPL-3.0-only). The full text is in [LICENSE](LICENSE). An additional permission covers the package `node-tikzjax`, which draws circuit diagrams, see [LICENSE-EXCEPTION.md](LICENSE-EXCEPTION.md).

You may use, change and share Turned. If you share a modified version or offer it as a service over a network, you must publish the source code of that version under the same licence. Turned comes without warranty.
