package GooTests

import Goo
import Goo.Audio
import Goo.Embedding
import System
import System.Collections.Generic
import System.Globalization
import System.IO
import System.Linq
import Blob = Goo.Blob
import System.Reflection
import System.Reflection.Metadata
import System.Reflection.PortableExecutable
import System.Runtime.CompilerServices
import System.Text

internal shared class ApiContractSuite {
    private const PublicDeclared BindingFlags = BindingFlags.Public | BindingFlags.Instance | BindingFlags.Static | BindingFlags.DeclaredOnly
    private const ProtectedDeclared BindingFlags = BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static | BindingFlags.DeclaredOnly
    private let ForbiddenNamespaceRoots[]string = []string{
        "Facebook.Yoga", "GLFW", "Goo.InternalTextInterop", "HarfBuzzSharp",
        "Hexa.NET", "SDL2", "Silk.NET", "SkiaSharp"
    }

    internal func Register(runner TestRunner) {
        runner.Add("ApiContract", "PublicSurfaceMatchesApprovedSnapshot", () -> VerifySnapshot())
        runner.Add("ApiContract", "PublicOperatorsAreStaticSpecialName", () -> VerifyOperators())
        runner.Add("ApiContract", "PublicFieldsAreCompileTimeConstantsOnly", () -> VerifyFields())
        runner.Add("ApiContract", "PublicMethodsHaveNoOutOrRefExceptParseAndDeconstruct", () -> VerifyNoOutOrRef())
        runner.Add("ApiContract", "PublicSurfaceUsesTimeSpanUnits", () -> VerifyTimeSpanUnits())
        runner.Add("ApiContract", "PublicDeconstructsMatchProperties", () -> VerifyDeconstructs())
        runner.Add("ApiContract", "PublicSurfaceUsesClsSignedIntegers", () -> VerifySignedIntegers())
        runner.Add("ApiContract", "PublicSignaturesDoNotLeakSubstrate", () -> VerifyNoSubstrateLeak())
        runner.Add("ApiContract", "ClosedFrameworkHierarchiesAndFlags", () -> VerifyClosedHierarchies())
        runner.Add("ApiContract", "NamespacesAndMultiTargetMetadataParity", () -> VerifyNamespacesAndMultiTarget())
        runner.Add("ApiContract", "AccessibilityPackagePayloadPresent", () -> VerifyAccessibilityRuntime())
        runner.Add("ApiContract", "ReadOnlySpanOverloadsHaveResolutionPriorityForFSharp", () -> VerifyReadOnlySpanOverloadPriority())
    }

    internal func ApiTypes() IEnumerable[Type] -> []Assembly{
        typeof(Window).Assembly,
        typeof(SoundPlayer).Assembly
    }
        .SelectMany((assembly Assembly) -> assembly.GetExportedTypes())
        .Where((type Type) -> type.Name != "<Program>")
        .OrderBy((type Type) -> type.FullName, StringComparer.Ordinal)

    private func VerifySnapshot() {
        let snapshotPath = TestPaths.SnapshotPath()
        Check.True(File.Exists(snapshotPath), "Missing PublicApiSnapshot.txt at $snapshotPath")
        let approved = File.ReadAllText(snapshotPath)
        Check.False(approved.Contains('\r'), "PublicApiSnapshot.txt must use LF endings")
        Check.True(approved.EndsWith('\n'), "PublicApiSnapshot.txt must end with LF")
        let approvedLines = approved[.. ^1].Split('\n')
        Check.Equal(approvedLines.Order(StringComparer.Ordinal).ToArray().Length, approvedLines.Length)

        let nullability = NullabilityInfoContext()
        let desktopRecords = ApiTypes().SelectMany((t Type) -> DescribeType(t, nullability)).Order(StringComparer.Ordinal).ToArray()

        // Always verify 100% exact match of Goo + Goo.Embedding + Goo.Audio against PublicApiSnapshot.txt.
        let approvedDesktop = approvedLines
            .Where((line string) -> !line.StartsWith("android-", StringComparison.Ordinal) && !line.StartsWith("wasm-", StringComparison.Ordinal))
            .ToArray()
        Check.Equal(approvedDesktop.Length, desktopRecords.Length, "Desktop+Audio public API entry count mismatch")
        for i in 0 ... approvedDesktop.Length {
            if approvedDesktop[i] != desktopRecords[i] {
                Check.Equal(approvedDesktop[i], desktopRecords[i], "Public API drift at index $i")
            }
        }

        // When Goo.Android or Goo.Wasm Release assemblies are present, verify their exact metadata snapshots too.
        let root = TestPaths.RepoRoot()
        let androidPath = Path.Combine(root, "Goo.Android", "bin", "Release", "net10.0-android", "Goo.Android.dll")
        if File.Exists(androidPath) {
            let actualAndroid = DescribeMetadataPublicSurface(androidPath).Select((e string) -> "android-" + e).Order(StringComparer.Ordinal).ToArray()
            let approvedAndroid = approvedLines.Where((l string) -> l.StartsWith("android-", StringComparison.Ordinal)).ToArray()
            Check.Equal(approvedAndroid.Length, actualAndroid.Length, "Goo.Android API count mismatch")
            for i in 0 ... approvedAndroid.Length { Check.Equal(approvedAndroid[i], actualAndroid[i]) }
        }
        let wasmPath = Path.Combine(root, "Goo.Wasm", "bin", "Release", "net10.0", "Goo.Wasm.dll")
        if File.Exists(wasmPath) {
            let actualWasm = DescribeMetadataPublicSurface(wasmPath).Select((e string) -> "wasm-" + e).Order(StringComparer.Ordinal).ToArray()
            let approvedWasm = approvedLines.Where((l string) -> l.StartsWith("wasm-", StringComparison.Ordinal)).ToArray()
            Check.Equal(approvedWasm.Length, actualWasm.Length, "Goo.Wasm API count mismatch")
            for i in 0 ... approvedWasm.Length { Check.Equal(approvedWasm[i], actualWasm[i]) }
        }
    }

    private func VerifyOperators() {
        let invalid = ApiTypes()
            .SelectMany((t Type) -> t.GetMethods(PublicDeclared))
            .Where((m MethodInfo) -> m.Name.StartsWith("op_", StringComparison.Ordinal) && (!m.IsStatic || !m.IsSpecialName))
            .Select((m MethodInfo) -> "${m.DeclaringType!!.FullName}.${m.Name}")
        Check.Empty(invalid, "Invalid public operators")
    }

    private func VerifyFields() {
        let invalid = ApiTypes()
            .Where((t Type) -> !t.IsEnum)
            .SelectMany((t Type) -> t.GetFields(PublicDeclared))
            .Where((f FieldInfo) -> !f.IsLiteral)
            .Select((f FieldInfo) -> "${f.DeclaringType!!.FullName}.${f.Name}")
        Check.Empty(invalid, "Non-const public fields")
    }

    private func VerifyNoOutOrRef() {
        let violations = List[string]()
        for t in ApiTypes() {
            let flags = if !t.IsSealed && !t.IsValueType { PublicDeclared | ProtectedDeclared } else { PublicDeclared }
            for ctor in t.GetConstructors(flags).Where(m -> m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly) {
                for p in ctor.GetParameters() {
                    if p.ParameterType.IsByRef { violations.Add("${t.FullName}.ctor(${p.Name})") }
                }
            }
            for m in t.GetMethods(flags).Where(m -> m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly) {
                for p in m.GetParameters() {
                    if p.ParameterType.IsByRef && !(m.Name == "Deconstruct" && p.IsOut) && !(m.Name == "TryParse" && p.IsOut) {
                        violations.Add("${t.FullName}.${m.Name}(${p.Name})")
                    }
                }
            }
        }
        Check.Empty(violations, "Disallowed ref/out parameters")
        Check.True(typeof(ISpanParsable[Color]).IsAssignableFrom(typeof(Color)))
        Check.True(typeof(ISpanParsable[Length]).IsAssignableFrom(typeof(Length)))
        Check.True(typeof(ISpanParsable[VectorPath]).IsAssignableFrom(typeof(VectorPath)))
    }

    private func VerifyTimeSpanUnits() {
        let violations = List[string]()
        let bad = (name string) -> name.EndsWith("Ms", StringComparison.Ordinal) || name.EndsWith("Seconds", StringComparison.Ordinal)
        for t in ApiTypes() {
            let flags = if !t.IsSealed && !t.IsValueType { PublicDeclared | ProtectedDeclared } else { PublicDeclared }
            for prop in t.GetProperties(flags).Where(p -> p.GetAccessors(true).Any(m -> m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly)) {
                if bad(prop.Name) { violations.Add("${t.FullName}.${prop.Name}") }
            }
            for m in t.GetMethods(flags).Where(m -> m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly) {
                if bad(m.Name) { violations.Add("${t.FullName}.${m.Name}") }
                for p in m.GetParameters() {
                    if let name = p.Name && bad(name) { violations.Add("${t.FullName}.${m.Name}($name)") }
                }
            }
        }
        Check.Empty(violations, "Raw Ms/Seconds identifiers")
    }

    private func VerifyDeconstructs() {
        for t in ApiTypes() {
            let deconstructs = t.GetMethods(PublicDeclared).Where(m -> m.Name == "Deconstruct").ToArray()
            if deconstructs.Length == 0 { continue }
            let props = t.GetProperties(PublicDeclared).Where(p -> p.CanRead).ToArray()
            for m in deconstructs {
                let ps = m.GetParameters()
                Check.True(ps.Length > 0 && ps.Length <= props.Length, "${t.FullName}.Deconstruct parameter count mismatch")
                for p in ps {
                    Check.True(p.IsOut, "${t.FullName}.Deconstruct(${p.Name}) must be out")
                    Check.True(
                        props.Any(prop -> string.Equals(prop.Name, p.Name, StringComparison.OrdinalIgnoreCase) && prop.PropertyType == p.ParameterType.GetElementType()),
                        "${t.FullName}.Deconstruct(${p.Name}) has no matching property"
                    )
                }
            }
        }
    }

    private func VerifySignedIntegers() {
        let isUnsigned = (t Type) -> Flatten(t).Any(item -> item == typeof(uint16) || item == typeof(uint32) || item == typeof(uint64))
        let violations = List[string]()
        for t in ApiTypes() {
            if t.IsEnum { continue }
            let flags = if !t.IsSealed && !t.IsValueType { PublicDeclared | ProtectedDeclared } else { PublicDeclared }
            for prop in t.GetProperties(flags).Where(p -> p.GetAccessors(true).Any(m -> m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly)) {
                if isUnsigned(prop.PropertyType) { violations.Add("${t.FullName}.${prop.Name}") }
            }
            let methods = t.GetMethods(flags).Where(m -> (m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly) && !m.IsSpecialName).ToArray()
            for m in methods {
                if isUnsigned(m.ReturnType) { violations.Add("${t.FullName}.${m.Name} return") }
                let ps = m.GetParameters()
                if !ps.Any(p -> isUnsigned(p.ParameterType)) { continue }
                let hasSigned = methods.Any(o -> o != m && o.Name == m.Name && o.GetParameters().Length == ps.Length && o.GetParameters().All(p -> !isUnsigned(p.ParameterType)))
                if !hasSigned { violations.Add("${t.FullName}.${m.Name}") }
            }
        }
        Check.Empty(violations, "Non-CLS unsigned integer parameters without signed overload")
    }

    private func VerifyNoSubstrateLeak() {
        let gooAsm = typeof(Window).Assembly
        let audioAsm = typeof(SoundPlayer).Assembly
        let violations = List[string]()
        for t in ApiTypes() {
            for (loc, sigType) in PublicSignatureTypes(t) {
                for flat in Flatten(sigType) {
                    if (flat.Assembly == gooAsm || flat.Assembly == audioAsm) && !IsPubliclyVisible(flat) {
                        violations.Add("$loc -> ${flat.FullName}")
                    }
                    if let ns = flat.Namespace && ForbiddenNamespaceRoots.Any(r -> ns == r || ns.StartsWith(r + ".", StringComparison.Ordinal)) {
                        violations.Add("$loc -> ${flat.FullName}")
                    }
                }
            }
        }
        Check.Empty(violations, "Substrate type leaked into public signature")
    }

    private func VerifyClosedHierarchies() {
        Check.True(typeof(Blob).IsAbstract)
        Check.True(typeof(Gradient).IsAbstract)
        Check.True(typeof(TextDecoration).IsDefined(typeof(FlagsAttribute), false))
        for t in ApiTypes().Where(t -> t != typeof(Blob) && typeof(Blob).IsAssignableFrom(t)) {
            if t == typeof(Element) || t == typeof(View) {
                Check.True(t.IsAbstract, t.FullName ?? t.Name)
                Check.Empty(t.GetConstructors(PublicDeclared))
            } else {
                Check.True(t.IsSealed, t.FullName ?? t.Name)
            }
        }
        for t in ApiTypes().Where(t -> t != typeof(Gradient) && typeof(Gradient).IsAssignableFrom(t)) {
            Check.True(t.IsSealed, t.FullName ?? t.Name)
        }
    }

    private func VerifyNamespacesAndMultiTarget() {
        let allowed = HashSet[string]([]string{"Goo", "Goo.Embedding", "Goo.Audio"}, StringComparer.Ordinal)
        for t in ApiTypes() {
            Check.NotEqual("<Program>", t.Name)
            Check.True(allowed.Contains(t.Namespace ?? ""), "Unexpected public namespace ${t.Namespace} on ${t.FullName}")
        }
        let root = TestPaths.RepoRoot()
        let pairs = [](string, string){
            ("Goo/bin/Release/net10.0/Goo.dll", "Goo/bin/Release/net11.0/Goo.dll"),
            ("Goo.Audio/bin/Release/net10.0/Goo.Audio.dll", "Goo.Audio/bin/Release/net11.0/Goo.Audio.dll")
        }
        for (p10, p11) in pairs {
            let a10 = Path.Combine(root, p10)
            let a11 = Path.Combine(root, p11)
            if File.Exists(a10) && File.Exists(a11) {
                let s10 = DescribeMetadataPublicSurface(a10)
                let s11 = DescribeMetadataPublicSurface(a11)
                Check.Equal(s10.Length, s11.Length, "net10 vs net11 metadata mismatch for $p10")
            }
        }
    }

    private func VerifyAccessibilityRuntime() {
        let root = TestPaths.RepoRoot()
        let a11yDir = Path.Combine(root, "Goo.Accessibility", "Runtime")
        Check.True(Directory.Exists(a11yDir), "Goo.Accessibility Runtime directory must exist")
        Check.True(File.Exists(Path.Combine(a11yDir, "linux-x64", "libgoo-accesskit-0.23.so")))
        Check.True(File.Exists(Path.Combine(a11yDir, "win-x64", "goo-accesskit-0.23.dll")))
        Check.True(File.Exists(Path.Combine(a11yDir, "osx-arm64", "libgoo-accesskit-0.23.dylib")))
    }

    private func DescribeMetadataPublicSurface(assemblyPath string)[]string {
        let entries = List[string]()
        using let stream = File.OpenRead(assemblyPath)
        using let pe = PEReader(stream)
        let metadata = PEReaderExtensions.GetMetadataReader(pe)
        let sigProvider = MetadataSignatureProvider()
        for handle in metadata.TypeDefinitions {
            let type = metadata.GetTypeDefinition(handle)
            var current = type
            var name = metadata.GetString(current.Name)
            while (current.Attributes & TypeAttributes.VisibilityMask) == TypeAttributes.NestedPublic {
                current = metadata.GetTypeDefinition(current.GetDeclaringType())
                name = metadata.GetString(current.Name) + "+" + name
            }
            if (current.Attributes & TypeAttributes.VisibilityMask) != TypeAttributes.Public { continue }
            let fullName = "${metadata.GetString(current.Namespace)}.$name"
            entries.Add("type|$fullName")
            for mh in type.GetMethods() {
                let m = metadata.GetMethodDefinition(mh)
                let acc = m.Attributes & MethodAttributes.MemberAccessMask
                if acc == MethodAttributes.Public || acc == MethodAttributes.Family || acc == MethodAttributes.FamORAssem {
                    let decoded = m.DecodeSignature(sigProvider, nil)
                    let sig = "${decoded.ReturnType}(${String.Join(",", decoded.ParameterTypes)})"
                    entries.Add("method|$fullName|${metadata.GetString(m.Name)}|${m.GetParameters().Count}|$sig")
                }
            }
            for fh in type.GetFields() {
                let f = metadata.GetFieldDefinition(fh)
                let acc = f.Attributes & FieldAttributes.FieldAccessMask
                if acc == FieldAttributes.Public || acc == FieldAttributes.Family || acc == FieldAttributes.FamORAssem {
                    entries.Add("field|$fullName|${metadata.GetString(f.Name)}")
                }
            }
            for ph in type.GetProperties() {
                let p = metadata.GetPropertyDefinition(ph)
                entries.Add("property|$fullName|${metadata.GetString(p.Name)}")
            }
            for eh in type.GetEvents() {
                let e = metadata.GetEventDefinition(eh)
                entries.Add("event|$fullName|${metadata.GetString(e.Name)}")
            }
        }
        return entries.Order(StringComparer.Ordinal).ToArray()
    }

    private func DescribeType(type Type, nullability NullabilityInfoContext) sequence[string] {
        let owner = type.FullName ?? type.Name
        let flags = if !type.IsSealed && !type.IsValueType { PublicDeclared | ProtectedDeclared } else { PublicDeclared }
        let baseType = if type.BaseType == nil { "-" } else { TypeIdentity(type.BaseType!!, nil) }
        let inherited = type.BaseType?.GetInterfaces() ?? Type.EmptyTypes
        let ifaces = string.Join(",", type.GetInterfaces().Except(inherited).Select(i -> TypeIdentity(i, nil)).Order(StringComparer.Ordinal))
        yield "type|$owner|${TypeKind(type)}|${Vis(type)}|base:$baseType|interfaces:$ifaces|generic:${DescGen(type.GetGenericArguments())}"
        if type.IsEnum {
            let underlying = Enum.GetUnderlyingType(type)
            yield "enum-underlying|$owner|${TypeIdentity(underlying, nil)}"
            for name in Enum.GetNames(type) {
                let value = Enum.Parse(type, name)
                let numeric = Convert.ChangeType(value, underlying, CultureInfo.InvariantCulture)
                yield "enum|$owner|$name|${Convert.ToString(numeric, CultureInfo.InvariantCulture)}"
            }
        }
        for ctor in type.GetConstructors(flags).Where(m -> m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly) {
            yield "ctor|$owner|${VisMethod(ctor)}|(${DescParams(ctor.GetParameters(), nullability)})"
        }
        let props = type.GetProperties(flags).Where(p -> p.GetAccessors(true).Any(m -> m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly)).ToArray()
        for prop in props {
            let acc = prop.GetMethod ?? prop.SetMethod!!
            yield "property|$owner|${prop.Name}|${TypeIdentity(prop.PropertyType, nullability.Create(prop))}|${Scope(acc)}|${PropAccess(prop)}|index:(${DescParams(prop.GetIndexParameters(), nullability)})"
        }
        if !type.IsEnum {
            for field in type.GetFields(flags).Where(m -> m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly) {
                let mut = if field.IsLiteral { "const" } else if field.IsInitOnly { "readonly" } else { "mutable" }
                let val = if field.IsLiteral { "|value:${FormatVal(field.GetRawConstantValue())}" } else { "" }
                yield "field|$owner|${field.Name}|${TypeIdentity(field.FieldType, nullability.Create(field))}|${if field.IsStatic { "static" } else { "instance" }}|${VisField(field)}|$mut$val"
            }
        }
        let events = type.GetEvents(flags).Where(e -> e.AddMethod?.IsPublic == true || e.AddMethod?.IsFamily == true || e.AddMethod?.IsFamilyOrAssembly == true).ToArray()
        for ev in events {
            let acc = ev.AddMethod ?? ev.RemoveMethod!!
            yield "event|$owner|${ev.Name}|${TypeIdentity(ev.EventHandlerType!!, nullability.Create(ev))}|${Scope(acc)}|${EvAccess(ev)}"
        }
        let accessors = props.SelectMany(p -> []MethodInfo?{p.GetMethod, p.SetMethod})
            .Concat(events.SelectMany(e -> []MethodInfo?{e.AddMethod, e.RemoveMethod}))
            .Where(m -> m != nil).ToHashSet()
        for m in type.GetMethods(flags)
            .Where(m -> m.IsPublic || m.IsFamily || m.IsFamilyOrAssembly)
            .Where(m -> !accessors.Contains(m))
            .Where(m -> !m.IsSpecialName || m.Name.StartsWith("op_", StringComparison.Ordinal)) {
            yield "method|$owner|${m.Name}|${Scope(m)}|${VisMethod(m)}|generic:${DescGen(m.GetGenericArguments())}|(${DescParams(m.GetParameters(), nullability)})->${TypeIdentity(m.ReturnType, nullability.Create(m.ReturnParameter))}"
        }
    }

    private func DescParams(ps IEnumerable[ParameterInfo], n NullabilityInfoContext) string ->
        string.Join(",", ps.Select(p -> {
            let mod = if p.GetCustomAttribute[ParamArrayAttribute]() != nil { "params " }
                else if p.IsOut { "out " }
                else if p.ParameterType.IsByRef && p.IsIn { "in " }
                else if p.ParameterType.IsByRef { "ref " }
                else { "" }
            let opt = if p.HasDefaultValue { "=${FormatVal(p.DefaultValue)}" } else { "" }
            let name = p.Name ?? "arg${p.Position}"
            return "$mod$name:${TypeIdentity(p.ParameterType, n.Create(p))}$opt"
        }))

    private func DescGen(ps IEnumerable[Type]) string ->
        string.Join(";", ps.Select(p -> {
            let cs = string.Join("&", p.GetGenericParameterConstraints().Select(c -> TypeIdentity(c, nil)).Order(StringComparer.Ordinal))
            return "${p.Name}[attrs:${int32(p.GenericParameterAttributes)},constraints:$cs]"
        }))

    private func PropAccess(p PropertyInfo) string {
        let list = List[string]()
        if p.GetMethod != nil { list.Add("get:${VisMethod(p.GetMethod!!)}") }
        if p.SetMethod != nil {
            let op = if p.SetMethod!!.ReturnParameter.GetRequiredCustomModifiers().Contains(typeof(IsExternalInit)) { "init" } else { "set" }
            list.Add("$op:${VisMethod(p.SetMethod!!)}")
        }
        return string.Join(",", list)
    }

    private func EvAccess(e EventInfo) string {
        let list = List[string]()
        if e.AddMethod != nil { list.Add("add:${VisMethod(e.AddMethod!!)}") }
        if e.RemoveMethod != nil { list.Add("remove:${VisMethod(e.RemoveMethod!!)}") }
        return string.Join(",", list)
    }

    private func TypeKind(t Type) string {
        if t.IsInterface { return "interface" }
        if t.IsEnum { return "enum" }
        if t.BaseType == typeof(MulticastDelegate) { return "delegate" }
        if t.IsValueType { return "struct" }
        if t.IsAbstract && t.IsSealed { return "static-class" }
        if t.IsAbstract { return "abstract-class" }
        return if t.IsSealed { "sealed-class" } else { "class" }
    }

    private func Scope(m MethodBase) string {
        if m.IsStatic { return "static" }
        if m.IsAbstract { return "abstract" }
        return if m.IsVirtual && !m.IsFinal { "virtual" } else { "instance" }
    }

    private func TypeIdentity(type Type, nullability NullabilityInfo?) string {
        let nullable = if !type.IsValueType && (nullability?.ReadState == NullabilityState.Nullable || nullability?.WriteState == NullabilityState.Nullable) { "?" } else { "" }
        if type.IsGenericParameter { return "${if type.DeclaringMethod == nil { "!" } else { "!!" }}${type.GenericParameterPosition}$nullable" }
        if type.IsByRef { return "${TypeIdentity(type.GetElementType()!!, nullability)}&" }
        if type.IsPointer { return "${TypeIdentity(type.GetElementType()!!, nil)}*" }
        if type.IsArray { return "${TypeIdentity(type.GetElementType()!!, nullability?.ElementType)}[${String(',', type.GetArrayRank() - 1)}]$nullable" }
        if type.IsGenericType {
            let def = type.GetGenericTypeDefinition()
            let args = type.GetGenericArguments().Select((arg Type, idx int32) -> TypeIdentity(
                arg,
                if nullability != nil && idx < nullability.GenericTypeArguments.Length { nullability.GenericTypeArguments[idx] } else { default(NullabilityInfo?) }
            ))
            return "${def.FullName}<${string.Join(",", args)}>$nullable"
        }
        return (type.FullName ?? type.Name) + nullable
    }

    private func PublicSignatureTypes(type Type) sequence[(string, Type)] {
        let owner = type.FullName ?? type.Name
        if type.BaseType != nil { yield ("$owner base", type.BaseType!!) }
        for iface in type.GetInterfaces() { yield ("$owner interface", iface) }
        for ctor in type.GetConstructors(PublicDeclared) {
            for p in ctor.GetParameters() { yield ("$owner.ctor(${p.Name})", p.ParameterType) }
        }
        for m in type.GetMethods(PublicDeclared) {
            yield ("$owner.${m.Name} return", m.ReturnType)
            for p in m.GetParameters() { yield ("$owner.${m.Name}(${p.Name})", p.ParameterType) }
        }
        for prop in type.GetProperties(PublicDeclared) { yield ("$owner.${prop.Name}", prop.PropertyType) }
        for f in type.GetFields(PublicDeclared) { yield ("$owner.${f.Name}", f.FieldType) }
        for e in type.GetEvents(PublicDeclared) { yield ("$owner.${e.Name}", e.EventHandlerType!!) }
    }

    private func Flatten(type Type) sequence[Type] {
        if type.IsGenericParameter { yield break }
        if type.IsArray || type.IsByRef || type.IsPointer {
            for e in Flatten(type.GetElementType()!!) { yield e }
            yield break
        }
        yield type
        if type.IsGenericType {
            for arg in type.GetGenericArguments() {
                for n in Flatten(arg) { yield n }
            }
        }
    }

    private func IsPubliclyVisible(type Type) bool {
        var t = type
        if t.IsGenericType && !t.IsGenericTypeDefinition { t = t.GetGenericTypeDefinition() }
        return if t.IsPublic { true } else { t.IsNestedPublic && t.DeclaringType != nil && IsPubliclyVisible(t.DeclaringType!!) }
    }

    private func FormatVal(value object?) string -> switch value {
        case nil: "null"
        case s is string: "\"${Esc(s)}\""
        case c is char: "'${Esc(c.ToString())}'"
        case b is bool: if b { "true" } else { "false" }
        default: Esc(Convert.ToString(value, CultureInfo.InvariantCulture) ?? "")
    }

    private func Esc(v string) string -> v.Replace("\\", "\\\\", StringComparison.Ordinal).Replace("\r", "\\r", StringComparison.Ordinal).Replace("\n", "\\n", StringComparison.Ordinal).Replace("|", "\\|", StringComparison.Ordinal).Replace(",", "\\,", StringComparison.Ordinal)

    private func Vis(t Type) string {
        if t.IsPublic || t.IsNestedPublic { return "public" }
        if t.IsNestedFamily { return "protected" }
        return if t.IsNestedFamORAssem { "protected-internal" } else { "internal" }
    }

    private func VisMethod(m MethodBase) string {
        if m.IsPublic { return "public" }
        if m.IsFamily { return "protected" }
        if m.IsFamilyOrAssembly { return "protected-internal" }
        return if m.IsAssembly { "internal" } else { "private" }
    }

    private func VerifyReadOnlySpanOverloadPriority() {
        let missing = List[string]()
        for t in ApiTypes() {
            let ctors = t.GetConstructors(PublicDeclared)
            CheckSpanOverloads(t, ".ctor", ctors.Cast[MethodBase]().ToArray(), true, missing)
            for grp in t.GetMethods(PublicDeclared).Where((m MethodInfo) -> !m.IsSpecialName).GroupBy((m MethodInfo) -> m.Name) {
                CheckSpanOverloads(t, grp.Key, grp.Cast[MethodBase]().ToArray(), false, missing)
            }
        }
        Check.Empty(missing, "ReadOnlySpan overloads conflicting for F# must declare [OverloadResolutionPriority(>0)] or widen constructor IReadOnlyList<T> to IEnumerable<T>")
    }

    private func CheckSpanOverloads(owner Type, name string, overloads[]MethodBase, isCtor bool, missing List[string]) {
        if overloads.Length < 2 { return }
        let spanDef = typeof(ReadOnlySpan[int32]).GetGenericTypeDefinition()
        let listDef = typeof(IReadOnlyList[int32]).GetGenericTypeDefinition()
        for m in overloads {
            let ps = m.GetParameters()
            var spanIdx = -1
            var elemType Type? = nil
            for i in 0 ... ps.Length {
                let pt = ps[i].ParameterType
                if pt.IsGenericType && pt.GetGenericTypeDefinition() == spanDef {
                    spanIdx = i
                    elemType = pt.GetGenericArguments()[0]
                    break
                }
            }
            if spanIdx < 0 || elemType == nil { continue }
            let arrType = elemType.MakeArrayType()
            let listType = listDef.MakeGenericType(elemType)
            var hasArr = false
            var hasList = false
            for other in overloads {
                if Object.ReferenceEquals(other, m) { continue }
                let ops = other.GetParameters()
                if ops.Length != ps.Length { continue }
                var sameOther = true
                for i in 0 ... ps.Length {
                    if i == spanIdx {
                        if ops[i].ParameterType != arrType && ops[i].ParameterType != listType {
                            sameOther = false
                            break
                        }
                    } else if ops[i].ParameterType != ps[i].ParameterType {
                        sameOther = false
                        break
                    }
                }
                if sameOther {
                    if ops[spanIdx].ParameterType == arrType { hasArr = true }
                    if ops[spanIdx].ParameterType == listType { hasList = true }
                }
            }
            let hasConflict = if isCtor { hasArr && hasList } else { hasArr || hasList }
            if !hasConflict { continue }
            let attr = m.GetCustomAttribute[OverloadResolutionPriorityAttribute]()
            if attr == nil || attr.Priority <= 0 {
                missing.Add("${owner.FullName}.$name(${String.Join(", ", ps.Select((p ParameterInfo) -> p.ParameterType.Name))})")
            }
        }
    }

    private func VisField(f FieldInfo) string {
        if f.IsPublic { return "public" }
        if f.IsFamily { return "protected" }
        if f.IsFamilyOrAssembly { return "protected-internal" }
        return if f.IsAssembly { "internal" } else { "private" }
    }
}

