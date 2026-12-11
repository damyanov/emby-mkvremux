# Read the bounded JSON schema used by all MKVRemux 2.4.0 installers.
function trim() {sub(/^[[:space:]]+/,"",s)}
function take(c){trim();if(substr(s,1,1)!=c)return 0;s=substr(s,2);return 1}
function stringval(   val){trim();if(!match(s,/^"([^"\\]|\\.)*"/))return "";val=substr(s,2,RLENGTH-2);s=substr(s,RLENGTH+1);return val}
function fail(){exit 1}
{ s=s $0 "\n" }
END {
    if(!take("{"))fail()
    do {
        key=stringval()
        if(key!~/^(previous|previous_asset|prior_tag)$/ || seen[key]++ || !take(":"))fail()
        trim()
        if(substr(s,1,4)=="null"){s=substr(s,5);v="null"}
        else {
            v=stringval()
            if(key=="prior_tag"){
                if(v!~/^<script src=\\"mkvremux-2\.[0-4]\.0\.js\\" defer><\/script>$/)fail()
                sub(/^.*mkvremux-/,"",v);sub(/\.js.*$/,"",v)
            }else if(length(v)!=64 || v!~/^[0-9a-f]+$/)fail()
        }
        values[key]=v
    }while(take(","))
    if(!take("}"))fail();trim();if(s!="" || !seen["previous"])fail()
    print values["previous"]
    print seen["previous_asset"]?values["previous_asset"]:"null"
    print seen["prior_tag"] && values["prior_tag"]!="null"?values["prior_tag"]:"none"
}
