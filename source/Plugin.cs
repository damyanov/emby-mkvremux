using static MKVRemux.FileChecksum;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Controller.Net;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Session;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Model.Services;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Diagnostics;

namespace MKVRemux;

public class Settings : MediaBrowser.Model.Plugins.BasePluginConfiguration {
    public string[] AllowedUsers {get;set;}
    public ResourceCaps Limits {get;set;}=new();
    public string SharedOutputDirectory {get;set;} = "";
    public string Executable {get;set;} = "";
    public string Presets {get;set;} = "[]";
    public string Active {get;set;} = "Keep all";
}
public sealed class Plugin : BasePlugin<Settings>, MediaBrowser.Model.Plugins.IHasWebPages, IHasThumbImage {
    public Stream GetThumbImage() => GetType().Assembly.GetManifestResourceStream("MKVRemux.icon.png");
    public MediaBrowser.Model.Drawing.ImageFormat ThumbImageFormat => MediaBrowser.Model.Drawing.ImageFormat.Png;
    public static Plugin Current {get;private set;}
    public string DataFolder {get;}
    internal string PluginDirectory {get;}
    internal string SystemDirectory {get;}
    internal MediaBrowser.Common.IApplicationHost Host {get;}
    internal int BundledBuild {get;}
    public Plugin(MediaBrowser.Common.Configuration.IApplicationPaths paths, MediaBrowser.Model.Serialization.IXmlSerializer xml,MediaBrowser.Common.IApplicationHost host)
        :base(paths,xml){ Current=this; Host=host;PluginDirectory=paths.PluginsPath;SystemDirectory=paths.ProgramSystemPath;
            using var reader=new StreamReader(GetType().Assembly.GetManifestResourceStream("MKVRemux.version.txt"));
            BundledBuild=int.Parse(reader.ReadLine().Split(' ')[0]); DataFolder=Path.Combine(paths.DataPath,"mkvremux"); }
    internal static string RunningVersion=>typeof(Plugin).Assembly.GetName().Version.ToString(3);
    public override string Name => "MKVRemux";
    public override Guid Id => new("7a139018-f83e-4e16-ad71-b689576faa9d");
    public IEnumerable<MediaBrowser.Model.Plugins.PluginPageInfo> GetPages() {
        yield return new(){Name="MKVRemux",DisplayName="MKVRemux",EmbeddedResourcePath="MKVRemux.settings.html"};
        yield return new(){Name="MKVRemux.js",EmbeddedResourcePath="MKVRemux.settings.js"};
    }
}
[Authenticated, Route("/MKVRemux/List/{Id}", "GET")]
public class ListFiles : IReturn<List<Entry>> { public long Id {get;set;} public string SourceId {get;set;} }
[Authenticated, Route("/MKVRemux/Plan/{Id}", "GET")]
public class Preview : IReturn<Plan> { public long Id {get;set;} public int[] Keep {get;set;} }

public class Apply { public long Id {get;set;} public string Token {get;set;} public int[] Keep {get;set;} }
public class Entry { public long? SizeBytes {get;set;} public string Path {get;set;} public long Id {get;set;} public string Name {get;set;} }
public class Outcome { public string Message {get;set;} }
public class Track {
    public bool Forced {get;set;} public bool Default {get;set;} public string Detail {get;set;}
    public int Id {get;set;} public string Type {get;set;} public string Language {get;set;}
    public string Codec {get;set;} public string Name {get;set;} public bool Keep {get;set;}
}
public class Plan {
    public string Token {get;set;} public string Status {get;set;} public List<Track> Tracks {get;set;}
    public List<DeleteTarget> DeleteTargets {get;set;}=new();
    public bool Verified {get;set;}
    public bool OutputExists {get;set;}
    public string Destination {get;set;}
    public long Duration {get;set;}
}
public partial class RemuxService : IService, IRequiresRequest {
    private readonly ILibraryManager library; private readonly ILibraryMonitor monitor;
    private readonly ISessionManager sessions;
    public IRequest Request {get;set;}
    readonly ISessionContext context;
    readonly IUserManager users;
    User Caller => context.GetUser(Request) ?? throw new UnauthorizedAccessException("Sign in to Emby.");
    static bool Allowed(User user) {
        var allowed=Plugin.Current.Configuration.AllowedUsers;
        return user!=null&&(allowed!=null&&allowed.Any(id=>Guid.TryParse(id,out var guid)?guid==user.Id:id==user.InternalId.ToString()));
    }
    User Authorized(){var user=Caller;if(!Allowed(user))throw new UnauthorizedAccessException("Remux access is disabled.");return user;}

