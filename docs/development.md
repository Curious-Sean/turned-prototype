# Working on the code

You need [Node.js](https://nodejs.org/) 22.18 or later. A database comes with the packages.

## Starting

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

Then [connect a language model](language-model.md). Create further accounts in the app, see [Managing accounts](administration.md#managing-accounts).

Ctrl+C stops everything. If Windows reports that running scripts is disabled, type `npm.cmd` instead of `npm`.

Accounts, documents and learning progress are in the subfolders `.db` and `daten`, the settings in `.env`. Back up all three before you update.

To update, run `git pull`, then `npm ci`. If you downloaded a ZIP instead, unpack the new one, move `.env`, `.db` and `daten` into the new folder and run `npm ci` there.

Code comments, commands and terminal messages are in German.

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
| `src/schaufenster` | Demo without a server, see [docs/schaufenster.md](schaufenster.md) (in German) |
| `drizzle` | Database migrations |
| `test`, `browser` | Tests |
| `eval` | Sample cases that `npm run eval:entscheider` uses to measure Jev |
| `scripts` | Tools for development and operation |
| `desktop` | Packaging as a Windows and Mac app with Electron, see [docs/windows.md](windows.md) and [docs/mac.md](mac.md) |

Every text of the interface is in [`src/shared/woerterbuch`](../src/shared/woerterbuch), every setting with an explanation in [`src/server/konfiguration.ts`](../src/server/konfiguration.ts).

## Versions

A version has three numbers, for example 0.1.0. The middle number goes up for new features, the last one for fixes. The first becomes 1 once Turned is no longer a beta version. The settings show your version under "Help", and [`src/shared/neuerungen.ts`](../src/shared/neuerungen.ts) lists what each version brings.

[Publishing a new version](release.md) lists the steps for a release. The images in the README show the real app with made-up sample data, [scripts/readme-bilder](../scripts/readme-bilder/LIESMICH.md) describes how they are made (in German).
