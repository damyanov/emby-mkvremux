using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Net;
using MediaBrowser.Controller.Providers;
using MediaBrowser.Model.IO;
using MediaBrowser.Model.Services;

namespace MKVRemux;

[Authenticated, Route("/MKVRemux/IndexedVersion/{Id}/{Ticket}", "GET")]
public class IndexedVersion : IReturn<object> {
    public long Id { get; set; }
    public Guid Ticket { get; set; }
}

public partial class RemuxService {
    readonly IFileSystem fileSystem;
    readonly MediaBrowser.Controller.Library.IMediaSourceManager mediaSources;

    // Status polling needs only recent copy completions, including very short jobs.
    sealed record CopyNotice(Guid Ticket,long Owner,string Path,DateTime Time,bool Removed=false);
    static readonly Dictionary<long,CopyNotice> recentCopies=new();
    static bool CreatedCopy(string result)=>result=="Copy created" || result?.StartsWith("Copy created;",StringComparison.Ordinal)==true;
    static bool IsRecent(DateTime time)=>DateTime.UtcNow-time<TimeSpan.FromMinutes(15);
    static void RecordCopy(Job job,JobFile file){
        foreach(var id in recentCopies.Where(x=>!IsRecent(x.Value.Time)).Select(x=>x.Key).ToArray())
            recentCopies.Remove(id);
        recentCopies[file.Id]=new(job.Ticket,job.Owner,file.Destination,file.Ended.Value);
    }

    public object Get(IndexedVersion req){
        var user=Authorized();
        var item=FileItem(req.Id,user);
        CopyNotice copy;
        lock(Sync){
            Load();
            if(!recentCopies.TryGetValue(req.Id,out copy)||copy.Ticket!=req.Ticket||!IsRecent(copy.Time)||
                (!user.Policy.IsAdministrator && user.InternalId!=copy.Owner))
                throw new ArgumentException("Copy notification is no longer available.");
        }
        var comparison=OperatingSystem.IsWindows()?StringComparison.OrdinalIgnoreCase:StringComparison.Ordinal;
        var folders=library.GetCollectionFolders(item);
        var sources=mediaSources.GetStaticMediaSources(item,true,false,false,false,folders,
            library.GetLibraryOptions(item,folders),null,user,CancellationToken.None);
        var source=sources.FirstOrDefault(s=>string.Equals(s.Path,copy.Path,comparison));
        return new {SourceId=source?.Id,Removed=copy.Removed,Remaining=copy.Removed?sources.Select(s=>s.Id).ToArray():null,
            OriginalId=copy.Removed?sources.FirstOrDefault(s=>string.Equals(s.Path,item.Path,comparison))?.Id:null};
    }

    // Serialize scans of a library folder and coalesce files completed during its scan.
    static readonly Dictionary<long,HashSet<string>> scans=new();
    void RefreshCopyFolder(long itemId,string output,long owner,string name,Guid ticket){
        var dir=Path.GetDirectoryName(output);
        var folder=library.FindByPath(dir,true) as Folder;
        if(folder==null){
            var original=library.GetItemById(itemId);
            if(original==null || Path.GetDirectoryName(original.Path)!=dir)return;
            folder=original.GetParent() as Folder;
        }
        if(folder==null)return;
        lock(scans){
            if(scans.TryGetValue(folder.InternalId,out var pending)){pending.Add(output);return;}
            scans[folder.InternalId]=new(){output};
        }
        _=Task.Run(async()=>{
            while(true){
                string[] paths;
                lock(scans){
                    var pending=scans[folder.InternalId];
                    if(pending.Count==0){scans.Remove(folder.InternalId);return;}
                    paths=pending.ToArray();pending.Clear();
                }
                try{
                    var options=new MetadataRefreshOptions(fileSystem){Recursive=false,RefreshPaths=paths};
                    await folder.ValidateChildren(new Progress<double>(),CancellationToken.None,options,false);
                }catch(Exception e){Audit(owner,name,"Scanning the copy's folder",e.Message,ticket);}
            }
        });
    }
}
