import Markdig
import Markdig.Extensions.AutoIdentifiers
import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Net
import System.Text.RegularExpressions

internal data class Page(Source string, Target string, Title string, Group string) : IEquatable[Page] { }

func ShortTitle(title string) string -> WebUtility.HtmlEncode(title.Split(": ")[0])

let arguments = Environment.GetCommandLineArgs().Skip(1).ToArray()
if arguments.Contains("--help") || arguments.Contains("-h") {
    Console.WriteLine("Usage: Goo.Site CHECKOUT OUTPUT_DIRECTORY")
    return
}
if arguments.Length != 2 {
    throw ArgumentException("Usage: Goo.Site CHECKOUT OUTPUT_DIRECTORY")
}
let root = Path.GetFullPath(arguments[0])
let output = Path.GetFullPath(arguments[1])
let site = Path.Combine(root, "site")
let sections = Dictionary[string, string]{
    ["Get started"] = "README requirements",
    ["Languages"] = "csharp fsharp gsharp visual-basic powershell",
    ["Tutorials"] = "tutorials",
    [
        "Core concepts"
    ] = "guides/cell guides/tree guides/layout guides/style guides/input guides/motion guides/window guides/accessibility guides/testing",
    ["Rendering and media"] = "guides/rendering guides/gpu-surface images svg richtext audio",
    ["Platforms"] = "wasm desktop-integration android",
    ["Developer tools"] = "devtools",
    ["Shipping"] = "shipping migration-0.34 migration-0.33 migration-shaders"
}
let order = sections.Keys.ToList()
let labels = Dictionary[string, string]{
    ["README"] = "Quickstart",
    ["wasm"] = "WebAssembly",
    ["migration-0.33"] = "Migrate to 0.33",
    ["migration-0.34"] = "Migrate to 0.34",
    ["migration-shaders"] = "Migrate to Shader",
    ["devtools/README"] = "Goo DevTools"
}
let hidden = []string{"nuget-readme.md", "platform-preflight.md"}
let pages = Directory
    .GetFiles(Path.Combine(root, "docs"), "*.md", SearchOption.AllDirectories)
    .Where(path -> !hidden.Contains(Path.GetFileName(path)))
    .Select(
    path -> {
        let source = Path.GetRelativePath(root, path).Replace('\\', '/')
        let directory = source[.. source.LastIndexOf('/')]
        let key = source[5 .. ^3]
        let group = order.FirstOrDefault(
            g -> sections[g].Split(' ').Contains(key) || sections[g] == key.Split('/')[0]
        ) ??
            "More"
        let stem = Path.GetFileNameWithoutExtension(path)
        let title = char.ToUpperInvariant(stem[0]).ToString() + stem[1 ..].Replace('-', ' ')
        let heading = File.ReadLines(path).FirstOrDefault(line -> line.StartsWith("# "))
        let target = if source.EndsWith("/README.md") {
            directory + "/index.html"
        } else {
            source[.. ^3] + ".html"
        }
        return Page(
            source,
            target,
            if labels.ContainsKey(key) {
                labels[key]
            } else {
                heading?[2 ..] ?? title
            },
            group
        )
    }
)
    .OrderBy(p -> sections.ContainsKey(p.Group) ? order.IndexOf(p.Group) : order.Count)
    .ThenBy(p -> sections.ContainsKey(p.Group) ? Array.IndexOf(sections[p.Group].Split(' '), p.Source[5 .. ^3]) : 0)
    .ThenBy(p -> !p.Target.EndsWith("/index.html"))
    .ThenBy(p -> p.Title, StringComparer.Ordinal)
    .ToArray()
