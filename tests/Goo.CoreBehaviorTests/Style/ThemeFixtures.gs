package Goo

import System
import System.Collections.Generic
import Xunit

private class ThemeFixtureCell : Cell {
    private let buildFunc() -> Blob
    internal var BuildCount int32

    internal init(buildFunc() -> Blob) {
        this.buildFunc = buildFunc
    }

    protected override func Build() Blob {
        BuildCount++
        return buildFunc()
    }
}

private class ThemeVirtualSource : VirtualSource {
    public func State(current VirtualState?) VirtualState -> current ?? ThemeVirtualState()
}

private class ThemeVirtualState : VirtualState {
    public override func Realize(viewport VirtualViewport, output VirtualOutput) {
        output.ContentSize = LayoutSize(100, 100)
        output.ItemCount = 0
    }

    public override func NeedsRealize(viewport VirtualViewport) bool -> false
}

private class OvershootTestSimulation : Simulation {
    private let duration float64

    internal init(duration float64) {
        this.duration = duration
    }

    public override func Position(elapsed TimeSpan) float64 {
        let t = elapsed.TotalSeconds
        if t >= duration {
            return 1.0
        }
        if t < duration * 0.5 {
            return 1.35
        }
        return -0.25
    }

    public override func Velocity(elapsed TimeSpan) float64 -> 0.0

    public override func Done(elapsed TimeSpan) bool -> elapsed.TotalSeconds >= duration
}

public class ThemeFixtures {
    private func nearColor(a Color, b Color, eps float32 = 0.02F) bool ->
    MathF.Abs(a.R01 - b.R01) <= eps && MathF.Abs(a.G01 - b.G01) <= eps
    && MathF.Abs(a.B01 - b.B01) <= eps && MathF.Abs(a.A01 - b.A01) <= eps

    @Fact
    public func BlankSlateUnchangedContract() -> UiTestThread.Check(check_BlankSlateUnchangedContract)

    private func check_BlankSlateUnchangedContract() bool {
        using let controller = TextEditorController(TextDocument("hello"))
        let path = VectorPath.Parse("M 0 0 L 10 0 L 10 10 Z")
        let cell = ThemeFixtureCell(
            () -> Container{
                Children: []Blob{
                    Button{Children: []Blob{Text("ok")}},
                    TextEntry{Value: "abc"},
                    TextEditor{Controller: controller},
                    Shape{Path: path},
                    Image{},
                    Virtual{Source: ThemeVirtualSource()},
                    Portal{Children: []Blob{Text("pop")}},
                },
            }
        )
        let window = Window{Root: cell, Size: LayoutSize(400, 300)}
        try {
            window.UpdateTree()
            guard let root = window.Tree else {
                return false
            }
            let button = root.Children[0]
            let entry = root.Children[1]
            let editor = root.Children[2]
            let shape = root.Children[3]
            let image = root.Children[4]
            let virt = root.Children[5]
            let portal = root.Children[6]
            return window.Background == Color.White && window.Foreground == Color.Black
            && button.JustifyContent == JustifyContent.Center && button.AlignItems == AlignItems.Center
            && entry.SelectionColor == GooTestInternals.defaultSelectionColor() && entry.PlaceholderColor == nil
            && editor.EditorCaretColor == Color.White
            && editor.EditorLineNumberColor == Color.Rgb(128, 128, 128)
            && editor.EditorCurrentLineColor == Color.Transparent
            && shape.StrokeStart == 0.0 && shape.StrokeEnd == 1.0 && shape.MiterLimit == 4.0
            && shape.ShapeFit == ContentFit.Contain && shape.ShapeFillRule == FillRule.NonZero
            && image.ImageFit == ContentFit.Contain
            && virt.Position == PositionType.Relative
            && virt.OverflowX == Overflow.Scroll && virt.OverflowY == Overflow.Scroll
            && portal.PortalScrimColor == nil
        } finally {
            window.Close()
        }
    }

    @Fact
    public func ThemeRootPrimitiveAndClassCascadeContract() -> UiTestThread.Check(
        check_ThemeRootPrimitiveAndClassCascadeContract
    )

