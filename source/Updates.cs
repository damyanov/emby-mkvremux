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

[Authenticated(Roles="Admin"),Route("/MKVRemux/DashboardIntegration","GET")]
public class InspectDashboard : IReturn<DashboardStatus> {}
[Authenticated(Roles="Admin"),Route("/MKVRemux/DashboardIntegration/Rebuild","POST")]
public class RebuildDashboard : IReturn<Outcome> { public string Fingerprint {get;set;} }

public partial class RemuxService {
    static readonly SemaphoreSlim UpdateGate=new(1,1);
    void UpdateAdmin() { if(!Caller.Policy.IsAdministrator)throw new UnauthorizedAccessException("Administrator access required."); }
    DashboardStatus Dashboard(string approved=null) {
        var p=Plugin.Current;
        using var resource=typeof(Plugin).Assembly.GetManifestResourceStream("MKVRemux.dashboard.js");
        using var buffer=new MemoryStream();resource.CopyTo(buffer);
        var status=DashboardIntegration.Check(p.PluginDirectory,p.SystemDirectory,buffer.ToArray(),approved);
        if(approved==null && status.CanRebuild && PendingDashboardRestart()){
            status.CanRebuild=false;status.Message+=" Restart Emby to load the installed plugin first.";
        }
        return status;
    }
    bool PendingDashboardRestart()=>System.Reflection.AssemblyName.GetAssemblyName(Path.Combine(Plugin.Current.PluginDirectory,"MKVRemux.dll")).Version!=typeof(Plugin).Assembly.GetName().Version;
    public object Get(InspectDashboard req){UpdateAdmin();return Dashboard();}
    public object Post(RebuildDashboard req){
        UpdateAdmin();
        if(!UpdateGate.Wait(0))throw new IOException("Another setup operation is running.");
        try{
            var directory=Plugin.Current.PluginDirectory;
            using var held=new FileStream(Path.Combine(directory,".MKVRemux.setup.lock"),FileMode.CreateNew,FileAccess.Write,FileShare.None,1,FileOptions.DeleteOnClose);
            var preview=Dashboard();
            if(!preview.CanRebuild || string.IsNullOrEmpty(req.Fingerprint) || preview.Fingerprint!=req.Fingerprint)
                throw new IOException("Rebuild unavailable or dashboard changed. Check again. "+preview.Message);
            return new Outcome{Message=Dashboard(req.Fingerprint).Message};
        }finally{UpdateGate.Release();}
    }
    UpdateInfo InspectUpdate(StableRelease r) {
        var p=Plugin.Current;
        return PluginUpdates.Inspect(r,Version.Parse(Plugin.RunningVersion),p.PluginDirectory,p.SystemDirectory,p.BundledBuild);
    }
    public async Task<object> Get(CheckPluginUpdate req) {
        UpdateAdmin();return InspectUpdate(await PluginUpdates.Latest());
    }
    public async Task<object> Post(InstallPluginUpdate req) {
        UpdateAdmin();
        if(!await UpdateGate.WaitAsync(0))throw new IOException("Another plugin update is running.");
        try {
            var r=await PluginUpdates.Latest();
            if(req.Release!=r.Commit||req.Checksum!=r.ZipHash)throw new IOException("Release changed. Check for updates again.");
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
            return new Outcome{Message="Update installed on disk. Restart Emby to activate "+r.Plugin+"."};
        } finally {UpdateGate.Release();}
    }
}