let nav = string.Concat(
    pages.GroupBy(p -> p.Group).Select(
        g -> {
            let items = g.Select(p -> "<li><a href=\"{{root}}${p.Target}\">${ShortTitle(p.Title)}</a></li>")
            return "<details><summary>${g.Key}</summary><ul>${string.Concat(items)}</ul></details>"
        }
    )
)
let pipeline = MarkdownPipelineBuilder().UsePipeTables().UseAutoIdentifiers(AutoIdentifierOptions.GitHub).Build()
let links = Regex(`(?<attribute>href|src)="(?<target>[^"]+)"`)
let firstHeading = Regex(`<h1[^>]*>.*?</h1>\s*`)
let template = File.ReadAllText(Path.Combine(site, "page.html"))
let assets = HashSet[string]()
let missing = List[string]()
let failures = List[string]()
let readme = File.ReadAllText(Path.Combine(root, "README.md"))
let quickstart = readme[readme.IndexOf("## Use\n") .. readme.IndexOf("## Languages\n")]
for page in pages {
    try {
        let directory = Path.GetDirectoryName(Path.Combine(root, page.Source)) ??
            throw InvalidOperationException("Missing parent directory")
        let markdown = File.ReadAllText(Path.Combine(root, page.Source))
        let html = links.Replace(
            Markdown.ToHtml(markdown, pipeline),
            (match Match) -> {
                let target = WebUtility.HtmlDecode(match.Groups["target"].Value)
                if target == "style.md#language" {
                    return "href=\"../../api/Goo.Style.html#Language\""
                }
                if target == "motion.md#layout-position-simulations" {
                    return "href=\"motion.html#layout-bounds-simulations\""
                }
                if target.StartsWith("#") || Regex.IsMatch(target, `^([A-Za-z][A-Za-z0-9+.-]*:|//)`) {
                    return match.Value
                }
                let end = target.IndexOfAny([]char{'#', '?'})
                let path = if end < 0 {
                    target
                } else {
                    target[.. end]
                }
                let suffix = if end < 0 {
                    ""
                } else {
                    target[end ..]
                }
                let destination = Path.GetFullPath(Path.Combine(directory, Uri.UnescapeDataString(path)))
                let local = Path.GetRelativePath(root, destination).Replace('\\', '/')
                let url = if local.StartsWith("docs/") && File.Exists(destination) {
                    if !local.EndsWith(".md") {
                        assets.Add(local)
                        path
                    } else if path.EndsWith("README.md") {
                        path[.. ^9] + "index.html"
                    } else {
                        path[.. ^3] + ".html"
                    }
                } else {
                    if !File.Exists(destination) && !Directory.Exists(destination) {
                        missing.Add(page.Source + ": " + target)
                    }
                    let kind = if Directory.Exists(destination) {
                        "tree"
                    } else {
                        "blob"
                    }
                    "https://github.com/obselate/goo/$kind/main/$local"
                }
                return match.Groups["attribute"].Value + "=\"" + WebUtility.HtmlEncode(url + suffix) + "\""
            }
        )
        let current = "href=\"{{root}}${page.Target}\""
        let file = Path.Combine(output, page.Target)
        Directory.CreateDirectory(
            Path.GetDirectoryName(file) ?? throw InvalidOperationException("Missing parent directory")
        )
        let body = firstHeading.Replace(html, "", 1)
        let intro = if page.Source == "docs/README.md" {
            Markdown.ToHtml(quickstart.Replace("docs/requirements.md", "requirements.html"), pipeline)
        } else {
            ""
        }
        File.WriteAllText(
            file,
            template
                .Replace("{{nav}}", nav.Replace(current, current + " aria-current=\"page\""))
                .Replace("{{title}}", WebUtility.HtmlEncode(page.Title))
                .Replace("{{root}}", string.Concat(Enumerable.Repeat("../", page.Target.Count(c -> c == '/'))))
                .Replace("{{content}}", intro + body)
        )
    } catch (error Exception) {
        failures.Add(page.Source + ": " + error.Message)
    }
}
for local in assets {
    Directory.CreateDirectory(
        Path.GetDirectoryName(Path.Combine(output, local)) ??
            throw InvalidOperationException("Missing parent directory")
    )
    File.Copy(Path.Combine(root, local), Path.Combine(output, local), true)
}
for line in missing {
    failures.Add("Missing link target in " + line)
}
if failures.Count != 0 {
    throw InvalidOperationException("Pages failed to convert:\n" + string.Join("\n", failures))
}
Console.WriteLine("Built ${pages.Length} pages in $output.")
Reference.Write(root, output, template)