    private func check_ThemeRootPrimitiveAndClassCascadeContract() bool {
        using let controller = TextEditorController(TextDocument("code"))
        let path = VectorPath.Parse("M 0 0 L 20 0 L 20 20 Z")
        let bgRoot = Color.Rgb(245, 245, 250)
        let fgRoot = Color.Rgb(20, 24, 32)
        let btnBg = Color.Rgb(50, 100, 220)
        let cardBg = Color.Rgb(255, 255, 255)
        let selColor = Color.Rgba(255, 160, 0, 120)
        let placeholder = Color.Rgb(110, 115, 125)
        let caret = Color.Rgb(0, 200, 180)
        let lineNum = Color.Rgb(90, 95, 105)
        let curLine = Color.Rgba(10, 20, 30, 40)
        let shapeFill = Color.Rgb(220, 40, 80)
        let scrimColor = Color.Rgba(0, 0, 0, 150)

        let theme = Theme{
            BackgroundColor: bgRoot,
            Color: fgRoot,
            FontSize: 15,
            SelectionColor: selColor,
            PlaceholderColor: placeholder,
            CaretColor: caret,
            LineNumberColor: lineNum,
            CurrentLineColor: curLine,
            Container: Style{Gap: 8},
            Button: Style{BackgroundColor: btnBg, BorderRadius: 6},
            Text: Style{LetterSpacing: 1},
            TextEntry: Style{BorderRadius: 4},
            TextEditor: Style{BorderRadius: 5},
            Shape: Style{
                ShapeFill: shapeFill,
                ShapeStroke: Stroke(Color.Black, 2),
                ShapeCornerRadius: 3.5,
                ShapeFit: ContentFit.Fill
            },
            Image: Style{ImageFit: ContentFit.Cover},
            Virtual: Style{BorderRadius: 9},
            Portal: Style{Scrim: scrimColor},
        }
            .SetClass("card", Style{BackgroundColor: cardBg, BorderRadius: 10}).SetClass(
            "elevated",
            Style{BorderRadius: 16, Opacity: 0.9}
        )

        let cell = ThemeFixtureCell(
            () -> Column{
                Children: []Blob{
                    Row{Children: []Blob{Button{Children: []Blob{Text("go")}}, Container{Class: "card elevated"},},},
                    TextEntry{Value: "v"},
                    TextEditor{Controller: controller},
                    Shape{Path: path},
                    Image{},
                    Virtual{Source: ThemeVirtualSource()},
                    Portal{Children: []Blob{Text("p")}},
                },
            }
        )

        let window = Window{Root: cell, Theme: theme, Size: LayoutSize(400, 300)}
        try {
            window.UpdateTree()
            guard let root = window.Tree else {
                return false
            }
            let row = root.Children[0]
            let button = row.Children[0]
            let text = button.Children[0]
            let card = row.Children[1]
            let entry = root.Children[1]
            let editor = root.Children[2]
            let shape = root.Children[3]
            let image = root.Children[4]
            let virt = root.Children[5]
            let portal = root.Children[6]
            return window.Background == bgRoot && window.Foreground == fgRoot
            && root.BackgroundColor == bgRoot && root.Color == fgRoot && root.Gap.Value == 8.0F
            && row.Gap.Value == 8.0F
            && button.BackgroundColor == btnBg && button.BorderRadius.Value == 6.0F
            && text.Color == fgRoot && text.FontSize.Value == 15.0F && text.LetterSpacing.Value == 1.0F
            && card.BackgroundColor == cardBg && card.BorderRadius.Value == 16.0F
            && MathF.Abs(card.Opacity - 0.9F) < 0.001F
            && entry.BorderRadius.Value == 4.0F && entry.SelectionColor == selColor
            && entry.PlaceholderColor == placeholder
            && editor.BorderRadius.Value == 5.0F && editor.SelectionColor == selColor
            && editor.PlaceholderColor == placeholder && editor.EditorCaretColor == caret
            && editor.EditorLineNumberColor == lineNum && editor.EditorCurrentLineColor == curLine
            && shape.BackgroundColor == Color.Transparent
            && shape.ShapeFillColor == shapeFill && shape.ShapeStrokeWidth.Value == 2.0F
            && shape.ShapeCornerRadius == 3.5 && shape.ShapeFit == ContentFit.Fill
            && image.ImageFit == ContentFit.Cover
            && virt.BorderRadius.Value == 9.0F && virt.OverflowY == Overflow.Scroll
            && portal.PortalScrimColor == scrimColor
            && Portals.State(portal)?.Scrim?.BackgroundColor == scrimColor
        } finally {
            window.Close()
        }
    }

    @Fact
    public func CascadePrecedenceAndStateStylesContract() -> UiTestThread.Check(
        check_CascadePrecedenceAndStateStylesContract
    )

