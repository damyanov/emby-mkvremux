using System.Security.Cryptography;

namespace MKVRemux;

public partial class RemuxService {
    static readonly SemaphoreSlim checksumReader=new(1,1);
    static void StartCopyChecksum(string destination,string token,FileStream stream,JobFile row){
        lock(Sync){row.ChecksumStatus="Pending";}
        _=Task.Run(async()=>{
            using(stream){
                await checksumReader.WaitAsync();
                try{
                    var digest=Convert.ToHexString(await SHA256.HashDataAsync(stream));
                    // A later operation may have replaced or removed the directory entry.
                    await MediaChange.WaitAsync();
                    try{
                        var current=await Tool.Inspect(destination);
                        if(current.Token!=token)throw new IOException("Copy changed during background verification.");
                        lock(Sync){Remember(destination,token,digest);row.ChecksumStatus="Verified";Save();}
                    }finally{MediaChange.Release();}
                }catch(Exception e){
                    lock(Sync){
                        row.ChecksumStatus="Failed";Save();
                        var job=history?.FirstOrDefault(j=>j.Files.Contains(row));
                        if(job!=null)Audit(job.Owner,row.Name,"Background checksum",e.Message,job.Ticket);
                    }
                }finally{checksumReader.Release();}
            }
        });
    }
}
