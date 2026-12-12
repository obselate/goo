import Microsoft.CodeAnalysis
import Microsoft.CodeAnalysis.CSharp
import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Net
import System.Text
import System.Xml.Linq

internal data class Entry(Id string, Summary string) : IEquatable[Entry] {
    public prop Name string {
        get -> Id[2 ..].Split('(')[0]
    }
    public prop Owner string {
        get -> if Id.StartsWith("T:") {
            Name
        } else {
            Name[.. Name.LastIndexOf('.')]
        }
    }
}

internal class Reference {
    shared {
        private func read(path string)[]Entry {
            let xml = XDocument.Load(path)
            for tag in xml.Descendants().Where(e -> !e.HasElements && e.IsEmpty).ToArray() {
                let attribute = tag.Attributes().FirstOrDefault()
                if attribute != nil {
                    tag.Value = attribute.Value
                }
            }
            return xml
                .Descendants("member")
                .Select(
                m -> Entry(
                    m.Attribute("name")?.Value ?? throw InvalidDataException("Missing API member name"),
                    WebUtility.HtmlEncode(m.Element("summary")?.Value.Trim() ?? "")
                )
            )
                .ToArray()
        }

        public func Write(root string, output string, template string) {
            let bin = Path.Combine(root, "Goo.Wasm/bin/Release/net11.0")
            let assemblies = []string{"Goo", "Goo.Wasm"}
            let refs = List[MetadataReference]()
            for path in(AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES") as string ?? "").Split(Path.PathSeparator) {
                refs.Add(MetadataReference.CreateFromFile(path))
            }
            let entries = List[Entry]()
            for assembly in assemblies {
                refs.Add(MetadataReference.CreateFromFile(Path.Combine(bin, assembly + ".dll")))
                entries.AddRange(read(Path.Combine(bin, assembly + ".xml")))
            }
            let compilation = CSharpCompilation.Create("Reference", references: refs)
            let types = entries.Where(e -> e.Id.StartsWith("T:")).Select(e -> e.Name).ToHashSet()
            let groups = entries
                .Where(e -> types.Contains(e.Owner))
                .GroupBy(e -> e.Owner)
                .OrderBy(g -> g.Key, StringComparer.Ordinal)
                .ToArray()
            let folder = Path.Combine(output, "api")
            Directory.CreateDirectory(folder)
            let format = SymbolDisplayFormat.MinimallyQualifiedFormat
            let titles = groups.ToDictionary(
                g -> g.Key,
                g -> WebUtility.HtmlEncode(compilation.GetTypeByMetadataName(g.Key)?.ToDisplayString(format) ?? g.Key)
            )
            let menu = StringBuilder("<h2><a href=\"index.html\">API reference</a></h2><ul>")
            let index = StringBuilder()
            for group in groups {
                let name = group.Key
                let title = titles[name]
                let href = Uri.EscapeDataString(name) + ".html"
                let link = "<a href=\"$href\">$title</a>"
                let members = group.Where(e -> !e.Id.StartsWith("T:")).Select(e -> e.Name.Split('.').Last()).Distinct()
                let search = WebUtility.HtmlEncode(string.Join(" ", members))
                menu.Append("<li data-members=\"$search\">$link</li>")
                let summary = group.FirstOrDefault(e -> e.Id.StartsWith("T:"))?.Summary ?? ""
                index.Append("<h3>$link</h3><p>$summary</p>")
            }
            let page = template.Replace("{{root}}", "../").Replace("{{nav}}", menu.Append("</ul>").ToString())
            File.WriteAllText(
                Path.Combine(folder, "index.html"),
                page.Replace("{{title}}", "API reference").Replace("{{content}}", index.ToString())
            )
            for group in groups {
                let name = group.Key
                let body = StringBuilder()
                let summary = group.FirstOrDefault(e -> e.Id.StartsWith("T:"))?.Summary ?? ""
                body.Append("<p>$summary</p>")
                for kind in group.Where(e -> !e.Id.StartsWith("T:")).GroupBy(e -> e.Id[0]) {
                    let title = switch kind.Key {
                        case 'P': "Properties"
                        case 'M': "Methods"
                        case 'E': "Events"
                        default: "Fields"
                    }
                    body.Append("<h2 id=\"$title\">$title</h2>")
                    for item in kind {
                        let symbol = DocumentationCommentId.GetFirstSymbolForDeclarationId(item.Id, compilation)
                        let signature = WebUtility.HtmlEncode(symbol?.ToDisplayString(format) ?? item.Id[2 ..])
                        let property = item.Name.Split('.').Last()
                        let anchor = if kind.Key == 'P' {
                            " id=\"$property\""
                        } else {
                            ""
                        }
                        body.Append("<h3$anchor><code>$signature</code></h3><p>${item.Summary}</p>")
                    }
                }
                let current = "href=\"" + Uri.EscapeDataString(name) + ".html\""
                File.WriteAllText(
                    Path.Combine(folder, name + ".html"),
                    page
                        .Replace(current, current + " aria-current=\"page\"")
                        .Replace("{{title}}", name[.. (name.LastIndexOf('.') + 1)] + titles[name])
                        .Replace("{{content}}", body.ToString())
                )
            }
            Console.WriteLine("Built ${groups.Length} API pages from ${entries.Count} XML entries.")
        }
    }
}
