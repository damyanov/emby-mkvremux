"""Plan DLL-only installs. The digest record doubles as the saved integration mode."""
from pathlib import Path
from hashlib import sha256

RECORD = 'MKVRemux.violentmonkey.previous'
GUIDE = 'Install MKVRemux.user.js in Violentmonkey in each browser that needs the Remux button.'


def plan(action, plugins, payload):
    dll = plugins/'MKVRemux.dll'
    record = plugins/RECORD
    backup = plugins/'MKVRemux.violentmonkey.bak'
    current = dll.read_bytes() if dll.is_file() else None
    changes = []
    if action == 'remove':
        prior = record.read_text().strip()
        restored = None if prior == 'none' else backup.read_bytes()
        if restored is not None and sha256(restored).hexdigest() != prior:
            raise ValueError('Previous DLL backup changed.')
        if current not in (payload, restored, None):
            raise ValueError('A different DLL is installed.')
        if restored != current:
            changes.append(('Write' if restored is not None else 'Remove', dll, restored))
        changes.append(('Remove', record, None))
        if restored is not None:
            changes.append(('Remove', backup, None))
        return changes
    if not record.exists():
        if action == 'repair':
            raise ValueError('Install the DLL first.')
        if backup.exists() and backup.read_bytes() != current:
            raise ValueError('Existing DLL backup needs review.')
        if current is not None:
            changes.append(('Back up', backup, current))
        prior = sha256(current).hexdigest() if current is not None else 'none'
        changes.append(('Write', record, (prior+'\n').encode()))
    if current != payload:
        changes.append(('Write',dll,payload))
    print(GUIDE)
    return changes
