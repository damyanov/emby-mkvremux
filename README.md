# MKVRemux for Emby

Remux movies, individual episodes, or a whole season with MKVToolNix. Preview the audio and subtitle tracks to keep, then queue a lossless remux. Video is copied without re-encoding.

**Requirements:** Emby Server 4.10.2.0, its server-hosted web dashboard, and a local installation of MKVToolNix accessible to the Emby service. The included installers target Linux, including Synology DSM. Native clients can play the resulting files.

[Download the latest stable package](https://github.com/damyanov/emby-mkvremux/releases/latest/download/MKVRemux-linux.zip) · [Release history](https://github.com/damyanov/emby-mkvremux/releases)

## Installation

Run **sh install.sh** or **python3 install.py** from the extracted directory for interactive setup. Follow [INSTALL.md](INSTALL.md) for Linux and Synology installation, upgrade and rollback.

### Install from GitHub

On the Emby host, clone the stable main branch and start either installer. Git initializes the local repository during the clone.

```sh
git clone https://github.com/damyanov/emby-mkvremux.git
cd emby-mkvremux
sh install.sh
```

For the Python menu, use `python3 install.py`. Use option **1** to check the detected Emby directories. The ZIP installation works on hosts without Git.

For an existing tagged clone, run these commands once in the repository directory. Then use `git pull --ff-only` for future updates. Pulling updates the installer files. Use the installer to apply the plugin update to Emby.

```sh
git remote set-branches --add origin main
git fetch origin
git switch main
git pull --ff-only
```

All three update checks read the stable version from main and verify downloads against the same commit. To install a specific historical version, clone with `--branch <release-tag>`.

### Choose where the Remux button runs

In the installer, choose **8. Select integration mode**, then **1. Emby Web** (default) or **2. Violentmonkey**. Stop Emby and choose **3. Install or upgrade**. Start Emby after installation.

- **Emby Web** installs the DLL and dashboard JavaScript and registers the script in the server-hosted dashboard index.
- **Violentmonkey** installs the server DLL. Install the browser script in Violentmonkey on each browser that needs the button, then reload Emby Web. The script is included as `MKVRemux.user.js` in the release ZIP and as a separate download. [Install the userscript](https://github.com/damyanov/emby-mkvremux/releases/latest/download/MKVRemux.user.js)

For a custom server URL, adjust the userscript's matching rules in Violentmonkey to cover your Emby Web path. Restrict its matches to your own server if desired. The plugin's allowed-user settings apply in either mode.

For a DLL-only CLI installation, run `sh install.sh --install --integration violentmonkey --plugins "/path/to/plugins"`. Python supports the same flags. This mode works without a dashboard directory. If converting an installer-managed Web installation, supply its dashboard path once so the installer can roll back the old integration after confirmation. A prior manual installation may have its own script tag; remove that tag manually if desired. Mode selection persists for subsequent runs in the same plugins directory. To remove the browser button from an individual browser, disable its userscript.

## Update from the Emby dashboard

In **Dashboard → Plugins → MKVRemux → Updates**, choose **Check for updates**. Administrators can review the latest stable plugin and installer versions, release notes, and files planned for replacement. Choose **Install update**, confirm, and restart Emby when ready. The current server process continues using the loaded DLL until restart. Hard-refresh Emby Web afterward.

The updater verifies the release ZIP and payload digests, updates the DLL and the existing dashboard script for web integration, or just the DLL for Violentmonkey. Update the browser userscript separately. If permissions or an unfamiliar layout prevent installation, use the displayed command from the latest package. Installer-only releases are available through the command-line installers. To add this dashboard feature to an earlier version, install 2.4.4 or newer once using your current installer.

## First use

1. Reload the server-hosted web app and open Dashboard → Plugins → MKVRemux as an administrator. Select **Save path and test**. If discovery fails, enter the full path to mkvmerge.
2. Open **Settings** to choose allowed users. In Track presets, import the supplied English and Bulgarian JSON or create your own. Select **Save and activate**. The supplied preset keeps all video plus English and Bulgarian audio and subtitles. Forced subtitles in other languages are optional.
3. Open a movie or episode and choose **Remux**, or select a season and choose **Remux season**. Review the destination and tracks. For a season, expand individual episodes to override selections. Confirm to queue the job. The progress control opens job details.
4. The default writes a sibling file ending in .remux.mkv. Existing copies are skipped. Try copy mode on one affected episode and confirm playback on the TV. To overwrite files, enable **Replace source file**. Each file is verified before replacement. Replacement discards removed tracks and can affect filesystem ownership or extended attributes. Keep a backup for recovery of the original media.
5. Under Settings, enable **Rebuild container when tracks already match** to rebuild an unprocessed matching file. The plugin checks its own verified output history and digest to recognize a prior remux. Files made elsewhere have no entry in this history.
6. Use **Jobs** to follow, pause, resume, cancel, or retry work. Resume restarts the interrupted file. Use **Logs** for failures. The optional Play control applies to the server-hosted web interface. CPU and disk limits default to Unlimited. Linux hard limits require delegated cgroup v2 controllers. 

## Rollback and Emby upgrades

With Emby stopped, run the installer from this archive with --remove and the same paths used at install time. It removes its script tag and companion file and restores the previous DLL if present. Start Emby and reload the page. Media operations already completed are independent of plugin rollback.

An Emby update may replace dashboard-ui/index.html. Check compatibility with the new Emby version before reapplying the web integration.

## Build from source

Use .NET 8 SDK. Copy MediaBrowser.Common.dll, MediaBrowser.Model.dll, and MediaBrowser.Controller.dll from Emby Server 4.10.2.0 into source/refs/. From the extracted root run:

    dotnet build source/MKVRemux.csproj -c Release

The assembly is written to source/bin/Release/net8.0/. The dashboard asset is controls.js followed by detail.js concatenated from source. When repackaging changes, regenerate the SHA-256 entries in package.json for the DLL and dashboard asset. See TEST-RESULTS.md for verification scope.

## Version 2.4.1

Presets keep undetermined audio and keep the only audio or subtitle track in a file by default. These two checkboxes work independently. Selecting no subtitles excludes every subtitle. Older presets inherit both defaults, and track choices remain editable in each preview. A spinner indicates that the server is reading tracks, including during each episode of a season.

## Version 2.4.0

The installer upgrades an existing 2.0.0 through 2.3.0 integration. Its rollback restores the previous DLL and dashboard script reference. Install with Emby stopped and hard-reload the dashboard after starting Emby.

The series action is beside the upper More button and uses the selected season, or the only season when the selector is absent. Hover or focus an unavailable Remux button for its reason.

Admins see deletion actions in the track preview for individually verified files with successful MKVRemux job history. Removing an in-place replacement removes the playable file. Deleting a copy removes only that output. The dialog shows the exact path and focuses Cancel. The backend verifies administrator privileges, the job association and the stored file fingerprint again at deletion time.

Opening a preview lists files and reads track metadata without calculating full-file checksums. Copy mode checks tracks and duration, publishes the file, and calculates SHA-256 in the background. Playback can begin immediately. Delete copy becomes available once the checksum is recorded. If Emby shuts down during this read, the playable copy remains on disk and verified deletion stays unavailable for it. Replacement mode completes its checksum before overwriting the original.

When a job finishes, MKVRemux requests a targeted scan for each affected library folder, including successful outputs from partially failed or canceled batches. The movie or episode page refreshes its version selector in the background as Emby indexes the copy. Library locations and Emby’s grouping rules determine whether a copy appears as a version.

### Track preview and job history

Use the green check and red minus rows to move audio and subtitle tracks between the keep and remove lists before confirming. For a season, expand the individual episode. Locked video tracks always stay in the output.

In Jobs, Clear dismisses one inactive entry. Clear All dismisses every visible finished, failed, canceled or interrupted job. When cancellation is still stopping a worker, wait for that file to stop. Administrators can clear entries across users. Other permitted users can clear their own entries. Logs continue to include cleared job reports. Verified-output records and media are preserved.

### Settings and copy deletion

Settings uses one hit target per visible field. Labels and buttons suppress accidental text selection. Editable fields still allow selecting and copying text. When none of the required cgroup controllers are available, Settings explains the limitation once. When some controls are supported, it shows the available limits.

After deleting a verified remuxed copy, the plugin requests a destination folder scan. The open episode or movie waits for Emby to remove the copy from its indexed versions before refreshing the selector in place. If one version remains the selector hides. When several versions remain, the selector keeps the surviving selection or chooses the original if the selected copy was removed.

## Release packaging

After building, copy the DLL into the repository root, update the payload checksums in both `package.json` and `SHA256SUMS`, and run `python3 scripts/package.py`. The resulting ZIP, checksum and update manifest are in `dist/`. The GitHub workflow tests the installers before creating a stable release when `version.txt` changes on main. Each release needs a new increasing release number. Set the release number, plugin version and installer version in `version.txt` and update `release-notes.txt`.

**Check for updates** also checks the local dashboard independently of GitHub. In web integration mode, **Rebuild dashboard integration** previews the affected paths and saves a backup of the index before repair. In Violentmonkey mode the check reports an existing dashboard loader. Both loaders share one Remux interface.
