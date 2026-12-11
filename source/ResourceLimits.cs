using System.Diagnostics;
using System.Globalization;
namespace MKVRemux;

public sealed class ResourceCaps {
    public double? Cpu {get;set;}
    public double? Read {get;set;}
    public double? Write {get;set;}
    public bool Active=>Cpu.HasValue||Read.HasValue||Write.HasValue;
    public void Validate(){
        foreach(var n in new[]{Cpu,Read,Write})if(n.HasValue&&(!double.IsFinite(n.Value)||n<=0))throw new ArgumentException("Limits must be positive finite numbers.");
        if(Cpu>100)throw new ArgumentException("CPU exceeds 100%.");
    }
}
internal sealed class ResourceGroup:IDisposable {
    readonly string path;
    ResourceGroup(string path){this.path=path;}
    static string Device(string file){
        var real=Path.GetFullPath(file);
        foreach(var l in File.ReadLines("/proc/self/mountinfo").Select(s=>s.Split(' ')).OrderByDescending(a=>a[4].Length)){
            var mount=l[4].Replace(@"\040"," ");
            if(real!=mount&&!real.StartsWith(mount.TrimEnd('/')+"/",StringComparison.Ordinal))continue;
            if(Directory.Exists("/sys/dev/block/"+l[2]))return l[2];
            string source=l[Array.IndexOf(l,"-")+2];
            if(source.StartsWith("/dev/")){
                var target=File.ResolveLinkTarget(source,true)?.FullName??source;
                var dev="/sys/class/block/"+Path.GetFileName(target)+"/dev";
                if(File.Exists(dev))return File.ReadAllText(dev).Trim();
            }
            break;
        }
        throw new IOException("Cannot identify a controllable block device for this output or input.");
    }
    static int CpuCount()=>File.ReadAllText("/sys/devices/system/cpu/online").Trim().Split(',').Sum(s=>{var p=s.Split('-');return p.Length==1?1:int.Parse(p[1])-int.Parse(p[0])+1;});
    public static ResourceGroup Create(ResourceCaps caps,string input,string output){
        caps.Validate();
        if(!OperatingSystem.IsLinux())throw new PlatformNotSupportedException("No verified enforcement method on this platform.");
        var cg=File.ReadLines("/proc/self/cgroup").FirstOrDefault(s=>s.StartsWith("0::"))??throw new IOException("A delegated cgroup v2 is required.");
        string root=Environment.GetEnvironmentVariable("MKVREMUX_CGROUP_PARENT")??Path.Combine("/sys/fs/cgroup",cg[3..].TrimStart('/'));
        if(!File.Exists(Path.Combine(root,"cgroup.controllers")))throw new IOException("A delegated cgroup v2 is required.");
        var g=new ResourceGroup(Path.Combine(root,"mkvremux-"+Guid.NewGuid().ToString("N")));
        Directory.CreateDirectory(g.path);
        try{
            if(caps.Cpu is double pct){
                long quota=Math.Max(1000,checked((long)Math.Round(100000*CpuCount()*pct/100)));
                var actual=quota+" 100000";var cpu=Path.Combine(g.path,"cpu.max");
                File.WriteAllText(cpu,actual);if(File.ReadAllText(cpu).Trim()!=actual)throw new IOException("CPU quota readback failed.");
            }
            void Limit(string file,string key,double? rate){
                if(rate==null)return;var dev=Device(file);var value=key+"="+Math.Max(1,checked((long)(rate.Value*1_000_000)));
                var io=Path.Combine(g.path,"io.max");File.WriteAllText(io,dev+" "+value);
                if(!File.ReadLines(io).Any(s=>s.StartsWith(dev+" ")&&s.Split(' ').Contains(value)))throw new IOException("I/O limit readback failed.");
            }
            Limit(input,"rbps",caps.Read);Limit(output,"wbps",caps.Write);
            return g;
        }catch{g.Dispose();throw;}
    }
    public void Prepare(ProcessStartInfo start){
        var exe=start.FileName;var args=start.ArgumentList.ToArray();
        start.FileName="/bin/sh";start.ArgumentList.Clear();start.RedirectStandardInput=true;
        foreach(var s in new[]{"-c","IFS= read -r gate && [ \"$gate\" = run ] && exec \"$@\"","mkvremux",exe}.Concat(args))start.ArgumentList.Add(s);
    }
    public void Attach(Process p){
        try{
            File.WriteAllText(Path.Combine(path,"cgroup.procs"),p.Id.ToString());
            if(!File.ReadLines(Path.Combine(path,"cgroup.procs")).Contains(p.Id.ToString()))throw new IOException("Could not verify process isolation.");
            p.StandardInput.WriteLine("run");p.StandardInput.Close();
        }catch{p.StandardInput.Close();p.WaitForExit();throw;}
    }
    public void Dispose(){if(Directory.Exists(path))Directory.Delete(path);}
    public static bool Probe(ResourceCaps caps){
        try{
            using var g=Create(caps,Plugin.Current.DataFolder,Plugin.Current.DataFolder);
            var start=new ProcessStartInfo("/bin/true"){UseShellExecute=false};g.Prepare(start);
            using var p=Process.Start(start);g.Attach(p);p.WaitForExit();return p.ExitCode==0;
        }catch{return false;}
    }
}
