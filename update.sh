# Sourced by the POSIX shell installer.
fetch() {
    curl -fsSL --proto '=https' --proto-redir '=https' --max-time 120 "$1" -o "$2"
}
# Both Info-ZIP and BusyBox document -p (extract a named member to stdout).
supports_zip_pipe() {
    "$@" -h 2>&1 | grep -Eq '^[[:space:]]*-p[[:space:]]|Usage: unzip \[-[a-zA-Z]*p[a-zA-Z]*\]'
}
select_zip_reader() {
    if command -v unzip >/dev/null 2>&1 && supports_zip_pipe unzip; then
        zip_reader=unzip
    elif command -v busybox >/dev/null 2>&1 && supports_zip_pipe busybox unzip; then
        zip_reader=busybox
    else
        die 'A ZIP extractor with -p support is required. Install unzip or BusyBox with its unzip applet. Alternatively, from this installer directory run: python3 ./install.py --menu and choose 7. The release ZIP has not been downloaded.'
    fi
}
zip_member() {
    if [ "$zip_reader" = busybox ]; then busybox unzip -p "$1" "$2"
    else unzip -p "$1" "$2"; fi
}
update_checkout() {
    changes=$(git -C "$base" status --porcelain --untracked-files=normal)
    [ -z "$changes" ] || die 'Local changes found. Commit or stash them before updating the clone.'
    branch=$(git -C "$base" symbolic-ref --quiet --short HEAD || :)
    case $branch in main|'') :;; *) die 'Switch to main before updating this clone.';; esac
    git -C "$base" fetch --no-tags origin refs/heads/main:refs/remotes/origin/main
    git -C "$base" merge-base --is-ancestor "$commit" refs/remotes/origin/main || die 'The checked commit is no longer on main. Check again.'
    git -C "$base" merge-base --is-ancestor HEAD "$commit" || die 'This checkout cannot fast-forward to the checked version.'
    if git -C "$base" show-ref --verify --quiet refs/heads/main; then
        git -C "$base" merge-base --is-ancestor refs/heads/main "$commit" || die 'Local main cannot fast-forward to the checked version.'
    fi
    versions=$(git -C "$base" show "$commit:version.txt")
    [ "$versions" = "$build $version $installer" ] || die 'Checked commit does not match the published versions.'
    git -C "$base" show "$commit:SHA256SUMS" > "$work/git-sums"
    found_dll=no; found_js=no
    while read -r digest name; do
        case $name in ''|[!a-zA-Z0-9]*|*[!a-zA-Z0-9._-]*) die 'Invalid payload checksum manifest.';; esac
        git -C "$base" show "$commit:$name" > "$work/git-payload"
        [ "$(hash "$work/git-payload")" = "$digest" ] || die "Release payload checksum mismatch: $name"
        case $name in MKVRemux.dll) [ "$digest" = "$dllhash" ] || die 'Published DLL checksum mismatch.'; found_dll=yes;; *.js) found_js=yes;; esac
    done < "$work/git-sums"
    [ "$found_dll:$found_js" = yes:yes ] || die 'Missing release payload checksum.'
    if git -C "$base" show-ref --verify --quiet refs/heads/main; then
        git -C "$base" checkout --no-overwrite-ignore main
        git -C "$base" merge --ff-only --no-overwrite-ignore "$commit"
    else
        git -C "$base" checkout --no-overwrite-ignore -b main "$commit"
    fi
    if ! git -C "$base" config --get-all remote.origin.fetch | grep -Fxq -e '+refs/heads/*:refs/remotes/origin/*' -e '+refs/heads/main:refs/remotes/origin/main'; then
        git -C "$base" remote set-branches --add origin main
    fi
    git -C "$base" config branch.main.remote origin
    git -C "$base" config branch.main.merge refs/heads/main
    folder=$base
    echo "Verified Git main commit $commit in $folder"
}
unpack_release() {
    fetch "$root/MKVRemux-linux.zip" "$work/update.zip"
    [ "$(hash "$work/update.zip")" = "$checksum" ] || die 'Release archive checksum mismatch.'
    # Use the verified archive's flat file list. BusyBox does not implement unzip -Z1.
    zip_member "$work/update.zip" release-files.txt > "$work/members" || die 'Cannot read the release file list.'
    awk '!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/ || seen[$0]++ {bad=1}
         END {exit (bad || !seen["install.sh"] || !seen["install.py"])}' "$work/members" || die 'Invalid release file list.'
    mkdir "$work/unpacked"
    while IFS= read -r name; do
        zip_member "$work/update.zip" "$name" > "$work/unpacked/$name" || die "Cannot extract $name."
    done < "$work/members"
    folder=$(mktemp -d "$(dirname "$base")/MKVRemux-release-XXXXXXXX")
    cp -R "$work/unpacked/." "$folder/"
    echo "Verified release directory: $folder"
}

