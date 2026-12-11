# Byte-preserving edit of known MKVRemux tags in the installed dashboard.
function tag(v) { return "<script src=\"mkvremux-" v ".js\" defer></script>" }
function count(s, part,    n,p) {
    while ((p=index(s,part))) { n++; s=substr(s,p+length(part)) }
    return n+0
}
function replace(s, part, value,    out,p) {
    while ((p=index(s,part))) { out=out substr(s,1,p-1) value; s=substr(s,p+length(part)) }
    return out s
}
{ data=data (NR>1?"\n":"") $0 }
END {
    data=substr(data,1,length(data)-1)
    if (count(data,"</body>")!=1) { print "Unexpected dashboard index format." > "/dev/stderr"; exit 1 }
    current=tag("2.4.0"); active=count(data,current)
    for (i=3;i>=0;i--) {
        v="2." i ".0"; n=count(data,tag(v)); old+=n
        if(n && !first)first=v
    }
    if(mode=="status") {if(active==1 && !old) print "Dashboard script tag: ready"; else if(!active && !old) print "Dashboard script tag: missing. The dashboard cannot load the Remux button."; else printf "Dashboard script tag: needs repair (%d current, %d earlier).\n",active,old; exit}
    if(mode=="prior") {print active?"2.4.0":first?first:"none";exit}
    if(mode=="remove") {
        if(prior=="none"){data=replace(data,current "\n",""); data=replace(data,current,"")}
        else data=replace(data,current,tag(prior))
    } else if(old==1 && !active) data=replace(data,tag(first),current)
    else {
        for(i=3;i>=0;i--)data=replace(data,tag("2." i ".0"),"")
        if(active!=1) data=replace(replace(data,current,""),"</body>",current "\n</body>")
    }
    printf "%s", data
}
