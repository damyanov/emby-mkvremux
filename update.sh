# Sourced by the POSIX shell installer.
fetch() {
    curl -fsSL --proto '=https' --proto-redir '=https' --max-time 120 "$1" -o "$2"
}
release_update() {
    root=https://github.com/damyanov/emby-mkvremux/releases
    fetch "$root/latest/download/release-info.txt" "$work/info" || die 'Check curl and network access to GitHub Releases.'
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
    paths
    printf 'Download this release? [y/N] '; read -r answer
    case $answer in y|Y|Yes|yes|YES) :;; *) echo 'Canceled.';return;; esac
    fetch "$root/download/v$version-r$build/MKVRemux-linux.zip" "$work/update.zip"
    [ "$(hash "$work/update.zip")" = "$checksum" ] || die 'Release archive checksum mismatch.'
    folder=$(mktemp -d "$(dirname "$base")/MKVRemux-release-XXXXXXXX")
    echo "Verified release directory: $folder"
    unzip -Z1 "$work/update.zip" > "$work/members"
    while IFS= read -r name; do
        case $name in ''|[!a-zA-Z0-9]*|*[!a-zA-Z0-9._-]*) die 'Unexpected archive member.';; esac
        unzip -p "$work/update.zip" "$name" > "$folder/$name"
    done < "$work/members"
    if [ "$localhash" != "$dllhash" ]; then
        printf 'Stop Emby before proceeding. Install release? [y/N] '; read -r answer
        case $answer in y|Y|Yes|yes|YES) set -- --install --integration "$integration" --plugins "$plugins"; if [ -n "$web" ]; then set -- "$@" --web "$web"; fi; sh "$folder/install.sh" "$@";; *) echo 'Installation canceled.'; return;; esac
    fi
    echo "Use the installer in $folder for future updates and rollback."
}