    public RemuxService(ILibraryManager library, ISessionManager sessions, ILibraryMonitor monitor,ISessionContext context,IUserManager users,MediaBrowser.Model.IO.IFileSystem fileSystem,IMediaSourceManager mediaSources) { this.fileSystem=fileSystem;this.mediaSources=mediaSources; this.monitor=monitor;this.context=context;this.users=users;
        this.library = library; this.sessions = sessions;
    }
    private static bool Eligible(BaseItem item) => item?.GetType().Name is "Movie" or "Episode"
        && string.Equals(Path.GetExtension(item.Path), ".mkv", StringComparison.OrdinalIgnoreCase) && File.Exists(item.Path);
    private BaseItem FileItem(long id,User user) {
        var item = library.GetItemById(id);
        if (item==null||!item.IsVisible(user)||!Eligible(item) || new FileInfo(item.Path).LinkTarget != null) throw new ArgumentException("Expected a local MKV movie or episode.");
        return item;
    }
    static long? SourceSize(string path) {
        try{return new FileInfo(path).Length;}
        catch(IOException){return null;}
        catch(UnauthorizedAccessException){return null;}
    }
    public object Get(ListFiles request) {
        var user=Authorized();var item = library.GetItemById(request.Id);
        if(item == null||!item.IsVisible(user)) throw new ArgumentException("Unknown item.");
        if(!string.IsNullOrEmpty(request.SourceId)){
            var folders=library.GetCollectionFolders(item);
            var source=mediaSources.GetStaticMediaSources(item,true,false,false,false,folders,
                library.GetLibraryOptions(item,folders),null,user,CancellationToken.None).FirstOrDefault(s=>s.Id==request.SourceId);
            if(source==null || string.IsNullOrEmpty(source.Path))throw new ArgumentException("Selected version is unavailable.");
            if(item.Path!=source.Path)item=library.FindByPath(source.Path,false);
            if(item==null || !item.IsVisible(user))throw new ArgumentException("Selected version is unavailable.");
        }
        IEnumerable<BaseItem> files = item.GetType().Name is "Season"
          ? library.GetItemList(new InternalItemsQuery { AncestorIds = new[]{item.InternalId}, Recursive=true, IsFolder=false })
          : new[]{item};
        return files.Where(x=>Eligible(x)&&x.IsVisible(user)).DistinctBy(x=>x.Path).OrderBy(x=>x.Path).Select(x=>new Entry{Id=x.InternalId,Path=x.Path,Name=Path.GetFileName(x.Path),SizeBytes=SourceSize(x.Path)}).ToList();
    }
    private static string Str(JsonElement obj,string key) => obj.TryGetProperty(key,out var v)?v.ToString():"";
    static readonly Lazy<Dictionary<string,string>> Aliases=new(()=>{
        using var stream=typeof(Plugin).Assembly.GetManifestResourceStream("MKVRemux.languages-v103.txt");
        using var reader=new StreamReader(stream);var map=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        foreach(var entry in ParseLanguages(reader.ReadToEnd()))foreach(var code in entry.Codes)map[code]=entry.Codes[0];
        return map;
    });
    internal static Plan ReadPlan(JsonElement root,string path,int[] keep) {
        var tracks=new List<Track>();
        foreach(var t in root.GetProperty("tracks").EnumerateArray()) {
            var p=t.GetProperty("properties"); var lang=Str(p,"language_ietf");
            if(lang=="") {lang=Str(p,"language");lang=Aliases.Value.GetValueOrDefault(lang,lang);}

            var type=Str(t,"type"); var id=t.GetProperty("id").GetInt32();

            tracks.Add(new Track{Id=id,Type=type,Language=lang,Codec=Str(t,"codec"),Name=Str(p,"track_name"),
              Forced=p.TryGetProperty("forced_track",out var f) && f.GetBoolean(), Default=p.TryGetProperty("default_track",out var d) && d.GetBoolean(),
              Detail=type=="video"?Str(p,"pixel_dimensions"):type=="audio"?Str(p,"audio_channels")+" ch":"", Keep=keep==null || keep.Contains(id) || type is not ("audio" or "subtitles")});
        }
        if(keep!=null && keep.Any(id=>!tracks.Any(t=>t.Id==id)))throw new ArgumentException("Selected track no longer exists.");
        string status=!tracks.Any(t=>t.Type=="video" && t.Keep)?"Skip: no video":
          tracks.Any(t=>t.Type=="audio") && !tracks.Any(t=>t.Type=="audio" && t.Keep)?"Choose audio":
          tracks.All(t=>t.Keep)?"Already matches":"Ready";
        return new Plan{Tracks=tracks,Status=status,Duration=root.GetProperty("container").GetProperty("properties").GetProperty("duration").GetInt64(),
            Token=Fingerprint(path,path,tracks)};
    }
    static string Fingerprint(string physicalPath,string path,IEnumerable<Track> tracks){
        var info=new FileInfo(physicalPath);
        string fingerprint=JsonSerializer.Serialize(new{path,info.Length,info.LastWriteTimeUtc,tracks=tracks.Select(t=>new{t.Id,t.Name,t.Type,t.Language,t.Codec})});
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(fingerprint)));
    }
    public async Task<object> Get(Preview req){
        var user=Authorized();
        var item=FileItem(req.Id,user);
        try{
            var plan=await Tool.Inspect(item.Path,req.Keep);
            var options=Preferences(user);
            plan.Destination=Destination(item.Path,options);
            plan.OutputExists=!options.Replace&&File.Exists(plan.Destination);
            plan.Verified=RecordedToken(item.Path)?.StartsWith(plan.Token+":",StringComparison.Ordinal)==true;
            if(user.Policy.IsAdministrator) {
                foreach(var t in RecordedOutputs(req.Id,item.Path)) {
                    try {
                        if(t.Pending || (t.Path==item.Path ? plan.Verified && t.Token.StartsWith(plan.Token+":",StringComparison.Ordinal) : await MatchesRecordedMetadata(t)))plan.DeleteTargets.Add(t);
                    } catch(Exception e){Audit(user.InternalId,item.Name,"Checking recorded output",e.Message);}
                }
            }
            return plan;
        }catch(Exception e){Audit(user.InternalId,item.Name,"Reading tracks",e.Message);throw;}
    }
    private bool Playing(BaseItem item)=>sessions.Sessions.Any(s=>s.NowPlayingItem!=null &&
        (s.NowPlayingItem.Id==item.InternalId.ToString() || s.NowPlayingItem.Path==item.Path || s.PlayState?.MediaSourceId==item.InternalId.ToString()));
    internal static string Destination(string path,Options options){
        return options.Replace?path:Path.Combine(string.IsNullOrEmpty(options.Directory)?Path.GetDirectoryName(path):options.Directory,Path.GetFileNameWithoutExtension(path)+".remux.mkv");
    }
    internal async Task<string> Execute(Job job,JobFile row,CancellationToken cancel,Action<int> progress){
        var user=users.GetUserById(job.Owner);
        if(!Allowed(user))throw new UnauthorizedAccessException("User no longer has remux access.");
        var item=FileItem(row.Id,user);
        var path=item.Path;
        var options=job.Options;
        ValidateOptions(options,user);
        await MediaChange.WaitAsync(cancel);
        try{return await ProcessFile(path,row,options,()=>Playing(item),cancel,progress,job.Limits);}
        finally{MediaChange.Release();}
    }
    internal static async Task<string> ProcessFile(string path,JobFile row,Options options,Func<bool> playing,CancellationToken cancel,Action<int> progress,ResourceCaps limits=null){
        var destination=Destination(path,options);
        if(!options.Replace&&File.Exists(destination))return "Skipped: output exists";
        if(!Directory.Exists(Path.GetDirectoryName(destination)))throw new DirectoryNotFoundException("Output directory unavailable.");
        row.Stage="Reading tracks";var plan=await Tool.Inspect(path,row.Keep,cancel);
        if(plan.Token!=row.Token)throw new IOException("Source changed since preview.");
        if(plan.Status=="Already matches"){
            if(await Known(path,plan.Token,cancel))return "Skipped: previously remuxed";
            if(!options.Rebuild)return "Skipped: tracks already match";
        }else if(plan.Status!="Ready")throw new IOException(plan.Status);
        if(options.Replace&&playing())return "Skipped: currently playing";
        var tmp=Path.Combine(Path.GetDirectoryName(destination),".mkvremux-"+Guid.NewGuid().ToString("N")+".tmp");
        try {
            lock(Sync){row.Stage="Remuxing";row.StagePercent=0;row.Percent=0;}var args=new List<string>{"--gui-mode","-o",tmp};
            foreach(var pair in new[]{("audio","audio"),("subtitles","subtitle")}){
                var ids=plan.Tracks.Where(t=>t.Type==pair.Item1&&t.Keep).Select(t=>t.Id).ToArray();
                if(ids.Length==0)args.Add("--no-"+pair.Item2+(pair.Item1=="subtitles"?"s":""));
                else {args.Add("--"+pair.Item2+"-tracks");args.Add(string.Join(",",ids));}
            }
            args.Add(path);
            using(var group=limits?.Active==true?ResourceGroup.Create(limits,path,destination):null)await Tool.Run(args.ToArray(),cancel,progress,group);
            lock(Sync){row.Stage="Verifying";row.StagePercent=0;row.Percent=options.Replace?50:98;}var output=await Tool.Inspect(tmp,null,cancel);
            static string Key(Track t)=>JsonSerializer.Serialize(new{t.Type,t.Language,t.Name,t.Codec,t.Detail,t.Forced});
            if(!output.Tracks.Select(Key).SequenceEqual(plan.Tracks.Where(t=>t.Keep).Select(Key))||output.Duration<=0||Math.Abs((double)output.Duration-plan.Duration)>1_000_000_000)
                throw new IOException("Track or duration verification failed. Original retained.");
            var digest=options.Replace?await HashFile(tmp,cancel,progress):null;
            if((await Tool.Inspect(path,null,cancel)).Token!=row.Token || options.Replace&&playing())throw new IOException("Source changed or playback started. Original retained.");
            lock(Sync){row.Stage="Finalizing";row.Percent=99;}
            if(!OperatingSystem.IsWindows())File.SetUnixFileMode(tmp,File.GetUnixFileMode(path));
            var stamp=new FileInfo(tmp);
            row.OutputLength=stamp.Length;row.OutputModifiedTicks=stamp.LastWriteTimeUtc.Ticks;
            cancel.ThrowIfCancellationRequested();
            if(!options.Replace){
                // Keep the handle to the exact output across the rename and background read.
                var identity=Fingerprint(tmp,destination,output.Tracks);
                var stream=new FileStream(tmp,FileMode.Open,FileAccess.Read,FileShare.Read|FileShare.Delete,256*1024,true);
                try{File.Move(tmp,destination);}
                catch(IOException) when(File.Exists(destination)){stream.Dispose();return "Skipped: output exists";}
                catch{stream.Dispose();throw;}
                StartCopyChecksum(destination,identity,stream,row);
                return "Copy created";
            }
            File.Move(tmp,destination,true);
            try{var fingerprint=await Tool.Inspect(destination);Remember(destination,fingerprint.Token,digest);}
            catch(Exception e){return (options.Replace?"Replaced":"Copy created")+"; verification history unavailable: "+e.Message;}
            return options.Replace?"Replaced":"Copy created";
        }finally{if(File.Exists(tmp))File.Delete(tmp);}
    }
}
