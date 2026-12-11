using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace MKVRemux;

public class DashboardStatus {
    public string Message {get;set;}
    public string Command {get;set;}
    public string[] Files {get;set;} = Array.Empty<string>();
    public string Fingerprint {get;set;}
    public bool CanRebuild {get;set;}
}

internal static class DashboardIntegration {
    const string Tag = "<script src=\"" + PluginUpdates.Asset + "\" defer></script>";
    static readonly UTF8Encoding Utf8 = new(false,true);
    // Consume comments and whole scripts so literal markup inside them is never edited.
    static readonly Regex Tokens = new("""<!--.*?(?:-->|$)|<script\b(?<attrs>(?:[^>"']|"[^"]*"|'[^']*')*)>(?<body>.*?)</script\s*>|</body\s*>""",
        RegexOptions.IgnoreCase | RegexOptions.Singleline,TimeSpan.FromSeconds(2));
    static readonly Regex Attributes = new("""\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?""");
    static readonly Regex LocalScript = new(@"^(?:\./)?(mkvremux-[0-9]+\.[0-9]+\.[0-9]+\.js)(?:[?#].*)?$");
    internal static string FindWeb(string system)=>new[]{Path.Combine(system,"dashboard-ui"),Path.Combine(AppContext.BaseDirectory,"dashboard-ui"),
        Path.Combine(system,"system","dashboard-ui")}.FirstOrDefault(p=>File.Exists(Path.Combine(p,"index.html")));
    static string Hash(byte[] bytes)=>Convert.ToHexString(SHA256.HashData(bytes));
    static string Quote(string s)=>"'"+s.Replace("'","'\\''")+"'";
    static (string html,int count,bool current) Analyze(string html) {
        var count=0;bool current=false;
        var clean=Tokens.Replace(html,m=>{
            if(!m.Groups["attrs"].Success || m.Groups["body"].Value.Trim().Length!=0)return m.Value;
            var src=Attributes.Matches(m.Groups["attrs"].Value).FirstOrDefault(a=>a.Groups[1].Value.Equals("src",StringComparison.OrdinalIgnoreCase));
            if(src==null)return m.Value;
            var name=LocalScript.Match(string.Concat(src.Groups[2].Value,src.Groups[3].Value,src.Groups[4].Value));
            if(!name.Success)return m.Value;
            count++;current=name.Groups[1].Value==PluginUpdates.Asset;
            return "";
        });
        if(count==1&&current)return (html,count,true);
        var ends=Tokens.Matches(clean).Where(m=>m.Value.StartsWith("</body",StringComparison.OrdinalIgnoreCase)).ToArray();
        return (ends.Length==1?clean.Insert(ends[0].Index,Tag+(html.Contains("\r\n")?"\r\n":"\n")):null,count,false);
    }

    internal static bool Registered(string html)=>Analyze(html).current;

    internal static DashboardStatus Check(string plugins,string system,byte[] script,string approved=null) {
        var browser=File.Exists(Path.Combine(plugins,"MKVRemux.violentmonkey.previous"));
        var web=FindWeb(system);
        var status=new DashboardStatus();
        if(!browser)status.Command=OperatingSystem.IsWindows()?"See the manual dashboard installation in INSTALL.md.":
            "sudo sh ./install.sh --repair --integration web --plugins "+Quote(plugins)+(web==null?"":" --web "+Quote(web));
        if(web==null){status.Message=browser?"Violentmonkey mode. Dashboard index could not be inspected.":"Dashboard directory could not be located.";return status;}
        var index=Path.Combine(web,"index.html");
        var asset=Path.Combine(web,PluginUpdates.Asset);
        try {
            if(new FileInfo(index).LinkTarget!=null)throw new IOException("Dashboard index is a symbolic link.");
            var original=File.ReadAllBytes(index);
            var plan=Analyze(Utf8.GetString(original));
            if(browser){status.Message="Violentmonkey mode. "+(plan.count==0?"No dashboard loader detected.":"Dashboard loader also detected. Both loaders share one Remux interface.");return status;}
            if(new FileInfo(asset).LinkTarget!=null || Directory.Exists(asset))throw new IOException("Unexpected dashboard asset type.");
            var existing=File.Exists(asset)?File.ReadAllBytes(asset):null;
            bool assetOk=existing!=null&&existing.SequenceEqual(script);
            bool htmlOk=plan.current;
            if(htmlOk&&assetOk){status.Message="Dashboard integration is ready.";status.Command=null;return status;}
            if(plan.html==null)throw new IOException("Unexpected dashboard layout. Could not locate a unique closing body tag.");
            status.Files=new[]{htmlOk?null:index,assetOk?null:asset}.Where(p=>p!=null).ToArray();
            status.Fingerprint=Hash(Utf8.GetBytes(index+"\n"+Hash(original)+"\n"+(existing==null?"missing":Hash(existing))));
            status.Message=string.Join(" ",new[]{htmlOk?null:plan.count==0?"Dashboard loader is missing.":"Dashboard loaders need repair ("+plan.count+" found).",
                assetOk?null:existing==null?"Dashboard script is missing.":"Dashboard script differs from the installed plugin."}.Where(s=>s!=null));
            if(approved!=null&&approved!=status.Fingerprint)throw new IOException("Dashboard changed since the preview. Check again.");
            foreach(var dir in new[]{plugins,web}){
                using var probe=new FileStream(Path.Combine(dir,".mkvremux-check-"+Guid.NewGuid().ToString("N")),FileMode.CreateNew,FileAccess.Write,FileShare.None,1,FileOptions.DeleteOnClose);
            }
            if(approved==null){status.CanRebuild=true;return status;}
            var backup=Path.Combine(plugins,"MKVRemux.dashboard-before-repair-"+Guid.NewGuid().ToString("N")+".html.bak");
            File.Copy(index,backup,false);
            if(!assetOk){
                if(existing!=null)PluginUpdates.ReplaceFiles(new[]{asset},new[]{script});
                else {
                    var temp=asset+"."+Guid.NewGuid().ToString("N")+".new";
                    try{File.WriteAllBytes(temp,script);File.Move(temp,asset);}finally{File.Delete(temp);}
                }
            }
            if(!htmlOk){
                if(!File.ReadAllBytes(index).SequenceEqual(original))throw new IOException("Dashboard index changed during repair. Check again.");
                PluginUpdates.ReplaceFiles(new[]{index},new[]{Utf8.GetBytes(plan.html)});
            }
            status.Message="Dashboard integration rebuilt. Index backup: "+backup;
            status.Command=null;
        }catch(Exception e) when(e is IOException or UnauthorizedAccessException or DecoderFallbackException or RegexMatchTimeoutException){
            if(approved!=null)throw;
            status.Message="Dashboard check: "+e.Message;
        }
        return status;
    }
}
