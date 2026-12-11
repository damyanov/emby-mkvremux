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
    public bool Wait {get;set;}
}

public partial class RemuxService {
    readonly IFileSystem fileSystem;
    readonly MediaBrowser.Controller.Library.IMediaSourceManager mediaSources;

    // Status polling needs only recent copy completions, including very short jobs.
    sealed record CopyNotice(Guid Ticket,long Owner,string Path,DateTime Time,bool Removed=false,Task Scan=null);
    static readonly Dictionary<long,CopyNotice> recentCopies=new();
    static bool CreatedCopy(string result)=>result=="Copy created" || result?.StartsWith("Copy created;",StringComparison.Ordinal)==true;
    static bool IsRecent(DateTime time)=>DateTime.UtcNow-time<TimeSpan.FromMinutes(15);
    static void RecordCopy(Job job,JobFile file,Task scan=null){
        foreach(var id in recentCopies.Where(x=>!IsRecent(x.Value.Time)).Select(x=>x.Key).ToArray())
            recentCopies.Remove(id);
        recentCopies[file.Id]=new(job.Ticket,job.Owner,file.Destination,scan==null?file.Ended.Value:DateTime.UtcNow,false,scan);
    }

    public async Task<object> Get(IndexedVersion req){
        var user=Authorized();
        var item=FileItem(req.Id,user);
        CopyNotice copy;
        lock(Sync){
            Load();
            if(!recentCopies.TryGetValue(req.Id,out copy)||copy.Ticket!=req.Ticket||!IsRecent(copy.Time)||
                (!user.Policy.IsAdministrator && user.InternalId!=copy.Owner))
                throw new ArgumentException("Copy notification is no longer available.");
        }
        if(req.Wait && copy.Scan!=null && !copy.Scan.IsCompleted)
            await Task.WhenAny(copy.Scan,Task.Delay(3000));
        bool scanning=copy.Scan!=null&&!copy.Scan.IsCompleted;
        var comparison=OperatingSystem.IsWindows()?StringComparison.OrdinalIgnoreCase:StringComparison.Ordinal;
        var folders=library.GetCollectionFolders(item);
        var sources=mediaSources.GetStaticMediaSources(item,true,false,false,false,folders,
            library.GetLibraryOptions(item,folders),null,user,CancellationToken.None);
        var source=sources.FirstOrDefault(s=>string.Equals(s.Path,copy.Path,comparison));
        return new {Scanning=scanning,SourceId=source?.Id,Removed=copy.Removed,Remaining=copy.Removed?sources.Select(s=>s.Id).ToArray():null,
            OriginalId=copy.Removed?sources.FirstOrDefault(s=>string.Equals(s.Path,item.Path,comparison))?.Id:null};
    }

    static readonly HashSet<JobFile> scanningFiles=new();
    static bool recoveryChecked;
    void RecoverScans(){
        if(recoveryChecked)return;
        recoveryChecked=true;
        foreach(var job in history)DispatchScans(job);
    }
    // Called with Sync held. Keep pending paths on disk until their batch finishes.
    void DispatchScans(Job job){
        foreach(var group in BatchScan.PendingFolders(job.Status,running.ContainsKey(job.Ticket),job.Files,
                f=>f.NeedsScan&&!scanningFiles.Contains(f),f=>f.Destination)){
            var files=group.ToArray();
            foreach(var file in files)scanningFiles.Add(file);
            var completed=new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            foreach(var file in files.Where(f=>CreatedCopy(f.Status)))RecordCopy(job,file,completed.Task);
            _=Task.Run(async()=>{
                try{
                    await ScanFolder(files[0].Id,files.Select(f=>f.Destination).Distinct().ToArray());
                }catch(Exception e){Audit(job.Owner,job.Name,"Scanning saved outputs",e.Message,job.Ticket);}
                finally{
                    completed.TrySetResult();
                    lock(Sync){foreach(var file in files){file.NeedsScan=false;scanningFiles.Remove(file);}Save();}
                }
            });
        }
    }
    static readonly Dictionary<string,Task> folderScans=new(OperatingSystem.IsWindows()?StringComparer.OrdinalIgnoreCase:StringComparer.Ordinal);
    async Task ScanFolder(long itemId,string[] paths){
        var dir=Path.GetDirectoryName(paths[0]);
        var completion=new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        Task previous;
        lock(folderScans){folderScans.TryGetValue(dir,out previous);folderScans[dir]=completion.Task;}
        try{
            if(previous!=null)await previous;
            var folder=library.FindByPath(dir,true) as Folder;
            if(folder==null){
                var original=library.GetItemById(itemId);
                if(original!=null && Path.GetDirectoryName(original.Path)==dir)folder=original.GetParent() as Folder;
            }
            if(folder==null){monitor.ReportFileSystemChanged(dir);return;}
            // Discover the published versions first. Leave artwork, preview thumbnails
            // and subtitle downloads to Emby's normal library maintenance.
            var options=new MetadataRefreshOptions(fileSystem){
                Recursive=false,RefreshPaths=new[]{dir}.Concat(paths).Distinct().ToArray(),
                EnableThumbnailImageExtraction=false,EnableSubtitleDownloading=false,
                ImageRefreshMode=MetadataRefreshMode.ValidationOnly
            };
            try{await folder.ValidateChildren(new Progress<double>(),CancellationToken.None,options,false);}
            catch{
                monitor.ReportFileSystemChanged(dir);
                throw;
            }
            // Some libraries return before inserting a new version. Submit a
            // folder notification if a published file is still absent from the index.
            if(paths.Any(path=>File.Exists(path)&&library.FindByPath(path,false)==null))
                monitor.ReportFileSystemChanged(dir);
        }finally{
            lock(folderScans){if(folderScans[dir]==completion.Task)folderScans.Remove(dir);}
            completion.TrySetResult();
        }
    }
    void RefreshCopyFolder(long itemId,string output,long owner,string name,Guid ticket){
        _=Task.Run(async()=>{
            try{await ScanFolder(itemId,new[]{output});}
            catch(Exception e){Audit(owner,name,"Scanning after deletion",e.Message,ticket);}
        });
    }
}
