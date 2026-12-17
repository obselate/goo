import Goo
import Goo.Audio
import Goo.Embedding
import System
import System.Collections.Generic
import System.Globalization
import System.IO
import System.Linq
import System.Reflection
import PEReaderExtensions = System.Reflection.Metadata.PEReaderExtensions
import System.Reflection.PortableExecutable
import System.Runtime.CompilerServices
import System.Text
import System.Threading
import System.Threading.Tasks
import Xunit

open class PublicApiTests {
    @Fact
    func PublicSurfaceMatchesApprovedBaseline() {
        let actual = DescribePublicSurface()
        if Environment.GetEnvironmentVariable("GOO_UPDATE_PUBLIC_API_BASELINE") == "1" {
            File.WriteAllText(FindSourceBaseline(), actual, UTF8Encoding(false))
            return
        }
        let path = Path.Combine(AppContext.BaseDirectory, "PublicApi.approved.txt")
        Assert.True(File.Exists(path), "Missing approved public API baseline at $path.")
        let approved = File.ReadAllText(path)
        Assert.DoesNotContain('\r', approved)
        Assert.True(approved.EndsWith('\n'), "The approved public API baseline must end with LF.")
        let lines = approved[.. ^1].Split('\n')
        Assert.DoesNotContain(lines, string.IsNullOrWhiteSpace)
        Assert.Equal(lines.Order(StringComparer.Ordinal), lines)
        Assert.Equal(lines.Distinct(StringComparer.Ordinal), lines)
        Assert.Equal(approved, actual)
    }

    @Fact
    func PublicOperatorsAreStaticSpecialName() {
        let invalid = ApiTypes()
            .SelectMany((type Type) -> type.GetMethods(PublicDeclared))
            .Where((method MethodInfo) -> method.Name.StartsWith("op_", StringComparison.Ordinal)
                && (!method.IsStatic || !method.IsSpecialName))
            .Select((method MethodInfo) -> "${method.DeclaringType!!.FullName}.${method.Name}")
            .ToArray()
        Assert.Empty(invalid)
    }

    @Fact
    func PublicFieldsAreCompileTimeConstantsOnly() {
        let invalid = ApiTypes()
            .Where((type Type) -> !type.IsEnum)
            .SelectMany((type Type) -> type.GetFields(PublicDeclared))
            .Where((field FieldInfo) -> !field.IsLiteral)
            .Select((field FieldInfo) -> "${field.DeclaringType!!.FullName}.${field.Name}")
            .ToArray()
        Assert.Empty(invalid)
    }

    @Fact
    func PublicSurfaceExcludesCallbackObservableAndComponent() {
        let forbiddenTypes = ApiTypes()
            .Where((type Type) -> type.Name == "Callback" || type.Name == "Callback`1" || type.Name == "Observable"
                || type.Name == "Component" || type.Name == "Component`1")
            .Select((type Type) -> type.FullName!!)
            .ToArray()
        Assert.Empty(forbiddenTypes)

        let twoArgMounts = typeof(Cell).GetMethods(BindingFlags.Public | BindingFlags.Static)
            .Where((method MethodInfo) -> method.Name == "Mount" && method.IsGenericMethodDefinition
                && method.GetGenericArguments().Length == 2)
            .ToArray()
        Assert.Equal(2, twoArgMounts.Length)
    }

    @Fact
    func PublicMethodsHaveNoOutOrRefParameters() {
        let violations = List[string]()
        for type in ApiTypes() {
            let flags = !type.IsSealed && !type.IsValueType ? PublicDeclared | ProtectedDeclared : PublicDeclared
            for ctor in type.GetConstructors(flags).Where((m ConstructorInfo) -> m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly) {
                for p in ctor.GetParameters() {
                    if p.ParameterType.IsByRef {
                        violations.Add("${type.FullName}.ctor(${p.Name})")
                    }
                }
            }
            for method in type.GetMethods(flags).Where((m MethodInfo) -> m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly) {
                for p in method.GetParameters() {
                    if p.ParameterType.IsByRef && !(method.Name == "Deconstruct" && p.IsOut) && !(method.Name == "TryParse" && p.IsOut) {
                        violations.Add("${type.FullName}.${method.Name}(${p.Name})")
                    }
                }
            }
            for prop in type.GetProperties(flags) {
                for p in prop.GetIndexParameters() {
                    if p.ParameterType.IsByRef {
                        violations.Add("${type.FullName}.${prop.Name}[${p.Name}]")
                    }
                }
            }
        }
        Assert.Empty(violations)
        Assert.True(typeof(ISpanParsable[Color]).IsAssignableFrom(typeof(Color)))
        Assert.True(typeof(ISpanParsable[Length]).IsAssignableFrom(typeof(Length)))
        Assert.True(typeof(ISpanParsable[VectorPath]).IsAssignableFrom(typeof(VectorPath)))
    }

