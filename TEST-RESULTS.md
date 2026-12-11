# MKVRemux 2.4.0 verification

- Compiled Release against Emby Server 4.10.2.0 with zero warnings and zero errors. Checked both packaged JavaScript bundles.
- Inspected the installed Settings dialog on the live Synology web dashboard at its current zoom and scroll. At 100% viewport scale its enabled dropdown and text field already returned center hits, so the intermittent offset was not reproduced in that initial state.
- Loaded a temporary copy of the revised Settings UI on the same live dashboard. Upper, center and lower hit tests on the enabled dropdown and textbox landed on the controls. Confirmed the single unsupported-controller explanation, label selection suppression and editable text selection. Closed the revised dialog without applying settings.
- Exercised a small scrolled Settings dialog with supported capabilities in Chromium. Selected a custom output folder, edited its path, enabled a disk cap and edited its value.
- Exercised the packaged dashboard script against simulated delayed removal from the Emby media-source index. The UI waited for index removal, hid the single-version selector, kept a surviving alternate selection, and switched to the original after removal of the selected copy.
- Verified fresh package hashes, upgrade from 2.3.0, repeated installation, and rollback to the byte-identical previous dashboard index and DLL.
- No live media was deleted. An end-to-end deletion and indexing run on the installed NAS remains unverified.

## General Linux installer package

Tested the installer CLI against disposable directory trees for a standard Linux package layout, a DSM package with symlinks to another volume, and a custom installation with spaces in both paths. Verified automatic discovery, explicit overrides (one or both directories), ambiguous and missing matches, and deduplication of symlinks. Each successful case passed the read-only preflight, repeated installation, and rollback to the original DLL and web index. The original private installer tests used the 2.4.0 payload. These tests simulated filesystem layouts and did not restart a live server.

## Interactive installer

Exercised the menu using temporary Emby directories, including path entry with spaces, status, declined operations, clean installation, repeated installation, repair after simulated dashboard replacement, and rollback. Verified the repair backup contained the new dashboard index before modification. Checked restoration of earlier and manual installations, compatibility with the earlier rollback-record format, and non-interactive CLI flags. No live service was stopped or modified during these installer tests.

## Standalone shell and Python installers

Ran the shell installer under dash with a restricted PATH containing only Linux file utilities and no Python executable. Tested both installers' interactive cancellation, install confirmation, healthy repair, and rollback. Cross-tested shell and Python using fresh installations, earlier-version tags, and previous manually installed files. Verified both directions of repair after dashboard replacement, index backup, earlier Python rollback-record compatibility, and byte-for-byte restoration, including paths with spaces and an index without a final newline. Injected publication failures after the first write and verified completed-change reporting and recovery. No live Emby service was modified.

## Public release

Compiled the public DLL from the supplied source with debug paths excluded. The build completed with zero warnings and errors. Exercised both installers against disposable directories with a verified release ZIP, including cancellation, fresh install, current version detection, installer-only updates, checksum failure and cross-installer repair and rollback.
