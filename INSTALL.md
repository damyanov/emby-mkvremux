# Install MKVRemux on Linux

This package targets **Emby Server 4.10.2.0** and its server-hosted web dashboard. Install MKVToolNix on the Emby host using its package manager. Choose either standalone installer. The shell installer uses POSIX sh and standard Linux tools including awk, mktemp and sha256sum (BusyBox or coreutils). The Python installer uses Python 3.6+ and its standard library. For installation with a file manager or shell and a text editor, see [Manual installation](#manual-installation). In the server shell, run `mkvmerge --version` to check the tool.

## Interactive installation

Extract the entire ZIP on the Emby host. Keep the helper and payload files together. From the extracted directory launch either menu:

| Installer | Command |
|---|---|
| Standalone shell, including Synology sh | **sh install.sh** |
| Python | **python3 install.py** |

Both use the same installation files and rollback record. You can install with one and use the other to repair or roll back. After each action, read the result and press Enter to return. A declined operation leaves the installation untouched. If an operation fails partway, review the completed file paths printed before the error. Correct the reported problem and retry or roll back with Emby stopped.

Choose **1** to check the DLL, dashboard JavaScript and script tag. Choose **2** to pick a detected directory by number or enter a custom path. Both paths must belong to the same server. Choose **3** to install or upgrade. Stop Emby with its usual service manager before confirming the displayed file changes, then start Emby and hard-reload the dashboard. Choose **0** to exit. If writes require elevated privileges, run the menu under an account that can write to both directories.

After an Emby update, verify compatibility, then choose **4** to repair the web integration. Repair requires the matching installed DLL and backs up the current dashboard index in the plugins directory whenever changes are needed. Choose **5** for an installer-managed rollback or uninstall. Each change requires confirmation in the menu. Directory selections last for this session.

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

## Command-line installation

1. Copy the ZIP to the Emby host. Extract it and open a terminal in the folder containing `install.py`. For example, with unzip you can use:

   ```sh
   unzip MKVRemux-linux.zip -d MKVRemux-2.4.4
   cd MKVRemux-2.4.4
   ```

2. Check the package and identify the installation. These shell examples also work with **python3 install.py** in place of **sh install.sh**:

   ```sh
   sh install.sh --check
   ```

   Review the printed **plugins** and **web** directories. They must belong to the same Emby instance. If a location is missing or ambiguous, pass its actual directory with `--plugins` or `--web`. Either flag works alone. For example, replace these paths with your own:

   ```sh
   sh install.sh --check --plugins "/path/to/emby-data/plugins" --web "/path/to/dashboard-ui"
   ```

   For **plugins**, use the existing `plugins` directory under the server's data directory. For **web**, use the installed `dashboard-ui` directory containing both `index.html` and `apploader.js`. Your Emby server startup log lists the data and application paths. [Emby data directory guide](https://emby.media/support/articles/Server-Data-Folder.html)

3. Stop the intended Emby instance. Run **sh install.sh --install** (or **python3 install.py --install**) with the same path flags used for the successful check. Use an account that can write to both directories. If needed, prefix that command with `sudo`. Start Emby again using the same service manager.

   | Installation | Stop | Start |
   |---|---|---|
   | systemd, if the unit is named `emby-server` | `sudo systemctl stop emby-server` | `sudo systemctl start emby-server` |
   | Synology DSM | Package Center → Emby Server → Stop | Package Center → Emby Server → Run |
   | Other or custom installation | Stop Emby with its normal launcher or supervisor | Start it with the same launcher or supervisor |

4. Hard-reload the server-hosted Emby Web page. As an administrator, open **Dashboard → Plugins → MKVRemux → Save path and test**. If discovery fails, enter the absolute path to the server's `mkvmerge` executable and test again. Emby's service account needs permission to execute it, read source files, and write to the output directory.

## Upgrade or roll back an automatic installation

Upgrade using menu option **3** or the command-line installation steps. After updating from 2.4.0, hard-reload Emby Web or update the browser userscript. Keep the extracted installer for rollback.

To roll back, stop Emby, replace **--install** in your install command with **--remove**, then start Emby and hard-reload the page. The installer restores the previous plugin DLL when available and removes this version’s dashboard integration. An Emby Server upgrade may replace the dashboard files. Verify compatibility before reapplying the integration.

For unattended use, specify one action: **--check**, **--install**, **--repair** or **--remove**. Add **--plugins** and/or **--web** when needed. Explicit actions run without menu confirmation. For compatibility, path flags alone still perform an installation. Use **--menu** to open the menu with predefined paths.

Both installers serialize changes with a temporary .MKVRemux.setup.lock directory inside the plugins folder. If a host crash leaves it behind, first verify no installer is running, then remove the empty lock directory with rmdir before retrying.

## Manual installation

1. Extract the ZIP. Locate the **plugins** and **dashboard-ui** directories for the same Emby server. See step 2 above for how to identify them. Stop Emby using its normal service manager. Use an account with write access to both directories.
2. Create a fresh backup folder outside the Emby installation. Copy the current `dashboard-ui/index.html` there. If `plugins/MKVRemux.dll` or `dashboard-ui/mkvremux-2.4.0.js` already exists, back it up too. Label the backup with the Emby version. Keep any older versioned MKVRemux JavaScript files for rollback.
3. Copy the two files below from the extracted ZIP. Keep the filenames exactly as shown and make both files readable by the Emby service.

   | File in ZIP | Destination |
   |---|---|
   | `MKVRemux.dll` | `plugins/MKVRemux.dll` |
   | `mkvremux-2.4.0.js` | `dashboard-ui/mkvremux-2.4.0.js` |

4. Open the **installed** `dashboard-ui/index.html` in a plain-text editor. Search for `mkvremux-`. If an older MKVRemux script tag is present, replace it. Otherwise insert the following immediately before the closing `</body>`. Keep exactly one MKVRemux script tag and preserve the surrounding Emby HTML.

   ```html
   <script src="mkvremux-2.4.0.js" defer></script>
   ```

5. Start Emby and hard-reload its server-hosted web dashboard. In **Dashboard → Plugins → MKVRemux**, click **Save path and test** to check `mkvmerge`. With a user allowed to remux, open an MKV movie or episode and verify the **Remux** button opens its track preview. You can close the preview without starting a job.

### Manual upgrade and rollback

To upgrade MKVRemux on the same Emby version, follow the manual steps again with the new package’s DLL, JavaScript filename and matching script tag.

To undo a manual installation, stop Emby. Restore the DLL and versioned JavaScript from your backup if they existed before installation. Otherwise remove the copies you added. If Emby and its dashboard have not changed since that backup, restore the backed-up `index.html`. If the dashboard has changed, edit its current index and remove only the MKVRemux tag you added, or restore the previous plugin tag if that version is compatible. Start Emby and hard-reload the dashboard.

## After an Emby Server update

An Emby update may replace its dashboard index or JavaScript files while the plugin DLL remains in the data directory. MKVRemux 2.4.2 was built for **Emby Server 4.10.2.0**. Compatibility with a newer server requires verification.

1. Before updating, record the working versions and keep a backup of your Emby configuration and MKVRemux package.
2. After updating, check that MKVRemux loads under **Dashboard → Plugins**, test the `mkvmerge` path and open a track preview. If both checks pass, no installation action is needed.
3. If plugin settings load but the button is missing for an allowed user, check the **new** dashboard directory for both the versioned JavaScript file and its script tag. Once compatibility is established, reapply the matching web integration to the **new** dashboard. For an automatic installation, repeat the installer check and installation procedure. For a manual installation, stop Emby, back up the new index, then restore the JavaScript file and its single script tag. Start Emby and hard-reload.
4. **Never copy the old Emby version’s entire index over the new one.** If the plugin fails to load or the preview fails, check the Emby server log and use a plugin release verified for that server version before running remux jobs.

## Update from the Emby dashboard

In **Dashboard → Plugins → MKVRemux → Updates**, choose **Check for updates**. Administrators can review the latest stable plugin and installer versions, release notes, and files planned for replacement. Choose **Install update**, confirm, and restart Emby when ready. The current server process continues using the loaded DLL until restart. Hard-refresh Emby Web afterward.

The updater verifies the release ZIP and payload digests, updates the DLL and the existing dashboard script for web integration, or just the DLL for Violentmonkey. Update the browser userscript separately. If permissions or an unfamiliar layout prevent installation, use the displayed command from the latest package. Installer-only releases are available through the command-line installers. To add this dashboard feature to an earlier version, install 2.4.4 or newer once using your current installer.

## GitHub updates

When setup runs from the root of a Git clone, option **7** fetches main and verifies the checked commit’s versions, DLL and dashboard checksums before fast-forwarding the local main branch. Commit or stash local changes first. No ZIP extractor is needed. The installer asks separately before changing the Emby installation. If only the installer changed, the updated clone is ready to use immediately.

Option **6. Check for updates** compares the local installer version and installed plugin with the latest stable release. In an extracted package, option **7. Install update** downloads the release ZIP, verifies its SHA-256 checksum, and shows its extracted location. A plugin installation requires a second confirmation after stopping Emby. For an installer-only update, use the newly extracted directory for future operations. Keep that folder for rollback. The shell updater requires curl and either unzip or BusyBox with its unzip applet. Python uses its standard library. The parent of the installer directory must be writable. The equivalent commands are `--check-update` and `--install-update`.

## Synology DSM example

Install MKVToolNix in Package Center. Open an SSH shell on the NAS, extract the package, and run `sh install.sh`. Check the detected plugins and dashboard directories with option 1, or select them with option 2. If the plugins directory requires elevated privileges, exit the menu and run `sudo sh ./install.sh`. Use Package Center to stop Emby before applying the installation and start it afterward.

**Check for updates** also checks the local dashboard independently of GitHub. In web integration mode, **Rebuild dashboard integration** previews the affected paths and saves a backup of the index before repair. In Violentmonkey mode the check reports an existing dashboard loader. Both loaders share one Remux interface.
