import Microsoft.CodeAnalysis
import Microsoft.CodeAnalysis.CSharp
import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Net
import System.Text
import System.Text.RegularExpressions
import System.Xml.Linq

internal data class ApiType(
    Name string,
    Symbol INamedTypeSymbol,
    Category string,
    Kind string,
    Summary string,
    Members[]ISymbol
) : IEquatable[ApiType] {
    public prop Title string {
        get -> WebUtility.HtmlEncode(Symbol.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat))
    }
    public prop Link string {
        get -> "<a href=\"${Uri.EscapeDataString(Name)}.html\">$Title</a>"
    }
}

internal class Reference {
    shared {
        private func description(tag XElement?) string {
            let text = tag?.Value.Trim() ?? ""
            return WebUtility.HtmlEncode(Regex.Replace(text, `<see cref="([^"]+)"\s*/>`, "$1"))
        }

        private func typeGroup(symbol INamedTypeSymbol) string {
            if symbol.BaseType?.ToDisplayString() == "System.Attribute" {
                return "Attributes"
            }
            return switch symbol.TypeKind {
                case TypeKind.Enum: "Enums"
                case TypeKind.Struct: "Structs"
                case TypeKind.Interface: "Interfaces"
                case TypeKind.Delegate: "Delegates"
                default: "Classes"
            }
        }

        private func visible(member ISymbol) bool {
            let access = member.DeclaredAccessibility
            let subclass = access == Accessibility.Protected || access == Accessibility.ProtectedOrInternal
            if access != Accessibility.Public && (!subclass || member.ContainingType.IsSealed) {
                return false
            }
            if member.Kind == SymbolKind.Method {
                let method = member as IMethodSymbol ?? throw InvalidOperationException()
                return method.MethodKind == MethodKind.Ordinary ||
                    method.MethodKind == MethodKind.Conversion ||
                    method.MethodKind == MethodKind.UserDefinedOperator ||
                    (method.MethodKind == MethodKind.Constructor && !method.IsImplicitlyDeclared)
            }
            return member.Kind == SymbolKind.Event ||
                member.Kind == SymbolKind.Property ||
                (member.Kind == SymbolKind.Field && member.Name != "value__")
        }

        private func section(member ISymbol) string {
            if member.ContainingType.TypeKind == TypeKind.Enum {
                return "Values"
            }
            if member.Name == ".ctor" {
                return "Constructors"
            }
            if member.Name.StartsWith("op_") {
                return "Operators"
            }
            return switch member.Kind {
                case SymbolKind.Property: if member.IsStatic {
                    "Static properties"
                } else {
                    "Properties"
                }
                case SymbolKind.Event: "Events"
                case SymbolKind.Field: "Fields"
                default: if member.IsStatic {
                    "Static methods"
                } else {
                    "Methods"
                }
            }
        }

        private func generatedSummary(member ISymbol) string {
            let type = WebUtility.HtmlEncode(member.ContainingType.Name)
            return switch member.Name {
                case "Equals": "Checks whether the two values are equal."
                case "GetHashCode": "Returns a hash code for this $type."
                case "ToString": "Returns a string representation of this $type."
                case "Deconstruct": "Copies the components of this $type into the output parameters."
                case "op_Equality": "Returns true when both values are equal."
                case "op_Inequality": "Returns true when the values differ."
                case ".ctor": "Initializes a $type."
                default: ""
            }
        }

        private func notes(doc XElement?) string {
            if doc == nil {
                return ""
            }
            let html = StringBuilder()
            for tag in doc.Elements() {
                let key = switch tag.Name.LocalName {
                    case "param": tag.Attribute("name")?.Value ?? ""
                    case "typeparam": tag.Attribute("name")?.Value ?? ""
                    case "exception": "Throws " + (tag.Attribute("cref")?.Value ?? "")
                    case "returns": "Returns"
                    case "remarks": "Remarks"
                    default: ""
                }
                if key.Length > 0 {
                    html.Append("<dt>${WebUtility.HtmlEncode(key)}</dt><dd>${description(tag)}</dd>")
                }
            }
            return if html.Length == 0 {
                ""
            } else {
                "<dl>$html</dl>"
            }
        }

        private func pageBody(
            api ApiType,
            docs Dictionary[string, XElement],
            lookup Dictionary[string, ApiType]
        ) string {
            let topic = api.Category.Split('/')
            let kind = api.Kind.ToLowerInvariant()
            let body = StringBuilder()
            body.Append(
                "<p class=\"topic\"><a href=\"index.html#${topic[0]}\">${topic[0]}</a> / ${topic[1]} / <a href=\"$kind.html\">${api.Kind}</a></p><p>${api.Summary}</p>"
            )
            body.Append(notes(docs["T:" + api.Name]))
            let bases = List[ApiType]()
            var parent = api.Symbol.BaseType
            while parent != nil {
                let id = parent.OriginalDefinition.GetDocumentationCommentId() ?? ""
                if !id.StartsWith("T:") || !lookup.ContainsKey(id[2 ..]) {
                    break
                }
                bases.Add(lookup[id[2 ..]])
                parent = parent.BaseType
            }
            if bases.Count > 0 {
                body.Append(
                    "<p class=\"base-type\">Inherits ${string.Join(" / ", bases.Select(b -> b.Link).Reverse())}</p>"
                )
            }
            let minimal = SymbolDisplayFormat.MinimallyQualifiedFormat
            let format = SymbolDisplayFormat(
                genericsOptions: minimal.GenericsOptions,
                parameterOptions: minimal.ParameterOptions,
                miscellaneousOptions: minimal.MiscellaneousOptions,
                memberOptions: SymbolDisplayMemberOptions.IncludeAccessibility | SymbolDisplayMemberOptions.IncludeModifiers |
                SymbolDisplayMemberOptions.IncludeParameters | SymbolDisplayMemberOptions.IncludeType |
                SymbolDisplayMemberOptions.IncludeRef | SymbolDisplayMemberOptions.IncludeConstantValue,
                propertyStyle: SymbolDisplayPropertyStyle.ShowReadWriteDescriptor
            )
            let order = []string{
                "Values",
                "Constructors",
                "Properties",
                "Static properties",
                "Events",
                "Methods",
                "Static methods",
                "Operators",
                "Fields"
            }
            let anchors = order.Select(t -> t.Replace(' ', '-')).ToHashSet()
            for group in api.Members.GroupBy(m -> section(m)).OrderBy(g -> Array.IndexOf(order, g.Key)) {
                let title = group.Key
                let slug = title.Replace(' ', '-')
                body.Append("<details class=\"members\" id=\"$slug\" open><summary>$title</summary>")
                let members = if title == "Values" {
                    group.AsEnumerable()
                } else {
                    group.OrderBy(m -> m.Name, StringComparer.Ordinal).AsEnumerable()
                }
                for member in members {
                    let id = member.GetDocumentationCommentId() ?? ""
                    let doc = docs.GetValueOrDefault(id)
                    let text = if doc != nil {
                        description(doc.Element("summary"))
                    } else {
                        generatedSummary(member)
                    }
                    let signature = WebUtility.HtmlEncode(member.ToDisplayString(format))
                    let name = if member.Name == ".ctor" {
                        api.Symbol.Name
                    } else {
                        member.Name
                    }
                    var anchor = name
                    var number = 1
                    while !anchors.Add(anchor) {
                        number += 1
                        anchor = "$name-$number"
                    }
                    body.Append(
                        "<section id=\"$anchor\" data-name=\"$name\"><h3><code>$signature</code><a href=\"#$anchor\" aria-label=\"Link to $name\">#</a></h3>"
                    )
                    if text.Length > 0 {
                        body.Append("<p>$text</p>")
                    }
                    body.Append(notes(doc)).Append("</section>")
                }
                body.Append("</details>")
            }
            let declared = api.Members.Select(m -> m.Name).ToHashSet()
            for ancestor in bases {
                let names = ancestor
                    .Members
                    .Where(
                    m -> !m.IsStatic &&
                        m.Name != ".ctor" &&
                        (m.DeclaredAccessibility == Accessibility.Public || !api.Symbol.IsSealed)
                )
                    .Select(m -> m.Name)
                    .Distinct()
                    .Except(declared)
                    .Order(StringComparer.Ordinal)
                    .ToArray()
                if names.Length == 0 {
                    continue
                }
                declared.UnionWith(names)
                let file = Uri.EscapeDataString(ancestor.Name)
                body.Append(
                    "<details class=\"members inherited\" id=\"from-${ancestor.Symbol.Name}\"><summary>Inherited from ${ancestor.Title}</summary><div>"
                )
                for name in names {
                    body.Append("<a href=\"$file.html#$name\">$name</a>")
                }
                body.Append("</div></details>")
            }
            return body.ToString()
        }

        public func Write(root string, output string, template string) {
            let bin = Path.Combine(root, "Goo.Wasm/bin/Release/net11.0")
            let refs = List[MetadataReference]()
            for path in(AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES") as string ?? "").Split(Path.PathSeparator) {
                refs.Add(MetadataReference.CreateFromFile(path))
            }
            let docs = Dictionary[string, XElement]()
            for assembly in[]string{"Goo", "Goo.Wasm"} {
                refs.Add(MetadataReference.CreateFromFile(Path.Combine(bin, assembly + ".dll")))
                for entry in XDocument.Load(Path.Combine(bin, assembly + ".xml")).Descendants("member") {
                    docs.Add(entry.Attribute("name")?.Value ?? throw InvalidDataException("Missing API name"), entry)
                }
            }
            let compilation = CSharpCompilation.Create("Reference", references: refs)
            let folder = Path.Combine(output, "api")
            Directory.CreateDirectory(folder)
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
            let types = List[ApiType]()
            for id in docs.Keys.Where(k -> k.StartsWith("T:")) {
                let name = id[2 ..]
                let symbol = compilation.GetTypeByMetadataName(name) ?? throw InvalidDataException(name)
                if symbol.DeclaredAccessibility != Accessibility.Public {
                    continue
                }
                let topic = prefixes.FirstOrDefault(
                    pair -> name.StartsWith("Goo." + pair.Key, StringComparison.Ordinal)
                )
                    .Value ??
                    "Other/Types"
                types.Add(
                    ApiType(
                        name,
                        symbol,
                        topic,
                        typeGroup(symbol),
                        description(docs[id].Element("summary")),
                        symbol.GetMembers().Where(m -> visible(m)).ToArray()
                    )
                )
            }
            let lookup = types.ToDictionary(t -> t.Name)
            let sorted = types
                .OrderBy(t -> t.Symbol.Name, StringComparer.Ordinal)
                .ThenBy(t -> t.Name, StringComparer.Ordinal)
                .ToArray()
            let menu = StringBuilder("<a href=\"index.html\">API reference</a><h2>By type</h2>")
            let index = StringBuilder("<h2>By type</h2><div class=\"kinds\">")
            let pages = Dictionary[string, string]()
            for group in sorted.GroupBy(t -> t.Kind).OrderBy(g -> g.Key, StringComparer.Ordinal) {
                let kind = group.Key
                let slug = kind.ToLowerInvariant()
                let link = "<a href=\"$slug.html\">$kind</a>"
                menu.Append(link)
                index.Append("<div>$link<small>${group.Count()}</small></div>")
                pages.Add(kind, "<div class=\"catalog type-list\">" + listing(group) + "</div>")
            }
            menu.Append("<h2>By topic</h2>")
            index.Append("</div><h2>By topic</h2><div class=\"catalog\">")
            let ordered = topics.Keys.ToList()
            let sections = sorted.GroupBy(t -> t.Category).OrderBy(
                g -> topics.ContainsKey(g.Key) ? ordered.IndexOf(g.Key) : ordered.Count
            )
            for category in sections.GroupBy(g -> g.Key.Split('/')[0]) {
                let title = category.Key
                let overview = string.Join(" · ", category.Select(g -> g.Key.Split('/')[1]))
                menu.Append("<details><summary>$title</summary>")
                index.Append("<details id=\"$title\"><summary>$title<small>$overview</small></summary>")
                for topic in category {
                    let subtitle = topic.Key.Split('/')[1]
                    let heading = "<summary>$subtitle</summary>"
                    menu.Append("<details>$heading<ul>")
                    index.Append("<details open>$heading${listing(topic)}</details>")
                    for api in topic {
                        let search = WebUtility.HtmlEncode(
                            api.Kind + " " + string.Join(" ", api.Members.Select(m -> m.Name).Distinct())
                        )
                        menu.Append("<li data-members=\"$search\">${api.Link}</li>")
                    }
                    menu.Append("</ul></details>")
                }
                menu.Append("</details>")
                index.Append("</details>")
            }
            let page = template
                .Replace("{{root}}", "../")
                .Replace("{{nav}}", menu.ToString())
                .Replace("Search docs", "Search API")
                .Replace("Search  /", "Search types and members")
            writePage(folder, page, "index", "API reference", index.Append("</div>").ToString())
            for item in pages {
                writePage(folder, page, item.Key.ToLowerInvariant(), item.Key, item.Value)
            }
            for api in sorted {
                let title = api.Name[.. (api.Name.LastIndexOf('.') + 1)] + api.Title
                writePage(folder, page, api.Name, title, pageBody(api, docs, lookup))
            }
            Console.WriteLine("Built ${types.Count} public API pages.")
        }

        private func listing(types IEnumerable[ApiType]) string {
            let items = types.Select(t -> "<li>${t.Link}<p>${t.Summary}</p></li>")
            return "<ul>${string.Concat(items)}</ul>"
        }

        private func writePage(folder string, page string, name string, title string, body string) {
            let current = "href=\"${Uri.EscapeDataString(name)}.html\""
            let html = page
                .Replace(current, current + " aria-current=\"page\"")
                .Replace("{{title}}", title)
                .Replace("{{content}}", body)
            File.WriteAllText(Path.Combine(folder, name + ".html"), html)
        }
    }
}
