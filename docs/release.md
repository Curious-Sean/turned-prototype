# Publishing a new version

The desktop app looks for new versions on the [releases page](https://github.com/Curious-Sean/turned-prototype/releases) of this repository. A version reaches people only after you publish it there.

1. Raise the version in `package.json` and add an entry to `src/shared/neuerungen.ts`. [Versions](development.md#versions) explains the numbers.
2. Build the files, see [Windows](windows.md#building-the-installation-file), [Mac](mac.md#building-the-files) and [Linux](linux.md#building-the-file). They end up in `desktop/ergebnis`.
3. Install the Windows file on a real computer and start it once.
4. Sign the version, see [Signing a version](#signing-a-version).
5. On GitHub, create a release with the tag `v` plus the version, for example `v0.5.0`, and upload these eight files:

| File | Purpose |
|---|---|
| `Turned-Setup-<version>.exe` | Windows |
| `turned-windows.json` | Tells Turned on Windows about the version |
| `Turned-<version>-Mac-Apple-Chip.zip` | Mac with Apple chip |
| `turned-mac-arm64.json` | Tells Turned on these Macs about the version |
| `Turned-<version>-Mac-Intel.zip` | Mac with Intel |
| `turned-mac-x64.json` | Tells Turned on these Macs about the version |
| `Turned-<version>-Linux.deb` | Linux |
| `turned-linux.json` | Tells Turned on Linux about the version |

6. Do not tick "Set as a pre-release" and leave "Set as the latest release" on. Turned ignores drafts and pre-releases.

Each JSON file contains the name, size and checksum of the program next to it, and the signature. Always upload both from the same build. If they do not match, Turned does not install the file. Never upload a file whose name contains `nicht-unterschrieben` ("not signed").

## Creating the signing keys

You do this once. The build needs the main key. Without the reserve it works too and prints a reminder. Turned only accepts updates signed with one of two keys: the main key, and a reserve in case you lose the main key. Each key has two parts. The secret part signs and stays with you. The public part only checks signatures and goes into the code.

Do this yourself, in a terminal you opened, never through an AI agent. Do not type the password into a chat. The safest place is a system where no agent runs, for example Windows itself instead of the container. You need Node.js 22.18 or later there, and no other packages.

1. Plug in two USB sticks. Think of two different passwords with at least 15 characters, for example five random words each. Store them in a password manager or on paper, away from the sticks.
2. Open a terminal in the folder `desktop` of this repository.
3. Create the main key on the first stick. Replace `E:\` with the letter of your stick. The password stays invisible while you type.

   ```
   node schluessel-erzeugen.ts haupt E:\
   ```

4. Create the reserve key on the second stick, with the other password:

   ```
   node schluessel-erzeugen.ts reserve F:\
   ```

5. Each stick now has a file `turned-schluessel-haupt.json` or `turned-schluessel-reserve.json`. It is encrypted with your password. Copy each file to another stick or disk, because sticks fail. Keep main key and reserve in different places. The script refuses folders inside a repository. Do not put the files into a cloud folder either.
6. The script wrote both public parts into `desktop/fenster/oeffentliche-schluessel.json`. Commit this file. It contains nothing secret. From the main key on, the build works.

## Signing a version

1. Build the files. For each one, `desktop/ergebnis` contains a file such as `turned-windows.nicht-unterschrieben.json`.
2. Plug in the stick with the main key and open a terminal in the folder `desktop`.
3. Sign, and type the password when the script asks:

   ```
   node unterschreiben.ts E:\turned-schluessel-haupt.json
   ```

4. The script checks that the files have not changed since the build, signs all of them and lists them. It creates `turned-windows.json`, `turned-mac-arm64.json`, `turned-mac-x64.json` and `turned-linux.json`. Unplug the stick.

If you build again, sign again.

**If you lose the main key or its password.** Sign with the reserve key. Then replace the lost key: set `haupt` in `oeffentliche-schluessel.json` to `null`, create a new main key, and publish a version signed with the reserve key.

**If someone may have a key and its password.** Do the same at once with the other key. Installed versions accept the stolen key until they are updated.

**If you lose both, or the main key before a version with the reserve is out.** Nobody can update from within the app any more. People have to install a new version by hand.

## Withdrawing a version

Delete the release, or publish a fixed version with a higher number. Turned never goes back to a lower number by itself.
