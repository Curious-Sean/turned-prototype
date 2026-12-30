# Turned as a Linux app

Turned runs in its own window. You do not need Docker or Node.js. This is a first attempt for testers, and nobody has installed it on a Linux desktop yet: please report what does not work.

You need a 64-bit computer with an Intel or AMD processor, about 2 GB of free space, and Ubuntu 22.04 or later, Debian 12 or later, or a system based on one of them, such as Linux Mint. Other systems, for example Fedora or Arch, cannot install this file.

## Installing

1. **Get the file.** Open [Releases](https://github.com/Curious-Sean/turned-prototype/releases) and download `Turned-<version>-Linux.deb` from the newest version. Only open a file that comes from there. `.deb` is the package format of Debian and Ubuntu.
2. **Install it.** Open a terminal and type these two lines. Replace `<version>`, and `Downloads` if your folder has another name:

   ```
   cd ~/Downloads
   sudo apt install ./Turned-<version>-Linux.deb
   ```

   `sudo` asks for your password, because the program goes into the system folder `/opt/Turned`. `apt` also installs missing system libraries. On some systems a double-click on the file works too.
3. **Open Turned** from your applications menu.
4. **Connect a language model.** Turny needs one to answer. See [Connecting a language model](language-model.md). The sign-in at OpenAI opens in your normal browser. Return to Turned afterwards. For a Claude subscription, see [Claude Code](#claude-code).

The first start takes longer because Turned sets up its database.

## Claude Code

Turny can run through Claude Code, Anthropic's program, and use your Claude subscription. In Turned, choose "Claude" when you connect a language model, or open "Settings", "Models and keys", "Language model".

- **You already have Claude Code.** Turned finds it and uses it as it is. If it is not signed in, click "Sign in to Claude Code". If it is too old, Turned offers its own copy and leaves yours unchanged.
- **You do not have it.** Click "Get Claude Code". Turned downloads about 130 MB directly from Anthropic, checks Anthropic's signature and the checksum, and only then starts it. A checksum is a number that changes when a file changes.
- **Signing in.** Anthropic's sign-in page opens in your browser. Turned does not see your login. Afterwards Turned continues by itself.
- **Updates.** Turned keeps its own copy up to date while you use it.
- **Removing it.** Switch Claude Code off, close Turned and delete `~/.config/Turned/claude-code`. You stay signed in to Claude Code on this computer. To sign out, run `claude auth logout` with that program before you delete it.

It is not clearly regulated whether Anthropic allows the subscription to be used in third-party programs. In the worst case, Anthropic suspends your account.

## Closing

Close the window. Turned then stops its server and database, which can take a few seconds. After a crash or a power cut, Turned continues with the last saved state the next time it starts.

## Your data

Everything is in one folder: `~/.config/Turned`. In Turned, open it with "File", "Open data folder".

| Name | Content |
|---|---|
| `datenbank` | Topics, learning progress, settings |
| `ablage` | Uploaded documents |
| `turned.env` | Secrets. Without this file, neither the database nor stored API keys can be opened. |
| `sicherungen` | Copies of the database that Turned makes before an update changes it. It keeps the last three. |
| `protokoll` | Logs |
| `aktualisierung.json` | Whether Turned checks for new versions by itself |
| `sicherung.json` | Backup: the chosen folder, the time of the last backup, and whether Turned reminds you. Never the password. |
| `vor-wiederherstellung-…` | What was in Turned before you restored a backup. Turned never deletes it. Delete it when you no longer need it. |
| `claude-code` | Claude Code, only if Turned downloaded it for you |
| `fenster` | Browser data of the window |

Turned does not encrypt the folder. Anyone who can use your Linux account can read it.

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

A backup only moves between Linux computers, not to or from Windows or a Mac. Turned says so before it changes anything.

### Going back after a failed update

Close Turned. Rename `datenbank` to `datenbank-alt`. Move the newest folder from `sicherungen` here and name it `datenbank`. Then install the earlier version of Turned.

Do not copy the folder between Linux and another system. The databases sort text differently, and the copy can give wrong results.

## New version

Turned checks for a new version at startup and once a day. It then asks "Update to version …?". Click "Download", and your browser downloads the file. Close Turned and install the file as you did the first time. It replaces the old version. Your data stays. If the new version changes the database, Turned makes a copy first. An older version does not open data from a newer one.

Open "Settings", "Help" to check yourself or to turn the automatic check off. Turned asks GitHub, which sees your IP address.

The question only appears if the maintainer signed the details of the new version with a secret key, which is not on GitHub. Otherwise Turned offers nothing, and a check by hand tells you so. Your browser downloads the file, and Turned does not check it: someone who takes over the project's GitHub account could still replace the file itself.

You see your version under "Settings", "Help".

## Uninstalling

```
sudo apt remove turned
```

Your data stays in `~/.config/Turned`. Delete the folder yourself if you no longer need it.

## Limits

- "Photo from phone" uses a small program by Cloudflare that comes with Turned. The connection starts with the first QR code and stays open until you quit Turned. The first QR code can take a few minutes to appear. It does not work if a network blocks the outgoing port 7844. Cloudflare gives no guarantee for such connections.
- Other people cannot use this installation from their computers.
- Do not run Turned twice with the same data folder, for example from two computers through a synchronised folder.
- There is no study reminder on Linux yet.
- There is no file for ARM processors, for example a Raspberry Pi.

## Licences

In Turned, open them with "Help", "Licences". The licences of Electron and Chromium are in `/opt/Turned`, in `LICENSE.electron.txt` and `LICENSES.chromium.html`.

## Building the file

This works on Linux. You need Node.js 22.18 or later:

```
npm ci
cd desktop
npm ci
npm run bauen:linux
```

The file ends up in `desktop/ergebnis`. The build stops if the public main key for updates is missing, see [Publishing a new version](release.md). `desktop/ergebnis/linux/linux-unpacked` contains the same program unpacked, to check start and stop without installing it.
