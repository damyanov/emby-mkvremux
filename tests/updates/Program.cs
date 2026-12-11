using MKVRemux;

static void Require(bool expected,string message) {
    if(!expected)throw new Exception(message);
}
var root=Directory.CreateTempSubdirectory("mkvremux-update-tests-").FullName;
try {
    var dist=args[0];
    var release=StableRelease.Parse(File.ReadAllText(Path.Combine(dist,"release-info.txt")));
    var archive=File.ReadAllBytes(Path.Combine(dist,"MKVRemux-linux.zip"));
    var files=PluginUpdates.Payload(release,archive,true);
    Require(PluginUpdates.Payload(release,archive,false).Length==1,"DLL only payload");
    var bad=archive.ToArray();bad[0]^=1;
    try{PluginUpdates.Payload(release,bad,true);throw new Exception("Corrupt archive accepted");}catch(InvalidDataException){}
    var plugins=Directory.CreateDirectory(Path.Combine(root,"plugins")).FullName;
    var web=Directory.CreateDirectory(Path.Combine(root,"dashboard-ui")).FullName;
    var dll=Path.Combine(plugins,"MKVRemux.dll");var js=Path.Combine(web,PluginUpdates.Asset);
    var index=Path.Combine(web,"index.html");
    File.WriteAllText(index,"<body></body>");
    File.WriteAllText(dll,"old");
    var old=new Version(2,4,1);
    UpdateInfo Check(Version version)=>PluginUpdates.Inspect(release,version,plugins,root,release.Build);
    Require(Check(old).NeedsInstaller,"Missing index registration must be reported");
    var unrelated="<!-- <script src='mkvremux-2.0.0.js'></script> --><script src='other.js'></script>";
    File.WriteAllText(index,"<body>"+unrelated+"<script src='mkvremux-2.1.0.js'></script><script src='mkvremux-2.1.0.js'></script></body>");
    DashboardStatus Inspect(string token=null)=>DashboardIntegration.Check(plugins,root,files[1],token);
    var repair=Inspect();Require(repair.CanRebuild&&repair.Files.Length==2,"Repair duplicate registrations and missing asset");
    var previous=File.ReadAllText(index);
    File.AppendAllText(index," ");
    try{Inspect(repair.Fingerprint);throw new Exception("Stale repair accepted");}catch(IOException){}
    File.WriteAllText(index,previous);
    Inspect(repair.Fingerprint);
    Require(File.ReadAllText(index).Contains(unrelated)&&!Inspect().CanRebuild,"Preserve unrelated markup and reach healthy state");
    Require(File.ReadAllText(Directory.GetFiles(plugins,"*.html.bak").Single())==previous,"Index backup");
    var marker=Path.Combine(plugins,"MKVRemux.violentmonkey.previous");
    File.WriteAllText(marker,"none");File.Delete(js);
    Require(!Inspect().CanRebuild&&Inspect().Message.Contains("also detected"),"Report dual loader in browser mode");
    Inspect(repair.Fingerprint);Require(!File.Exists(js),"Browser mode never writes web assets");File.Delete(marker);
    File.WriteAllText(index,$"<script src=\"{PluginUpdates.Asset}\" defer></script>");
    File.WriteAllText(js,"old dashboard");
    var before=Check(old);
    Require(before.CanInstall&&before.Files.Length==2,"Web upgrade preview");
    PluginUpdates.ReplaceFiles(before.Files,files);
    Require(Check(old).RestartRequired,"Restart pending");
    Require(Check(release.Plugin).Message.Contains("up to date"),"Current plugin");
    Require(PluginUpdates.Inspect(release,release.Plugin,plugins,root,release.Build-1).Message.Contains("newer installer"),"Installer-only update");
    File.WriteAllText(Path.Combine(plugins,"MKVRemux.violentmonkey.previous"),"none");
    File.WriteAllText(dll,"old");var browser=Check(old);
    Require(browser.CanInstall&&browser.Files.Length==1,"Browser mode");
    File.Delete(index);
    PluginUpdates.ReplaceFiles(browser.Files,PluginUpdates.Payload(release,archive,false));
    Require(Check(old).RestartRequired,"Browser mode independent of dashboard");
    if(!OperatingSystem.IsWindows()){
        var mode=File.GetUnixFileMode(plugins);
        File.SetUnixFileMode(plugins,UnixFileMode.UserRead|UnixFileMode.UserExecute);
        try{
            if(Environment.UserName!="root"){
                var blocked=Check(old);Require(blocked.NeedsInstaller&&!blocked.CanInstall&&blocked.Message.Contains(plugins),"Service permissions fallback");
            }
        }finally{File.SetUnixFileMode(plugins,mode);}
        File.Move(dll,dll+".original"); File.CreateSymbolicLink(dll,dll+".original");
        Require(Check(old).NeedsInstaller,"Symlink target refused");
        File.Delete(dll);File.Move(dll+".original",dll);
    }
    // A failed staged write must leave live payloads unchanged.
    var original=File.ReadAllBytes(dll);
    try{PluginUpdates.ReplaceFiles(new[]{dll,Path.Combine(root,"absent")},files);throw new Exception("Missing destination accepted");}catch(IOException){}
    Require(original.SequenceEqual(File.ReadAllBytes(dll)),"Failed stage retained DLL");
    Console.WriteLine("Web and browser updates, integrity, restart, permission fallback and failed staging passed.");
} finally { Directory.Delete(root,true); }
