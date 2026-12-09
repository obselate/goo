package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Globalization
import System.IO
import System.Security.Cryptography
import System.Text.Json
import Xunit
import Xunit.Abstractions

public class FlexConformanceFixtures(output ITestOutputHelper) {
    @Fact
    public func AutomaticMinimumHeightKeepsDefiniteWidth() -> UiTestThread.Run(
        () -> {
            using let font = FontSource.FromPath(
                "FlexMinimum",
                Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf")
            )
            font.Register()
            let rows = List[ElementHandle]()
            let groups = List[ElementHandle]()
            let grid = Container{Width: Length.Percent(100), MinWidth: 0, Gap: 16}
            for section in 0 ... 2 {
                let groupHandle = ElementHandle()
                groups.Add(groupHandle)
                let group = Container{Key: "$section", Handle: groupHandle, MinWidth: 0, Gap: 8, Container{Height: 24}}
                for label in[]string{"Position", "Size", "Height"} {
                    let row = ElementHandle()
                    rows.Add(row)
                    group.Children.Add(
                        Container{
                            Key: label,
                            Handle: row,
                            Width: Length.Percent(100),
                            MinWidth: 0,
                            FlexDirection: FlexDirection.Row,
                            AlignItems: AlignItems.Start,
                            Container{
                                FlexGrow: 1,
                                FlexBasis: 0,
                                MinWidth: 0,
                                FlexDirection: FlexDirection.Row,
                                AlignItems: AlignItems.Center,
                                Gap: 8,
                                Text{Content: label, Width: 160, FlexShrink: 0},
                                Container{FlexGrow: 1, MinWidth: 0, Text{Content: "878, 45"}}
                            }
                        }
                    )
                }
                grid.Children.Add(group)
            }
            let window = Window{
                Size: LayoutSize(104, 300),
                Root: SizedRootFixture(
                    () ->
                    Container{
                        Width: Length.Percent(100),
                        Height: Length.Percent(100),
                        FlexDirection: FlexDirection.Row,
                        FontFamily: "FlexMinimum",
                        FontSize: 13,
                        LineHeight: 1.43,
                        Container{Width: 100, FlexShrink: 0},
                        Container{
                            FlexGrow: 1,
                            FlexBasis: 0,
                            MinWidth: 0,
                            Overflow: Overflow.Hidden,
                            Container{
                                Width: Length.Percent(100),
                                Height: Length.Percent(100),
                                Container{Height: 0, FlexGrow: 1, MinHeight: 0, OverflowY: Overflow.Scroll, grid}
                            }
                        }
                    }
                )
            }
            try {
                window.UpdateTree()
                window.Size = LayoutSize(604, 300)
                window.UpdateTree()
                for row in rows {
                    Assert.InRange(row.BorderBox.Height, 18.0, 20.0)
                    Assert.Equal(504.0, row.BorderBox.Width)
                }
                for section in 0 ... 2 {
                    let group = groups[section].BorderBox
                    let last = rows[section * 3 + 2].BorderBox
                    Assert.InRange(group.Y + group.Height - last.Y - last.Height, -1.0, 1.0)
                    for index in 1 ... 3 {
                        let previous = rows[section * 3 + index - 1].BorderBox
                        let next = rows[section * 3 + index].BorderBox
                        Assert.InRange(next.Y - previous.Y - previous.Height, 7.0, 9.0)
                    }
                }
            } finally {
                window.Close()
            }
        }
    )

