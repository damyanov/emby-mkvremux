namespace MKVRemux;

internal static class BatchScan {
    internal static bool Saved(string status)=>status is "Copy created" or "Replaced" ||
        status?.StartsWith("Copy created;",StringComparison.Ordinal)==true ||
        status?.StartsWith("Replaced;",StringComparison.Ordinal)==true;
    internal static bool Terminal(string status)=>status is "Finished" or "Failed" or "Canceled" or "Interrupted";
    internal static IEnumerable<IGrouping<string,T>> PendingFolders<T>(string jobStatus,bool running,IEnumerable<T> rows,Func<T,bool> pending,Func<T,string> path)=>
        (Terminal(jobStatus)&&!running?rows.Where(pending):Enumerable.Empty<T>()).GroupBy(row=>Path.GetDirectoryName(path(row)),OperatingSystem.IsWindows()?StringComparer.OrdinalIgnoreCase:StringComparer.Ordinal);
}