    private func check_CascadePrecedenceAndStateStylesContract() bool {
        let defBg = Color.Rgb(10, 10, 10)
        let defHover = Color.Rgb(20, 20, 20)
        let themeBtnBg = Color.Rgb(30, 30, 30)
        let themeHover = Color.Rgb(40, 40, 40)
        let classBg = Color.Rgb(50, 50, 50)
        let classHover = Color.Rgb(60, 60, 60)
        let inlineBg = Color.Rgb(70, 70, 70)
        let inlineHover = Color.Rgb(80, 80, 80)

        let theme = Theme{
            Button: Style{
                JustifyContent: JustifyContent.Start,
                BackgroundColor: themeBtnBg,
                HoverStyle: Style{BackgroundColor: themeHover},
            },
        }
            .SetClass("primary", Style{BackgroundColor: classBg, HoverStyle: Style{BackgroundColor: classHover},})
            .SetClass("hoverable", Style{HoverStyle: Style{BackgroundColor: themeHover},})

        let cell = ThemeFixtureCell(
            () -> Column{
                Children: []Blob{
                    Button{
                        DefaultStyle: Style{
                            JustifyContent: JustifyContent.End,
                            BackgroundColor: defBg,
                            BorderRadius: 3,
                            HoverStyle: Style{BackgroundColor: defHover},
                        },
                    },
                    Button{Class: "primary", DefaultStyle: Style{BackgroundColor: defBg},},
                    Button{
                        Class: "primary",
                        BackgroundColor: inlineBg,
                        HoverStyle: Style{BackgroundColor: inlineHover},
                    },
                    Container{Class: "hoverable",},
                },
            }
        )

        let window = Window{Root: cell, Theme: theme, Size: LayoutSize(400, 300)}
        try {
            window.UpdateTree()
            guard let root = window.Tree else {
                return false
            }
            let b0 = root.Children[0]
            let b1 = root.Children[1]
            let b2 = root.Children[2]
            let c3 = root.Children[3]
            if b0.JustifyContent != JustifyContent.Start || b0.BackgroundColor != themeBtnBg
            || b0.BorderRadius.Value != 3.0F {
                return false
            }
            if b1.BackgroundColor != classBg {
                return false
            }
            if b2.BackgroundColor != inlineBg {
                return false
            }
            if !c3.HitTestSelf {
                return false
            }

            b0.Hovered = true
            b1.Hovered = true
            b2.Hovered = true
            c3.Hovered = true
            window.ResolverForTest.Invalidate(b0, false)
            window.ResolverForTest.Invalidate(b1, false)
            window.ResolverForTest.Invalidate(b2, false)
            window.ResolverForTest.Invalidate(c3, false)
            window.ResolverForTest.Flush()
            return b0.BackgroundColor == themeHover
            && b1.BackgroundColor == classHover
            && b2.BackgroundColor == inlineHover
            && c3.BackgroundColor == themeHover
        } finally {
            window.Close()
        }
    }

    @Fact
    public func ThemeBasedOnDeepMergeAndCustomTokensContract() -> UiTestThread.Check(
        check_ThemeBasedOnDeepMergeAndCustomTokensContract
    )

    private func check_ThemeBasedOnDeepMergeAndCustomTokensContract() bool {
        let baseTheme = Theme{
            BackgroundColor: Color.Rgb(240, 240, 240),
            Color: Color.Rgb(15, 15, 15),
            Button: Style{BackgroundColor: Color.Rgb(100, 100, 100), BorderRadius: 6, Padding: 8},
        }
            .SetClass("pill", Style{BorderRadius: 99, Padding: 4})
            .SetColor("accent", Color.Rgb(0, 120, 215))
            .SetMetric("radius", 8.0)

        let derived = Theme(baseTheme){.Button: Style{BackgroundColor: Color.Rgb(0, 120, 215)},}
        derived.SetClass("pill", Style{BackgroundColor: Color.Rgb(255, 220, 0)})
        derived.SetColor("accent", Color.Rgb(200, 40, 90))
        derived.SetMetric("spacing", 12.0)
        let cleared = Theme(baseTheme){.Button: nil}
        if cleared.Button != nil {
            return false
        }

        let cell = ThemeFixtureCell(
            () -> Column{Children: []Blob{Button{Children: []Blob{Text("a")}}, Container{Class: "pill"},},}
        )
        let window = Window{Root: cell, Theme: derived, Size: LayoutSize(300, 200)}
        try {
            window.UpdateTree()
            guard let root = window.Tree else {
                return false
            }
            let btn = root.Children[0]
            let pill = root.Children[1]
            if btn.BackgroundColor != Color.Rgb(0, 120, 215)
            || btn.BorderRadius.Value != 6.0F
            || btn.PaddingLeft.Value != 8.0F {
                return false
            }
            if pill.BorderRadius.Value != 99.0F
            || pill.PaddingLeft.Value != 4.0F
            || pill.BackgroundColor != Color.Rgb(255, 220, 0) {
                return false
            }
            let accent = derived.GetColor("accent")
            if accent == nil || accent != Color.Rgb(200, 40, 90) {
                return false
            }
            let radius = derived.GetMetric("radius")
            if radius == nil || radius != 8.0 {
                return false
            }
            let spacing = derived.GetMetric("spacing")
            if spacing == nil || spacing != 12.0 {
                return false
            }
            var frozeTheme = false
            try {
                derived.BackgroundColor = Color.Black
            } catch (_ InvalidOperationException) {
                frozeTheme = true
            }
            var frozeClasses = false
            try {
                derived.Classes["new"] = Style{}
            } catch (_ InvalidOperationException) {
                frozeClasses = true
            }
            return frozeTheme && frozeClasses
        } finally {
            window.Close()
        }
    }

    @Fact
    public func SubtreeThemeAndPortalInheritanceContract() -> UiTestThread.Check(
        check_SubtreeThemeAndPortalInheritanceContract
    )

