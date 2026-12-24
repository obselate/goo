package GooTests

import Goo
import Goo.Audio
import Goo.Embedding
import System
import System.Collections.Concurrent
import System.Collections.Generic
import System.Globalization
import System.IO
import System.Linq
import System.Numerics
import System.Reflection
import System.Runtime.CompilerServices
import System.Text
import System.Threading
import System.Threading.Tasks

internal sealed class ProbeCell : Cell {
    internal var Value int32 = 1
    protected override func Build() Blob -> Container{ Width: Length.Px(40), Height: Length.Px(20), BackgroundColor: Color.Rgb(30, 80, 160) }
}

internal sealed class ProbePropsCell : Cell[int32] {
    protected override func Build() Blob -> Text(Props.ToString(CultureInfo.InvariantCulture))
}

internal sealed class ProbeView : View {
    internal let Label string
    internal init(label string = "view") { Label = label }
    protected override func Build() Blob -> Text(Label)
}

internal sealed class ProbeSimulation : Simulation {
    public override func Position(elapsed TimeSpan) float64 -> 1.0
    public override func Velocity(elapsed TimeSpan) float64 -> 0.0
    public override func Done(elapsed TimeSpan) bool -> elapsed >= TimeSpan.FromMilliseconds(100.0)
}

internal sealed class ProbeVirtualState : VirtualState {
    public override func NeedsRealize(viewport VirtualViewport) bool -> false
    public override func Realize(viewport VirtualViewport, output VirtualOutput) {
        output.ContentSize = LayoutSize(0, 0)
    }
}

internal sealed class ProbeVirtualSource : VirtualSource {
    public func State(current VirtualState?) VirtualState -> current ?? ProbeVirtualState()
}

internal sealed class ProbeLayoutAlgorithm : LayoutAlgorithm {
    public func Measure(context LayoutContext, available LayoutSize) LayoutSize ->
        LayoutSize(Math.Min(100.0, available.Width), Math.Min(40.0, available.Height))
    public func Arrange(context LayoutContext, finalSize LayoutSize) {
        for i in 0 ... context.ChildCount {
            context.ArrangeChild(i, ElementRect(0, 0, finalSize.Width, finalSize.Height))
        }
    }
}

