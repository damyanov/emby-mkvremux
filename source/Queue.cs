using static MKVRemux.FileChecksum;
using MediaBrowser.Controller.Net;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Model.Services;
using System.Text.Json;
namespace MKVRemux;

[Authenticated(Roles="Admin"),Route("/MKVRemux/Test","GET")] public class TestTool : IReturn<Outcome>{}
[Authenticated,Route("/MKVRemux/Context","GET")] public class GetContext : IReturn<object>{}
[Authenticated,Route("/MKVRemux/Preferences","POST")] public class SavePreferences : Options,IReturn<Outcome>{}
[Authenticated,Route("/MKVRemux/Jobs","GET")] public class Jobs : IReturn<List<Job>>{public bool IncludeCleared {get;set;}}
[Authenticated,Route("/MKVRemux/Jobs/Clear","POST")] public class ClearJobs : IReturn<Outcome>{
    public Guid? Ticket {get;set;}
    public bool All {get;set;}
}
[Authenticated,Route("/MKVRemux/Jobs","POST")] public class StartJob : IReturn<Outcome>{
    public Options Options {get;set;} public Guid Ticket {get;set;} public long Scope {get;set;} public Apply[] Files {get;set;}
}
[Authenticated,Route("/MKVRemux/Control","POST")] public class ControlJob : IReturn<Outcome>{
    public Guid Ticket {get;set;} public string Action {get;set;}
}
[Authenticated,Route("/MKVRemux/Logs","GET")] public class GetLogs : IReturn<object>{}
public class Options {
    public bool Replace {get;set;} public bool Rebuild {get;set;} public bool LockPlay {get;set;}
    public string Directory {get;set;}="";
}
public class JobFile : Apply {
    public string Name {get;set;} public string Destination {get;set;}
    public string Status {get;set;}="Pending";public string Stage {get;set;}="Queued";
    public bool NeedsScan {get;set;}
    public string ChecksumStatus {get;set;}
    public long OutputLength {get;set;} public long OutputModifiedTicks {get;set;}
    public int StagePercent {get;set;} public int Percent {get;set;} public DateTime? Ended {get;set;}
}
public class Job {
    public bool Cleared {get;set;}
    public string Name {get;set;}
    public ResourceCaps Limits {get;set;}=new();
    public Guid Ticket {get;set;} public long Owner {get;set;} public long Scope {get;set;}
    public string Preset {get;set;} public DateTime Created {get;set;} public Options Options {get;set;}=new();
    public string Status {get;set;}="Pending";public List<JobFile> Files {get;set;}=new();
}
public record Diagnostic(DateTime Time,long Owner,string Item,string Stage,string Message,Guid? Ticket=null);
public partial class RemuxService {
    static readonly object Sync=new();
    static bool working;
    static List<Job> history;
    static Dictionary<long,Options> preferences;
    static Dictionary<string,string> known;
    static List<Diagnostic> diagnostics;
    