    private func check_SubtreeThemeAndPortalInheritanceContract() bool {
        let outerBg = Color.Rgb(250, 250, 250)
        let innerBg = Color.Rgb(25, 28, 36)
        let innerFg = Color.Rgb(235, 240, 250)
        let innerScrim = Color.Rgba(10, 15, 30, 180)
        let outerTheme = Theme{
            BackgroundColor: outerBg,
            Color: Color.Black,
            Button: Style{BackgroundColor: Color.Rgb(200, 200, 200)},
        }
        let subtreeTheme = Theme{
            BackgroundColor: innerBg,
            Color: innerFg,
            Button: Style{BackgroundColor: Color.Rgb(60, 80, 140)},
            Portal: Style{Scrim: innerScrim},
        }
        let cell = ThemeFixtureCell(
            () -> Column{
                Children: []Blob{
                    Button{Children: []Blob{Text("outer")}},
                    Theme.Scope(
                        subtreeTheme,
                        () -> Container{
                            Children: []Blob{
                                Button{Children: []Blob{Text("inner")}},
                                Portal{Children: []Blob{Button{Children: []Blob{Text("in-portal")}},},},
                            },
                        }
                    ),
                },
            }
        )
        let window = Window{Root: cell, Theme: outerTheme, Size: LayoutSize(400, 300)}
        try {
            window.UpdateTree()
            guard let root = window.Tree else {
                return false
            }
            let outerBtn = root.Children[0]
            let subtreeNode = root.Children[1]
            let innerBtn = subtreeNode.Children[0]
            let portal = subtreeNode.Children[1]
            let portalBtn = portal.Children[0]
            return outerBtn.BackgroundColor == Color.Rgb(200, 200, 200)
            && subtreeNode.BackgroundColor == innerBg && subtreeNode.Color == innerFg
            && innerBtn.BackgroundColor == Color.Rgb(60, 80, 140)
            && portal.PortalScrimColor == innerScrim
            && Portals.State(portal)?.Scrim?.BackgroundColor == innerScrim
            && portalBtn.BackgroundColor == Color.Rgb(60, 80, 140)
            && portalBtn.Color == innerFg
        } finally {
            window.Close()
        }
    }

    @Fact
    public func ThemeModeVariantsZeroBuildCallsContract() -> UiTestThread.Check(
        check_ThemeModeVariantsZeroBuildCallsContract
    )

    private func check_ThemeModeVariantsZeroBuildCallsContract() bool {
        let lightBg = Color.Rgb(250, 250, 250)
        let darkBg = Color.Rgb(20, 22, 28)
        let hcBg = Color.Rgb(0, 0, 0)
        let hcBtn = Color.Rgb(255, 255, 0)

        let darkTheme = Theme{
            BackgroundColor: darkBg,
            Color: Color.White,
            Button: Style{BackgroundColor: Color.Rgb(45, 50, 65)},
            HighContrast: Theme{BackgroundColor: hcBg, Color: Color.White, Button: Style{BackgroundColor: hcBtn},},
        }
        let lightTheme = Theme{
            BackgroundColor: lightBg,
            Color: Color.Black,
            Button: Style{BackgroundColor: Color.Rgb(220, 225, 235)},
            Dark: darkTheme,
        }

        using let host = EmbeddedSmokeHost()
        let cell = ThemeFixtureCell(() -> Column{Children: []Blob{Button{Children: []Blob{Text("toggle")}}},})
        let window = Window{Root: cell, Theme: lightTheme}
        try {
            host.Resize(320, 240, 320, 240)
            window.Attach(host)
            host.RenderFrame(TimeSpan.Zero)
            let buildsAfterMount = cell.BuildCount
            guard let root = window.Tree else {
                return false
            }
            let btn = root.Children[0]
            if window.Background != lightBg || btn.BackgroundColor != Color.Rgb(220, 225, 235) {
                return false
            }

            window.ThemeMode = ThemeMode.Dark
            host.RenderFrame(TimeSpan.Zero)
            if window.Background != darkBg || btn.BackgroundColor != Color.Rgb(45, 50, 65) {
                return false
            }

            window.ThemeMode = ThemeMode.System
            host.RenderFrame(TimeSpan.Zero)
            if window.Background != lightBg {
                return false
            }

            host.UpdatePreferences(PlatformPreferences{Theme: SystemTheme.Dark, HighContrast: true})
            host.RenderFrame(TimeSpan.Zero)
            if window.Background != hcBg || btn.BackgroundColor != hcBtn {
                return false
            }

            return cell.BuildCount == buildsAfterMount
        } finally {
            window.Close()
        }
    }

    @Fact
    public func ThemeDefaultInstantCutContract() -> UiTestThread.Check(check_ThemeDefaultInstantCutContract)

