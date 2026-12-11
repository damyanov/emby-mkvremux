"""Generate deterministic release assets and metadata for both installers."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

parser = argparse.ArgumentParser()
parser.add_argument('--verify-stable', action='store_true', help='Verify the committed main package before publishing it')
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
dist = root/'dist'
dist.mkdir(exist_ok=True)
build, plugin, installer = (root/'version.txt').read_text().split()
metadata = json.loads((root/'package.json').read_text())
assert plugin == metadata['version']
for name, digest in metadata['sha256'].items():
    assert hashlib.sha256((root/name).read_bytes()).hexdigest() == digest, name
userscript = 'MKVRemux.user.js'
entrypoint = (root/metadata['dashboard']).read_bytes()
metadata_block = '''// ==UserScript==
// @name        MKVRemux for Emby
// @namespace   https://github.com/damyanov/emby-mkvremux
// @version     {}
// @description Remux movies and episodes from your Emby Web dashboard.
// @match       *://*/web/*
// @match       *://*/*/web/*
// @inject-into page
// @grant       none
// @noframes
// @run-at      document-idle
// ==/UserScript==
'''.format(installer)
# Emby can initialize its page API after document-idle. Only start the UI on an Emby page.
loader = b'''(function startWhenReady(attempt) {
    if (typeof window.ApiClient?.getCurrentUserId !== 'function' ||
        typeof window.ApiClient?.getUrl !== 'function') {
        if (attempt < 120) setTimeout(() => startWhenReady(attempt + 1), 500);
        return;
    }
'''
script = metadata_block.encode() + loader + entrypoint + b'\n})(0);\n'
(dist/userscript).write_bytes(script)
archive = dist/'MKVRemux-linux.zip'
files = list(metadata['sha256']) + [
    'README.md', 'INSTALL.md', 'English-and-Bulgarian.json', 'SHA256SUMS',
    'browser_install.py','browser_install.sh','install.py','install.sh','update.sh','update.py','emby_paths.py',
    'emby_index.awk','emby_record.awk','package.json','version.txt']
with ZipFile(archive, 'w') as bundle:
    members = sorted(files + [userscript, 'release-files.txt'])
    member_list = ('\n'.join(members)+'\n').encode()
    for name in members:
        item = ZipInfo(name)
        item.compress_type = ZIP_DEFLATED
        if name == 'release-files.txt':
            content = member_list
        elif name == userscript:
            content = script
        else:
            content = (root/name).read_bytes()
        bundle.writestr(item,content)
stable = root/'stable'
if args.verify_stable:
    # Compression can differ between hosts. Compare the actual members,
    # then publish the exact ZIP whose digest is already available on main.
    with ZipFile(archive) as built, ZipFile(stable/archive.name) as committed:
        if sorted(built.namelist()) != sorted(committed.namelist()) or any(
                built.read(name) != committed.read(name) for name in built.namelist()):
            raise ValueError('Committed stable package differs from the checked source')
    archive.write_bytes((stable/archive.name).read_bytes())
checksum = hashlib.sha256(archive.read_bytes()).hexdigest()
(dist/'MKVRemux-linux.zip.sha256').write_text(checksum+'  '+archive.name+'\n')
(dist/'release-info.txt').write_text('\n'.join([
    build, plugin, installer, checksum, metadata['sha256']['MKVRemux.dll'],
    (root/'release-notes.txt').read_text().strip(),'']))

# Commit the stable feed together with its source. Old installers can still use
# GitHub Releases. New installers can read the same package by commit SHA.
if args.verify_stable:
    if (stable/'release-info.txt').read_bytes() != (dist/'release-info.txt').read_bytes():
        raise ValueError('Committed stable metadata differs from the checked package')
else:
    stable.mkdir(exist_ok=True)
    for name in ('MKVRemux-linux.zip','release-info.txt'):
        (stable/name).write_bytes((dist/name).read_bytes())
