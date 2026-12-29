# Turned as a Windows app

Turned runs in its own window. You do not need Docker, Node.js or a terminal. This is a first attempt for testers: please report what does not work.

You need Windows 10 or 11 on a 64-bit computer with an Intel or AMD processor and about 2 GB of free space.

## Installing

1. **Get the file.** Open [Releases](https://github.com/Curious-Sean/turned-prototype/releases) and download `Turned-Setup-<version>.exe` from the newest version. Only open a file that comes from there.
2. **Double-click the file.** Windows probably shows "Windows protected your PC". This appears because the file has no signature. A signature is a paid proof of who published a program. Click "More info", then "Run anyway". Your browser can also warn you when downloading: choose "Keep".
3. **Choose the folder.** The suggested folder is fine for almost everyone. If you choose another one, Turned creates its own folder `Turned` in it. Your documents and learning progress do not go there, see [Your data](#your-data). You can also untick the desktop icon. "Cancel" closes the window and changes nothing. Turned installs for your Windows account only and never asks for administrator rights.
4. **Click "Install" and wait.** You cannot cancel from here on. At the end, click "Finish". Turned opens if you leave the tick.
5. **If a message about "Visual C++ Redistributable" appears:** This is a component from Microsoft that Turned's database needs. Many computers already have it. Click "Download from Microsoft", install the file and start Turned again. This installation asks for administrator rights.
6. **Create your account.** Type a username. Turned shows a starter password once. Copy it, click "Continue to sign-in", sign in with it and choose your own password.
7. **Connect a language model.** Turny needs one to answer. See [Connecting a language model](language-model.md). The sign-in at OpenAI opens in your normal browser. Return to Turned afterwards. For a Claude subscription, see [Claude Code](#claude-code).

The first start takes longer because Turned sets up its database. If Windows asks whether Turned may use the network, you can decline: Turned only accepts connections from this computer.

If the start fails, some antivirus programs may be holding files back. Start Turned again once. If it still fails, use "Show log" and pass the file on.

## Claude Code

Turny can run through Claude Code, Anthropic's program, and use your Claude subscription. In Turned, choose "Claude" when you connect a language model, or open "Settings", "Models and keys", "Language model".

- **You already have Claude Code.** Turned finds it and uses it as it is. If it is not signed in, click "Sign in to Claude Code". If it is too old, Turned offers its own copy and leaves yours unchanged.
- **You do not have it.** Click "Get Claude Code". Turned downloads about 130 MB directly from Anthropic, checks Anthropic's signature and the checksum, and only then starts it. A checksum is a number that changes when a file changes.
- **Signing in.** Anthropic's sign-in page opens in your browser. Turned does not see your login. Afterwards Turned continues by itself. If the browser stays closed, click "Browser doesn’t open?". A Claude Code window opens and shows the link. If the page gives you a code, paste it into that window, never into Turned.
- **Updates.** Turned keeps its own copy up to date while you use it.
- **Removing it.** Switch Claude Code off, close Turned and delete `%LOCALAPPDATA%\Turned\claude-code`. You stay signed in to Claude Code on this computer. To sign out, run `claude auth logout` with that program before you delete it.

It is not clearly regulated whether Anthropic allows the subscription to be used in third-party programs. In the worst case, Anthropic suspends your account.

## Study reminders

Turned can remind you to study. This is off at first. Open "Settings", "Learning", turn on "Remind me to study" and choose a time.

- **How it works.** Windows Task Scheduler starts Turned briefly at that time. Turned checks whether your study time goal is still open, shows one notification and closes again. Nothing runs in between. If the computer was off, the reminder comes some minutes after you turn it on.
- **When it stays silent.** You reached your goal, you already got a reminder today, or a session is open. With a weekly goal, one minute of studying is enough for that day.
- **If nothing appears.** Check that Windows allows notifications for Turned and that "Do not disturb" is off.

The choice applies to this computer. If several people use Turned under the same Windows account, the goal of the person who studied last counts.

## Closing

Close the window. Turned then stops its server and database, which can take a few seconds. After a crash or a power cut, Turned continues with the last saved state the next time it starts.

## Your data

Everything is in one folder: `%LOCALAPPDATA%\Turned`. In Turned, open it with "File", "Open data folder".

| Name | Content |
|---|---|
| `datenbank` | Accounts, topics, learning progress |
| `ablage` | Uploaded documents |
| `turned.env` | Secrets. Without this file, neither the database nor stored API keys can be opened. |
| `sicherungen` | Copies of the database that Turned makes before an update changes it. It keeps the last three. |
| `protokoll` | Logs |
| `erinnerung.json`, `lernstand.json` | Study reminder: your choice, the day of the last one, the last check and until when your goal is reached. No names, no content. |
| `aktualisierung`, `aktualisierung.json` | The downloaded new version, and whether Turned checks by itself |
| `sicherung.json` | Backup: the chosen folder, the time of the last backup, and whether Turned reminds you. Never the password. |
| `vor-wiederherstellung-…` | What was in Turned before you restored a backup. Turned never deletes it. Delete it when you no longer need it. |
| `claude-code` | Claude Code, only if Turned downloaded it for you |
| `fenster` | Browser data of the window |

The folder is not encrypted. Anyone who can use your Windows account can read it.

### Backing up

Only an administrator of this Turned can back up, because a backup contains all accounts.

1. Open "Settings", "Data", "Backup of all of Turned".
2. Click "Choose folder", for example on a USB stick.
3. Click "Back up now" and type a password twice, at least 12 characters. **Without this password the backup is useless.** Turned does not store it, and nobody can reset it.
4. Turned closes, writes the backup, reads it back to check it and opens again. "Cancel" stops it and leaves no backup.

The backup is one encrypted file, `Turned-Sicherung-<date>-<time>.turned-sicherung`. It contains the database, the uploaded documents and `turned.env` with the key that opens stored API keys. Without the password, a reader sees only the date, the versions of Turned and its database, the operating system and the type of processor.

- Turned never deletes a backup. What you delete in Turned stays in older backups until you delete those files.
- Turned never backs up by itself. After 30 days without a backup it shows a note when you open it. You can turn the note off in the same place.
- A USB stick formatted as FAT32 cannot hold a file larger than 4 GB.

### Restoring

1. Install Turned on the new computer, in the same version as the backup or a newer one.
2. In the window for the first account, click "Restore from backup". If you already have an account, use "Help", "Restore from backup …".
3. Choose the file and type its password. Turned first checks the whole file. If something is wrong, nothing changes.
4. Sign in with an account from the backup.

The backup replaces all accounts and data. What was there before moves to a folder `vor-wiederherstellung-<date>-<time>` in the data folder.

A backup cannot move from Windows to a Mac. Turned says so before it changes anything.

### Going back after a failed update

Close Turned. Rename `datenbank` to `datenbank-alt`. Move the newest folder from `sicherungen` here and name it `datenbank`. Then install the earlier version of Turned.

## New version

Turned checks for a new version at startup and once a day, and downloads it. Then it asks "Update to version …?". Click "Update": Turned closes, installs the new version without further questions and opens again. If you click the question away, nothing happens, and Turned asks again the next time you start it. This works from version 0.5.0 on.

Open "Settings", "Help" to check yourself or to turn the automatic check off. Turned asks GitHub, which sees your IP address. Turned only accepts a version that the maintainer signed with a secret key. The key is not on GitHub, so someone who takes over the project's GitHub account cannot publish an update that Turned installs. Turned checks the signature first and then compares the checksum of the file. If the signature is missing or wrong, Turned downloads nothing and offers nothing. A check by hand then tells you so.

This protection has limits. Version 0.5.0 does not check signatures yet, so it starts with the version after that. It does not cover the first installation or files you download and open yourself, and the warning from Windows remains.

**Updating by hand.** Close Turned and double-click the new installation file. It suggests the folder you use now and replaces the old version. "Cancel" on this page keeps the old version. Your data stays. If the new version changes the database, Turned makes a copy first. An older version does not open data from a newer one.

You see your version under "Settings", "Help".

## Forgotten password

Open "Help" in the menu bar of the window, then "Forgotten password". Enter your username, and Turned shows a new starter password. Your documents and learning progress stay.

## Uninstalling

Use "Apps" in the Windows settings. Turned asks whether to delete your study data as well. "No" is selected: your data stays in `%LOCALAPPDATA%\Turned`, and you continue there if you install Turned again. "Yes" deletes this folder with all accounts, documents, learning progress and backups, and Claude Code if Turned downloaded it. You cannot undo this.

Uninstalling also removes the study reminder from Task Scheduler. In the program folder it deletes only what Turned put there. A copy of the installation file stays in `%LOCALAPPDATA%\turned-updater`. You can delete that folder.

## Limits

- "Photo from phone" does not work, because the phone cannot reach this computer.
- Other people cannot use this installation from their computers.
- Do not run Turned twice with the same data folder, for example from two computers through a synchronised folder.

## Licences

The texts are in the installation folder. In Turned, open them with "Help", "Licences". The licences of Electron and Chromium are next to the program in `LICENSE.electron.txt` and `LICENSES.chromium.html`.

## Building the installation file

You need Node.js 22.18 or later. This works on Linux and Windows:

```
npm ci
cd desktop
npm ci
npm run bauen
```

The file ends up in `desktop/ergebnis`. The build stops if the public main key for updates is missing in `desktop/fenster/oeffentliche-schluessel.json`. [Publishing a new version](release.md) explains how to create the keys and how to sign a version. `node bauen.ts linux` packs the app for Linux without an installation file, to check start and stop.
