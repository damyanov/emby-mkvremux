using MediaBrowser.Controller.Net;
using MediaBrowser.Model.Services;
using System.Text.Json;
namespace MKVRemux;
[Authenticated(Roles="Admin"), Route("/MKVRemux/Languages","GET")]
public class GetLanguages : IReturn<List<Language>> {}
public class Language {
    public string Name { get; set; }
    public string[] Codes { get; set; }
}
public partial class RemuxService {
    public async Task<object> Get(GetLanguages request) {
        string table = await Tool.Run(new[]{"--ui-language", "en_US", "--list-languages"});
        var detected = ParseLanguages(table);
        using var stream = typeof(RemuxService).Assembly.GetManifestResourceStream("MKVRemux.languages-v103.txt");
        using var reader = new StreamReader(stream);
        var known = ParseLanguages(await reader.ReadToEndAsync());
        // Retain every detected entry, including languages added by newer binaries.
        var keys = detected.Select(l => l.Codes[0]).ToHashSet(StringComparer.OrdinalIgnoreCase);
        detected.AddRange(known.Where(l => keys.Add(l.Codes[0])));
        return detected.OrderBy(l => l.Name, StringComparer.OrdinalIgnoreCase).ToList();
    }
    private static List<Language> ParseLanguages(string table) {
        var languages = new List<Language>();
        foreach (var line in table.Split('\n').Skip(2)) {
            var cells = line.Split('|').Select(s => s.Trim()).ToArray();
            if (cells.Length != 4) continue;
            var codes = cells.Skip(1).Reverse()
                .Where(s => s.Length is 2 or 3 && s.All(c => c >= 'a' && c <= 'z'))
                .Distinct().ToArray();
            if (codes.Length != 0) languages.Add(new Language { Name = cells[0], Codes = codes });
        }
        return languages;
    }
}
