# Publishing a new version

The desktop app looks for new versions on the [releases page](https://github.com/Curious-Sean/turned-prototype/releases) of this repository. A version reaches people only after you publish it there.

1. Raise the version in `package.json` and add an entry to `src/shared/neuerungen.ts`. The README explains the numbers under "Versions".
2. Build the files, see [Windows](windows.md#building-the-installation-file) and [Mac](mac.md#building-the-files). They end up in `desktop/ergebnis`.
3. Install the Windows file on a real computer and start it once.
4. On GitHub, create a release with the tag `v` plus the version, for example `v0.5.0`, and upload these six files:

| File | Purpose |
|---|---|
| `Turned-Setup-<version>.exe` | Windows |
| `turned-windows.json` | Tells Turned on Windows about the version |
| `Turned-<version>-Mac-Apple-Chip.zip` | Mac with Apple chip |
| `turned-mac-arm64.json` | Tells Turned on these Macs about the version |
| `Turned-<version>-Mac-Intel.zip` | Mac with Intel |
| `turned-mac-x64.json` | Tells Turned on these Macs about the version |

5. Do not tick "Set as a pre-release" and leave "Set as the latest release" on. Turned ignores drafts and pre-releases.

Each JSON file contains the name, size and checksum of the program next to it. Always upload both from the same build. If they do not match, Turned does not install the file.

**Withdrawing a version.** Delete the release, or publish a fixed version with a higher number. Turned never goes back to a lower number by itself.
