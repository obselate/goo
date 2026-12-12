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
            let topics = Dictionary[string, string]{
                ["Components/Elements and state"] = "Blob Button Callback Cell Context Element Observable",
                ["Components/Overlays and portals"] = "Overlay Portal Popup",
                ["Components/Virtual lists"] = "Virtual Scroll",
                ["Layout/Containers and grids"] = "Column Container Row Grid Dock",
                ["Layout/Flex and alignment"] = "Align Justify Flex Direction Display Position Overflow Visibility",
                ["Layout/Size and measurements"] = "Layout Edges Length Point",
                ["Appearance/Themes and styles"] = "Style Theme Color Border BoxShadow Transform",
                ["Appearance/Motion"] = "Anim Easing Motion Simulation Transition LayoutTransition",
                [
                    "Text/Typography"
                ] = "Font TextAlign TextDecoration TextShadow TextStyle TextTransform TextTrimming TextWrap TextSpan",
                ["Text/Editing and selection"] = "Text EnterAction InputPurpose FocusedEditor",
                ["Text/Rich text"] = "RichText",
                ["Input/Keys and pointers"] = "Key Pointer Cursor Wheel Focus",
                ["Input/Gestures"] = "Gesture DoubleTap LongPress Pan Tap Press TransformGesture",
                ["Input/Accessibility"] = "Accessibility",
                [
                    "Input/Clipboard and drag"
                ] = "Clipboard Drag Drop Transfer DataTransfer NativeData NativeFile NativeTransfer WindowClipboard",
                [
                    "Rendering/Drawing and paths"
                ] = "Blend Fill Gradient LinearGradient RadialGradient Paint Shape Stroke Svg Vector",
                ["Rendering/Images and assets"] = "Assets Image AsyncImage DynamicImage ContentFit",
                ["Rendering/GPU and shaders"] = "Gpu Shader Vulkan",
                [
                    "Rendering/Devices and surfaces"
                ] = "Graphics Renderer Rendering Software Offscreen MacSoftware WindowsSoftware",
                ["Windows/Window management"] = "Window SizeToContent",
                [
                    "Windows/Backdrops and layers"
                ] = "LayerWindow MacOSBackdrop WaylandBackdrop WindowsBackdrop WindowBackdrop",
                ["Windows/Embedding"] = "Embedding Wasm",
                [
                    "Platform/App lifecycle"
                ] = "Application Activation Platform SingleInstance SessionLock SystemTheme DevTools",
                ["Platform/Dialogs and menus"] = "FileDialog MessageBox NativeDialog NativeMenu",
                ["Platform/Notifications and tray"] = "Notification Tray",
            }
            let prefixes = topics
                .SelectMany(
                pair -> pair.Value.Split(' ').Select(prefix -> KeyValuePair[string, string](prefix, pair.Key))
            )
                .OrderByDescending(pair -> pair.Key.Length)
                .ToArray()
            let categories = groups.ToDictionary(
                g -> g.Key,
                g -> prefixes.FirstOrDefault(pair -> g.Key.StartsWith("Goo." + pair.Key, StringComparison.Ordinal))
                    .Value ??
                    "Other/Types"
            )
            let menu = StringBuilder("<a href=\"index.html\">API reference</a>")
            let index = StringBuilder("<div class=\"catalog\">")
            let ordered = topics.Keys.ToList()
            let sections = groups.GroupBy(g -> categories[g.Key]).OrderBy(g -> ordered.IndexOf(g.Key))
            for section in sections.GroupBy(g -> g.Key.Split('/')[0]) {
                let title = section.Key
                let overview = string.Join(" · ", section.Select(g -> g.Key.Split('/')[1]))
                menu.Append("<details><summary>$title</summary>")
                index.Append("<details id=\"$title\"><summary>$title<small>$overview</small></summary>")
                for topic in section {
                    let subtitle = topic.Key.Split('/')[1]
                    let heading = "<summary>$subtitle</summary><ul>"
                    menu.Append("<details>$heading")
                    index.Append("<details open>$heading")
                    for group in topic {
                        let name = group.Key
                        let href = Uri.EscapeDataString(name) + ".html"
                        let link = "<a href=\"$href\">${titles[name]}</a>"
                        let members = group
                            .Where(e -> !e.Id.StartsWith("T:"))
                            .Select(e -> e.Name.Split('.').Last())
                            .Distinct()
                        let search = WebUtility.HtmlEncode(string.Join(" ", members))
                        menu.Append("<li data-members=\"$search\">$link</li>")
                        let summary = group.FirstOrDefault(e -> e.Id.StartsWith("T:"))?.Summary ?? ""
                        index.Append("<li>$link<p>$summary</p></li>")
                    }
                    menu.Append("</ul></details>")
                    index.Append("</ul></details>")
                }
                menu.Append("</details>")
                index.Append("</details>")
            }
            index.Append("</div>")
            let page = template.Replace("{{root}}", "../").Replace("{{nav}}", menu.ToString())
            File.WriteAllText(
                Path.Combine(folder, "index.html"),
                page
                    .Replace("href=\"index.html\"", "href=\"index.html\" aria-current=\"page\"")
                    .Replace("{{title}}", "API reference")
                    .Replace("{{content}}", index.ToString())
            )
            for group in groups {
                let name = group.Key
                let body = StringBuilder()
                let summary = group.FirstOrDefault(e -> e.Id.StartsWith("T:"))?.Summary ?? ""
                let topic = categories[name].Split('/')
                body.Append(
                    "<p class=\"topic\"><a href=\"index.html#${topic[0]}\">${topic[0]}</a> / ${topic[1]}</p><p>$summary</p>"
                )
                for kind in group.Where(e -> !e.Id.StartsWith("T:")).GroupBy(e -> e.Id[0]) {
                    let title = switch kind.Key {
                        case 'P': "Properties"
                        case 'M': "Methods"
                        case 'E': "Events"
                        default: "Fields"
                    }
                    body.Append(
                        "<details class=\"members\" id=\"$title\" open><summary>$title<small>${kind.Count()}</small></summary>"
                    )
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
                    body.Append("</details>")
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