    @Fact
    func PublicSurfaceUsesTimeSpanInsteadOfRawMillisecondsOrSeconds() {
        let violations = List[string]()
        let hasRawUnit = (name string) -> name.EndsWith("Ms", StringComparison.Ordinal) || name.EndsWith("Seconds", StringComparison.Ordinal)
        for type in ApiTypes() {
            let flags = !type.IsSealed && !type.IsValueType ? PublicDeclared | ProtectedDeclared : PublicDeclared
            for prop in type.GetProperties(flags).Where((p PropertyInfo) -> p.GetAccessors(true).Any((m MethodInfo) -> m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly)) {
                if hasRawUnit(prop.Name) {
                    violations.Add("${type.FullName}.${prop.Name}")
                }
            }
            for ctor in type.GetConstructors(flags).Where((m ConstructorInfo) -> m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly) {
                for p in ctor.GetParameters() {
                    if let name = p.Name && hasRawUnit(name) {
                        violations.Add("${type.FullName}.ctor($name)")
                    }
                }
            }
            for method in type.GetMethods(flags).Where((m MethodInfo) -> m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly) {
                if hasRawUnit(method.Name) {
                    violations.Add("${type.FullName}.${method.Name}")
                }
                for p in method.GetParameters() {
                    if let name = p.Name && hasRawUnit(name) {
                        violations.Add("${type.FullName}.${method.Name}($name)")
                    }
                }
            }
        }
        Assert.Empty(violations)
    }

    @Fact
    func PublicDeconstructsMatchPublicProperties() {
        for forbidden in []Type{
            typeof(ElementMetrics),
            typeof(SoundOutputDevice),
            typeof(KeyModifiers),
            typeof(TransferRepresentation),
            typeof(WindowDisplayId),
            typeof(TextInputOptions),
            typeof(BoxShadow),
            typeof(TextShadow),
        } {
            Assert.Null(forbidden.GetMethod("Deconstruct", BindingFlags.Public | BindingFlags.Instance))
        }
        for type in ApiTypes() {
            let deconstructs = type.GetMethods(PublicDeclared)
                .Where((method MethodInfo) -> method.Name == "Deconstruct")
                .ToArray()
            if deconstructs.Length == 0 { continue }
            let properties = type.GetProperties(PublicDeclared).Where((property PropertyInfo) -> property.CanRead).ToArray()
            for method in deconstructs {
                let parameters = method.GetParameters()
                Assert.True(parameters.Length > 0 && parameters.Length <= properties.Length,
                    "${type.FullName}.Deconstruct has ${parameters.Length} parameters for ${properties.Length} public properties.")
                for parameter in parameters {
                    Assert.True(parameter.IsOut, "${type.FullName}.Deconstruct parameter ${parameter.Name} must be out.")
                    Assert.Contains(properties, (property PropertyInfo) ->
                        string.Equals(property.Name, parameter.Name, StringComparison.OrdinalIgnoreCase)
                            && property.PropertyType == parameter.ParameterType.GetElementType())
                }
            }
        }
    }

    @Fact
    func PublicSurfaceContainsOnlyApprovedStatusTypes() {
        let allowed = HashSet[string]([]string{"Goo.TrayStatus", "Goo.Audio.SoundPlaybackStatus"}, StringComparer.Ordinal)
        let unexpected = ApiTypes()
            .Where((type Type) -> type.Name.EndsWith("Result", StringComparison.Ordinal)
                || type.Name.EndsWith("Status", StringComparison.Ordinal))
            .Select((type Type) -> type.FullName!!)
            .Where((name string) -> !allowed.Contains(name))
            .Order(StringComparer.Ordinal)
            .ToArray()
        Assert.Empty(unexpected)
    }

