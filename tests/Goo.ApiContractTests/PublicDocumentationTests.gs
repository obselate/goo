import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Reflection
import System.Xml.Linq
import Goo
import Goo.Audio
import Xunit

class PublicDocumentationTests {
    @Fact
    func NotificationOpenDocumentsUnreachableSessionBus() {
        let member = LoadMembers(typeof(Window).Assembly)["M:Goo.Notifications.Open(Goo.NotificationOptions)"]
        Assert.Contains("An unreachable Linux session bus returns Failed.", member.Value, StringComparison.Ordinal)
    }

    @Fact
    func GeneratedXmlCoversPublicAssemblies() {
        for assembly in []Assembly{typeof(Window).Assembly, typeof(SoundPlayer).Assembly} {
            let members = LoadMembers(assembly)
            Assert.NotEmpty(members)
            let missing = List[string]()
            for type in assembly.GetExportedTypes() {
                Assert.NotEqual("<Program>", type.Name)
                let typeId = "T:${type.FullName!!.Replace('+', '.')}"
                if !HasSummary(members, typeId) {
                    missing.Add(typeId)
                }
                if type.IsEnum {
                    continue
                }
                if typeof(Delegate).IsAssignableFrom(type) {
                    continue
                }
                let isDataType = type.GetMethod("Deconstruct", PublicDeclared) != nil || type.GetMethod("<Clone>$", PublicDeclared) != nil
                for field in type.GetFields(PublicDeclared) {
                    let id = "F:${type.FullName!!.Replace('+', '.')}.${field.Name}"
                    if !HasSummary(members, id) {
                        missing.Add(id)
                    }
                }
                for ev in type.GetEvents(PublicDeclared) {
                    let id = "E:${type.FullName!!.Replace('+', '.')}.${ev.Name}"
                    if !HasSummary(members, id) {
                        missing.Add(id)
                    }
                }
                if !isDataType {
                    for prop in type.GetProperties(PublicDeclared) {
                        let indexParams = prop.GetIndexParameters()
                        let indexSuffix = if indexParams.Length == 0 {
                            ""
                        } else {
                            "(" + string.Join(",", indexParams.Select(p -> FormatType(p.ParameterType))) + ")"
                        }
                        let id = "P:${type.FullName!!.Replace('+', '.')}.${prop.Name}$indexSuffix"
                        if !HasSummary(members, id) {
                            missing.Add(id)
                        }
                    }
                }
                for method in type.GetMethods(PublicDeclared) {
                    if method.IsSpecialName && method.Name != "op_Implicit" && method.Name != "op_Explicit" {
                        continue
                    }
                    if isDataType && SynthesizedDataMethods.Contains(method.Name) {
                        continue
                    }
                    let id = MemberId(type, method)
                    if !HasSummary(members, id) {
                        missing.Add(id)
                    }
                }
                if !type.IsAbstract && !isDataType {
                    for ctor in type.GetConstructors(PublicDeclared) {
                        if type.FullName == "Goo.Cell`1" && ctor.GetParameters().Length == 0 {
                            continue
                        }
                        let id = MemberId(type, ctor)
                        if !HasSummary(members, id) {
                            missing.Add(id)
                        }
                    }
                }
            }
            for (id, member) in members {
                if string.IsNullOrWhiteSpace(member.Element("summary")?.Value) {
                    missing.Add(id)
                }
            }
            Assert.True(missing.Count == 0, "${assembly.GetName().Name} missing XML documentation:\n" + string.Join("\n", missing))
        }
    }

    @Fact
    func AndroidPublicTypesHaveGeneratedDocumentation() {
        let root = FindRepositoryRoot().FullName
        let types = File.ReadLines(Path.Combine(AppContext.BaseDirectory, "PublicApi.approved.txt"))
            .Where(line -> line.StartsWith("android-type|", StringComparison.Ordinal))
            .Select(line -> line.Split('|')[1])
            .ToArray()
        Assert.NotEmpty(types)
        for tfm in []string{"net10.0-android", "net11.0-android"} {
            let xmlPath = Path.Combine(root, "Goo.Android/bin/Release", tfm, "Goo.Android.xml")
            if !File.Exists(xmlPath) {
                continue
            }
            let members = LoadMembersFromFile(xmlPath)
            for type in types {
                Assert.True(
                    HasSummary(members, "T:${type.Replace('+', '.')}"),
                    "$type ($tfm) needs XML documentation."
                )
            }
        }
    }

