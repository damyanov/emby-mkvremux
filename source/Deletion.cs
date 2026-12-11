using static MKVRemux.FileChecksum;
using MediaBrowser.Controller.Net;
using MediaBrowser.Model.Services;

namespace MKVRemux;

[Authenticated(Roles="Admin"), Route("/MKVRemux/DeleteVerified","POST")]
public class DeleteVerified : IReturn<DeletionResult> {
    public long Id { get; set; }
    public Guid Ticket { get; set; }
    public string Token { get; set; }
}
public class DeletionResult : Outcome { public string OriginalItemId {get;set;} public Guid Notice {get;set;} }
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
            long anchorId=req.Id;
            if(!target.Replace){
                lock(Sync)anchorId=history.First(j=>j.Ticket==target.Ticket).Files.First(f=>f.Destination==target.Path).Id;
                var original=library.GetItemById(anchorId);
                if(!Eligible(original)||original.Path==target.Path){
                    var folders=library.GetCollectionFolders(item);
                    var other=mediaSources.GetStaticMediaSources(item,true,false,false,false,folders,
                        library.GetLibraryOptions(item,folders),null,user,CancellationToken.None)
                        .Where(s=>s.Path!=target.Path&&!string.IsNullOrEmpty(s.Path))
                        .Select(s=>library.FindByPath(s.Path,false)).FirstOrDefault(s=>Eligible(s)&&s.IsVisible(user));
                    if(other!=null)anchorId=other.InternalId;
                }
            }
            await RemoveVerifiedBytes(target);
            lock(Sync){known.Remove(target.Path);Write("verified.json",known);}
            var result=new DeletionResult{Message="Deleted verified file"};
            if(!target.Replace){
                long itemId=anchorId;
                lock(Sync){
                    result.OriginalItemId=itemId.ToString();result.Notice=Guid.NewGuid();
                    recentCopies[itemId]=new(result.Notice,user.InternalId,target.Path,DateTime.UtcNow,true);
                }
                try{RefreshCopyFolder(itemId,target.Path,user.InternalId,item.Name,target.Ticket);}
                catch(Exception e){Audit(user.InternalId,item.Name,"Scanning after deletion",e.Message,target.Ticket);}
            }
            try{monitor.ReportFileSystemChanged(target.Path);}catch(Exception e){Audit(user.InternalId,item.Name,"Notifying Emby after deletion",e.Message,target.Ticket);}
            return result;
        } finally {MediaChange.Release();}
    }
}