    private func check_ThemeDefaultInstantCutContract() bool {
        let themeA = Theme{
            BackgroundColor: Color.Rgb(240, 240, 240),
            Button: Style{BackgroundColor: Color.Rgb(20, 40, 200), BorderRadius: 4, TransitionDuration: TimeSpan.FromMilliseconds(250)},
        }
        let themeB = Theme{
            BackgroundColor: Color.Rgb(20, 20, 20),
            Button: Style{BackgroundColor: Color.Rgb(220, 60, 40), BorderRadius: 14, TransitionDuration: TimeSpan.FromMilliseconds(250)},
        }
        let cell = ThemeFixtureCell(() -> Column{Children: []Blob{Button{Children: []Blob{Text("cut")}}},})
        let window = Window{Root: cell, Theme: themeA, Size: LayoutSize(320, 240)}
        try {
            window.UpdateTree()
            guard let root = window.Tree else {
                return false
            }
            let btn = root.Children[0]
            if btn.BackgroundColor != Color.Rgb(20, 40, 200) || btn.BorderRadius.Value != 4.0F {
                return false
            }
            window.Theme = themeB
            window.UpdateTree(0.0)
            return window.Background == Color.Rgb(20, 20, 20)
            && btn.BackgroundColor == Color.Rgb(220, 60, 40)
            && btn.BorderRadius.Value == 14.0F
            && (btn.Transitions?.Count ?? 0) == 0
            && window.ResolverForTest.Animating.Count == 0
        } finally {
            window.Close()
        }
    }

    @Fact
    public func ThemeSimulationTweenSpringAndRetargetContract() -> UiTestThread.Check(
        check_ThemeSimulationTweenSpringAndRetargetContract
    )

    private func check_ThemeSimulationTweenSpringAndRetargetContract() bool {
        let red = Color.Rgb(255, 0, 0)
        let blue = Color.Rgb(0, 0, 255)
        let green = Color.Rgb(0, 255, 0)
        let themeA = Theme{
            BackgroundColor: red,
            Color: Color.White,
            Button: Style{BackgroundColor: red, BorderRadius: 0},
        }
        let themeB = Theme{
            BackgroundColor: blue,
            Color: Color.Black,
            Button: Style{BackgroundColor: blue, BorderRadius: 20},
        }
        let themeC = Theme{
            BackgroundColor: green,
            Color: Color.White,
            Button: Style{BackgroundColor: green, BorderRadius: 10},
        }

        let cell = ThemeFixtureCell(() -> Column{Children: []Blob{Button{Children: []Blob{Text("lerp")}}},})
        let window = Window{
            Size: LayoutSize(320, 240),
            Root: cell,
            Theme: themeA,
            ThemeTransition: Motion.Tween(TimeSpan.FromMilliseconds(200.0), Easing.Linear),
        }
        let previousScale = Motion.TimeScale
        try {
            window.UpdateTree()
            guard let root = window.Tree else {
                return false
            }
            let btn = root.Children[0]
            if btn.BackgroundColor != red || btn.BorderRadius.Value != 0.0F {
                return false
            }

            window.Theme = themeB
            window.UpdateTree(0.0)
            window.UpdateTree(0.1)
            let midColor = Color.FromNormalized(0.5F, 0.0F, 0.5F, 1.0F)
            if !nearColor(window.Background, midColor) || !nearColor(btn.BackgroundColor, midColor)
            || MathF.Abs(btn.BorderRadius.Value - 10.0F) > 0.5F
            || !window.PaintMotionPump.Active || window.ResolverForTest.Animating.Count == 0 {
                return false
            }

            let retargetStart = btn.BackgroundColor
            window.Theme = themeC
            window.UpdateTree(0.0)
            if !nearColor(btn.BackgroundColor, retargetStart) {
                return false
            }
            window.UpdateTree(0.25)
            if !nearColor(window.Background, green) || !nearColor(btn.BackgroundColor, green)
            || MathF.Abs(btn.BorderRadius.Value - 10.0F) > 0.01F
            || window.PaintMotionPump.Active || window.ResolverForTest.Animating.Count != 0 {
                return false
            }

            window.SetTheme(themeA, (from float64, to float64, vel float64) -> OvershootTestSimulation(0.2))
            window.UpdateTree(0.0)
            window.UpdateTree(0.05)
            if btn.BackgroundColor.R01 < 0.0F || btn.BackgroundColor.R01 > 1.0F
            || btn.BackgroundColor.G01 < 0.0F || btn.BackgroundColor.G01 > 1.0F
            || btn.BorderRadius.Value < 0.0F {
                return false
            }
            window.UpdateTree(0.08)
            if btn.BackgroundColor.R01 < 0.0F || btn.BackgroundColor.R01 > 1.0F
            || btn.BackgroundColor.G01 < 0.0F || btn.BackgroundColor.G01 > 1.0F
            || btn.BorderRadius.Value < 0.0F {
                return false
            }
            window.UpdateTree(0.15)
            if !nearColor(btn.BackgroundColor, red) || btn.BorderRadius.Value != 0.0F {
                return false
            }

            window.SetTheme(themeB, nil)
            window.UpdateTree(0.0)
            if !nearColor(window.Background, blue) || !nearColor(btn.BackgroundColor, blue)
            || window.PaintMotionPump.Active || window.ResolverForTest.Animating.Count != 0 {
                return false
            }

            window.Theme = themeC
            Motion.TimeScale = 0.0
            window.UpdateTree(0.0)
            window.UpdateTree(0.016)
            return nearColor(window.Background, green)
            && nearColor(btn.BackgroundColor, green)
            && !window.PaintMotionPump.Active
            && window.ResolverForTest.Animating.Count == 0
        } finally {
            Motion.TimeScale = previousScale
            window.Close()
        }
    }