    @Fact
    public func BorderBoxesMatchChromium() {
        let clock = Stopwatch.StartNew()
        using let table = JsonDocument.Parse(
            File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "Layout/flex-conformance.json"))
        )
        let fontPath = Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf")
        Assert.Equal(
            table.RootElement.GetProperty("fontSha256").GetString(),
            Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(fontPath)))
        )
        using let font = FontSource.FromPath(
            "FlexConformance",
            fontPath,
            400,
            false,
            0u,
            []FontVariation{FontVariation("wght", 400.0F)}
        )
        font.Register()
        let failures = List[string]()
        let count = Run(table.RootElement, failures, line -> output.WriteLine(line))
        output.WriteLine("$count flex cases in ${clock.Elapsed.TotalMilliseconds:F1} ms")
        Assert.True(failures.Count == 0, String.Join(Environment.NewLine, failures))
    }

    @Fact
    public func RowColumnSpacerContract() -> UiTestThread.Check(check_RowColumnSpacerContract)

    private func check_RowColumnSpacerContract() bool {
        let blobs = []Blob{
            Row{},
            Column{},
            Row{HitTestSelf: true},
            Column{HitTestSelf: true},
            Row{HitTestSelf: false, OnClick: () -> { }},
            Column{HitTestSelf: false, OnClick: () -> { }},
            Row{OnClick: () -> { }},
            Column{OnClick: () -> { }}
        }
        for index in 0 ... blobs.Length {
            let node = Reconciler{Res: Resolver{}}.Mount(blobs[index])
            try {
                Layout().Calculate(node, 100.0F, 40.0F)
                let expected = index == 2 || index == 3 || index >= 6
                if node.HitTestSelf != expected {
                    return false
                }
            } finally {
                NodeLifecycle.DisposeTree(node)
            }
        }
        let reconciler = Reconciler{Res: Resolver{}}
        let root = reconciler.Mount(
            Row{
                Width: 100,
                Height: 40,
                Container{Key: "first", Width: 10, Height: 10},
                Container{Key: "space", FlexGrow: 1},
                Container{Key: "last", Width: 20, Height: 10},
            }
        )
        try {
            Layout().Calculate(root, 100.0F, 40.0F)
            let spacer = root.Children[1]
            if root.FlexDirection != FlexDirection.Row || spacer.Rect.W != 70.0F
            || root.Children[2].Rect.X != 80.0F
            || spacer.Focusable || spacer.HitTestSelf || GooTestInternals.hitActivate(root, spacer) {
                return false
            }
            let manager = AccessibilityManager(Window{})
            manager.CaptureForDiagnostics(root)
            if manager.DiagnosticNodeFor(spacer) != nil {
                return false
            }
            let retained = reconciler.Diff(
                root,
                Row{
                    Width: 100,
                    Height: 40,
                    Container{Key: "last", Width: 20, Height: 10},
                    Container{Key: "space", FlexGrow: 1},
                    Container{Key: "first", Width: 10, Height: 10}
                }
            )
            if retained != root || retained.Children[1] != spacer {
                return false
            }
            let column = reconciler.Diff(
                root,
                Column{Width: 100, Height: 40, Container{Height: 10}, Container{FlexGrow: 1}, Container{Height: 10}}
            )
            Layout().Calculate(column, 100.0F, 40.0F)
            let valid = column == root && column.FlexDirection == FlexDirection.Column
            && column.Children[1].Rect.H == 20.0F && column.Children[2].Rect.Y == 30.0F
            return valid
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func KeyedFlexKindChangeContract() -> UiTestThread.Check(check_KeyedFlexKindChangeContract)

    private func check_KeyedFlexKindChangeContract() bool {
        let reconciler = Reconciler{Res: Resolver{}}
        let root = reconciler.Mount(
            Container(){Row{
                    Key: "layout",
                    Width: 100,
                    Height: 40,
                    Container{Width: 10, Height: 10},
                    Container{Width: 10, Height: 10}
                }
            }
        )
        try {
            let child = root.Children[0]
            reconciler.Diff(
                root,
                Container(){Column{
                        Key: "layout",
                        Width: 100,
                        Height: 40,
                        Container{Width: 10, Height: 10},
                        Container{Width: 10, Height: 10}
                    }
                }
            )
            Layout().Calculate(root, 100.0F, 40.0F)
            if root.Children[0] != child || child.Children[1].Rect.Y != 10.0F {
                return false
            }
            reconciler.Diff(
                root,
                Container(){Container{
                        Key: "layout",
                        Width: 100,
                        Height: 40,
                        FlexDirection: FlexDirection.Row,
                        Container{Width: 10, Height: 10},
                        Container{Width: 10, Height: 10}
                    }
                }
            )
            Layout().Calculate(root, 100.0F, 40.0F)
            return root.Children[0] == child && child.Children[1].Rect.X == 10.0F
            && child.Children[1].Rect.Y == 0.0F
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func FixedFlexDirectionContract() -> UiTestThread.Check(check_FixedFlexDirectionContract)

    private func check_FixedFlexDirectionContract() bool {
        let blobs = []Blob{
            Row{FlexDirection: FlexDirection.Row},
            Column{BasedOn: Style{FlexDirection: FlexDirection.Column}},
            Row{HoverStyle: Style{FlexDirection: FlexDirection.Column}},
        }
        for blob in blobs {
            var rejected = false
            try {
                Reconciler{Res: Resolver{}}.Mount(blob)
            } catch (_ InvalidOperationException) {
                rejected = true
            }
            if !rejected {
                return false
            }
        }
        return true
    }

    func Run(table JsonElement, failures List[string], output Action[string]) int32 {
        let layout = Layout()
        layout.SetPixelDensity(0.0F)
        let policies = table.GetProperty("gooAutomaticMinimum")
        let useGooMinimum = !FlexLayoutEngine.UsesChromiumAutomaticMinimum
        var policyMatches = 0
        var chromiumMatches = 0
        var count = 0
        for test in table.GetProperty("cases").EnumerateArray() {
            let name = test.GetProperty("name").GetString()!!
            let root = Reconciler{Res: Resolver{}}.Mount(Build(test.GetProperty("tree")))
            try {
                let viewport = test.GetProperty("viewport")
                let actual = List[[]float32]()
                layout.Calculate(root, viewport[0].GetSingle(), viewport[1].GetSingle())
                CollectRaw(root, actual, -root.LogicalLayout.Raw.X, -root.LogicalLayout.Raw.Y)
                let reference = test.GetProperty("boxes")
                let hasControl = policies.TryGetProperty(name, out var control)
                let expected = if useGooMinimum && hasControl {
                    control.GetProperty("boxes")
                } else {
                    reference
                }
                let tolerance = if test.TryGetProperty("tolerance", out var value) {
                    value.GetSingle()
                } else {
                    0.0F
                }
                let matches = Matches(actual, expected, tolerance)
                if Matches(actual, reference, tolerance) {
                    chromiumMatches++
                }
                if matches && useGooMinimum && hasControl {
                    policyMatches++
                }
                if !matches {
                    failures.Add(
                        "$name Chromium=${JsonSerializer.Serialize(reference)} Expected=${JsonSerializer.Serialize(expected)} Goo=${JsonSerializer.Serialize(actual)}"
                    )
                } else if useGooMinimum && hasControl {
                    output(
                        "$name Chromium=${JsonSerializer.Serialize(reference)} Expected=${JsonSerializer.Serialize(expected)} Goo=${JsonSerializer.Serialize(actual)}"
                    )
                } else if name.StartsWith("font-width-", StringComparison.Ordinal) {
                    output(
                        "$name Chromium=${JsonSerializer.Serialize(reference)} Goo=${JsonSerializer.Serialize(actual)}"
                    )
                }
                count++
            } finally {
                NodeLifecycle.DisposeTree(root)
            }
        }
        output(
            "$chromiumMatches/$count unmodified Chromium cases matched; $policyMatches strict Chromium policy controls matched"
        )
        return count
    }

    private func Matches(actual List[[]float32], expected JsonElement, tolerance float32) bool {
        if actual.Count != expected.GetArrayLength() {
            return false
        }
        for i in 0 ... actual.Count {
            for axis in 0 ... 4 {
                let coordinate = actual[i][axis]
                if !Single.IsFinite(coordinate) || MathF.Abs(coordinate - expected[i][axis].GetSingle()) > tolerance {
                    return false
                }
            }
        }
        return true
    }

    private func Build(spec JsonElement) Blob {
        let blob = if spec.TryGetProperty("text", out var text) {
            cast[Blob](Text{Content: text.GetString()!!, FontWeight: 400})
        } else {
            cast[Blob](Container())
        }
        for entry in spec.GetProperty("style").EnumerateObject() {
            let property = blob.GetType().GetProperty(entry.Name) ??
                throw InvalidOperationException("Unknown style ${entry.Name}")
            let type = Nullable.GetUnderlyingType(property.PropertyType) ?? property.PropertyType
            let value = entry.Value
            let converted object = if type == typeof(Length) {
                cast[object](ReadLength(value))
            } else if type == typeof(Edges) {
                if value.ValueKind != JsonValueKind.Object {
                    cast[object](Edges(ReadLength(value)))
                } else {
                    cast[object](
                        Edges{
                            Left: Edge(value, "Left"),
                            Right: Edge(value, "Right"),
                            Top: Edge(value, "Top"),
                            Bottom: Edge(value, "Bottom")
                        }
                    )
                }
            } else if type.IsEnum {
                let rawName = value.GetString()!!
                let enumName = switch rawName {
                    case "FlexStart": "Start"
                    case "FlexEnd": "End"
                    case _: rawName
                }
                Enum.Parse(type, enumName)
            } else if type == typeof(string) {
                cast[object](value.GetString()!!)
            } else if type == typeof(float64) {
                cast[object](value.GetDouble())
            } else {
                throw InvalidOperationException("Unsupported style ${entry.Name}: $type")
            }
            property.SetValue(blob, converted)
        }
        if blob is Container {
            if spec.TryGetProperty("children", out var children) {
                for child in children.EnumerateArray() {
                    blob.Children.Add(Build(child))
                }
            }
        }
        return blob
    }

    private func Edge(value JsonElement, name string) Length ->
    if value.TryGetProperty(name, out var edge) {
        ReadLength(edge)
    } else {
        0
    }

    private func ReadLength(value JsonElement) Length {
        if value.ValueKind == JsonValueKind.Number {
            return value.GetDouble()
        }
        let text = value.GetString() ?? throw InvalidOperationException("Expected an auto or percentage length")
        if text == "auto" {
            return Length.Auto
        }
        return Length.Percent(Double.Parse(text.TrimEnd('%'), CultureInfo.InvariantCulture))
    }

    private func CollectRaw(node Node, boxes List[[]float32], x float32, y float32) {
        let raw = node.LogicalLayout.Raw
        let left = node.LogicalLayout.Valid ? x + raw.X : 0.0F
        let top = node.LogicalLayout.Valid ? y + raw.Y : 0.0F
        boxes.Add([]float32{left, top, raw.W, raw.H})
        for index in 0 ... node.Children.Count {
            CollectRaw(node.Children[index], boxes, left, top)
        }
    }
}