    @Fact
    func PublicSurfaceUsesClsSignedIntegers() {
        let isUnsigned = (t Type) -> Flatten(t).Any((item Type) -> item == typeof(uint16) || item == typeof(uint32) || item == typeof(uint64))
        let violations = List[string]()
        for type in ApiTypes() {
            if type.IsEnum { continue }
            let flags = !type.IsSealed && !type.IsValueType ? PublicDeclared | ProtectedDeclared : PublicDeclared
            for prop in type.GetProperties(flags).Where((p PropertyInfo) -> p.GetAccessors(true).Any((m MethodInfo) -> m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly)) {
                if isUnsigned(prop.PropertyType) {
                    violations.Add("${type.FullName}.${prop.Name}")
                }
            }
            for field in type.GetFields(flags).Where((f FieldInfo) -> f.IsPublic || f.IsFamily || f.IsFamilyOrAssembly) {
                if isUnsigned(field.FieldType) {
                    violations.Add("${type.FullName}.${field.Name}")
                }
            }
            for ev in type.GetEvents(flags).Where((e EventInfo) -> e.AddMethod?.IsPublic == true || e.AddMethod?.IsFamily == true || e.AddMethod?.IsFamilyOrAssembly == true) {
                if isUnsigned(ev.EventHandlerType!!) {
                    violations.Add("${type.FullName}.${ev.Name}")
                }
            }
            for ctor in type.GetConstructors(flags).Where((m ConstructorInfo) -> m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly) {
                for p in ctor.GetParameters() {
                    if isUnsigned(p.ParameterType) {
                        violations.Add("${type.FullName}.ctor(${p.Name})")
                    }
                }
            }
            let allMethods = type.GetMethods(flags)
                .Where((m MethodInfo) -> (m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly) && !m.IsSpecialName)
                .ToArray()
            for method in allMethods {
                if isUnsigned(method.ReturnType) {
                    violations.Add("${type.FullName}.${method.Name} return")
                }
                let parameters = method.GetParameters()
                let hasUnsignedParam = parameters.Any((p ParameterInfo) -> isUnsigned(p.ParameterType))
                if !hasUnsignedParam { continue }
                let hasSignedOverload = allMethods.Any((other MethodInfo) ->
                    other != method && other.Name == method.Name && other.GetParameters().Length == parameters.Length
                        && other.GetParameters().All((p ParameterInfo) -> !isUnsigned(p.ParameterType)))
                if !hasSignedOverload {
                    violations.Add("${type.FullName}.${method.Name}")
                }
            }
        }
        Assert.Empty(violations)
    }

    @Fact
    func ApplicationRejectsMissingIdentityAndInvalidTimeouts() {
        let missing = Assert.Throws[InvalidOperationException](() -> Application.Configure(typeof(object).Assembly))
        Assert.Contains("GooPackageId", missing.Message)
        for timeout in []TimeSpan{TimeSpan.Zero, TimeSpan.FromMilliseconds(-1.0), TimeSpan.FromMilliseconds(float64(Int32.MaxValue) + 1.0)} {
            Assert.Throws[ArgumentOutOfRangeException](() -> Application.AcquireSingleInstance([]string{}, timeout))
        }
    }

    @Fact
    func PublicSignaturesDoNotLeakSubstrate() {
        let gooAssembly = typeof(Window).Assembly
        let violations = ApiTypes()
            .SelectMany(PublicSignatureTypes)
            .SelectMany(
            (entry(Location string, Type Type)) -> Flatten(entry.Type).Select(
                (type Type) -> (entry.Location, Type: type)
            )
        )
            .Where((entry(Location string, Type Type)) -> IsForbiddenSignatureType(entry.Item2, gooAssembly))
            .Select((entry(Location string, Type Type)) -> "${entry.Item1} -> ${TypeIdentity(entry.Item2)}")
            .Distinct(StringComparer.Ordinal)
            .Order(StringComparer.Ordinal)
            .ToArray()
        Assert.Empty(violations)
    }

    @Fact
    func BlobIsAClosedFrameworkHierarchy() {
        let blob = typeof(Blob)
        Assert.True(blob.IsAbstract)
        let gate = Assert.Single(
            blob.GetMethods(BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.DeclaredOnly),
            (method MethodInfo) -> method.Name == "coreBlob"
        )
        Assert.True(gate.IsAssembly)
        Assert.True(gate.IsAbstract)
        Assert.True(gate.IsVirtual)
        let concreteBlobs = ApiTypes().Where((type Type) -> type != blob && blob.IsAssignableFrom(type)).ToArray()
        Assert.NotEmpty(concreteBlobs)
        Assert.Contains(typeof(Row), concreteBlobs)
        Assert.Contains(typeof(Column), concreteBlobs)
        Assert.Contains(typeof(Shape), concreteBlobs)
        Assert.Contains(typeof(Svg), concreteBlobs)
        Assert.All(concreteBlobs, (type Type) -> {
            if type == typeof(Element) || type == typeof(View) {
                Assert.True(type.IsAbstract, type.FullName)
                Assert.Empty(type.GetConstructors(PublicDeclared))
            } else {
                Assert.True(type.IsSealed, type.FullName)
            }
        })
    }

    @Fact
    func GradientIsAClosedFrameworkHierarchy() {
        let gradient = typeof(Gradient)
        Assert.True(gradient.IsAbstract)
        Assert.Empty(gradient.GetConstructors(PublicDeclared))
        let concrete = ApiTypes().Where((type Type) -> type != gradient && gradient.IsAssignableFrom(type)).ToArray()
        Assert.Contains(typeof(LinearGradient), concrete)
        Assert.Contains(typeof(RadialGradient), concrete)
        Assert.All(concrete, (type Type) -> Assert.True(type.IsSealed, type.FullName))
    }

