#!/usr/bin/env python3
"""MKVRemux setup for an Emby server-hosted dashboard."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shlex
import sys
import tempfile
import uuid
import subprocess
import update
import browser_install
from emby_paths import discover, choose

base = Path(__file__).resolve().parent
dll_name = 'MKVRemux.dll'
asset_name = 'mkvremux-2.4.0.js'
tag = b'<script src="mkvremux-2.4.0.js" defer></script>'
older_tags = [tag.replace(b'2.4.0', v) for v in (b'2.3.0', b'2.2.0', b'2.1.0', b'2.0.0')]

def atomic(path, content, mode=0o644):
    with tempfile.NamedTemporaryFile(dir=str(path.parent), prefix='.mkvremux-',delete=False) as out:
        temp = Path(out.name)
        try:
            out.write(content); out.flush(); os.fsync(out.fileno())
            if path.exists():
                st=path.stat()
                if hasattr(os,'geteuid') and os.geteuid()==0:
                    os.fchown(out.fileno(), st.st_uid, st.st_gid)
                mode=st.st_mode & 0o777
            os.chmod(temp,mode)
        except BaseException:
            temp.unlink()
            raise
    try:
        os.replace(temp,path)
    finally:
        if temp.exists(): temp.unlink()
def digest(data): return hashlib.sha256(data).hexdigest()


def payload():
    expected = json.loads((base/'package.json').read_text())['sha256']
    files = {name: (base/name).read_bytes() for name in (dll_name, asset_name)}
    for name, data in files.items():
        if digest(data) != expected[name]:
            raise ValueError('Package hash mismatch: ' + name)
    return files


def index_content(web):
    data = (web/'index.html').read_bytes()
    if data.count(b'</body>') != 1:
        raise ValueError('Unexpected dashboard index format: ' + str(web/'index.html'))
    return data


def details(plugins, web, files, browser=False):
    for directory, name in ((plugins, dll_name), (web, asset_name)):
        if browser and name == asset_name:
            continue
        if directory is None:
            print(name + ': select its directory first')
            continue
        path = directory/name
        state = 'missing' if not path.is_file() else (
            'matches package' if path.read_bytes() == files[name] else 'different contents')
        print('{}: {}'.format(path, state))
    if browser:
        print(browser_install.GUIDE)
    elif web is not None:
        data = index_content(web)
        active, earlier = data.count(tag), sum(data.count(t) for t in older_tags)
        if active == 1 and not earlier:
            print('Dashboard script tag: ready')
        elif not active and not earlier:
            print('Dashboard script tag: missing. The dashboard cannot load the Remux button.')
        else:
            print('Dashboard script tag: needs repair ({} current, {} earlier).'.format(active, earlier))
    if plugins is not None:
        print('Installer rollback record: ' + ('present' if
              (plugins/(browser_install.RECORD if browser else 'MKVRemux.installation-2.4.0.json')).is_file() else 'absent'))


def plan(action, plugins, web, files):
    dll, asset = plugins/dll_name, web/asset_name
    backup = plugins/'MKVRemux.before-2.4.0.bak'
    record = plugins/'MKVRemux.installation-2.4.0.json'
    asset_backup = plugins/'MKVRemux.web-before-2.4.0.bak'
    index = web/'index.html'
    original = index_content(web)
    changes = []

    def write(path, data):
        if not path.is_file() or path.read_bytes() != data:
            changes.append(('Write', path, data))

    def remove(path):
        if path.exists():
            changes.append(('Remove', path, None))

    if action == 'remove':
        if not record.is_file():
            raise ValueError('No installer rollback record. For a manual installation, follow INSTALL.md.')
        state = json.loads(record.read_text())
        if dll.exists() and dll.read_bytes() != files[dll_name] and digest(dll.read_bytes()) != state['previous']:
            raise ValueError('Another DLL is installed. Check its version before rolling back.')
        if state['previous'] and (not backup.is_file() or digest(backup.read_bytes()) != state['previous']):
            raise ValueError('The previous DLL backup is missing or changed.')
        if state.get('prior_tag'):
            restored = original.replace(tag, state['prior_tag'].encode())
        else:
            restored = original.replace(tag+b'\n', b'').replace(tag, b'')
        write(index, restored)
        if state['previous']:
            write(dll, backup.read_bytes())
        else:
            remove(dll)
        if state.get('previous_asset'):
            if not asset_backup.is_file() or digest(asset_backup.read_bytes()) != state['previous_asset']:
                raise ValueError('The previous JavaScript backup is missing or changed.')
            write(asset, asset_backup.read_bytes())
        else:
            remove(asset)
        remove(record)
        if state.get('previous_asset'):
            remove(asset_backup)
        remove(backup)
        return changes

    prior = next((t for t in older_tags if t in original), None)
    if action == 'repair':
        if not dll.is_file() or dll.read_bytes() != files[dll_name]:
            raise ValueError('Web repair requires the matching 2.4.10 DLL. Check directories or use Install or upgrade.')
    elif not record.exists():
        previous = dll.read_bytes() if dll.exists() else None
        if backup.exists() and previous != backup.read_bytes():
            raise ValueError('Existing rollback backup needs review: ' + str(backup))
        if previous is not None:
            write(backup, previous)
        previous_asset = asset.read_bytes() if asset.is_file() else None
        if asset_backup.exists() and asset_backup.read_bytes() != previous_asset:
            raise ValueError('Existing JavaScript backup needs review: ' + str(asset_backup))
        if previous_asset is not None:
            write(asset_backup, previous_asset)
        state = {'previous_asset': digest(previous_asset) if previous_asset is not None else None,
                 'previous': digest(previous) if previous is not None else None,
                 'prior_tag': tag.decode() if tag in original else (prior.decode() if prior else None)}
        write(record, json.dumps(state).encode())
    if action == 'install':
        write(dll, files[dll_name])
    updated = original
    for old in older_tags:
        updated = updated.replace(old, b'')
    if updated.count(tag) != 1:
        updated = updated.replace(tag, b'').replace(b'</body>', tag+b'\n</body>')
    # Keep the original position and formatting when upgrading a single older tag.
    if prior and original.count(prior) == 1 and sum(original.count(t) for t in older_tags+[tag]) == 1:
        updated = original.replace(prior, tag)
    write(asset, files[asset_name])
    write(index, updated)
    if action == 'repair' and changes:
        path = plugins/('MKVRemux.dashboard-before-repair-' + uuid.uuid4().hex + '.html.bak')
        changes.insert(0, ('Back up current index to', path, original))
    return changes


def execute(action, dirs, files, prompt, browser=False):
    lock = dirs['plugins']/'.MKVRemux.setup.lock'
    try:
        lock.mkdir()
    except PermissionError as error:
        raise ValueError('Permission denied creating {}. From the extracted folder run: sudo python3 ./install.py'.format(lock)) from error
    applied = []
    try:
        directory = dirs['plugins']
        old_browser = (directory/browser_install.RECORD).exists()
        old_web = (directory/'MKVRemux.installation-2.4.0.json').exists()
        switching = old_web if browser else old_browser
        if switching:
            if action != 'install':
                raise ValueError('Choose Install to switch integration modes.')
            if not old_browser and not dirs['web']:
                raise ValueError('Select the existing dashboard directory to remove the previous integration.')
            print('Switching integration first rolls back the previous installation, including its dashboard changes if applicable.')
            if input('Stop Emby. Roll back the previous integration and continue? [y/N] ').strip().lower() not in ('y','yes'):
                print('Canceled.'); return
            rollback = browser_install.plan('remove', directory, files[dll_name]) if old_browser else plan('remove', directory, dirs['web'], files)
            for verb, path, content in rollback:
                if content is None:
                    path.unlink()
                else:
                    atomic(path, content)
                applied.append(path)
                print('Completed: ' + str(path))
        details(directory, dirs['web'], files, browser)
        changes = browser_install.plan(action, directory, files[dll_name]) if browser else plan(action, directory, dirs['web'], files)
        if not changes:
            print('Installation healthy. No repair needed.' if action == 'repair' else 'Already up to date. No files changed.')
            return
        print('Planned changes for {}:'.format(action))
        for verb, path, _ in changes:
            print('  {} {}'.format(verb, path))
            if path.is_dir():
                raise ValueError('Expected a file: ' + str(path))
        if prompt and not switching and input('Stop Emby before proceeding. Apply {}? [y/N] '.format(action)).strip().lower() not in ('y', 'yes'):
            print('Canceled. No files changed.')
            return
        for verb, path, content in changes:
            if content is None:
                path.unlink()
            else:
                atomic(path, content)
            applied.append(path)
            print('Completed: ' + str(path))
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        raise ValueError('Failed during {}. {}. Completed file changes: {}. Check the message and retry or roll back.'.format(action, error, len(applied))) from error
    finally:
        lock.rmdir()
    print({'install':'Installation complete.', 'repair':'Browser integration checked.' if browser else 'Dashboard repaired.', 'remove':'Rollback complete.'}[action])
    print('Start Emby and hard-reload the server-hosted dashboard.')


def select_directory(name, found, current):
    print('\nSelect {} directory'.format(name))
    for n, path in enumerate(found, 1):
        print('  {}. {}'.format(n, path))
    while True:
        reply = input('Number or absolute path (Enter to keep {}): '.format(current or 'unset')).strip()
        if not reply:
            return current
        if reply.isdigit() and 1 <= int(reply) <= len(found):
            return found[int(reply)-1]
        path = Path(reply).expanduser()
        if path.is_absolute():
            try:
                return choose(path, [], '--'+name)
            except ValueError as error:
                print(error)
        else:
            print('Enter a listed number or an absolute path.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--plugins', type=Path)
    parser.add_argument('--web', type=Path)
    parser.add_argument('--integration', choices=('web','violentmonkey'))
    modes = parser.add_mutually_exclusive_group()
    for mode in ('menu','install','check','repair','remove','check-update','install-update'):
        modes.add_argument('--'+mode, dest='action', action='store_const', const=mode)
    args = parser.parse_args()
    action = args.action or ('install' if args.plugins or args.web else 'menu')
    files = payload()
    candidates, _ = discover(include_web=False)
    matches = {'plugins': candidates, 'web': []}
    dirs = {'plugins': None, 'web': None}
    try:
        dirs['plugins'] = choose(args.plugins,candidates,'--plugins')
    except ValueError as error:
        print(error)
    def selected():
        if args.integration:
            return args.integration
        return 'violentmonkey' if dirs['plugins'] and (dirs['plugins']/browser_install.RECORD).is_file() else 'web'

    if selected() == 'web' or args.web or (dirs['plugins'] and (dirs['plugins']/'MKVRemux.installation-2.4.0.json').is_file()):
        matches['web'] = discover()[1]
        try:
            dirs['web'] = choose(args.web,matches['web'],'--web')
        except ValueError as error:
            print(error)
    def ready():
        return dirs['plugins'] and (selected() == 'violentmonkey' or dirs['web'])

    if action in ('check-update','install-update'):
        update.run(action == 'install-update', dirs['plugins'], dirs['web'], selected()); return
    if action != 'menu':
        if not ready():
            parser.error('Supply the missing or ambiguous locations using --plugins or --web.')
        for name,path in dirs.items():
            print('{}: {}'.format(name,path))
        if action == 'check':
            details(dirs['plugins'], dirs['web'], files, selected() == 'violentmonkey')
            if selected() == 'violentmonkey':
                print('Package hashes and plugin path verified.'); return
            print('Package hashes and paths verified. After stopping Emby, run:')
            print('  python3 install.py --install --plugins {} --web {}'.format(
                shlex.quote(str(dirs['plugins'])), shlex.quote(str(dirs['web']))))
        else:
            execute(action, dirs, files, False, selected() == 'violentmonkey')
        return
    while True:
        print('\nMKVRemux 2.4.10 setup — built for Emby Server 4.10.2.0')
        for name,path in dirs.items():
            print('{}: {}'.format(name,path or 'select a directory'))
        print('Integration: ' + selected())
        print('1. Check installation status\n2. Select Emby directories\n3. Install or upgrade'
              '\n4. Repair the Remux button\n5. Roll back or uninstall\n6. Check for updates\n7. Install update\n8. Select integration mode\n0. Exit')
        choice = input('Choice: ').strip()
        if choice == '0':
            return
        try:
            if choice == '1':
                details(dirs['plugins'], dirs['web'], files, selected() == 'violentmonkey')
            elif choice == '8':
                reply = input('1. Emby Web (dashboard index)  2. Violentmonkey (DLL only). Choice: ').strip()
                if reply in ('1','2'):
                    args.integration = 'web' if reply == '1' else 'violentmonkey'
            elif choice in ('6','7'):
                update.run(choice == '7', dirs['plugins'], dirs['web'], selected())
            elif choice == '2':
                for name in (('plugins',) if selected() == 'violentmonkey' and not (dirs['plugins'] and (dirs['plugins']/'MKVRemux.installation-2.4.0.json').exists()) else dirs):
                    dirs[name] = select_directory(name, matches[name], dirs[name])
            elif choice in ('3','4','5'):
                if not ready():
                    print('Select both directories with option 2 first.')
                    continue
                execute({'3':'install','4':'repair','5':'remove'}[choice], dirs, files, True, selected() == 'violentmonkey')
            else:
                print('Choose a number from 0 to 8.')
        except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
            print('Setup: {}'.format(error))
        if choice in ('1','3','4','5','6','7'):
            input('Press Enter to return to the menu. ')


if __name__ == '__main__':
    try:
        main()
    except (EOFError, KeyboardInterrupt):
        print('\nSetup closed.')
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
        sys.exit('Setup: {}'.format(error))