release_update() {
    curl -fsSL --proto '=https' --proto-redir '=https' --max-time 120 -H 'Accept: application/vnd.github.sha' \
        https://api.github.com/repos/damyanov/emby-mkvremux/commits/main -o "$work/main" || die 'Could not resolve main on GitHub.'
    commit=$(cat "$work/main")
    [ "${#commit}" = 40 ] && printf '%s\n' "$commit" | grep -Eq '^[0-9a-f]{40}$' || die 'Invalid main commit.'
    root=https://raw.githubusercontent.com/damyanov/emby-mkvremux/$commit/stable
    fetch "$root/release-info.txt" "$work/info" || die 'Could not read the stable version from the checked commit.'
    awk 'END { exit NR!=6 }' "$work/info" || die 'Invalid release information.'
    { read -r build; read -r version; read -r installer; read -r checksum; read -r dllhash; IFS= read -r notes; } < "$work/info"
    printf '%s\n' "$build" | grep -Eq '^[1-9][0-9]{0,8}$' || die 'Invalid release number.'
    for v in "$version" "$installer"; do printf '%s\n' "$v" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || die 'Invalid release version.'; done
    for v in "$checksum" "$dllhash"; do printf '%s\n' "$v" | grep -Eq '^[0-9a-f]{64}$' || die 'Invalid release digest.'; done
    read -r sequence bundled setup < "$base/version.txt"
    installed='missing or location unset'; localhash=
    if [ -n "$plugins" ] && [ -f "$plugins/$dllname" ]; then
        localhash=$(hash "$plugins/$dllname")
        if [ "$localhash" = "$dllhash" ]; then installed=$version
        elif [ "$localhash" = "$(hash "$base/$dllname")" ]; then installed=$bundled
        else installed='unrecognized build'; fi
    fi
    printf 'Installed plugin: %s. Latest plugin: %s. Installer: %s (latest %s).\n%s\n' "$installed" "$version" "$setup" "$installer" "$notes"
    if [ "$build" -lt "$sequence" ]; then echo 'Local installer is newer.'; return; fi
    if [ "$build" = "$sequence" ] && [ "$localhash" = "$dllhash" ]; then echo 'Up to date.'; return; fi
    if [ "$localhash" = "$dllhash" ]; then echo 'Installer update available.'; else echo 'Installation or update available.'; fi
    [ "$1" = install-update ] || return 0
    [ -n "$plugins" ] && { [ "$integration" = violentmonkey ] || [ -n "$web" ]; } || die 'Select both Emby directories first.'
    clone=no
    if [ -e "$base/.git" ]; then
        command -v git >/dev/null 2>&1 || die 'Git is required to update this clone.'
        clone=yes
        prompt='Fetch and check out the stable Git release?'
    else
        select_zip_reader
        prompt='Download this release?'
    fi
    paths
    printf '%s [y/N] ' "$prompt"; read -r answer
    case $answer in y|Y|Yes|yes|YES) :;; *) echo 'Canceled.';return;; esac
    if [ "$clone" = yes ]; then update_checkout; else unpack_release; fi
    if [ "$localhash" != "$dllhash" ]; then
        printf 'Stop Emby before proceeding. Install release? [y/N] '; read -r answer
        case $answer in y|Y|Yes|yes|YES) set -- --install --integration "$integration" --plugins "$plugins"; if [ -n "$web" ]; then set -- "$@" --web "$web"; fi; sh "$folder/install.sh" "$@";; *) echo 'Installation canceled.'; return;; esac
    fi
    echo "Use the installer in $folder for future updates and rollback."
}