    @Fact
    public func ThemeTransitionOverlayCustomWipeContract() -> UiTestThread.Check(
        check_ThemeTransitionOverlayCustomWipeContract
    )

    private func check_ThemeTransitionOverlayCustomWipeContract() bool {
        let red = Color.Rgb(255, 0, 0)
        let blue = Color.Rgb(0, 0, 255)
        let themeA = Theme{BackgroundColor: red, Color: Color.White, Button: Style{BackgroundColor: red},}
        let themeB = Theme{BackgroundColor: blue, Color: Color.White, Button: Style{BackgroundColor: blue},}
        let cell = ThemeFixtureCell(() -> Column{Children: []Blob{Button{Children: []Blob{Text("wipe")}}},})
        let customOverlay = (frame ThemeTransitionFrame) -> Blob?(
            Image{
                Source: frame.Outgoing,
                Fit: ContentFit.Fill,
                Width: frame.Size.Width * (1.0 - frame.Progress),
                Height: frame.Size.Height,
            }
        )
        let window = Window{
            Size: LayoutSize(320, 240),
            Root: cell,
            Theme: themeA,
            ThemeTransition: Motion.Tween(TimeSpan.FromMilliseconds(200.0), Easing.Linear),
            ThemeTransitionOverlay: customOverlay,
        }
        try {
            window.UpdateTree()
            guard let root = window.Tree else {
                return false
            }
            let btn = root.Children[0]
            if btn.BackgroundColor != red || window.PortalRootForTest.Children.Count != 0 {
                return false
            }

            window.Theme = themeB
            window.UpdateTree(0.0)
            if btn.BackgroundColor != blue || window.Background != blue {
                return false
            }
            if window.PortalRootForTest.Children.Count != 1 {
                return false
            }
            let overlayPortal = window.PortalRootForTest.Children[0]
            if overlayPortal.Children.Count != 1 {
                return false
            }
            let img = overlayPortal.Children[0]
            if img.HitTestSelf || MathF.Abs(img.Rect.W - 320.0F) > 0.5F {
                return false
            }

            window.UpdateTree(0.1)
            if window.PortalRootForTest.Children.Count != 1 {
                return false
            }
            let midImg = window.PortalRootForTest.Children[0].Children[0]
            if MathF.Abs(midImg.Rect.W - 160.0F) > 1.0F {
                return false
            }

            window.UpdateTree(0.15)
            if window.PortalRootForTest.Children.Count != 0 || window.PaintMotionPump.Active {
                return false
            }

            window.SetTheme(themeA, Motion.Tween(TimeSpan.FromMilliseconds(200.0), Easing.Linear), customOverlay)
            window.UpdateTree(0.0)
            if window.PortalRootForTest.Children.Count != 1 {
                return false
            }
            window.SetTheme(themeB, nil)
            window.UpdateTree(0.0)
            return window.PortalRootForTest.Children.Count == 0
            && !window.PaintMotionPump.Active
            && btn.BackgroundColor == blue
        } finally {
            window.Close()
        }
    }

    @Fact
    public func ThemeReadAndScopeContract() -> UiTestThread.Check(check_ThemeReadAndScopeContract)

