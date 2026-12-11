using MediaBrowser.Controller.Net;
using MediaBrowser.Model.Services;

namespace MKVRemux;

[Authenticated(Roles="Admin"),Route("/MKVRemux/Updates","GET")]
public class CheckPluginUpdate : IReturn<UpdateInfo> {}

[Authenticated(Roles="Admin"),Route("/MKVRemux/Updates/Install","POST")]
public class InstallPluginUpdate : IReturn<Outcome> {
    public string Release { get; set; }
    public string Checksum { get; set; }
}

public partial class RemuxService {
    static readonly SemaphoreSlim UpdateGate=new(1,1);
    void UpdateAdmin() { if(!Caller.Policy.IsAdministrator)throw new UnauthorizedAccessException("Administrator access required."); }
    UpdateInfo InspectUpdate(StableRelease r) {
        var p=Plugin.Current;var v=p.GetType().Assembly.GetName().Version;
        return PluginUpdates.Inspect(r,new Version(v.Major,v.Minor,v.Build),p.PluginDirectory,p.SystemDirectory,p.BundledBuild);
    }
    public async Task<UpdateInfo> Get(CheckPluginUpdate req) {
        UpdateAdmin();return InspectUpdate(await PluginUpdates.Latest());
    }
    public async Task<Outcome> Post(InstallPluginUpdate req) {
        UpdateAdmin();
        if(!await UpdateGate.WaitAsync(0))throw new IOException("Another plugin update is running.");
        try {
            var r=await PluginUpdates.Latest();
            if(req.Release!=r.Tag||req.Checksum!=r.ZipHash)throw new IOException("Release changed. Check for updates again.");
            var info=InspectUpdate(r);
            if(!info.CanInstall)throw new IOException(info.Message);
            var bytes=PluginUpdates.Payload(r,await PluginUpdates.Download(r),info.Integration=="web");
            var directory=Plugin.Current.PluginDirectory;
            // CLI installers reserve this same name with mkdir. CreateNew excludes both files and directories.
            using var held=new FileStream(Path.Combine(directory,".MKVRemux.setup.lock"),FileMode.CreateNew,
                FileAccess.Write,FileShare.None,1,FileOptions.DeleteOnClose);
            var current=InspectUpdate(r);
            if(!current.CanInstall||!info.Files.SequenceEqual(current.Files))throw new IOException("Installation changed. Check again.");
            PluginUpdates.ReplaceFiles(info.Files,bytes);
            Plugin.Current.Host.NotifyPendingRestart();
            return new(){Message="Update installed on disk. Restart Emby to activate "+r.Plugin+"."};
        } finally {UpdateGate.Release();}
    }
}
