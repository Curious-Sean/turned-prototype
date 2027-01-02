# Turned as a Mac app

Turned runs in its own window. You do not need Docker, Node.js or a terminal. This is a first attempt for testers, and nobody has opened it on a Mac yet: please report what does not work.

You need macOS 13 or later and about 2 GB of free space.

## Installing

1. **Find out which chip your Mac has.** Open the Apple menu at the top left, then "About This Mac". "Chip" with a name like "Apple M2" means Apple chip. "Processor" with "Intel" means Intel.
2. **Get the file.** Open [Releases](https://github.com/Curious-Sean/turned-prototype/releases) and download the file for your chip from the newest version. Only open a file that comes from there.
   - Apple chip: `Turned-<version>-Mac-Apple-Chip.zip`
   - Intel: `Turned-<version>-Mac-Intel.zip`
3. **Unpack it.** Double-click the file, if your browser has not unpacked it already. You get the program "Turned".
4. **Move "Turned" to the "Applications" folder.** Do this before you open it for the first time.
5. **Open it once.** Double-click "Turned". macOS blocks it, because Apple has not checked this program. That check, called notarization, needs a paid account with Apple. Close the message. Do not choose "Move to Trash".
6. **Allow it.** Open "System Settings", then "Privacy & Security", and scroll down. Next to the message about Turned, click "Open Anyway" and confirm. macOS can ask for your password. Apple describes the steps [here](https://support.apple.com/en-us/102445). From then on, a double-click is enough.
7. **Connect a language model.** Turny needs one to answer. See [Connecting a language model](language-model.md). The sign-in at OpenAI opens in your normal browser. Return to Turned afterwards. For a Claude subscription, see [Claude Code](#claude-code).

The first start takes longer because Turned sets up its database. When you speak an answer for the first time, macOS asks whether Turned may use the microphone. You can change this later in "System Settings", "Privacy & Security", "Microphone".

macOS can ask for access to "Turned Safe Storage" in your keychain, the password store of macOS. Turned keeps the key there that encrypts the data of its window. Choose "Always Allow". The question can return with each new version.

## Claude Code

Turny can run through Claude Code, Anthropic's program, and use your Claude subscription. In Turned, choose "Claude" when you connect a language model, or open "Settings", "Models and keys", "Language model".

- **You already have Claude Code.** Turned finds it and uses it as it is. If it is not signed in, click "Sign in to Claude Code". If it is too old, Turned offers its own copy and leaves yours unchanged.
- **You do not have it.** Click "Get Claude Code". Turned downloads about 130 MB directly from Anthropic, checks Anthropic's signature and the checksum, and only then starts it. A checksum is a number that changes when a file changes.
- **Signing in.** Anthropic's sign-in page opens in your browser. Turned does not see your login. Afterwards Turned continues by itself.
- **Updates.** Turned keeps its own copy up to date while you use it.
- **Removing it.** Switch Claude Code off, close Turned and delete `~/Library/Application Support/Turned/claude-code`. You stay signed in to Claude Code on this computer. To sign out, run `claude auth logout` with that program before you delete it.

It is not clearly regulated whether Anthropic allows the subscription to be used in third-party programs. In the worst case, Anthropic suspends your account.

## Study reminders

Turned can remind you to study. This is off at first. Open "Settings", "Learning", turn on "Remind me to study" and choose a time. macOS asks whether Turned may send notifications. Choose "Allow".

- **How it works.** launchd, the scheduler of macOS, starts Turned briefly at that time. Turned checks whether your study time goal is still open, shows one notification and closes again. Nothing runs in between. If the Mac was asleep, the reminder comes when it wakes up. If it was off, it comes after you log in. For this, Turned also starts briefly at each login.
- **When it stays silent.** You reached your goal, you already got a reminder today, or a session is open. With a weekly goal, one minute of studying is enough for that day.
- **If nothing appears.** In "System Settings", check that "Notifications" allows Turned, that Turned may run in the background under "General", "Login Items", and that no Focus is on. If you moved Turned to another folder, turn the reminder off and on again.

The choice applies to your account on this Mac. If several people use Turned under the same account, the goal of the person who studied last counts.

## Closing

Close the window or press Cmd+Q. Turned then stops its server and database, which can take a few seconds. Unlike many Mac programs, Turned does not keep running without a window. After a crash or a power cut, Turned continues with the last saved state the next time it starts.

## Your data

Everything is in one folder: `~/Library/Application Support/Turned`. In Turned, open it with "File", "Open data folder".

| Name | Content |
|---|---|
| `datenbank` | Topics, learning progress, settings |
| `ablage` | Uploaded documents |
| `turned.env` | Secrets. Without this file, neither the database nor stored API keys can be opened. |
| `sicherungen` | Copies of the database that Turned makes before an update changes it. It keeps the last three. |
| `protokoll` | Logs |
| `erinnerung.json`, `lernstand.json` | Study reminder: your choice, the day of the last one, the last check and until when your goal is reached. No names, no content. |
| `aktualisierung.json` | Whether Turned checks for new versions by itself |
| `sicherung.json` | Backup: the chosen folder, the time of the last backup, and whether Turned reminds you. Never the password. |
| `vor-wiederherstellung-…` | What was in Turned before you restored a backup. Turned never deletes it. Delete it when you no longer need it. |
| `claude-code` | Claude Code, only if Turned downloaded it for you |
| `fenster` | Browser data of the window |

Turned does not encrypt the folder. Anyone who can use your Mac account can read it.

### Backing up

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
2. Open Turned. In the menu bar, choose "Help", "Restore from backup …".
3. Choose the file and type its password. Turned first checks the whole file. If something is wrong, nothing changes.

The backup replaces all data. What was there before moves to a folder `vor-wiederherstellung-<date>-<time>` in the data folder.

A backup cannot move from a Mac to Windows, or between a Mac with an Apple chip and one with an Intel chip. Turned says so before it changes anything.

### Going back after a failed update

Close Turned. Rename `datenbank` to `datenbank-alt`. Move the newest folder from `sicherungen` here and name it `datenbank`. Then install the earlier version of Turned.

Do not copy the folder between Windows and a Mac. The two databases sort text differently, and the copy can give wrong results.

## New version

Turned checks for a new version at startup and once a day, from version 0.5.0 on. It then asks "Update to version …?". Click "Download", and your browser downloads the file. Turned has no certificate from Apple, so it cannot install the update by itself. Leave Turned open, it shows you the next steps:

1. In "Downloads", open the downloaded file and then Turned. macOS blocks it. Close the message. Do not choose "Move to Trash".
2. Open "System Settings", "Privacy & Security", scroll down and click "Open Anyway" next to the message about Turned.
3. The new Turned asks whether to move to the "Applications" folder. Click "Yes, move". If the old Turned is still open, it asks you to quit it first. The old one goes to the Trash, and the new one opens.

Your data stays. If the new version changes the database, Turned makes a copy first. An older version does not open data from a newer one. The downloaded Turned can stay in "Downloads", and you can delete it there. If you open it again, it points you to the one in "Applications".

These steps and the question come with version 0.11.0. Older versions only tell you to replace Turned by hand.

Open "Settings", "Help" to check yourself or to turn the automatic check off. Turned asks GitHub, which sees your IP address.

The question only appears if the maintainer signed the details of the new version with a secret key, which is not on GitHub. Otherwise Turned offers nothing, and a check by hand tells you so. Your browser downloads the file, and Turned does not check it: someone who takes over the project's GitHub account could still replace the file itself. Version 0.5.0 does not check signatures yet.

If moving fails, close Turned and drag the new one to "Applications" yourself. Choose "Replace", not "Keep Both": two copies of Turned share the same data and get in each other's way.

You see your version under "Settings", "Help".

## Uninstalling

If you use the study reminder, turn it off first. This removes the file `~/Library/LaunchAgents/ch.turned.app.erinnerung.plist`. If the file stays behind, it does no harm, and you can delete it yourself.

Move "Turned" from "Applications" to the Trash. Your data stays in `~/Library/Application Support/Turned`. Delete the folder yourself if you no longer need it.

## Limits

- "Photo from phone" uses a small program by Cloudflare that comes with Turned. The connection starts with the first QR code and stays open until you quit Turned. The first QR code can take a few minutes to appear. It does not work if a network blocks the outgoing port 7844. Cloudflare gives no guarantee for such connections.
- Other people cannot use this installation from their computers.
- Do not run Turned twice with the same data folder, for example from two computers through a synchronised folder.

## Licences

In Turned, open them with "Help", "Licences". The licences of Electron and Chromium are one folder above, in `LICENSE.electron.txt` and `LICENSES.chromium.html`.

## Building the files

This works on Linux. You need Node.js 22.18 or later and `rcodesign`, version 0.29.0, from the project [apple-codesign](https://github.com/indygreg/apple-platform-rs/releases/tag/apple-codesign%2F0.29.0). Macs with an Apple chip only start signed programs, and Apple's own tool for signing runs only on a Mac.

Download `apple-codesign-0.29.0-x86_64-unknown-linux-musl.tar.gz` into a folder outside this repository and check it before you unpack it. `sha256sum` must show this value, which is also next to the file on the release page:

```
dbe85cedd8ee4217b64e9a0e4c2aef92ab8bcaaa41f20bde99781ff02e600002
```

Then build both files, with the path to the unpacked program in `RCODESIGN`:

```
npm ci
cd desktop
npm ci
RCODESIGN=/path/to/rcodesign npm run bauen:mac
```

The files end up in `desktop/ergebnis`. The build stops if the public main key for updates is missing, see [Publishing a new version](release.md). The build signs the program ad hoc, which means without a certificate. It then checks every program in the package: architecture, libraries, required macOS version and signature. It stops if anything is wrong. This does not replace a test on a Mac, where `codesign --verify --deep --strict --verbose=2 /Applications/Turned.app` checks the signature with Apple's own tool.