    private func check_ThemeReadAndScopeContract() bool {
        if Theme.Read() != nil {
            return false
        }

        let lightBg = Color.Rgb(245, 245, 245)
        let darkBg = Color.Rgb(24, 26, 32)
        let hcBg = Color.Rgb(0, 0, 0)
        let subLightBg = Color.Rgb(230, 244, 236)
        let subDarkBg = Color.Rgb(16, 40, 28)
        let subAccentLight = Color.Rgb(20, 140, 80)
        let subAccentDark = Color.Rgb(90, 220, 150)

        let themeScrollbar = Scrollbar{
            Thickness: 6.0,
            TrackColor: Color.Transparent,
            ThumbColor: Color.Rgb(120, 120, 130),
        }
        let darkTheme = Theme{
            BackgroundColor: darkBg,
            Color: Color.White,
            Scrollbar: themeScrollbar,
            HighContrast: Theme{BackgroundColor: hcBg, Color: Color.White},
        }.SetColor("accent", Color.Rgb(100, 150, 255))
        let lightTheme = Theme{
            BackgroundColor: lightBg,
            Color: Color.Black,
            Scrollbar: themeScrollbar,
            Button: Style{BackgroundColor: Color.Rgb(210, 210, 210)},
            Dark: darkTheme,
        }.SetColor("accent", Color.Rgb(30, 90, 210))

        let subDark = Theme{
            BackgroundColor: subDarkBg,
            Color: Color.White,
            Button: Style{BackgroundColor: subAccentDark},
        }.SetColor("accent", subAccentDark)
        let subTheme = Theme{
            BackgroundColor: subLightBg,
            Color: Color.Black,
            Button: Style{BackgroundColor: subAccentLight},
            Dark: subDark,
        }.SetColor("accent", subAccentLight)

        var readBuilds = 0
        var styleOnlyBuilds = 0
        var lastRead Theme? = nil
        var scopedStructRead Theme? = nil
        var blankSlateRead Theme? = subTheme

        let readerCell = ThemeFixtureCell(
            () -> {
                readBuilds++
                lastRead = Theme.Read()
                return Text("reader")
            }
        )
        let styleOnlyCell = ThemeFixtureCell(
            () -> {
                styleOnlyBuilds++
                return Button{Children: []Blob{Text("pure")}}
            }
        )

        using let host = EmbeddedSmokeHost()
        let rootCell = ThemeFixtureCell(
            () -> Column{
                Children: []Blob{
                    Cell.Mount[ThemeFixtureCell](() -> readerCell, "reader"),
                    Cell.Mount[ThemeFixtureCell](() -> styleOnlyCell, "style-only"),
                    Theme.Scope(
                        subTheme,
                        () -> {
                            scopedStructRead = Theme.Read()
                            return Container{Children: []Blob{Button{Children: []Blob{Text("scoped")}}},}
                        }
                    ),
                    Theme.Scope(
                        nil,
                        () -> {
                            blankSlateRead = Theme.Read()
                            return Button{Children: []Blob{Text("blank")}}
                        }
                    ),
                    Container{OverflowY: Overflow.Scroll, Height: 60},
                },
            }
        )

        let window = Window{Root: rootCell, Theme: lightTheme}
        try {
            host.Resize(400, 300, 400, 300)
            window.Attach(host)
            host.RenderFrame(TimeSpan.Zero)
            guard let root = window.Tree else {
                return false
            }
            let scopedBtn = root.Children[2].Children[0]
            let blankBtn = root.Children[3]
            let scrollBox = root.Children[4]
            if scrollBox.Children.Count != 0 || ScrollbarStyles.EffectiveY(scrollBox).ThumbColor != Color.Rgb(
                120,
                120,
                130
            ) {
                return false
            }
            if !Object.ReferenceEquals(window.EffectiveTheme, lightTheme) {
                return false
            }
            if !Object.ReferenceEquals(lastRead, lightTheme) {
                return false
            }
            if !Object.ReferenceEquals(scopedStructRead, subTheme) {
                return false
            }
            if blankSlateRead != nil {
                return false
            }
            if scopedBtn.BackgroundColor != subAccentLight {
                return false
            }
            if blankBtn.BackgroundColor != Color.Transparent {
                return false
            }
            if readBuilds != 1 || styleOnlyBuilds != 1 {
                return false
            }

            window.ThemeMode = ThemeMode.Dark
            host.RenderFrame(TimeSpan.Zero)
            let scopedBtnDark = root.Children[2].Children[0]
            if window.EffectiveTheme == nil || window.EffectiveTheme!!.BackgroundColor != darkBg {
                return false
            }
            if !Object.ReferenceEquals(lastRead, window.EffectiveTheme) {
                return false
            }
            if scopedStructRead == nil || scopedStructRead.BackgroundColor != subDarkBg {
                return false
            }
            if scopedBtnDark.BackgroundColor != subAccentDark {
                return false
            }
            if readBuilds != 2 || styleOnlyBuilds != 1 {
                return false
            }

            host.UpdatePreferences(PlatformPreferences{Theme: SystemTheme.Dark, HighContrast: true})
            host.RenderFrame(TimeSpan.Zero)
            if window.EffectiveTheme == nil || window.EffectiveTheme!!.BackgroundColor != hcBg {
                return false
            }
            if !Object.ReferenceEquals(lastRead, window.EffectiveTheme) {
                return false
            }
            if styleOnlyBuilds != 1 {
                return false
            }

            window.Theme = nil
            host.RenderFrame(TimeSpan.Zero)
            return window.EffectiveTheme == nil && lastRead == nil && styleOnlyBuilds == 1
        } finally {
            window.Close()
        }
    }

    @Fact
    public func ThemeScopeModeChangeUsesScopeTransitionContract() -> UiTestThread.Check(
        check_ThemeScopeModeChangeUsesScopeTransitionContract
    )