    @Fact
    func ShippedAssembliesHaveNoProgramTypesAndExactFiveNamespaces() {
        let root = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(FindSourceBaseline())!!, "../.."))
        let assemblies = [](string, string, []string){
            ("Goo", typeof(Window).Assembly.Location, []string{"Goo", "Goo.Embedding"}),
            ("Goo.Audio", typeof(SoundPlayer).Assembly.Location, []string{"Goo.Audio"}),
            ("Goo.Android", Path.Combine(root, "Goo.Android/bin/Release/net10.0-android/Goo.Android.dll"), []string{"Goo.Android"}),
            ("Goo.Wasm", Path.Combine(root, "Goo.Wasm/bin/Release/net10.0/Goo.Wasm.dll"), []string{"Goo.Wasm"})
        }
        for (label, path, allowed) in assemblies {
            Assert.True(File.Exists(path), "Missing assembly for namespace check: $path")
            let allowedSet = HashSet[string](allowed, StringComparer.Ordinal)
            let exported = ReadPublicTypeNames(path)
            Assert.NotEmpty(exported)
            for (ns, name) in exported {
                Assert.False(name == "<Program>", "$label exported a <Program> type in namespace '$ns'.")
                Assert.True(allowedSet.Contains(ns), "$label exported $ns.$name outside allowed namespaces: ${string.Join(", ", allowed)}")
            }
        }
        let wasmInteropPath = Path.Combine(root, "Goo.Wasm/bin/Release/net10.0/Goo.Wasm.Interop.dll")
        Assert.True(File.Exists(wasmInteropPath), "Missing assembly for interop isolation check: $wasmInteropPath")
        Assert.Empty(ReadPublicTypeNames(wasmInteropPath))
    }

    @Fact
    func TextDecorationIsAFlagsEnum() {
        Assert.True(typeof(TextDecoration).IsDefined(typeof(FlagsAttribute), false))
    }

    @Fact
    func MultiTargetPublicMetadataMatchesNet10() {
        let root = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(FindSourceBaseline())!!, "../.."))
        let pairs = [](string, string){
            ("Goo/bin/Release/net10.0/Goo.dll", "Goo/bin/Release/net11.0/Goo.dll"),
            ("Goo.Audio/bin/Release/net10.0/Goo.Audio.dll", "Goo.Audio/bin/Release/net11.0/Goo.Audio.dll"),
            (
                "Goo.Android/bin/Release/net10.0-android/Goo.Android.dll",
                "Goo.Android/bin/Release/net11.0-android/Goo.Android.dll"
            ),
            ("Goo.Wasm/bin/Release/net10.0/Goo.Wasm.dll", "Goo.Wasm/bin/Release/net11.0/Goo.Wasm.dll")
        }
        var checkedCount = 0
        for (net10Relative, net11Relative) in pairs {
            let net10Path = Path.Combine(root, net10Relative)
            let net11Path = Path.Combine(root, net11Relative)
            if !File.Exists(net10Path) || !File.Exists(net11Path) {
                continue
            }
            Assert.Equal(DescribeMetadataPublicSurface(net10Path), DescribeMetadataPublicSurface(net11Path))
            checkedCount++
        }
        Assert.True(checkedCount > 0, "Expected at least one multi-targeted Release assembly pair to compare.")
    }

    shared {
        private const PublicDeclared BindingFlags = BindingFlags.Public | BindingFlags.Instance | BindingFlags.Static | BindingFlags.DeclaredOnly
        private const ProtectedDeclared BindingFlags = BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static | BindingFlags.DeclaredOnly
        private let Nullability NullabilityInfoContext = NullabilityInfoContext()
        private let ForbiddenNamespaceRoots[]string = []string{
            "Facebook.Yoga",
            "GLFW",
            "Goo.InternalTextInterop",
            "HarfBuzzSharp",
            "Hexa.NET",
            "SDL2",
            "Silk.NET",
            "SkiaSharp"
        }

        private func DescribeMetadataPublicSurface(assemblyPath string)[]string {
            let entries = List[string]()
            using let stream = File.OpenRead(assemblyPath)
            using let pe = PEReader(stream)
            let metadata = PEReaderExtensions.GetMetadataReader(pe)
            for handle in metadata.TypeDefinitions {
                let type = metadata.GetTypeDefinition(handle)
                var current = type
                var name = metadata.GetString(current.Name)
                while (current.Attributes & TypeAttributes.VisibilityMask) == TypeAttributes.NestedPublic {
                    current = metadata.GetTypeDefinition(current.GetDeclaringType())
                    name = metadata.GetString(current.Name) + "+" + name
                }
                if (current.Attributes & TypeAttributes.VisibilityMask) != TypeAttributes.Public {
                    continue
                }
                let fullName = "${metadata.GetString(current.Namespace)}.$name"
                entries.Add("type|$fullName")
                for methodHandle in type.GetMethods() {
                    let method = metadata.GetMethodDefinition(methodHandle)
                    let access = method.Attributes & MethodAttributes.MemberAccessMask
                    if access == MethodAttributes.Public || access == MethodAttributes.Family || access == MethodAttributes.FamORAssem {
                        let sig = Convert.ToHexString(metadata.GetBlobBytes(method.Signature))
                        entries.Add("method|$fullName|${metadata.GetString(method.Name)}|${method.GetParameters().Count}|$sig")
                    }
                }
                for fieldHandle in type.GetFields() {
                    let field = metadata.GetFieldDefinition(fieldHandle)
                    let access = field.Attributes & FieldAttributes.FieldAccessMask
                    if access == FieldAttributes.Public || access == FieldAttributes.Family || access == FieldAttributes.FamORAssem {
                        entries.Add("field|$fullName|${metadata.GetString(field.Name)}")
                    }
                }
                for propertyHandle in type.GetProperties() {
                    let property = metadata.GetPropertyDefinition(propertyHandle)
                    entries.Add("property|$fullName|${metadata.GetString(property.Name)}")
                }
                for eventHandle in type.GetEvents() {
                    let ev = metadata.GetEventDefinition(eventHandle)
                    entries.Add("event|$fullName|${metadata.GetString(ev.Name)}")
                }
            }
            return entries.Order(StringComparer.Ordinal).ToArray()
        }

        private func ReadPublicTypeNames(assemblyPath string) [](string, string) {
            let entries = List[(string, string)]()
            using let stream = File.OpenRead(assemblyPath)
            using let pe = PEReader(stream)
            let metadata = PEReaderExtensions.GetMetadataReader(pe)
            for handle in metadata.TypeDefinitions {
                let type = metadata.GetTypeDefinition(handle)
                var current = type
                var name = metadata.GetString(current.Name)
                while (current.Attributes & TypeAttributes.VisibilityMask) == TypeAttributes.NestedPublic {
                    current = metadata.GetTypeDefinition(current.GetDeclaringType())
                    name = metadata.GetString(current.Name) + "+" + name
                }
                if (current.Attributes & TypeAttributes.VisibilityMask) == TypeAttributes.Public {
                    entries.Add((metadata.GetString(current.Namespace), name))
                }
            }
            return entries.ToArray()
        }

        private func DescribePublicSurface() string {
            let records = ApiTypes().SelectMany(DescribeType).ToList()
            let root = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(FindSourceBaseline())!!, "../.."))
            let android = Path.Combine(root, "Goo.Android/bin/Release/net10.0-android/Goo.Android.dll")
            for entry in DescribeMetadataPublicSurface(android) {
                records.Add("android-" + entry)
            }
            let wasm = Path.Combine(root, "Goo.Wasm/bin/Release/net10.0/Goo.Wasm.dll")
            for entry in DescribeMetadataPublicSurface(wasm) {
                records.Add("wasm-" + entry)
            }
            let duplicates = records
                .GroupBy((record string) -> record, StringComparer.Ordinal)
                .Where((group IGrouping[string, string]) -> group.Count() > 1)
                .Select((group IGrouping[string, string]) -> group.Key)
                .Order(StringComparer.Ordinal)
                .ToArray()
            Assert.Empty(duplicates)
            records.Sort(StringComparer.Ordinal)
            return string.Join('\n', records) + "\n"
        }

        private func ApiTypes() IEnumerable[Type] -> []Assembly{
            typeof(Window).Assembly,
            typeof(SoundPlayer).Assembly
        }
            .SelectMany((assembly Assembly) -> assembly.GetExportedTypes())
            .Where((type Type) -> !IsPackageContainer(type))
            .OrderBy((type Type) -> type.FullName, StringComparer.Ordinal)

        private func DescribeType(type Type) sequence[string] {
            let owner = Owner(type)
            let flags = !type.IsSealed && !type.IsValueType ? PublicDeclared | ProtectedDeclared : PublicDeclared
            let baseType = if type.BaseType == nil {
                "-"
            } else {
                TypeIdentity(type.BaseType!!)
            }
            let inheritedInterfaces = type.BaseType?.GetInterfaces() ?? Type.EmptyTypes
            let interfaces = string.Join(
                ",",
                type.GetInterfaces().Except(inheritedInterfaces).Select(TypeIdentity).Order(StringComparer.Ordinal)
            )
            yield "type|$owner|${TypeKind(type)}|${PublicApiTests.Visibility(type)}|base:$baseType|interfaces:$interfaces|generic:${DescribeGenericParameters(type.GetGenericArguments())}"
            if type.IsEnum {
                let underlying = Enum.GetUnderlyingType(type)
                yield "enum-underlying|$owner|${TypeIdentity(underlying)}"
                for name in Enum.GetNames(type) {
                    let value = Enum.Parse(type, name)
                    let numeric = Convert.ChangeType(value, underlying, CultureInfo.InvariantCulture)
                    yield "enum|$owner|$name|${Convert.ToString(numeric, CultureInfo.InvariantCulture)}"
                }
            }
            for constructor in type.GetConstructors(flags).Where((member ConstructorInfo) -> member.IsPublic || member.IsFamily || member.IsFamilyOrAssembly) {
                yield "ctor|$owner|${PublicApiTests.Visibility(constructor)}|(${DescribeParameters(constructor.GetParameters())})"
            }
            let properties = type.GetProperties(flags).Where((property PropertyInfo) ->
                property.GetAccessors(true).Any((member MethodInfo) -> member.IsPublic || member.IsFamily || member.IsFamilyOrAssembly))
            for property in properties {
                let accessor = property.GetMethod ?? property.SetMethod!!
                yield "property|$owner|${property.Name}|${TypeIdentity(property.PropertyType, Nullability.Create(property))}|${Scope(accessor)}|${PropertyAccess(property)}|index:(${DescribeParameters(property.GetIndexParameters())})"
            }
            if !type.IsEnum {
                for field in type.GetFields(flags).Where((member FieldInfo) -> member.IsPublic || member.IsFamily || member.IsFamilyOrAssembly) {
                    let mutability = if field.IsLiteral {
                        "const"
                    } else {
                        (
                            if field.IsInitOnly {
                                "readonly"
                            } else {
                                "mutable"
                            }
                        )
                    }
                    let value = if field.IsLiteral {
                        "|value:${FormatValue(field.GetRawConstantValue())}"
                    } else {
                        ""
                    }
                    yield "field|$owner|${field.Name}|${TypeIdentity(field.FieldType, Nullability.Create(field))}|${(if field.IsStatic { "static" } else { "instance" })}|${PublicApiTests.Visibility(field)}|$mutability$value"
                }
            }
            let events = type.GetEvents(flags).Where((event EventInfo) ->
                event.AddMethod?.IsPublic == true || event.AddMethod?.IsFamily == true || event.AddMethod?.IsFamilyOrAssembly == true)
            for event in events {
                let accessor = event.AddMethod ?? event.RemoveMethod!!
                yield "event|$owner|${event.Name}|${TypeIdentity(event.EventHandlerType!!, Nullability.Create(event))}|${Scope(accessor)}|${EventAccess(event)}"
            }
            let accessors = properties
                .SelectMany((property PropertyInfo) -> []MethodInfo? {property.GetMethod, property.SetMethod})
                .Concat(
                events.SelectMany(
                    (event EventInfo) -> []MethodInfo? {event.AddMethod, event.RemoveMethod}
                )
            )
                .Where((method MethodInfo?) -> method != nil)
                .ToHashSet()
            let methods = type
                .GetMethods(flags)
                .Where((member MethodInfo) -> member.IsPublic || member.IsFamily || member.IsFamilyOrAssembly)
                .Where((method MethodInfo) -> !accessors.Contains(method))
                .Where(
                (method MethodInfo) -> !method.IsSpecialName || method.Name.StartsWith("op_", StringComparison.Ordinal)
            )

            for method in methods {
                yield "method|$owner|${method.Name}|${Scope(method)}|${PublicApiTests.Visibility(method)}|generic:${DescribeGenericParameters(method.GetGenericArguments())}|(${DescribeParameters(method.GetParameters())})->${TypeIdentity(method.ReturnType, Nullability.Create(method.ReturnParameter))}"
            }
        }

        private func DescribeParameters(parameters IEnumerable[ParameterInfo]) string -> string.Join(
            ",",
            parameters.Select(DescribeParameter)
        )

        private func DescribeParameter(parameter ParameterInfo) string {
            let modifier = if parameter.GetCustomAttribute[ParamArrayAttribute]() != nil {
                "params "
            } else {
                (
                    if parameter.IsOut {
                        "out "
                    } else {
                        (
                            if parameter.ParameterType.IsByRef && parameter.IsIn {
                                "in "
                            } else {
                                (
                                    if parameter.ParameterType.IsByRef {
                                        "ref "
                                    } else {
                                        ""
                                    }
                                )
                            }
                        )
                    }
                )
            }
            let optional = if parameter.HasDefaultValue {
                "=${FormatValue(parameter.DefaultValue)}"
            } else {
                ""
            }
            let name = parameter.Name ?? "arg${parameter.Position}"
            return "$modifier$name:${TypeIdentity(parameter.ParameterType, Nullability.Create(parameter))}$optional"
        }

        private func DescribeGenericParameters(parameters IEnumerable[Type]) string -> string.Join(
            ";",
            parameters.Select(
                (parameter Type) -> {
                    let constraints = string.Join(
                        "&",
                        parameter.GetGenericParameterConstraints().Select(TypeIdentity).Order(StringComparer.Ordinal)
                    )
                    return "${parameter.Name}[attrs:${int32(parameter.GenericParameterAttributes)},constraints:$constraints]"
                }
            )
        )

        private func PropertyAccess(property PropertyInfo) string {
            let accessors = List[string]()
            if property.GetMethod != nil {
                accessors.Add("get:${PublicApiTests.Visibility(property.GetMethod!!)}")
            }
            if property.SetMethod != nil {
                let operation = if IsInitOnly(property.SetMethod!!) {
                    "init"
                } else {
                    "set"
                }
                accessors.Add("$operation:${PublicApiTests.Visibility(property.SetMethod!!)}")
            }
            return string.Join(",", accessors)
        }

        private func EventAccess(event EventInfo) string {
            let accessors = List[string]()
            if event.AddMethod != nil {
                accessors.Add("add:${PublicApiTests.Visibility(event.AddMethod!!)}")
            }
            if event.RemoveMethod != nil {
                accessors.Add("remove:${PublicApiTests.Visibility(event.RemoveMethod!!)}")
            }
            return string.Join(",", accessors)
        }

        private func TypeKind(type Type) string {
            if type.IsInterface {
                return "interface"
            }
            if type.IsEnum {
                return "enum"
            }
            if type.BaseType == typeof(MulticastDelegate) {
                return "delegate"
            }
            if type.IsValueType {
                return "struct"
            }
            if type.IsAbstract && type.IsSealed {
                return "static-class"
            }
            if type.IsAbstract {
                return "abstract-class"
            }
            return if type.IsSealed {
                "sealed-class"
            } else {
                "class"
            }
        }

        private func Scope(method MethodBase) string {
            if method.IsStatic {
                return "static"
            }
            if method.IsAbstract {
                return "abstract"
            }
            return if method.IsVirtual && !method.IsFinal {
                "virtual"
            } else {
                "instance"
            }
        }

        private func TypeIdentity(type Type) string -> TypeIdentity(type, nil)

        private func TypeIdentity(type Type, nullability NullabilityInfo?) string {
            let nullable = if !type.IsValueType &&
                (
                nullability?.ReadState == NullabilityState.Nullable ||
                    nullability?.WriteState == NullabilityState.Nullable
            ) {
                "?"
            } else {
                ""
            }
            if type.IsGenericParameter {
                return "${(if type.DeclaringMethod == nil { "!" } else { "!!" })}${type.GenericParameterPosition}$nullable"
            }
            if type.IsByRef {
                return "${TypeIdentity(type.GetElementType()!!, nullability)}&"
            }
            if type.IsPointer {
                return "${TypeIdentity(type.GetElementType()!!)}*"
            }
            if type.IsArray {
                let rank = type.GetArrayRank()
                return "${TypeIdentity(type.GetElementType()!!, nullability?.ElementType)}[${String(',', rank - 1)}]$nullable"
            }
            if type.IsGenericType {
                let definition = type.GetGenericTypeDefinition()
                let arguments = type.GetGenericArguments().Select(
                    (argument Type, index int32) -> TypeIdentity(
                        argument,
                        if nullability != nil && index < nullability.GenericTypeArguments.Length {
                            nullability.GenericTypeArguments[index]
                        } else {
                            default(NullabilityInfo?)
                        }
                    )
                )
                return "${definition.FullName}<${string.Join(",", arguments)}>$nullable"
            }
            return (type.FullName ?? type.Name) + nullable
        }

        private func PublicSignatureTypes(type Type) sequence[(Location string, Type Type)] {
            let owner = Owner(type)
            if type.BaseType != nil {
                yield("$owner base", type.BaseType!!)
            }
            for interface_ in type.GetInterfaces() {
                yield("$owner interface", interface_)
            }
            for constraint in type.GetGenericArguments().SelectMany(
                (parameter Type) -> parameter.GetGenericParameterConstraints()
            ) {
                yield("$owner generic constraint", constraint)
            }
            for constructor in type.GetConstructors(PublicDeclared) {
                for parameter in constructor.GetParameters() {
                    yield("$owner constructor parameter ${parameter.Name}", parameter.ParameterType)
                }
            }
            for method in type.GetMethods(PublicDeclared) {
                yield("$owner.${method.Name} return", method.ReturnType)
                for parameter in method.GetParameters() {
                    yield("$owner.${method.Name} parameter ${parameter.Name}", parameter.ParameterType)
                }
                for constraint in method.GetGenericArguments().SelectMany(
                    (parameter Type) -> parameter.GetGenericParameterConstraints()
                ) {
                    yield("$owner.${method.Name} generic constraint", constraint)
                }
            }
            for property in type.GetProperties(PublicDeclared) {
                yield("$owner.${property.Name} property", property.PropertyType)
                for parameter in property.GetIndexParameters() {
                    yield("$owner.${property.Name} index parameter ${parameter.Name}", parameter.ParameterType)
                }
            }
            for field in type.GetFields(PublicDeclared) {
                yield("$owner.${field.Name} field", field.FieldType)
            }
            for event in type.GetEvents(PublicDeclared) {
                yield("$owner.${event.Name} event", event.EventHandlerType!!)
            }
        }

        private func Flatten(type Type) sequence[Type] {
            if type.IsGenericParameter {
                yield break
            }
            if type.IsArray || type.IsByRef || type.IsPointer {
                for element in Flatten(type.GetElementType()!!) {
                    yield element
                }
                yield break
            }
            yield type
            if type.IsGenericType {
                for argument in type.GetGenericArguments() {
                    for nested in Flatten(argument) {
                        yield nested
                    }
                }
            }
        }

        private func IsForbiddenSignatureType(type Type, gooAssembly Assembly) bool {
            if (type.Assembly == gooAssembly || type.Assembly == typeof(SoundPlayer).Assembly) &&
                !IsPubliclyVisible(type) {
                return true
            }
            let typeNamespace string? = type.Namespace
            return typeNamespace != nil && ForbiddenNamespaceRoots.Any(
                (root string) -> typeNamespace.Equals(root, StringComparison.Ordinal) || typeNamespace.StartsWith(
                    root + ".",
                    StringComparison.Ordinal
                )
            )
        }

        private func IsPubliclyVisible(type Type) bool {
            var type = type
            if type.IsGenericType && !type.IsGenericTypeDefinition {
                type = type.GetGenericTypeDefinition()
            }
            return if type.IsPublic {
                true
            } else {
                type.IsNestedPublic && type.DeclaringType != nil && IsPubliclyVisible(type.DeclaringType!!)
            }
        }

        private func FormatValue(value object?) string -> switch value {
            case nil: "null"
            case text is string: "\"${Escape(text)}\""
            case character is char: "'${Escape(character.ToString())}'"
            case flag is bool: if flag {
                "true"
            } else {
                "false"
            }
            default: Escape(Convert.ToString(value, CultureInfo.InvariantCulture) ?? "")
        }

        private func Escape(value string) string -> value
            .Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("\r", "\\r", StringComparison.Ordinal)
            .Replace("\n", "\\n", StringComparison.Ordinal)
            .Replace("|", "\\|", StringComparison.Ordinal)
            .Replace(",", "\\,", StringComparison.Ordinal)

        private func Visibility(type Type) string {
            if type.IsPublic || type.IsNestedPublic {
                return "public"
            }
            if type.IsNestedFamily {
                return "protected"
            }
            return if type.IsNestedFamORAssem {
                "protected-internal"
            } else {
                "internal"
            }
        }

        private func Visibility(method MethodBase) string {
            if method.IsPublic {
                return "public"
            }
            if method.IsFamily {
                return "protected"
            }
            if method.IsFamilyOrAssembly {
                return "protected-internal"
            }
            return if method.IsAssembly {
                "internal"
            } else {
                "private"
            }
        }

        private func Visibility(field FieldInfo) string {
            if field.IsPublic {
                return "public"
            }
            if field.IsFamily {
                return "protected"
            }
            if field.IsFamilyOrAssembly {
                return "protected-internal"
            }
            return if field.IsAssembly {
                "internal"
            } else {
                "private"
            }
        }

        private func IsInitOnly(setter MethodInfo) bool -> setter
            .ReturnParameter
            .GetRequiredCustomModifiers()
            .Contains(typeof(IsExternalInit))

        private func IsPackageContainer(type Type) bool -> type.Name == "<Program>"

        private func Owner(type Type) string -> type.FullName ?? type.Name

        private func FindSourceBaseline() string {
            for start in[]string{Directory.GetCurrentDirectory(), AppContext.BaseDirectory} {
                for var directory DirectoryInfo? = DirectoryInfo(start);
                    directory != nil;
                    directory = directory!!
                    .Parent {
                    let project = Path.Combine(
                        directory.FullName,
                        "tests",
                        "Goo.ApiContractTests",
                        "Goo.ApiContractTests.gsproj"
                    )
                    if File.Exists(project) {
                        return Path.Combine(
                            directory.FullName,
                            "tests",
                            "Goo.ApiContractTests",
                            "PublicApi.approved.txt"
                        )
                    }
                }
            }
            throw DirectoryNotFoundException("Could not find tests/Goo.ApiContractTests.")
        }
    }
}
