using System.IO.Compression;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace MKVRemux;

public class UpdateInfo {
    public string Installed {get;set;}
    public string Latest {get;set;}
    public string Installer {get;set;}
    public string Release {get;set;}
    public string Checksum {get;set;}
    public string Notes {get;set;}
    public string Message {get;set;}
    public string Integration {get;set;}
    public string[] Files {get;set;}
    public string Command {get;set;}
    public bool NeedsInstaller {get;set;}
    public bool CanInstall {get;set;}
    public bool RestartRequired {get;set;}
}

internal record StableRelease(int Build,Version Plugin,string Installer,string ZipHash,string DllHash,string Notes) {
    internal string Commit {get;init;}
    internal static StableRelease Parse(string text) {
        var lines=text.TrimEnd('\r','\n').Replace("\r\n","\n").Split('\n');
        if(lines.Length!=6 || !Regex.IsMatch(lines[0],@"^[1-9][0-9]{0,8}$") ||
           !lines.Skip(1).Take(2).All(x=>Regex.IsMatch(x,@"^[0-9]+\.[0-9]+\.[0-9]+$")) ||
           !lines.Skip(3).Take(2).All(x=>Regex.IsMatch(x,"^[0-9a-f]{64}$")))
            throw new InvalidDataException("Invalid GitHub release information.");
        return new(int.Parse(lines[0]),Version.Parse(lines[1]),lines[2],lines[3],lines[4],lines[5]);
    }
}