    private func check_ThemeScopeModeChangeUsesScopeTransitionContract() bool {
        let lightBg = Color.Rgb(240, 20, 20)
        let darkBg = Color.Rgb(20, 20, 240)
        let scoped = Theme{
            Button: Style{BackgroundColor: lightBg},
            Dark: Theme{Button: Style{BackgroundColor: darkBg}},
        }
        let rootCell = ThemeFixtureCell(
            () ->
            Theme.Scope(scoped, () -> Button{Children: []Blob{Text("scoped")}}, Motion.Tween(TimeSpan.FromMilliseconds(200.0), Easing.Linear))
        )
        let window = Window{Size: LayoutSize(200, 120), Root: rootCell}
        try {
            window.UpdateTree()
            guard let btn = window.Tree else {
                return false
            }
            if btn.BackgroundColor != lightBg {
                return false
            }

            window.ThemeMode = ThemeMode.Dark
            window.UpdateTree(0.0)
            window.UpdateTree(0.1)
            let mid = btn.BackgroundColor
            if mid == lightBg || mid == darkBg {
                return false
            }
            if !(mid.R01 > 0.2F && mid.R01 < 0.8F && mid.B01 > 0.2F && mid.B01 < 0.8F) {
                return false
            }

            window.UpdateTree(0.15)
            return btn.BackgroundColor == darkBg
        } finally {
            window.Close()
        }
    }

    @Fact
    public func ThemeBasedOnOrderIndependenceAndThemeKeyContract() -> UiTestThread.Check(
        check_ThemeBasedOnOrderIndependenceAndThemeKeyContract
    )

    private func check_ThemeBasedOnOrderIndependenceAndThemeKeyContract() bool {
        let accentKey = ThemeKey[Color]("accent", Color.Black)
        let radiusKey = ThemeKey[float64]("radius", 4.0)
        let baseTheme = Theme{
            BackgroundColor: Color.Rgb(10, 20, 30),
            Button: Style{BackgroundColor: Color.Rgb(50, 50, 50), Padding: 8},
        }.With(accentKey, Color.Rgb(0, 120, 215))

        let ownBeforeBase = Theme{
            Padding: 14,
            Button: Style{BackgroundColor: Color.Rgb(200, 10, 10)},
            BasedOn: baseTheme,
        }
        let ownAfterBase = Theme{
            BasedOn: baseTheme,
            Padding: 14,
            Button: Style{BackgroundColor: Color.Rgb(200, 10, 10)},
        }
        if ownBeforeBase.BasedOn != baseTheme || ownAfterBase.BasedOn != baseTheme {
            return false
        }
        if ownBeforeBase.Get(accentKey) != Color.Rgb(0, 120, 215)
        || !ownBeforeBase.Has(accentKey)
        || ownBeforeBase.Has(radiusKey)
        || ownBeforeBase.Get(radiusKey) != 4.0
        || ownBeforeBase.Get(radiusKey, 12.0) != 12.0 {
            return false
        }

        let clearedBeforeBase = Theme{Button: nil, BasedOn: baseTheme}
        if clearedBeforeBase.Button != nil {
            return false
        }

        let frozenBase = baseTheme
        let cell = ThemeFixtureCell(
            () -> Theme.Scope(
                frozenBase,
                () -> {
                    let current = Theme.Read()!!
                    let derived = current.With(radiusKey, 16.0)
                    return Theme.Scope(
                        derived,
                        () -> {
                            let inner = Theme.Read()!!
                            return Text{Content: inner.Get(radiusKey) == 16.0 && inner.Get(accentKey) == Color.Rgb(0, 120, 215) ? "ok" : "bad"}
                        },
                        key: "inner-scope"
                    )
                },
                key: "outer-scope"
            )
        )
        let window = Window{Size: LayoutSize(200, 100), Root: cell}
        try {
            window.UpdateTree()
            guard let textNode = window.Tree else { return false }
            if textNode.Content != "ok" { return false }
            let entry = Reconciler{Res: Resolver{}}.Mount(
                Container(){
                    .BasedOn: Style{CaretColor: Color.Rgb(10, 200, 30)},
                    TextEntry{Color: Color.Rgb(20, 20, 20)},
                    TextEntry{Color: Color.Rgb(20, 20, 20), CaretColor: Color.Rgb(250, 40, 40)},
                }
            )
            let inheritedEntry = entry.Children[0]
            let explicitEntry = entry.Children[1]
            let defaultEntry = Reconciler{Res: Resolver{}}.Mount(TextEntry{Color: Color.Rgb(12, 34, 56)})
            return inheritedEntry.EntryCaretColor == Color.Rgb(10, 200, 30)
            && explicitEntry.EntryCaretColor == Color.Rgb(250, 40, 40)
            && defaultEntry.EntryCaretColor == Color.Rgb(12, 34, 56)
            && ownBeforeBase.Padding?.Left == Length.Px(14)
            && ownAfterBase.Padding?.Left == Length.Px(14)
        } finally {
            window.Close()
        }
    }
}
