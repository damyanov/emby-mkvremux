# Uses the common installer's atomic writer and operation lock.
browser_plan() {
    n=0
    dll=$plugins/$dllname
    record=$plugins/MKVRemux.violentmonkey.previous
    bak=$plugins/MKVRemux.violentmonkey.bak
    if [ "$action" = remove ]; then
        [ -f "$record" ] || die 'No Violentmonkey installation record.'
        prior=$(cat "$record")
        if [ "$prior" != none ]; then
            [ -f "$bak" ] && [ "$(hash "$bak")" = "$prior" ] || die 'Previous DLL backup missing or changed.'
        fi
        if [ -f "$dll" ] && ! cmp -s "$dll" "$base/$dllname"; then
            [ "$(hash "$dll")" = "$prior" ] || die 'A different DLL is installed.'
        fi
        if [ "$prior" = none ]; then remove_if_present "$dll"; else write_if_changed "$dll" "$bak"; fi
        remove_if_present "$record"
        if [ "$prior" != none ]; then remove_if_present "$bak"; fi
        return
    fi
    if [ ! -f "$record" ]; then
        [ "$action" = install ] || die 'Install the DLL first.'
        if [ -e "$bak" ]; then cmp -s "$bak" "$dll" || die 'Existing DLL backup needs review.'; fi
        prior=none
        if [ -f "$dll" ]; then prior=$(hash "$dll");write_if_changed "$bak" "$dll"; fi
        printf '%s\n' "$prior" > "$work/prior"
        schedule "$record" "$work/prior"
    fi
    write_if_changed "$dll" "$base/$dllname"
    echo 'Install MKVRemux.user.js in Violentmonkey in each browser that needs the Remux button.'
}
