using static MKVRemux.FileChecksum;

namespace MKVRemux;

internal static class VerifiedFile {
    internal static async Task Remove(string path,string token) {
        // Reserve the directory entry, then check the actual reserved bytes before unlinking it.
        var reserved=Path.Combine(Path.GetDirectoryName(path),".mkvremux-delete-"+Guid.NewGuid().ToString("N")+".tmp");
        File.Move(path,reserved);
        try {
            if(new FileInfo(reserved).LinkTarget!=null || !token.EndsWith(":"+await HashFile(reserved,default),StringComparison.Ordinal))
                throw new IOException("File changed before deletion.");
            File.Delete(reserved);
        } catch {
            if(!File.Exists(path))File.Move(reserved,path);
            else throw new IOException("File changed during deletion. Preserved at "+reserved);
            throw;
        }
    }
}
