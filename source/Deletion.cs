using MediaBrowser.Controller.Net;
using MediaBrowser.Model.Services;

namespace MKVRemux;

[Authenticated(Roles="Admin"), Route("/MKVRemux/DeleteVerified","POST")]
public class DeleteVerified : IReturn<Outcome> {
    public long Id { get; set; }
    public Guid Ticket { get; set; }
    public string Token { get; set; }
}
public class DeleteTarget {
    public Guid Ticket { get; set; }
    public string Token { get; set; }
    public string Path { get; set; }
    public bool Replace { get; set; }
}
public partial class RemuxService {
    static readonly SemaphoreSlim MediaChange = new(1,1);
    static List<DeleteTarget> RecordedOutputs(long id,string source) {
        lock(Sync) {
            Load();
            known??=Read<Dictionary<string,string>>("verified.json");
            var seen=new HashSet<string>();
            var targets=new List<DeleteTarget>();
            foreach(var job in history)
                foreach(var file in job.Files) {
                    var path=file.Destination;
                    if(path==null || (file.Id!=id && path!=source) || file.Status is not ("Replaced" or "Copy created") || !seen.Add(path))continue;
                    if(known.TryGetValue(path,out var token) && token.Contains(':'))
                        targets.Add(new(){Ticket=job.Ticket,Path=path,Token=token,Replace=file.Status=="Replaced"});
                }
            return targets;
        }
    }
    static async Task<bool> IsVerified(DeleteTarget target) {
        var info=new FileInfo(target.Path);
        if(!info.Exists || info.LinkTarget!=null)return false;
        var plan=await Tool.Inspect(target.Path);
        return target.Token==plan.Token+":"+await HashFile(target.Path,default);
    }
    static async Task RemoveVerifiedBytes(DeleteTarget target) {
            // Reserve the directory entry, then check the actual reserved bytes before unlinking it.
            var reserved=Path.Combine(Path.GetDirectoryName(target.Path),".mkvremux-delete-"+Guid.NewGuid().ToString("N")+".tmp");
            File.Move(target.Path,reserved);
            try {
                if(new FileInfo(reserved).LinkTarget!=null || !target.Token.EndsWith(":"+await HashFile(reserved,default),StringComparison.Ordinal))
                    throw new IOException("File changed before deletion.");
                File.Delete(reserved);
            } catch {
                if(!File.Exists(target.Path))File.Move(reserved,target.Path);
                else throw new IOException("File changed during deletion. Preserved at "+reserved);
                throw;
            }
    }
    public async Task<object> Post(DeleteVerified req) {
        var user=Caller;
        if(!user.Policy.IsAdministrator)throw new UnauthorizedAccessException("Administrator access required.");
        var item=FileItem(req.Id,user);
        await MediaChange.WaitAsync();
        try {
            var target=RecordedOutputs(req.Id,item.Path).SingleOrDefault(t=>t.Ticket==req.Ticket && t.Token==req.Token);
            if(target==null || !await IsVerified(target))throw new IOException("The file no longer matches the verified remux.");
            if(sessions.Sessions.Any(s=>s.NowPlayingItem?.Path==target.Path) || target.Path==item.Path && Playing(item))
                throw new IOException("The file is currently playing.");
            await RemoveVerifiedBytes(target);
            lock(Sync){known.Remove(target.Path);Write("verified.json",known);}
            if(!target.Replace){
                long itemId;
                lock(Sync){
                    var job=history.First(j=>j.Ticket==target.Ticket);
                    itemId=job.Files.First(f=>f.Destination==target.Path).Id;
                    recentCopies[itemId]=new(Guid.NewGuid(),user.InternalId,target.Path,DateTime.UtcNow,true);
                }
                try{RefreshCopyFolder(itemId,target.Path,user.InternalId,item.Name,target.Ticket);}
                catch(Exception e){Audit(user.InternalId,item.Name,"Scanning after deletion",e.Message,target.Ticket);}
            }
            try{monitor.ReportFileSystemChanged(target.Path);}catch(Exception e){Audit(user.InternalId,item.Name,"Notifying Emby after deletion",e.Message,target.Ticket);}
            return new Outcome{Message="Deleted verified file"};
        } finally {MediaChange.Release();}
    }
}