private sealed class MetadataSignatureProvider : ISignatureTypeProvider[string, object?] {
    public func GetPrimitiveType(typeCode PrimitiveTypeCode) string -> typeCode.ToString()

    public func GetTypeFromDefinition(reader MetadataReader, handle TypeDefinitionHandle, rawTypeKind uint8) string {
        let def = reader.GetTypeDefinition(handle)
        let ns = reader.GetString(def.Namespace)
        let nm = reader.GetString(def.Name)
        return ns.Length == 0 ? nm : "$ns.$nm"
    }

    public func GetTypeFromReference(reader MetadataReader, handle TypeReferenceHandle, rawTypeKind uint8) string {
        let tr = reader.GetTypeReference(handle)
        let ns = reader.GetString(tr.Namespace)
        let nm = reader.GetString(tr.Name)
        return ns.Length == 0 ? nm : "$ns.$nm"
    }

    public func GetTypeFromSpecification(reader MetadataReader, genericContext object?, handle TypeSpecificationHandle, rawTypeKind uint8) string ->
        reader.GetTypeSpecification(handle).DecodeSignature(this, genericContext)

    public func GetSZArrayType(elementType string) string -> "${elementType}[]"
    public func GetArrayType(elementType string, shape ArrayShape) string -> "${elementType}[${String(',', Math.Max(0, shape.Rank - 1))}]"
    public func GetByReferenceType(elementType string) string -> "${elementType}&"
    public func GetPointerType(elementType string) string -> "${elementType}*"
    public func GetPinnedType(elementType string) string -> elementType
    public func GetModifiedType(modifier string, unmodifiedType string, isRequired bool) string -> unmodifiedType
    public func GetGenericTypeParameter(genericContext object?, index int32) string -> "!$index"
    public func GetGenericMethodParameter(genericContext object?, index int32) string -> "!!$index"
    public func GetGenericInstantiation(genericType string, typeArguments System.Collections.Immutable.ImmutableArray[string]) string ->
        "$genericType<${String.Join(",", typeArguments)}>"
    public func GetFunctionPointerType(signature MethodSignature[string]) string ->
        "fn(${String.Join(",", signature.ParameterTypes)})->${signature.ReturnType}"
}
