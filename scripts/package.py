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
archive = dist/'MKVRemux-linux.zip'
files = list(metadata['sha256']) + [
    'README.md', 'INSTALL.md', 'English-and-Bulgarian.json', 'SHA256SUMS',
    'install.py','install.sh','update.sh','update.py','emby_paths.py',
    'emby_index.awk','emby_record.awk','package.json','version.txt']
with ZipFile(archive, 'w') as bundle:
    for name in sorted(files):
        item = ZipInfo(name)
        item.compress_type = ZIP_DEFLATED
        bundle.writestr(item,(root/name).read_bytes())
checksum = hashlib.sha256(archive.read_bytes()).hexdigest()
(dist/'MKVRemux-linux.zip.sha256').write_text(checksum+'  '+archive.name+'\n')
(dist/'release-info.txt').write_text('\n'.join([
    build, plugin, installer, checksum, metadata['sha256']['MKVRemux.dll'],
    (root/'release-notes.txt').read_text().strip(),'']))