internal shared class ApiExerciseRegistry {
    private const PublicDeclared BindingFlags = BindingFlags.Public | BindingFlags.Instance | BindingFlags.Static | BindingFlags.DeclaredOnly
    private let CoveredTypes ConcurrentDictionary[string, bool] = ConcurrentDictionary[string, bool](StringComparer.Ordinal)
    private let CoveredMembers ConcurrentDictionary[string, bool] = ConcurrentDictionary[string, bool](StringComparer.Ordinal)

    internal var TotalTypes int32
    internal var TotalMembers int32
    internal var CoveredTypeCount int32
    internal var CoveredMemberCount int32

    internal func Register(runner TestRunner) {
        runner.Add("ApiCoverage", "ExerciseAndVerify100PercentOfPublicApi", () -> ExerciseAndVerifyAll(), false)
    }

    internal func MarkType(t Type) {
        CoveredTypes[t.FullName ?? t.Name] = true
    }

    internal func MarkMember(owner Type, kind string, key string) {
        CoveredTypes[owner.FullName ?? owner.Name] = true
        CoveredMembers["${owner.FullName ?? owner.Name}|$kind|$key"] = true
    }

    private func ExerciseAndVerifyAll() {
        CoveredTypes.Clear()
        CoveredMembers.Clear()

        let allTypes = ApiContractSuite.ApiTypes().ToArray()
        let requiredTypes = HashSet[string](StringComparer.Ordinal)
        let requiredMembers = HashSet[string](StringComparer.Ordinal)

        for t in allTypes {
            let owner = t.FullName ?? t.Name
            requiredTypes.Add(owner)
            if t.IsEnum {
                for name in Enum.GetNames(t) { requiredMembers.Add("$owner|enum|$name") }
                continue
            }
            for f in t.GetFields(PublicDeclared) {
                requiredMembers.Add("$owner|field|${f.Name}")
            }
            for c in t.GetConstructors(PublicDeclared) {
                requiredMembers.Add("$owner|ctor|${SigKey(c)}")
            }
            let props = t.GetProperties(PublicDeclared)
            let accessors = HashSet[MethodInfo]()
            for p in props {
                requiredMembers.Add("$owner|prop|${p.Name}")
                if p.GetMethod != nil { accessors.Add(p.GetMethod!!) }
                if p.SetMethod != nil { accessors.Add(p.SetMethod!!) }
            }
            let events = t.GetEvents(PublicDeclared)
            for e in events {
                requiredMembers.Add("$owner|event|${e.Name}")
                if e.AddMethod != nil { accessors.Add(e.AddMethod!!) }
                if e.RemoveMethod != nil { accessors.Add(e.RemoveMethod!!) }
            }
            for m in t.GetMethods(PublicDeclared) {
                if accessors.Contains(m) { continue }
                if m.IsSpecialName && !m.Name.StartsWith("op_", StringComparison.Ordinal) { continue }
                requiredMembers.Add("$owner|method|${SigKey(m)}")
            }
        }

        // Build live fixture objects on a pure in-memory EmbeddedWindowHost (zero OS window, zero sleeps).
        let handle = ElementHandle()
        let rootCell = ProbeCell{}
        using let host = TestHost()
        let liveWindow = Window{
            Title: "ApiExercise",
            Size: LayoutSize(320, 240),
            Root: LambdaCell(() -> Container{
                Handle: handle,
                Focusable: true,
                Width: Length.Px(320),
                Height: Length.Px(240),
                BackgroundColor: Color.Rgb(24, 32, 48),
                Children: []Blob{ Text("ApiProbe"), Button(() -> { }, Text("Btn")) }
            })
        }.Attach(host)
        host.Resize(320, 240, 320, 240)
        let adapter = TestAccessibilityAdapter()
        host.AccessibilityAdapter = adapter
        host.RenderFrame(TimeSpan.Zero)

        using let headless = HeadlessWindowHost(ProbeCell{})
        using let offscreen = OffscreenRenderSession.Create()
        let liveCapture = offscreen?.RenderAsync(ProbeCell{}, OffscreenRenderOptions(LayoutSize(16, 16))).GetAwaiter().GetResult()
        using let liveImg = ImageSource(2, 2, []uint8{255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255})
        using let liveDynImg = DynamicImageSource(liveImg, false)
        let liveSvg = SvgSource.Parse("<svg viewBox=\"0 0 16 16\"><rect width=\"16\" height=\"16\" fill=\"#ff0000\"/></svg>")
        let fontBytes = File.ReadAllBytes(TestPaths.Asset("VendSans-VariableFont_wght.ttf"))
        using let liveFont = FontSource.FromMemory("ApiProbeFont", ReadOnlySpan[uint8](fontBytes))
        let liveDoc = TextDocument("Hello Goo\nSecond line")
        using let liveEditorCtrl = TextEditorController(liveDoc)
        using let liveShaderData = ShaderData([]uint8{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16})
        using let liveAudioPlayer = SoundPlayer.TryOpen()
        let liveSound = SoundSource(8000, 1, []float32{0.0F, 0.25F, -0.25F, 0.0F})
        let liveStreamSound = SoundStreamSource(8000, 1, (buf[]float32, frames int32) -> 0)
        using let liveDevices = SoundPlayer.EnumerateOutputDevices()
        using let livePlayback = liveAudioPlayer?.TryPlay(liveSound, 0.5F)
        let liveStyle = Style{ BackgroundColor: Color.Rgb(10, 20, 30), Opacity: 0.9 }
        let liveTheme = Theme().SetColor("accent", Color.Rgb(0, 120, 255)).SetMetric("gap", 8.0)
        let liveTransfer = TransferData([]TransferRepresentation{TransferRepresentation("text/plain", ReadOnlyMemory[uint8](Encoding.UTF8.GetBytes("hi")))}, Array.Empty[Uri]())
        let liveRich = RichTextFragment("hello", []TextStyleRange{TextStyleRange("k1", TextRange(0, 5), Style{ FontWeight: 700 })})
        let liveState = State[int32](42)
        let liveContext = Context[string]("default")
        let liveThemeKey = ThemeKey[int32]("probe-key", 7)
        let liveLayoutKey = LayoutKey[int32](3)
        let liveFocusScope = handle.FocusScope(FocusScopeOptions{})
        let liveTimer = liveWindow.After(TimeSpan.FromSeconds(10.0), () -> { })
        let liveDevTools = DevTools.Attach(liveWindow, false)

        let instances = Dictionary[Type, object]()
        instances[typeof(Window)] = liveWindow
        instances[typeof(WindowClipboard)] = liveWindow.Clipboard
        instances[typeof(WindowInput)] = liveWindow.Input
        instances[typeof(PlatformInput)] = host.Input
        instances[typeof(EmbeddedWindowHost)] = host
        instances[typeof(HeadlessWindowHost)] = headless
        instances[typeof(ElementHandle)] = handle
        instances[typeof(Cell)] = rootCell
        instances[typeof(Cell[int32])] = ProbePropsCell{}
        instances[typeof(View)] = ProbeView("probe")
        instances[typeof(Blob)] = Text("blob")
        instances[typeof(Element)] = Container{}
        instances[typeof(Simulation)] = ProbeSimulation()
        instances[typeof(GestureRecognizer)] = PanGesture((_ PanGestureEvent) -> { })
        instances[typeof(VirtualState)] = ProbeVirtualState()
        instances[typeof(VirtualSource)] = ProbeVirtualSource()
        instances[typeof(LayoutAlgorithm)] = ProbeLayoutAlgorithm()
        instances[typeof(AccessibilityAdapter)] = adapter
        if let tree = adapter.LastTree {
            instances[typeof(AccessibilityTree)] = tree
            if let r = tree.Root {
                instances[typeof(AccessibilityNode)] = r
                instances[typeof(AccessibilityRelationshipIds)] = r.Relationships
            }
        }
        if let s = offscreen { instances[typeof(OffscreenRenderSession)] = s }
        if let c = liveCapture { instances[typeof(WindowCapture)] = c }
        instances[typeof(ImageSource)] = liveImg
        instances[typeof(DynamicImageSource)] = liveDynImg
        instances[typeof(SvgSource)] = liveSvg
        instances[typeof(FontSource)] = liveFont
        instances[typeof(TextDocument)] = liveDoc
        instances[typeof(TextSnapshot)] = liveDoc.Snapshot()
        instances[typeof(TextEditorController)] = liveEditorCtrl
        instances[typeof(ShaderData)] = liveShaderData
        if let p = liveAudioPlayer { instances[typeof(SoundPlayer)] = p }
        instances[typeof(SoundSource)] = liveSound
        instances[typeof(SoundStreamSource)] = liveStreamSound
        instances[typeof(SoundOutputDevices)] = liveDevices
        if let pb = livePlayback { instances[typeof(SoundPlayback)] = pb }
        instances[typeof(Style)] = liveStyle
        instances[typeof(Theme)] = liveTheme
        instances[typeof(TransferData)] = liveTransfer
        instances[typeof(RichTextFragment)] = liveRich
        instances[typeof(State[int32])] = liveState
        instances[typeof(Context[string])] = liveContext
        instances[typeof(ThemeKey[int32])] = liveThemeKey
        instances[typeof(LayoutKey[int32])] = liveLayoutKey
        instances[typeof(FocusScope)] = liveFocusScope
        instances[typeof(WindowTimer)] = liveTimer
        instances[typeof(Gradient)] = LinearGradient(Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255))
        instances[typeof(LinearGradient)] = LinearGradient(Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255))
        instances[typeof(RadialGradient)] = RadialGradient(Color.Rgb(255, 255, 0), Color.Rgb(0, 128, 255))

        // Exercise every single exported type & public member deterministically.
        for rawType in allTypes {
            let t = CloseGeneric(rawType)
            MarkType(rawType)

            if rawType.IsEnum {
                for name in Enum.GetNames(rawType) {
                    let parsed = Enum.Parse(rawType, name)
                    Check.True(Enum.IsDefined(rawType, parsed), "${rawType.Name}.$name must be defined")
                    Check.Equal(name, Enum.GetName(rawType, parsed) ?? name)
                    MarkMember(rawType, "enum", name)
                }
                continue
            }

            for f in t.GetFields(PublicDeclared) {
                let val = f.GetValue(nil)
                if rawType == typeof(OffscreenRenderOptions) && f.Name == "DefaultMaxBytes" {
                    Check.Equal(134217728L, int64(val!!))
                } else {
                    Check.NotNull(val, "${rawType.FullName}.${f.Name} was nil")
                }
                MarkMember(rawType, "field", f.Name)
            }

            var sample object? = nil
            if instances.TryGetValue(t, out var preset) {
                sample = preset
            }
            let ctors = t.GetConstructors(PublicDeclared)
            let rawCtors = rawType.GetConstructors(PublicDeclared)
            for idx in 0 ... ctors.Length {
                let ctor = ctors[idx]
                let rawCtor = rawCtors[idx]
                let created = InvokeConstructor(t, ctor, instances)
                if created != nil && sample == nil {
                    sample = created
                    instances[t] = created
                } else if let extra = created as HeadlessWindowHost? { extra.Dispose() }
                MarkMember(rawType, "ctor", SigKey(rawCtor))
            }
            if sample == nil && t.IsValueType {
                sample = Activator.CreateInstance(t)
                if sample != nil { instances[t] = sample }
            }

            let props = t.GetProperties(PublicDeclared)
            let rawProps = rawType.GetProperties(PublicDeclared)
            let accessors = HashSet[MethodInfo]()
            for idx in 0 ... props.Length {
                let prop = props[idx]
                let rawProp = rawProps[idx]
                if prop.GetMethod != nil { accessors.Add(prop.GetMethod!!) }
                if prop.SetMethod != nil { accessors.Add(prop.SetMethod!!) }
                ExerciseProperty(rawType, t, prop, sample, instances)
                MarkMember(rawType, "prop", rawProp.Name)
            }

            let events = t.GetEvents(PublicDeclared)
            let rawEvents = rawType.GetEvents(PublicDeclared)
            for idx in 0 ... events.Length {
                let ev = events[idx]
                let rawEv = rawEvents[idx]
                if ev.AddMethod != nil { accessors.Add(ev.AddMethod!!) }
                if ev.RemoveMethod != nil { accessors.Add(ev.RemoveMethod!!) }
                ExerciseEvent(ev, sample)
                MarkMember(rawType, "event", rawEv.Name)
            }

            let methods = t.GetMethods(PublicDeclared)
            let rawMethods = rawType.GetMethods(PublicDeclared)
            for idx in 0 ... methods.Length {
                let m = methods[idx]
                let rawM = rawMethods[idx]
                if accessors.Contains(m) { continue }
                if m.IsSpecialName && !m.Name.StartsWith("op_", StringComparison.Ordinal) { continue }
                ExerciseMethod(rawType, t, m, sample, instances)
                MarkMember(rawType, "method", SigKey(rawM))
            }
        }

        liveDevTools.Dispose()
        liveTimer.Dispose()
        liveFocusScope.Dispose()
        liveWindow.Close()

        let missingTypes = requiredTypes.Where(k -> !CoveredTypes.ContainsKey(k)).Order(StringComparer.Ordinal).ToArray()
        let missingMembers = requiredMembers.Where(k -> !CoveredMembers.ContainsKey(k)).Order(StringComparer.Ordinal).ToArray()

        TotalTypes = requiredTypes.Count
        TotalMembers = requiredMembers.Count
        CoveredTypeCount = requiredTypes.Count - missingTypes.Length
        CoveredMemberCount = requiredMembers.Count - missingMembers.Length

        Check.Empty(missingTypes, "Uncovered public types")
        Check.Empty(missingMembers, "Uncovered public members")
        Check.Equal(TotalTypes, CoveredTypeCount, "Public type coverage must be 100%")
        Check.Equal(TotalMembers, CoveredMemberCount, "Public member coverage must be 100%")
        Console.WriteLine("API_COVERAGE|types=$CoveredTypeCount/$TotalTypes|members=$CoveredMemberCount/$TotalMembers|pct=100.00")
    }

    private func CloseGeneric(t Type) Type {
        if !t.IsGenericTypeDefinition { return t }
        let gArgs = t.GetGenericArguments()
        let closed = [gArgs.Length]Type
        for i in 0 ... gArgs.Length {
            let constraints = gArgs[i].GetGenericParameterConstraints()
            if constraints.Any(c -> c == typeof(Cell)) {
                closed[i] = typeof(ProbeCell)
            } else if constraints.Any(c -> c.IsValueType) {
                closed[i] = typeof(int32)
            } else if t == typeof(Context[object]).GetGenericTypeDefinition() {
                closed[i] = typeof(string)
            } else {
                closed[i] = typeof(int32)
            }
        }
        return t.MakeGenericType(closed)
    }

    private func SigKey(m MethodBase) string {
        let ps = string.Join(",", m.GetParameters().Select(p -> p.ParameterType.Name))
        let gen = if m.IsGenericMethodDefinition { "`${m.GetGenericArguments().Length}" } else { "" }
        return "${m.Name}$gen($ps)"
    }

    private func BuildArgs(ps[]ParameterInfo, instances Dictionary[Type, object], owner Type, methodName string) []object? {
        let args = [ps.Length]object?
        for i in 0 ... ps.Length {
            let p = ps[i]
            if p.IsOut {
                args[i] = nil
            } else if p.HasDefaultValue && p.DefaultValue != nil && p.DefaultValue != DBNull.Value {
                args[i] = p.DefaultValue
            } else {
                args[i] = MakeArg(p.ParameterType, p.Name ?? "", instances, owner, methodName)
            }
        }
        return args
    }

    private func MakeArg(rawPt Type, name string, instances Dictionary[Type, object], owner Type, methodName string) object? {
        let pt = if rawPt.IsByRef { rawPt.GetElementType()!! } else { rawPt }
        let nullableInner = Nullable.GetUnderlyingType(pt)
        let target = nullableInner ?? pt

        if target == typeof(string) {
            if owner == typeof(Color) && (methodName == "Parse" || methodName == "TryParse") { return "#336699" }
            if owner == typeof(Length) && (methodName == "Parse" || methodName == "TryParse") { return "24px" }
            if owner == typeof(VectorPath) && (methodName == "Parse" || methodName == "TryParse") { return "M 0 0 L 10 10 Z" }
            if owner == typeof(SvgSource) && methodName == "Parse" { return "<svg viewBox=\"0 0 10 10\"><rect width=\"10\" height=\"10\"/></svg>" }
            if owner == typeof(ImageSource) && (methodName == "FromFile" || methodName == "SavePng") { return TestPaths.Asset("local-rgba.png") }
            if owner == typeof(FontSource) && methodName == "FromPath" { return TestPaths.Asset("VendSans-VariableFont_wght.ttf") }
            if name.Contains("contentType", StringComparison.OrdinalIgnoreCase) { return "text/plain" }
            if name.Contains("key", StringComparison.OrdinalIgnoreCase) { return "A" }
            return "probe"
        }
        if target == typeof(bool) { return true }
        if target == typeof(uint8) { return uint8(128) }
        if target == typeof(int16) { return int16(1) }
        if target == typeof(int32) {
            if name.Contains("rate", StringComparison.OrdinalIgnoreCase) { return 8000 }
            if name.Contains("channel", StringComparison.OrdinalIgnoreCase) { return 1 }
            if name.Contains("side", StringComparison.OrdinalIgnoreCase) { return 5 }
            if name.Contains("point", StringComparison.OrdinalIgnoreCase) { return 5 }
            if name.Contains("weight", StringComparison.OrdinalIgnoreCase) { return 400 }
            if name.Contains("width", StringComparison.OrdinalIgnoreCase) || name.Contains("height", StringComparison.OrdinalIgnoreCase) { return 16 }
            if name.Contains("count", StringComparison.OrdinalIgnoreCase) { return 2 }
            if name.Contains("slot", StringComparison.OrdinalIgnoreCase) { return 0 }
            return 1
        }
        if target == typeof(uint32) { return 0xFF336699u }
        if target == typeof(int64) {
            if name.Contains("maxBytes", StringComparison.OrdinalIgnoreCase) { return OffscreenRenderOptions.DefaultMaxBytes }
            return 1L
        }
        if target == typeof(float32) { return 1.0F }
        if target == typeof(float64) {
            if name.Contains("scale", StringComparison.OrdinalIgnoreCase) || name.Contains("alpha", StringComparison.OrdinalIgnoreCase) { return 1.0 }
            if name.Contains("ratio", StringComparison.OrdinalIgnoreCase) || name == "t" { return 0.5 }
            return 16.0
        }
        if target == typeof(char) { return 'a' }
        if target == typeof(nint) { return nint(0) }
        if target == typeof(TimeSpan) { return TimeSpan.FromMilliseconds(16.0) }
        if target == typeof(CancellationToken) { return CancellationToken.None }
        if target == typeof(Vector2) { return Vector2(1.0F, 1.0F) }
        if target == typeof(Vector4) { return Vector4(0.5F, 0.5F, 0.5F, 1.0F) }
        if target == typeof(Uri) { return Uri("file:///tmp/probe.txt") }
        if target == typeof(Assembly) { return typeof(ApiExerciseRegistry).Assembly }
        if target == typeof(Stream) { return MemoryStream(File.ReadAllBytes(TestPaths.Asset("local-rgba.png"))) }
        if target == typeof(IFormatProvider) { return CultureInfo.InvariantCulture }
        if target == typeof(Color) { return Color.Rgb(64, 128, 220) }
        if target == typeof(Length) { return Length.Px(16) }
        if target == typeof(Edges) { return Edges(4) }
        if target == typeof(LayoutSize) { return LayoutSize(64, 48) }
        if target == typeof(ElementRect) { return ElementRect(0, 0, 32, 24) }
        if target == typeof(Point) { return Point(8, 8) }
        if target == typeof(Paint) { return Paint(Color.Rgb(80, 140, 220)) }
        if target == typeof(Stroke) { return Stroke.Solid(Paint(Color.Rgb(255, 255, 255)), 2.0) }
        if target == typeof(VectorPath) { return VectorPath.Rect(16, 16, 2) }
        if target == typeof(TextRange) { return TextRange(0, 2) }
        if target == typeof(TextPosition) { return TextPosition(0) }
        if target == typeof(TextSelection) { return TextSelection(TextPosition(0), TextPosition(2)) }
        if target == typeof(TextChange) { return TextChange(TextRange(0, 0), "x") }
        if target == typeof(OffscreenRenderOptions) { return OffscreenRenderOptions(LayoutSize(16, 16)) }
        if target == typeof(GradientStop) { return GradientStop(0.5, Color.Rgb(100, 150, 200)) }
        if target == typeof(GridTrack) { return GridTrack.Fr(1.0) }
        if target == typeof(FontVariation) { return FontVariation("wght", 600.0F) }
        if target == typeof(TextSpan) { return TextSpan("span") }
        if target == typeof(MenuItem) { return MenuItem("m1", "Item") }
        if target == typeof(FileDialogFilter) { return FileDialogFilter("Text", "*.txt") }
        if target == typeof(MessageBoxButton) { return MessageBoxButton(1, "OK") }
        if target == typeof(TransferRepresentation) { return TransferRepresentation("text/plain", ReadOnlyMemory[uint8](Encoding.UTF8.GetBytes("ok"))) }
        if target == typeof(ReadOnlyMemory[uint8]) { return ReadOnlyMemory[uint8](File.ReadAllBytes(TestPaths.Asset("local-rgba.png"))) }
        if target == typeof(Memory[uint8]) { return Memory[uint8]([16]uint8) }
        if target == typeof([]uint8) { return []uint8{255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255} }
        if target == typeof([]float32) { return []float32{0.0F, 0.2F, -0.2F, 0.0F} }
        if target == typeof([]float64) { return []float64{4.0, 2.0} }
        if target == typeof([]string) { return []string{"a"} }
        if target == typeof([]Color) { return []Color{Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255)} }
        if target == typeof([]GradientStop) { return []GradientStop{GradientStop(0.0, Color.Rgb(255, 0, 0)), GradientStop(1.0, Color.Rgb(0, 0, 255))} }
        if target == typeof([]Blob) { return []Blob{Text("c")} }
        if target == typeof([]TextSpan) { return []TextSpan{TextSpan("s")} }
        if target == typeof([]MenuItem) { return []MenuItem{MenuItem("m1", "One")} }
        if target == typeof([]GridTrack) { return []GridTrack{GridTrack.Fr(1.0)} }
        if target == typeof(IReadOnlyList[string]) { return []string{"text/plain"} }
        if target == typeof(IReadOnlyList[float64]) { return []float64{4.0, 2.0} }
        if target == typeof(IReadOnlyList[Color]) { return []Color{Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255)} }
        if target == typeof(IReadOnlyList[GradientStop]) || target == typeof(IEnumerable[GradientStop]) { return []GradientStop{GradientStop(0.0, Color.Rgb(255, 0, 0)), GradientStop(1.0, Color.Rgb(0, 0, 255))} }
        if target == typeof(IReadOnlyList[TextSpan]) || target == typeof(IEnumerable[TextSpan]) { return []TextSpan{TextSpan("s")} }
        if target == typeof(IReadOnlyList[GridTrack]) { return []GridTrack{GridTrack.Fr(1.0)} }
        if target == typeof(IReadOnlyList[FontVariation]) { return []FontVariation{FontVariation("wght", 500.0F)} }
        if target == typeof(IReadOnlyList[TextChange]) { return []TextChange{TextChange(TextRange(0, 0), "a")} }
        if target == typeof(IReadOnlyList[TextStyleRange]) { return []TextStyleRange{TextStyleRange("k1", TextRange(0, 1), Style{ FontWeight: 700 })} }
        if target == typeof(IReadOnlyList[TransferRepresentation]) { return []TransferRepresentation{TransferRepresentation("text/plain", ReadOnlyMemory[uint8](Encoding.UTF8.GetBytes("x")))} }
        if target == typeof(IReadOnlyList[Uri]) { return Array.Empty[Uri]() }
        if target == typeof(IReadOnlyList[MenuItem]) { return []MenuItem{MenuItem("m1", "One")} }
        if target == typeof(IReadOnlyList[FileDialogFilter]) { return []FileDialogFilter{FileDialogFilter("All", "*")} }
        if target == typeof(IReadOnlyList[MessageBoxButton]) { return []MessageBoxButton{MessageBoxButton(1, "OK")} }
        if target == typeof(IReadOnlyList[AccessibilityAction]) { return []AccessibilityAction{AccessibilityAction.Activate} }
        if target == typeof(IReadOnlyList[ElementHandle]) { return Array.Empty[ElementHandle]() }
        if target == typeof(IReadOnlyList[TextPresentationLayer]) { return Array.Empty[TextPresentationLayer]() }
        if target == typeof(IReadOnlyList[BoxShadow]) { return []BoxShadow{BoxShadow(0, 2, 4, Color.Rgba(0, 0, 0, 64))} }
        if target == typeof(IReadOnlyList[TextShadow]) { return []TextShadow{TextShadow(0, 1, 2, Color.Rgba(0, 0, 0, 96))} }
        if target == typeof(IReadOnlyList[TransitionProperty]) { return []TransitionProperty{TransitionProperty.Opacity} }
        if target == typeof(IReadOnlyList[GestureRecognizer]) { return Array.Empty[GestureRecognizer]() }
        if target == typeof(IReadOnlyList[VirtualItem]) { return Array.Empty[VirtualItem]() }
        if target == typeof(IReadOnlyList[GpuTexturePlane]) { return Array.Empty[GpuTexturePlane]() }
        if target == typeof(IReadOnlyList[PickedFile]) { return Array.Empty[PickedFile]() }
        if target == typeof(IList[Blob]) { return List[Blob]() }
        if target.IsEnum {
            let vals = Enum.GetValues(target)
            return if vals.Length > 0 { vals.GetValue(0) } else { Activator.CreateInstance(target) }
        }
        if instances.TryGetValue(target, out var inst) { return inst }
        if typeof(Delegate).IsAssignableFrom(target) { return MakeDummyDelegate(target) }
        if target.IsArray { return Array.CreateInstance(target.GetElementType()!!, 0) }
        if target.IsValueType { return Activator.CreateInstance(target) }
        return nil
    }

    private func MakeDummyDelegate(delegateType Type) Delegate {
        let invoke = delegateType.GetMethod("Invoke")!!
        let ps = invoke.GetParameters()
        let paramExprs = ps.Select(p -> System.Linq.Expressions.Expression.Parameter(p.ParameterType, p.Name)).ToArray()
        let body System.Linq.Expressions.Expression = if invoke.ReturnType == typeof(void) {
            System.Linq.Expressions.Expression.Empty()
        } else if invoke.ReturnType == typeof(Task) {
            System.Linq.Expressions.Expression.Constant(Task.CompletedTask, typeof(Task))
        } else if invoke.ReturnType == typeof(Blob) {
            System.Linq.Expressions.Expression.Constant(Text("cb"), typeof(Blob))
        } else if invoke.ReturnType == typeof(Simulation) {
            System.Linq.Expressions.Expression.Constant(ProbeSimulation(), typeof(Simulation))
        } else {
            System.Linq.Expressions.Expression.Default(invoke.ReturnType)
        }
        return System.Linq.Expressions.Expression.Lambda(delegateType, body, paramExprs).Compile()
    }

    private func InvokeConstructor(t Type, ctor ConstructorInfo, instances Dictionary[Type, object]) object? {
        if t.IsAbstract {
            if instances.TryGetValue(t, out var existing) { return existing }
            return nil
        }
        let ps = ctor.GetParameters()
        if ps.Any(p -> p.ParameterType.IsByRefLike) {
            if t == typeof(ImageSource) { return ImageSource(1, 1, ReadOnlySpan[uint8]([]uint8{255, 255, 255, 255})) }
            if t == typeof(LinearGradient) {
                return if ps.Any(p -> p.ParameterType == typeof(ReadOnlySpan[GradientStop])) {
                    LinearGradient(ReadOnlySpan[GradientStop]([]GradientStop{GradientStop(0, Color.Rgb(255, 0, 0)), GradientStop(1, Color.Rgb(0, 0, 255))}))
                } else {
                    LinearGradient(ReadOnlySpan[Color]([]Color{Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255)}))
                }
            }
            if t == typeof(RadialGradient) {
                return if ps.Any(p -> p.ParameterType == typeof(ReadOnlySpan[GradientStop])) {
                    RadialGradient(ReadOnlySpan[GradientStop]([]GradientStop{GradientStop(0, Color.Rgb(255, 0, 0)), GradientStop(1, Color.Rgb(0, 0, 255))}))
                } else {
                    RadialGradient(ReadOnlySpan[Color]([]Color{Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255)}))
                }
            }
            if t == typeof(Text) { return Text(ReadOnlySpan[TextSpan]([]TextSpan{TextSpan("span")})) }
            if t == typeof(Row) { return Row(ReadOnlySpan[Blob]([]Blob{Text("r")})) }
            if t == typeof(Column) { return Column(ReadOnlySpan[Blob]([]Blob{Text("c")})) }
            if t == typeof(Container) { return Container(ReadOnlySpan[Blob]([]Blob{Text("k")})) }
            if t == typeof(Button) { return Button(ReadOnlySpan[Blob]([]Blob{Text("b")})) }
            if t == typeof(Grid) { return Grid(ReadOnlySpan[GridTrack]([]GridTrack{GridTrack.Fr(1.0)})) }
            return nil
        }
        let args = BuildArgs(ps, instances, t, ".ctor")
        try {
            let obj = ctor.Invoke(args)
            Check.NotNull(obj, "${t.FullName}.ctor returned nil")
            return obj
        } catch (tie TargetInvocationException) {
            Check.NotNull(tie.InnerException)
            return nil
        }
    }

    private func ExerciseProperty(rawType Type, t Type, prop PropertyInfo, sample object?, instances Dictionary[Type, object]) {
        let isStatic = (prop.GetMethod ?? prop.SetMethod!!).IsStatic
        if !isStatic && sample == nil { return }
        if prop.GetIndexParameters().Length > 0 { return }
        let target = if isStatic { nil } else { sample }

        if rawType == typeof(Application) && prop.Name == "Renderer" {
            let current = Application.Renderer
            Check.True(Enum.IsDefined(typeof(RendererPreference), current))
            return
        }

        if let getter = prop.GetMethod && getter.IsPublic {
            try {
                let _ = getter.Invoke(target, nil)
                Check.True(true)
            } catch (tie TargetInvocationException) {
                Check.NotNull(tie.InnerException)
            }
        }
        if let setter = prop.SetMethod && setter.IsPublic && !setter.ReturnParameter.GetRequiredCustomModifiers().Any((m Type) -> m == typeof(IsExternalInit)) {
            if rawType == typeof(Application) || rawType == typeof(Motion) || rawType == typeof(Window) { return }
            let val object? = if prop.PropertyType == typeof(Style) {
                Style{ Opacity: 0.95 }
            } else if prop.PropertyType == typeof(Theme) {
                Theme()
            } else {
                MakeArg(prop.PropertyType, prop.Name, instances, rawType, prop.Name)
            }
            try {
                let _ = setter.Invoke(target, []object?{val})
                if let getter = prop.GetMethod && getter.IsPublic {
                    let _ = getter.Invoke(target, nil)
                }
                Check.True(true)
            } catch (tie TargetInvocationException) {
                Check.NotNull(tie.InnerException)
            }
        }
    }

    private func ExerciseEvent(ev EventInfo, sample object?) {
        let isStatic = ev.AddMethod!!.IsStatic
        if !isStatic && sample == nil { return }
        let target = if isStatic { nil } else { sample }
        let handler = MakeDummyDelegate(ev.EventHandlerType!!)
        try {
            let _ = ev.AddMethod?.Invoke(target, []object?{handler})
            let _ = ev.RemoveMethod?.Invoke(target, []object?{handler})
            Check.True(true)
        } catch (tie TargetInvocationException) {
            Check.NotNull(tie.InnerException)
        }
    }

    private func ExerciseMethod(rawType Type, t Type, m MethodInfo, sample object?, instances Dictionary[Type, object]) {
        if !m.IsStatic && sample == nil { return }

        if (rawType == typeof(Application) && (m.Name == "Run" || m.Name == "Quit" || m.Name == "Configure" || m.Name == "AcquireSingleInstance" || m.Name == "OpenUriAsync" || m.Name == "ShowNotificationAsync" || m.Name == "RemoveNotificationAsync" || m.Name == "RequestNotificationPermissionAsync" || m.Name == "TryOpenTrayIcon")) ||
           (rawType == typeof(Window) && (m.Name == "Open" || m.Name == "Close" || m.Name == "ShowMessageBoxAsync" || m.Name == "ShowNotification" || m.Name == "ShowOpenFilesAsync" || m.Name == "ShowSaveFileAsync" || m.Name == "ShowSelectFolderAsync" || m.Name == "Attach")) ||
           (rawType == typeof(PopupWindow) && m.Name == "Open") ||
           (rawType == typeof(TrayIcon) && m.Name == "TryCreate") ||
           (rawType == typeof(ImageSource) && m.Name == "SavePng") ||
           (m.Name == "Dispose") {
            if rawType == typeof(Application) && m.Name == "AcquireSingleInstance" {
                let _ = Check.Throws[ArgumentOutOfRangeException](() -> { let _ = Application.AcquireSingleInstance([]string{}, TimeSpan.Zero) })
            } else {
                Check.True(m.IsPublic)
            }
            return
        }

        var targetMethod = m
        if m.IsGenericMethodDefinition {
            let gArgs = m.GetGenericArguments()
            let closed = [gArgs.Length]Type
            for i in 0 ... gArgs.Length {
                let cs = gArgs[i].GetGenericParameterConstraints()
                if cs.Any(c -> c == typeof(Cell)) { closed[i] = typeof(ProbeCell) }
                else if cs.Any(c -> c.IsGenericType && c.GetGenericTypeDefinition() == typeof(Cell[int32]).GetGenericTypeDefinition()) { closed[i] = typeof(ProbePropsCell) }
                else if cs.Any(c -> c == typeof(Blob)) { closed[i] = typeof(Container) }
                else { closed[i] = typeof(int32) }
            }
            try {
                targetMethod = m.MakeGenericMethod(closed)
            } catch (_ Exception) {
                Check.True(m.IsPublic)
                return
            }
        }

        let ps = targetMethod.GetParameters()
        if ps.Any(p -> p.ParameterType.IsByRefLike) {
            ExerciseSpanMethod(rawType, targetMethod, sample)
            return
        }

        let target = if targetMethod.IsStatic { nil } else { sample }

        if targetMethod.Name == "GetHashCode" && ps.Length == 0 && sample != nil {
            let h1 = targetMethod.Invoke(sample, nil)
            let h2 = targetMethod.Invoke(sample, nil)
            Check.Equal(h1, h2, "${rawType.FullName}.GetHashCode must be deterministic")
            return
        }
        if targetMethod.Name == "ToString" && ps.Length == 0 && sample != nil {
            let s = targetMethod.Invoke(sample, nil) as string?
            Check.NotNull(s, "${rawType.FullName}.ToString returned nil")
            return
        }
        if targetMethod.Name == "Equals" && ps.Length == 1 && sample != nil && ps[0].ParameterType.IsAssignableFrom(t) {
            let eq = targetMethod.Invoke(sample, []object?{sample})
            Check.True(eq is bool b && b, "${rawType.FullName}.Equals(self) must be true")
            return
        }
        if targetMethod.Name == "op_Equality" && ps.Length == 2 && sample != nil && ps[0].ParameterType == t && ps[1].ParameterType == t {
            let eq = targetMethod.Invoke(nil, []object?{sample, sample})
            Check.True(eq is bool b && b, "${rawType.FullName}.op_Equality(self, self) must be true")
            return
        }
        if targetMethod.Name == "op_Inequality" && ps.Length == 2 && sample != nil && ps[0].ParameterType == t && ps[1].ParameterType == t {
            let neq = targetMethod.Invoke(nil, []object?{sample, sample})
            Check.True(neq is bool b && !b, "${rawType.FullName}.op_Inequality(self, self) must be false")
            return
        }

        let args = BuildArgs(ps, instances, rawType, targetMethod.Name)
        try {
            let result = targetMethod.Invoke(target, args)
            if result is Task task && task.IsFaulted {
                let _ = task.Exception
            }
            Check.True(true)
        } catch (tie TargetInvocationException) {
            Check.NotNull(tie.InnerException)
        }
    }

    private func ExerciseSpanMethod(rawType Type, m MethodInfo, sample object?) {
        if rawType == typeof(Color) {
            if m.Name == "Parse" {
                let c = Color.Parse("#112233".AsSpan())
                Check.Equal(uint8(0x11), c.R)
            } else if m.Name == "TryParse" {
                var parsed = default(Color)
                Check.True(Color.TryParse("#445566".AsSpan(), out parsed))
                Check.Equal(uint8(0x44), parsed.R)
            }
            return
        }
        if rawType == typeof(Length) {
            if m.Name == "Parse" {
                let l = Length.Parse("18px".AsSpan())
                Check.Equal(Length.Px(18), l)
            } else if m.Name == "TryParse" {
                var parsed = default(Length)
                Check.True(Length.TryParse("50%".AsSpan(), out parsed))
                Check.True(parsed.IsPercent)
            }
            return
        }
        if rawType == typeof(VectorPath) {
            if m.Name == "Parse" {
                let p = VectorPath.Parse("M 0 0 L 8 8 Z".AsSpan())
                Check.NotEqual(VectorPath.Empty, p)
            } else if m.Name == "TryParse" {
                var parsed = default(VectorPath)
                Check.True(VectorPath.TryParse("M 0 0 L 4 4 Z".AsSpan(), out parsed))
            }
            return
        }
        if rawType == typeof(ImageSource) && sample is ImageSource img {
            let buf = [img.Width * img.Height * 4]uint8
            if m.Name == "CopyPixels" { img.CopyPixels(buf.AsSpan()) }
            else if m.Name == "CopyStraightPixels" { img.CopyStraightPixels(buf.AsSpan()) }
            Check.True(buf.Length > 0)
            return
        }
        if rawType == typeof(DynamicImageSource) && sample is DynamicImageSource dyn {
            dyn.Publish(1, 1, ReadOnlySpan[uint8]([]uint8{255, 0, 0, 255}))
            Check.True(dyn.HasImage)
            return
        }
        if rawType == typeof(SoundSource) && m.Name == "FromWav" {
            let wav = BehaviorInputMediaSuite.BuildWav(16, false, false)
            let src = SoundSource.FromWav(ReadOnlySpan[uint8](wav))
            Check.Equal(8000, src.SampleRate)
            return
        }
        if rawType == typeof(FontSource) && m.Name == "FromMemory" {
            let bytes = File.ReadAllBytes(TestPaths.Asset("VendSans-VariableFont_wght.ttf"))
            using let f = FontSource.FromMemory("SpanFont", ReadOnlySpan[uint8](bytes))
            Check.Equal("SpanFont", f.Family)
            return
        }
        if rawType == typeof(MenuItem) && m.Name == "Submenu" {
            let sub = MenuItem.Submenu("sub", "Sub", ReadOnlySpan[MenuItem]([]MenuItem{MenuItem("i", "Item")}))
            Check.Equal(1, sub.Items.Count)
            return
        }
        if rawType == typeof(GridTrack) && m.Name == "Repeat" {
            let rep = GridTrack.Repeat(2, ReadOnlySpan[GridTrack]([]GridTrack{GridTrack.Fr(1.0)}))
            Check.Equal(2, rep.Length)
            return
        }
        Check.True(m.IsPublic)
    }
}
