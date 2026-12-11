namespace MKVRemux;

internal static class FileChecksum {
    internal static async Task<string> HashFile(string path,CancellationToken cancel,Action<int> progress=null){
        await using var stream=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read,128*1024,true);
        if(progress==null)return Convert.ToHexString(await System.Security.Cryptography.SHA256.HashDataAsync(stream,cancel));
        using var hash=System.Security.Cryptography.IncrementalHash.CreateHash(System.Security.Cryptography.HashAlgorithmName.SHA256);
        var buffer=new byte[256*1024];long read=0,length=stream.Length;int last=-1,count;
        while((count=await stream.ReadAsync(buffer.AsMemory(),cancel))>0){
            hash.AppendData(buffer,0,count);read+=count;
            int percent=(int)(100d*read/Math.Max(1,length));
            if(percent!=last){progress(percent);last=percent;}
        }
        if(last!=100)progress(100);
        return Convert.ToHexString(hash.GetHashAndReset());
    }
}