internal static class PluginUpdates {
    internal const string Asset="mkvremux-2.4.0.js";
    const string Root="https://raw.githubusercontent.com/damyanov/emby-mkvremux/";
    const int MaxPackage=32*1024*1024;
    static readonly HttpClient Http=new(){Timeout=TimeSpan.FromSeconds(90),MaxResponseContentBufferSize=MaxPackage};
    internal static async Task<StableRelease> Latest() {
        using var request=new HttpRequestMessage(HttpMethod.Get,"https://api.github.com/repos/damyanov/emby-mkvremux/commits/main");
        request.Headers.UserAgent.ParseAdd("MKVRemux");
        request.Headers.Accept.ParseAdd("application/vnd.github.sha");
        using var response=await Http.SendAsync(request);
        response.EnsureSuccessStatusCode();
        var commit=(await response.Content.ReadAsStringAsync()).Trim();
        if(!Regex.IsMatch(commit,@"\A[0-9a-f]{40}\z"))throw new InvalidDataException("Invalid main commit.");
        var metadata=await Http.GetStringAsync(Root+commit+"/stable/release-info.txt");
        return StableRelease.Parse(metadata) with {Commit=commit};
    }
    internal static Task<byte[]> Download(StableRelease release)=>Http.GetByteArrayAsync(Root+release.Commit+"/stable/MKVRemux-linux.zip");
    static string Hash(byte[] bytes)=>Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
    static byte[] Member(ZipArchive zip,string name,int limit) {
        var entry=zip.Entries.SingleOrDefault(e=>e.FullName==name)??throw new InvalidDataException("Missing release file: "+name);
        if(entry.Length<=0||entry.Length>limit)throw new InvalidDataException("Invalid size for "+name);
        using var stream=entry.Open();
        var data=new byte[(int)entry.Length];stream.ReadExactly(data);
        if(stream.ReadByte()!=-1)throw new InvalidDataException("Invalid ZIP member length.");
        return data;
    }
    internal static byte[][] Payload(StableRelease release,byte[] archive,bool web) {
        if(Hash(archive)!=release.ZipHash)throw new InvalidDataException("Release ZIP checksum mismatch.");
        using var zip=new ZipArchive(new MemoryStream(archive));
        using var meta=JsonDocument.Parse(Member(zip,"package.json",65536));
        var root=meta.RootElement;
        if(root.GetProperty("version").GetString()!=release.Plugin.ToString())throw new InvalidDataException("Release version mismatch.");
        var hashes=root.GetProperty("sha256");
        var dll=Member(zip,"MKVRemux.dll",MaxPackage);
        if(Hash(dll)!=release.DllHash||release.DllHash!=hashes.GetProperty("MKVRemux.dll").GetString())throw new InvalidDataException("Plugin checksum mismatch.");
        if(!web)return new[]{dll};
        if(root.GetProperty("dashboard").GetString()!=Asset)throw new InvalidDataException("The new release changes dashboard integration. Use the installer.");
        var js=Member(zip,Asset,MaxPackage);
        if(Hash(js)!=hashes.GetProperty(Asset).GetString())throw new InvalidDataException("Dashboard checksum mismatch.");
        return new[]{dll,js};
    }
    static string Quote(string path)=>"'"+path.Replace("'","'\\''")+"'";
    static void CheckTarget(string path) {
        var file=new FileInfo(path);
        if(!file.Exists||file.LinkTarget!=null)throw new IOException("Expected an installed regular file: "+path);
        var probe=Path.Combine(file.DirectoryName,".mkvremux-probe-"+Guid.NewGuid().ToString("N"));
        try {
            using var stream=new FileStream(probe,FileMode.CreateNew,FileAccess.Write,FileShare.None,1,FileOptions.DeleteOnClose);
        } catch(Exception e) when(e is IOException or UnauthorizedAccessException) {
            throw new IOException("Emby cannot write in "+file.DirectoryName+": "+e.Message,e);
        }
    }
    internal static UpdateInfo Inspect(StableRelease release, Version running,string plugins,string system,int bundledBuild) {
        var dll=Path.Combine(plugins,"MKVRemux.dll");
        var browser=File.Exists(Path.Combine(plugins,"MKVRemux.violentmonkey.previous"));
        string web=browser?null:DashboardIntegration.FindWeb(system);
        var mode=browser?"violentmonkey":"web";
        var info=new UpdateInfo{Installed=running.ToString(),Latest=release.Plugin.ToString(),Installer=release.Installer,
            Release=release.Commit,Checksum=release.ZipHash,Notes=release.Notes,Integration=mode,Files=new[]{dll},
            Command=OperatingSystem.IsWindows()?"Follow the manual installation instructions in INSTALL.md.":"sudo sh ./install.sh "+(web==null&&!browser?"--menu":"--install")+" --integration "+mode+" --plugins "+Quote(plugins)+(browser||web==null?"":" --web "+Quote(web))};
        try {
            if(!browser) {
                if(web==null)throw new IOException("Could not locate the installed Emby dashboard. Select its directory in the command-line installer.");
                info.Files=new[]{dll,Path.Combine(web,Asset)};
                if(!DashboardIntegration.Registered(File.ReadAllText(Path.Combine(web,"index.html"))))
                    throw new IOException("Dashboard script registration is missing. Use the installer to check or repair the integration.");
            }
            foreach(var file in info.Files)CheckTarget(file);
            if(release.Plugin<=running) {
                info.Message=release.Plugin<running?"The running plugin is newer than the stable release.":
                    release.Build>bundledBuild?"Plugin is current. A newer installer package is available.":"Plugin is up to date.";
            } else if(Hash(File.ReadAllBytes(dll))==release.DllHash) {
                info.RestartRequired=true;info.Message="Update installed on disk. Restart Emby to load it.";
            } else {
                info.CanInstall=true;info.Message="A plugin update is available.";
            }
        } catch(Exception e) when(e is IOException or UnauthorizedAccessException) { info.NeedsInstaller=true;info.Message=e.Message; }
        return info;
    }

    // Prepare all siblings before replacing any installed file. Publish the DLL last.
    internal static void ReplaceFiles(string[] paths,byte[][] payload) {
        var id=Guid.NewGuid().ToString("N");
        string Stage(int i)=>paths[i]+".mkvremux-"+id+".new";
        string Backup(int i)=>paths[i]+".mkvremux-"+id+".bak";
        var applied=new Stack<int>();
        var complete=false;
        try {
            for(int i=0;i<paths.Length;i++) {
                CheckTarget(paths[i]);
                using var f=new FileStream(Stage(i),FileMode.CreateNew,FileAccess.Write,FileShare.None);
                f.Write(payload[i]);f.Flush(true);
                if(!OperatingSystem.IsWindows())File.SetUnixFileMode(Stage(i),File.GetUnixFileMode(paths[i]));
            }
            for(int i=paths.Length-1;i>=0;i--) {
                File.Replace(Stage(i),paths[i],Backup(i));applied.Push(i);
            }
            complete=true;
        } catch {
            while(applied.TryPop(out int i))File.Move(Backup(i),paths[i],true);
            throw;
        } finally {
            for(int i=0;i<paths.Length;i++) {
                File.Delete(Stage(i));
                if(complete)File.Delete(Backup(i));
            }
        }
    }
}