    static string Folder=>Plugin.Current.DataFolder;
    static T Read<T>(string file) where T:new(){var path=Path.Combine(Folder,file);return File.Exists(path)?JsonSerializer.Deserialize<T>(File.ReadAllText(path))??new():new();}
    static void Write<T>(string name,T value){
        Directory.CreateDirectory(Folder);var path=Path.Combine(Folder,name);
        File.WriteAllText(path+".new",JsonSerializer.Serialize(value));File.Move(path+".new",path,true);
    }
    static void Load(){
        if(history!=null)return;
        var list=Read<List<Job>>("jobs.json");
        foreach(var j in list){
            foreach(var r in j.Files.Where(r=>r.ChecksumStatus=="Pending"))r.ChecksumStatus="Interrupted";
            foreach(var r in j.Files.Where(r=>r.Status is "Running" or "Pending"))r.Status="Interrupted";
            if(j.Status is "Running" or "Pending" or "Paused")j.Status=j.Files.Any(f=>f.Status=="Interrupted")?"Interrupted":"Finished";
        }
        history=list;
        foreach(var j in history.AsEnumerable().Reverse())
            foreach(var f in j.Files)
                if(CreatedCopy(f.Status) && f.Ended.HasValue && IsRecent(f.Ended.Value))RecordCopy(j,f);
    }
    static void Save()=>Write("jobs.json",history);
    static Options Preferences(User u){lock(Sync){preferences??=Read<Dictionary<long,Options>>("options.json");return preferences.GetValueOrDefault(u.InternalId)??new();}}
    static void ValidateOptions(Options o,User u){
        if(string.IsNullOrEmpty(o.Directory)||o.Replace)return;
        if(!Path.IsPathFullyQualified(o.Directory)||!Directory.Exists(o.Directory))throw new ArgumentException("Choose an existing absolute output folder.");
        if(!u.Policy.IsAdministrator && !string.Equals(Path.GetFullPath(o.Directory),Plugin.Current.Configuration.SharedOutputDirectory,StringComparison.Ordinal))throw new UnauthorizedAccessException("Choose the admin-approved output folder.");
    }
    static string RecordedToken(string path){
        lock(Sync){known??=Read<Dictionary<string,string>>("verified.json");return known.GetValueOrDefault(path);}
    }
    static async Task<bool> Known(string path,string token,CancellationToken cancel=default){
        var identity=RecordedToken(path);
        if(identity==null||!identity.StartsWith(token+":",StringComparison.Ordinal))return false;
        return identity==(token+":"+await HashFile(path,cancel));
    }
    static void Remember(string path,string token,string digest){lock(Sync){known??=Read<Dictionary<string,string>>("verified.json");known[path]=token+":"+digest;Write("verified.json",known);}}
    static void Audit(long owner,string item,string stage,string message,Guid? ticket=null){lock(Sync){
        diagnostics??=Read<List<Diagnostic>>("diagnostics.json");diagnostics.Insert(0,new(DateTime.UtcNow,owner,item,stage,message,ticket));Write("diagnostics.json",diagnostics);
    }}
    public object Get(Capabilities req)=>new {Cpu=ResourceGroup.Probe(new(){Cpu=50}),Read=ResourceGroup.Probe(new(){Read=20}),Write=ResourceGroup.Probe(new(){Write=20})};
    public object Get(GetContext req){
        var u=Caller;var cfg=Plugin.Current.Configuration;
        lock(Sync){if(cfg.AllowedUsers==null&&u.Policy.IsAdministrator){cfg.AllowedUsers=new[]{u.Id.ToString("N")};Plugin.Current.UpdateConfiguration(cfg);}}
        if(!Allowed(u)&&!u.Policy.IsAdministrator)return new {Enabled=false,Admin=false};
        return new {Enabled=Allowed(u),Admin=u.Policy.IsAdministrator,PluginVersion=Plugin.RunningVersion,Options=Preferences(u),cfg.Active,cfg.Presets,SharedDirectory=cfg.SharedOutputDirectory};
    }
    public object Post(SavePreferences req){var u=Caller;if(!u.Policy.IsAdministrator&&!Allowed(u))throw new UnauthorizedAccessException();ValidateOptions(req,u);
        lock(Sync){Preferences(u);preferences[u.InternalId]=req;Write("options.json",preferences);}return new Outcome{Message="Saved"};}
    public async Task<object> Get(TestTool req)=>new Outcome{Message=(await Tool.Run(new[]{"--version"})).Trim()};
    public object Get(ItemActivity req){
        var u=Caller;var item=library.GetItemById(req.Id);
        if(item==null||!item.IsVisible(u))throw new UnauthorizedAccessException();
        lock(Sync){Load();var j=history.FirstOrDefault(x=>x.Status is ("Running" or "Pending" or "Paused")&&
            (x.Scope==req.Id||x.Files.Any(f=>f.Id==req.Id&&f.Status=="Running")));
            var row=j?.Files.FirstOrDefault(f=>f.Id==req.Id&&f.Status=="Running");
            RecoverScans();
            var activeFile=row??j?.Files.FirstOrDefault(f=>f.Status=="Running");
            recentCopies.TryGetValue(req.Id,out var copy);
            return new {CopyTicket=copy!=null && IsRecent(copy.Time) && (u.Policy.IsAdministrator||copy.Owner==u.InternalId)?copy.Ticket.ToString():null,Active=j!=null,Stage=activeFile?.Stage,StagePercent=activeFile?.StagePercent,LockPlay=row!=null&&j.Options.LockPlay,Status=j?.Status,
                Ticket=j!=null&&(u.Policy.IsAdministrator||u.InternalId==j.Owner)?j.Ticket.ToString():null,
                Percent=j==null?0:(int)j.Files.Average(f=>f.Status=="Running"?f.Percent:f.Status=="Pending"?0:100)};
        }
    }
    public object Get(Jobs req){var u=Caller;if(!u.Policy.IsAdministrator&&!Allowed(u))throw new UnauthorizedAccessException();lock(Sync){Load();RecoverScans();return JsonSerializer.Deserialize<List<Job>>(JsonSerializer.Serialize(history.Where(j=>(req.IncludeCleared||!j.Cleared)&&(u.Policy.IsAdministrator||j.Owner==u.InternalId))));}}
    public object Post(ClearJobs req){
        var user=Caller;
        if(!user.Policy.IsAdministrator&&!Allowed(user))throw new UnauthorizedAccessException();
        if(req.All==req.Ticket.HasValue)throw new ArgumentException("Choose one job or all inactive jobs.");
        lock(Sync){
            Load();
            var eligible=history.Where(j=>!j.Cleared && (user.Policy.IsAdministrator||j.Owner==user.InternalId)
                && (req.All||j.Ticket==req.Ticket) && j.Status is ("Finished" or "Failed" or "Canceled" or "Interrupted")
                && !running.ContainsKey(j.Ticket)).ToList();
            if(eligible.Count>0){
                foreach(var job in eligible)job.Cleared=true;
                try{Save();}catch{foreach(var job in eligible)job.Cleared=false;throw;}
            }
            return new Outcome{Message=$"Cleared {eligible.Count} inactive job(s)."};
        }
    }
    public object Get(GetLogs req){var u=Caller;if(!u.Policy.IsAdministrator&&!Allowed(u))throw new UnauthorizedAccessException();lock(Sync){diagnostics??=Read<List<Diagnostic>>("diagnostics.json");return diagnostics.Where(e=>u.Policy.IsAdministrator||e.Owner==u.InternalId).ToArray();}}
    static readonly Dictionary<Guid,CancellationTokenSource> running=new();
    public object Post(StartJob req){
        var u=Authorized();if(req.Ticket==Guid.Empty||req.Files==null||req.Files.Length==0)throw new ArgumentException("Empty job.");
        var allowed=((List<Entry>)Get(new ListFiles{Id=req.Scope})).ToDictionary(e=>e.Id);
        if(req.Files.Any(f=>f==null||!allowed.ContainsKey(f.Id)||f.Keep==null||string.IsNullOrEmpty(f.Token))||req.Files.Select(f=>f.Id).Distinct().Count()!=req.Files.Length)throw new ArgumentException("Invalid selection.");
        var opts=Preferences(u);ValidateOptions(opts,u);
        if(req.Options!=null && (req.Options.Replace!=opts.Replace||req.Options.Directory!=opts.Directory||req.Options.Rebuild!=opts.Rebuild||req.Options.LockPlay!=opts.LockPlay))throw new ArgumentException("Settings changed. Reopen the preview.");
        if(req.Options==null && opts.Replace)throw new ArgumentException("Replacement requires confirmation in the updated preview.");
        lock(Sync){Load();if(history.Any(j=>j.Ticket==req.Ticket))return new Outcome{Message="Already submitted"};
            var job=new Job{Name=library.GetItemById(req.Scope).Name,Ticket=req.Ticket,Scope=req.Scope,Owner=u.InternalId,Limits=Plugin.Current.Configuration.Limits??new(),Options=opts,Preset=Plugin.Current.Configuration.Active,Created=DateTime.UtcNow};
            foreach(var f in req.Files){var e=allowed[f.Id];job.Files.Add(new(){Id=f.Id,Name=e.Name,Token=f.Token,Keep=f.Keep,Destination=Destination(e.Path,opts)});}
            history.Insert(0,job);try{Save();}catch{history.Remove(job);throw;}Schedule();
        }return new Outcome{Message="Queued"};
    }
    void Schedule(){if(!working){working=true;_=Task.Run(Drain);}}
    public object Post(ControlJob req){var u=Caller;if(!u.Policy.IsAdministrator&&!Allowed(u))throw new UnauthorizedAccessException();
        lock(Sync){Load();var j=history.Single(x=>!x.Cleared&&x.Ticket==req.Ticket&&(u.Policy.IsAdministrator||x.Owner==u.InternalId));
            switch(req.Action){
                case "Pause" when j.Status is "Pending" or "Running": j.Status="Paused";running.GetValueOrDefault(j.Ticket)?.Cancel();break;
                case "Cancel" when j.Status is "Pending" or "Running" or "Paused": j.Status="Canceled";foreach(var f in j.Files.Where(f=>f.Status=="Pending"))f.Status="Canceled";running.GetValueOrDefault(j.Ticket)?.Cancel();break;
                case "Resume" when j.Status=="Paused": j.Status="Pending";break;
                case "Retry" when j.Status is "Failed" or "Canceled" or "Interrupted":
                    if(j.Owner==0)throw new ArgumentException("Create a new preview for legacy jobs.");
                    foreach(var f in j.Files.Where(f=>f.Status is "Failed" or "Canceled" or "Interrupted")){f.Status="Pending";f.Percent=0;f.Ended=null;}j.Status="Pending";break;
                default:throw new ArgumentException("Action unavailable in the current job state.");
            }
            DispatchScans(j);Save();Schedule();
        }return new Outcome{Message="Updated"};}
    async Task Drain(){
        try{
            while(true){Job j;JobFile f;CancellationTokenSource c;
                lock(Sync){j=history.LastOrDefault(x=>x.Status is "Pending" or "Running");if(j==null){working=false;return;}
                    f=j.Files.FirstOrDefault(x=>x.Status=="Pending");if(f==null){j.Status=j.Files.Any(x=>x.Status=="Failed")?"Failed":"Finished";DispatchScans(j);Save();continue;}
                    j.Status=f.Status="Running";c=new();running[j.Ticket]=c;Save();}
                string result;
                try{result=await Execute(j,f,c.Token,n=>{
                    lock(Sync){f.StagePercent=n;f.Percent=f.Stage=="Verifying"?50+n*49/100:j.Options.Replace?n/2:n*98/100;}
                });}catch(OperationCanceledException){result="Aborted";}
                catch(Exception e){result="Failed";Audit(j.Owner,f.Name,f.Stage,e.Message,j.Ticket);}
                lock(Sync){running.Remove(j.Ticket);c.Dispose();if(result=="Aborted"){f.Status=j.Status=="Canceled"?"Canceled":"Pending";f.Percent=0;}
                    else{f.Status=result;f.Ended=DateTime.UtcNow;f.NeedsScan=BatchScan.Saved(result);if(result!="Failed")f.Percent=100;}
                    if(j.Status=="Running"&&!j.Files.Any(x=>x.Status=="Pending"))
                        j.Status=j.Files.Any(x=>x.Status=="Failed")?"Failed":"Finished";
                    DispatchScans(j);Save();}
            }
        }catch(Exception e){lock(Sync){working=false;}Console.Error.WriteLine("MKVRemux worker: "+e);}
    }
}

[Authenticated(Roles="Admin"),Route("/MKVRemux/Capabilities","GET")] public class Capabilities : IReturn<object>{}

[Authenticated,Route("/MKVRemux/Status/{Id}","GET")] public class ItemActivity : IReturn<object>{public long Id {get;set;}}