    @Fact
    func WasmPublicTypesHaveGeneratedDocumentation() {
        let root = FindRepositoryRoot().FullName
        let types = File.ReadLines(Path.Combine(AppContext.BaseDirectory, "PublicApi.approved.txt"))
            .Where(line -> line.StartsWith("wasm-type|", StringComparison.Ordinal))
            .Select(line -> line.Split('|')[1])
            .ToArray()
        Assert.NotEmpty(types)
        let xmlPath = Path.Combine(root, "Goo.Wasm/bin/Release/net10.0/Goo.Wasm.xml")
        if !File.Exists(xmlPath) {
            return
        }
        let members = LoadMembersFromFile(xmlPath)
        for type in types {
            Assert.True(
                HasSummary(members, "T:${type.Replace('+', '.')}"),
                "$type (Goo.Wasm) needs XML documentation."
            )
        }
    }

    shared {
        private const PublicDeclared BindingFlags = BindingFlags.Public | BindingFlags.Instance | BindingFlags.Static | BindingFlags.DeclaredOnly
        private let SynthesizedDataMethods HashSet[string] = HashSet[string](StringComparer.Ordinal){
            "<Clone>$",
            "Deconstruct",
            "Equals",
            "GetHashCode",
            "ToString",
            "op_Equality",
            "op_Inequality"
        }

        private func LoadMembers(assembly Assembly) Dictionary[string, XElement] ->
            LoadMembersFromFile(Path.ChangeExtension(assembly.Location, ".xml"))

        private func LoadMembersFromFile(path string) Dictionary[string, XElement] ->
            XDocument.Load(path)
                .Descendants("member")
                .ToDictionary((member XElement) -> member.Attribute("name")!!.Value, StringComparer.Ordinal)

        private func HasSummary(members Dictionary[string, XElement], id string) bool ->
            members.TryGetValue(id, out var member) && !string.IsNullOrWhiteSpace(member.Element("summary")?.Value)

        private func MemberId(type Type, method MethodBase) string {
            let typeName = type.FullName!!.Replace('+', '.')
            let memberName = method.Name.Replace('.', '#')
            let generic = if method is MethodInfo info && info.IsGenericMethodDefinition {
                "``${info.GetGenericArguments().Length}"
            } else {
                ""
            }
            let parameters = method.GetParameters()
            let args = if parameters.Length == 0 {
                ""
            } else {
                "(" + string.Join(",", parameters.Select(p -> FormatType(p.ParameterType))) + ")"
            }
            let suffix = if method is MethodInfo op && (op.Name == "op_Implicit" || op.Name == "op_Explicit") {
                "~" + FormatType(op.ReturnType)
            } else {
                ""
            }
            return "M:$typeName.$memberName$generic$args$suffix"
        }

        private func FormatType(type Type) string {
            if type.IsByRef {
                return FormatType(type.GetElementType()!!) + "@"
            }
            if type.IsArray {
                let rank = type.GetArrayRank()
                return FormatType(type.GetElementType()!!) + if rank == 1 {
                    "[]"
                } else {
                    "[" + string.Join(",", Enumerable.Repeat("0:", rank)) + "]"
                }
            }
            if type.IsGenericMethodParameter {
                return "``${type.GenericParameterPosition}"
            }
            if type.IsGenericTypeParameter {
                return "`${type.GenericParameterPosition}"
            }
            if type.IsGenericType {
                let def = type.GetGenericTypeDefinition()
                let baseName = def.FullName!!.Replace('+', '.')
                let tick = baseName.IndexOf('`')
                let prefix = if tick < 0 { baseName } else { baseName[.. tick] }
                return "$prefix{" + string.Join(",", type.GetGenericArguments().Select(FormatType)) + "}"
            }
            return type.FullName!!.Replace('+', '.')
        }

        private func FindRepositoryRoot() DirectoryInfo {
            for start in []string{Directory.GetCurrentDirectory(), AppContext.BaseDirectory} {
                for var directory DirectoryInfo? = DirectoryInfo(start);
                    directory != nil;
                    directory = directory!!.Parent {
                    if File.Exists(Path.Combine(directory.FullName, "Goo", "Goo.gsproj")) {
                        return directory
                    }
                }
            }
            throw DirectoryNotFoundException("Could not find the Goo repository root.")
        }
    }
}
