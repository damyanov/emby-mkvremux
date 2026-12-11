using System.Diagnostics;
using System.Text;
using System.Text.Json;
namespace MKVRemux;

internal static class Tool {
    internal static string Executable() {
        var custom=Plugin.Current?.Configuration.Executable;
        var candidates=new[]{Environment.GetEnvironmentVariable("MKVREMUX_BINARY"), OperatingSystem.IsWindows()?Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"MKVToolNix","mkvmerge.exe"):null,"/var/packages/mkvtoolnix/target/bin/mkvmerge","/usr/local/bin/mkvmerge","/usr/bin/mkvmerge","/opt/homebrew/bin/mkvmerge","/Applications/MKVToolNix.app/Contents/MacOS/mkvmerge"};
        string exe=string.IsNullOrWhiteSpace(custom)?candidates.FirstOrDefault(File.Exists):custom;
        if(exe==null||!Path.IsPathFullyQualified(exe)||!new[]{"mkvmerge","mkvmerge.exe"}.Contains(Path.GetFileName(exe),StringComparer.OrdinalIgnoreCase)||!File.Exists(exe))
            throw new FileNotFoundException("Set the absolute path to the mkvmerge executable in MKVRemux settings.");
        return exe;
    }
    internal static async Task<string> Run(string[] args,CancellationToken cancel=default,Action<int> progress=null,ResourceGroup group=null) {
        var start=new ProcessStartInfo(Executable()){UseShellExecute=false,RedirectStandardOutput=true,RedirectStandardError=true,CreateNoWindow=true};
        // Emby bundles private system libraries. External MKVToolNix must resolve its own dependencies.
        if(OperatingSystem.IsLinux() && start.Environment.TryGetValue("LD_LIBRARY_PATH",out var loaderPath)){
            string app=Path.TrimEndingDirectorySeparator(AppContext.BaseDirectory);
            string lib=Path.GetFullPath(Path.Combine(app,"..","lib"));
            var filtered=loaderPath.Split(':',StringSplitOptions.RemoveEmptyEntries)
                .Where(p=>!string.Equals(Path.TrimEndingDirectorySeparator(p),app,StringComparison.Ordinal)
                       &&!string.Equals(Path.TrimEndingDirectorySeparator(p),lib,StringComparison.Ordinal));
            start.Environment["LD_LIBRARY_PATH"]=string.Join(':',filtered);
            start.WorkingDirectory=Path.GetTempPath();
        }
        foreach(var arg in args)start.ArgumentList.Add(arg);
        group?.Prepare(start);
        using var proc=Process.Start(start)??throw new IOException("Could not start mkvmerge.");
        group?.Attach(proc);
        using var stop=cancel.Register(()=>{try{proc.Kill(true);}catch(InvalidOperationException){}});
        var stderr=proc.StandardError.ReadToEndAsync();
        async Task<string> Read(){
            if(progress==null)return await proc.StandardOutput.ReadToEndAsync();
            var tail=new StringBuilder();
            while(await proc.StandardOutput.ReadLineAsync() is string line){
                const string prefix="#GUI#progress ";
                if(line.StartsWith(prefix)&&int.TryParse(line[prefix.Length..].TrimEnd('%'),out int percent))progress(Math.Clamp(percent,0,100));
                else {tail.AppendLine(line);if(tail.Length>4096)tail.Remove(0,tail.Length-4096);}
            }
            return tail.ToString();
        }
        var stdout=Read();
        await Task.WhenAll(stdout,stderr,proc.WaitForExitAsync());cancel.ThrowIfCancellationRequested();
        if(proc.ExitCode!=0){string message=(stderr.Result+" "+stdout.Result).Trim();throw new IOException($"{start.FileName} exited {proc.ExitCode}. {message[..Math.Min(1200,message.Length)]}");}
        return stdout.Result;
    }
    internal static async Task<Plan> Inspect(string path,int[] keep=null,CancellationToken cancel=default){
        // Identify via a private output file. This preserves the complete report independently of stdout buffering.
        var directory=Directory.CreateTempSubdirectory("mkvremux-");
        try {
            var report=Path.Combine(directory.FullName,"identify.json");
            await Run(new[]{"--output-charset","UTF-8","--redirect-output",report,"-J",path},cancel);
            var bytes=await File.ReadAllBytesAsync(report,cancel);
            try {
                ReadOnlyMemory<byte> data=bytes;if(bytes.AsSpan().StartsWith(new byte[]{239,187,191}))data=data[3..];
                using var doc=JsonDocument.Parse(data);
                return RemuxService.ReadPlan(doc.RootElement,path,keep);
            } catch(Exception e) when(e is JsonException or KeyNotFoundException or FormatException or InvalidOperationException){
                throw new IOException($"Reading tracks: {Executable()}, exit 0, {bytes.Length} bytes. {e.Message}",e);
            }
        }finally{directory.Delete(true);}
    }
}
