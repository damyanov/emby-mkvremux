"""Generate deterministic release assets and metadata for both installers."""
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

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
checksum = hashlib.sha256(archive.read_bytes()).hexdigest()
(dist/'MKVRemux-linux.zip.sha256').write_text(checksum+'  '+archive.name+'\n')
(dist/'release-info.txt').write_text('\n'.join([
    build, plugin, installer, checksum, metadata['sha256']['MKVRemux.dll'],
    (root/'release-notes.txt').read_text().strip(),'']))
