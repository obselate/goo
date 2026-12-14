package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.IO
import System.Text
import Xunit

public class LayoutFixtures {
    @Fact
    public func RelativeLengthsResolveAfterLateMountContract() -> UiTestThread.Check(
        check_RelativeLengthsResolveAfterLateMountContract
    )

    private func check_RelativeLengthsResolveAfterLateMountContract() bool {
        let cell = RelativeLateMountFixtureCell()
        let window = Window{Root: cell, Size: LayoutSize(400, 100)}
        try {
            window.UpdateTree()
            let root = window.Tree!!
            if root.Children.Count != 0 {
                return false
            }
            window.Size = LayoutSize(600, 100)
            window.UpdateTree()
            cell.Visible.Value = true
            window.UpdateTree()
            let child = root.Children[0]
            if child.Rect.W != 300 || child.Children[0].Rect.X - child.Rect.X != 20
            || child.Children[0].Rect.Y - child.Rect.Y != 20 {
                return false
            }
            window.Size = LayoutSize(800, 100)
            window.UpdateTree()
            return window.Tree == root && root.Children[0] == child && child.Rect.W == 400
            && child.Children[0].Rect.X - child.Rect.X == 20 && child.Children[0].Rect.Y - child.Rect.Y == 20
        } finally {
            window.Close()
        }
    }

    @Fact
    public func RelativeDeclarationsUpdateMountedNodesContract() -> UiTestThread.Check(
        check_RelativeDeclarationsUpdateMountedNodesContract
    )

    private func check_RelativeDeclarationsUpdateMountedNodesContract() bool {
        let cell = RelativeRigorFixtureCell()
        let window = Window{Root: cell, Size: LayoutSize(400, 100)}
        try {
            window.UpdateTree()
            let node = window.Tree!!.Children[0]
            if node.Rect.W != 20 || Transforming.TranslateX(node).Value != 20 {
                return false
            }
            cell.Units = 2
            cell.RequestRebuild()
            window.UpdateTree()
            return window.Tree!!.Children[0] == node && node.Rect.W == 40 && Transforming.TranslateX(node).Value == 40
        } finally {
            window.Close()
        }
    }

    @Fact
    public func RetiredRelativeNodesStopResolvingContract() -> UiTestThread.Check(
        check_RetiredRelativeNodesStopResolvingContract
    )

    private func check_RetiredRelativeNodesStopResolvingContract() bool {
        let cell = RelativeRigorFixtureCell()
        let window = Window{Root: cell, Size: LayoutSize(400, 100)}
        try {
            window.UpdateTree()
            let retired = window.Tree!!.Children[1]
            if retired.Width.Px != 200 {
                return false
            }
            cell.Show = false
            cell.RequestRebuild()
            window.UpdateTree()
            if !retired.Retired {
                return false
            }
            window.Size = LayoutSize(800, 100)
            window.UpdateTree()
            return retired.Width.Px == 200 && window.Tree!!.Children.Count == 1
        } finally {
            window.Close()
        }
    }

    @Fact
    public func SizedScrollExtentUsesContentContract() -> UiTestThread.Check(check_SizedScrollExtentUsesContentContract)

    private func check_SizedScrollExtentUsesContentContract() bool {
        let handle = ElementHandle()
        let content = ElementHandle()
        let window = Window{
            Size: LayoutSize(200, 100),
            Root: SizedRootFixture(
                () -> Container{
                    Handle: handle,
                    Width: Length.Percent(100),
                    Height: Length.Percent(100),
                    Padding: 10,
                    OverflowY: Overflow.Scroll,
                    Container{Handle: content, Width: 300, Height: 500},
                }
            )
        }
        window.Input.SmoothScrolling = false
        try {
            window.UpdateTree()
            let root = window.Tree!!
            if root.Rect.H != 100 || root.ContentH != 500 {
                throw InvalidOperationException("Sized scroll extent: height=${root.Rect.H}, content=${root.ContentH}")
            }
            if !handle.ScrollTo(0, 50) {
                return false
            }
            window.UpdateTree(1.0)
            if root.ScrollY != 50 || content.BorderBox.Y != -40 {
                throw InvalidOperationException(
                    "Sized scroll position: offset=${root.ScrollY}, content=${content.BorderBox.Y}"
                )
            }
            window.Size = LayoutSize(220, 100)
            window.UpdateTree()
            if content.BorderBox.Y != -40 {
                return false
            }
            return true
        } finally {
            window.Close()
        }
    }

    @Fact
    public func SizedNestedPortalUsesFinalSizeContract() -> UiTestThread.Check(
        check_SizedNestedPortalUsesFinalSizeContract
    )

    private func check_SizedNestedPortalUsesFinalSizeContract() bool {
        let inner = ElementHandle()
        let window = Window{
            Size: LayoutSize(200, 100),
            Root: SizedRootFixture(
                () ->
                Portal{Width: 120, Height: 60, Text{Content: "portal", Handle: inner, FlexGrow: 1}}
            )
        }
        try {
            window.UpdateTree()
            let rect = inner.BorderBox
            return rect.Width == 120.0 && rect.Height == 60.0
        } finally {
            window.Close()
        }
    }

    @Fact
    public func SizedContentResolvesLengthsInSameFrameContract() -> UiTestThread.Check(
        check_SizedContentResolvesLengthsInSameFrameContract
    )

    private func check_SizedContentResolvesLengthsInSameFrameContract() bool {
        let window = Window{
            Size: LayoutSize(200, 100),
            Root: SizedRootFixture(
                () ->
                Container{
                    Width: Length.Percent(100),
                    Height: Length.Percent(100),
                    Container{
                        Width: Length.Vw(50),
                        Height: Length.MaxContent,
                        Container{Width: Length.Em(2), Height: Length.Rem(1), FontSize: 20}
                    }
                }
            )
        }
        try {
            window.UpdateTree()
            let content = window.Tree!!.Children[0]
            if content.Rect.W != 100 || content.Rect.H <= 0 || content.Children[0].Rect.W != 40 {
                return false
            }
            let height = content.Rect.H
            window.UpdateTree()
            return content.Rect.W == 100 && content.Rect.H == height && content.Children[0].Rect.W == 40
        } finally {
            window.Close()
        }
    }

    @Fact
    public func SizedAllottedSizeAndLayoutPassesContract() -> UiTestThread.Check(
        check_SizedAllottedSizeAndLayoutPassesContract
    )

    private func check_SizedAllottedSizeAndLayoutPassesContract() bool {
        let window = Window{
            Size: LayoutSize(200, 100),
            Root: SizedRootFixture(
                () ->
                Container{Width: Length.Percent(100), Height: Length.Percent(100), Container{Width: 2000, Height: 2000}}
            )
        }
        try {
            window.UpdateTree()
            let root = window.Tree!!
            let initial = window.NormalPassesForFixture()
            if root.Rect.W != 200 || root.Rect.H != 100
            || initial != 1 || !root.Children[0].LogicalLayout.Valid {
                return false
            }
            let child = root.Children[0]
            let generation = child.LogicalLayout.Generation
            window.UpdateTree()
            if window.NormalPassesForFixture() != initial || child.LogicalLayout.Generation != generation {
                return false
            }
            window.Size = LayoutSize(240, 120)
            window.UpdateTree()
            let resized = window.NormalPassesForFixture()
            if root.Rect.W != 240 || root.Rect.H != 120 || root.Children[0] != child
            || resized != initial + 1 {
                return false
            }
            window.UpdateTree()
            return window.NormalPassesForFixture() == resized
        } finally {
            window.Close()
        }
    }

    @Fact
    public func SizedNestedAndMountedGeometryContract() -> UiTestThread.Check(
        check_SizedNestedAndMountedGeometryContract
    )

    private func check_SizedNestedAndMountedGeometryContract() bool {
        let inner = ElementHandle()
        SizedMountedFixture.Ready = false
        let window = Window{
            Size: LayoutSize(180, 90),
            Root: SizedRootFixture(
                () ->
                Container{
                    Padding: 10,
                    Width: Length.Percent(100),
                    Height: Length.Percent(100),
                    Container{Handle: inner, FlexGrow: 1, MinHeight: 0, Cell.Mount[SizedMountedFixture]()}
                }
            )
        }
        try {
            window.UpdateTree()
            let rect = inner.BorderBox
            if rect.Width != 160.0 || rect.Height != 70.0 || !SizedMountedFixture.Ready {
                return false
            }
            window.UpdateTree()
            return true
        } finally {
            window.Close()
        }
    }

    @Fact
    public func SizedZeroAndUnboundedAxesContract() -> UiTestThread.Check(check_SizedZeroAndUnboundedAxesContract)

    private func check_SizedZeroAndUnboundedAxesContract() bool {
        for available in[]LayoutSize{LayoutSize(0, 0), LayoutSize(Double.NaN, 80), LayoutSize(120, Double.NaN)} {
            let rec = Reconciler{Res: Resolver{}}
            let root = rec.Mount(Container{Width: 0, Height: 0, Container{Width: 500, Height: 500}})
            let layout = Layout()
            try {
                layout.Calculate(root, float32(available.Width), float32(available.Height))
                if root.Rect.W != 0.0F || root.Rect.H != 0.0F {
                    return false
                }
            } finally {
                NodeLifecycle.DisposeTree(root)
            }
        }
        return true
    }

    @Fact
    public func EllipsisMinimumWidthCanShrinkAndExplicitMinimumWins() -> UiTestThread.Check(
        check_EllipsisMinimumWidthCanShrinkAndExplicitMinimumWins
    )

    private func check_EllipsisMinimumWidthCanShrinkAndExplicitMinimumWins() bool {
        let reconciler = Reconciler{Res: Resolver{}}
        var root = reconciler.Mount(Text{Content: "Unbreakable", TextTrimming: TextTrimming.Ellipsis})
        let layout = Layout()
        layout.Calculate(root, 20.0F, 40.0F)
        if root.Rect.W != 20.0F {
            return false
        }
        root = reconciler.Diff(root, Text{Content: "Unbreakable", TextTrimming: TextTrimming.Ellipsis, MinWidth: 50})
        layout.Calculate(root, 20.0F, 40.0F)
        if root.Rect.W != 50.0F {
            return false
        }
        root = reconciler.Diff(root, Text{Content: "Unbreakable"})
        layout.Calculate(root, 20.0F, 40.0F)
        return root.MinWidth.Unit == LengthUnit.Unset && root.Rect.W == 20.0F
    }

    @Fact
    public func CustomLayoutRetainsMixedMaximumMeasurements() -> UiTestThread.Check(
        check_CustomLayoutRetainsMixedMaximumMeasurements
    )

    private func check_CustomLayoutRetainsMixedMaximumMeasurements() bool {
        let policy = MixedMaximumFixture()
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: Length.Percent(100),
                Height: 200,
                Container{
                    Width: Length.Percent(50),
                    Layout: policy,
                    Container{Width: Length.Percent(100), MaxWidth: Length.Percent(50), Height: 24}
                }
            }
        )
        let layout = Layout()
        layout.Calculate(root, 400.0F, 200.0F)
        let child = root.Children[0].Children[0]
        if !policy.Valid || child.Rect.W != 100.0F {
            return false
        }
        layout.Calculate(root, 600.0F, 200.0F)
        return policy.Valid && child == root.Children[0].Children[0] && child.Rect.W == 150.0F
    }

    @Fact
    public func CustomLayoutResolvesLengthsInItsViewport() -> UiTestThread.Check(
        check_CustomLayoutResolvesLengthsInItsViewport
    )

    private func check_CustomLayoutResolvesLengthsInItsViewport() bool {
        let policy = LengthContextFixture()
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{Width: 400, Height: 200, FontSize: 20, Container{Width: 200, Height: 100, Layout: policy}}
        )
        Layout().Calculate(root, 400.0F, 200.0F)
        if !policy.Valid || policy.Calls < 1 {
            return false
        }
        try {
            let ignored = policy.Context!!.ResolveLength(Length.Em(1), LayoutAxis.Horizontal)
        } catch (_ InvalidOperationException) {
            return true
        }
        return false
    }

    @Fact
    public func CustomLayoutLeavesUnboundedPercentUnresolved() -> UiTestThread.Check(
        check_CustomLayoutLeavesUnboundedPercentUnresolved
    )

    private func check_CustomLayoutLeavesUnboundedPercentUnresolved() bool {
        let policy = UnboundedLengthContextFixture()
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 400,
                Height: 200,
                OverflowY: Overflow.Scroll,
                Container{Layout: policy, Width: 100, Container{Width: 10, Height: 10}}
            }
        )
        try {
            Layout().Calculate(root, 400.0F, 200.0F)
            return policy.Checked && policy.Valid
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func IntrinsicLimitsUseOwnerConstraints() -> UiTestThread.Check(check_IntrinsicLimitsUseOwnerConstraints)

    private func check_IntrinsicLimitsUseOwnerConstraints() bool {
        let content = (width Length) -> Container{
            Width: width,
            FlexDirection: FlexDirection.Row,
            FlexWrap: FlexWrap.Wrap,
            Container{Width: 40, Height: 10, FlexShrink: 0},
            Container{Width: 40, Height: 10, FlexShrink: 0},
            Container{Width: 40, Height: 10, FlexShrink: 0}
        }
        var percentFitRejected = false
        try {
            let _ = Length.FitContent(Length.Percent(50))
        } catch (_ ArgumentException) {
            percentFitRejected = true
        }
        if !percentFitRejected {
            return false
        }
        let definite = content(Length.FitContent(80))
        let narrower = content(Length.FitContent(60))
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 400,
                Height: 400,
                AlignItems: AlignItems.Start,
                Container{Width: 160, AlignItems: AlignItems.Start, definite},
                Container{Width: 200, AlignItems: AlignItems.Start, narrower},
                Container{Width: Length.MaxContent, AlignItems: AlignItems.Start, content(Length.FitContent(60))},
                Container{
                    Width: Length.MaxContent,
                    AlignItems: AlignItems.Start,
                    Container{Width: Length.MaxContent, AlignItems: AlignItems.Start, content(Length.FitContent(60))}
                }
            }
        )
        Layout().Calculate(root, 400.0F, 400.0F)
        let a = root.Children[0].Children[0].Rect.W
        let b = root.Children[1].Children[0].Rect.W
        let c = root.Children[2].Children[0].Rect.W
        let d = root.Children[3].Children[0].Children[0].Rect.W
        if a != 80.0F || b != 60.0F || c != 60.0F || d != 60.0F {
            throw InvalidOperationException("intrinsic owner limits: $a, $b, $c, $d")
        }
        return true
    }

    @Fact
    public func RelativeLengthsResolveFirstLayoutAndResize() -> UiTestThread.Check(
        check_RelativeLengthsResolveFirstLayoutAndResize
    )

    private func check_RelativeLengthsResolveFirstLayoutAndResize() bool {
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let scene = Container{
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            FontSize: 20,
            Container{
                Width: Length.Percent(50),
                Height: Length.Vh(25),
                MinWidth: 0,
                Container{
                    Width: Length.Em(5),
                    Height: Length.Vw(10),
                    MinWidth: 0,
                    Padding: Length.Em(0.5),
                    FontSize: Length.Em(1.5)
                }
            }
        }
        let root = reconciler.Mount(scene)
        let layout = Layout()
        layout.Calculate(root, 400.0F, 240.0F)
        let parent = root.Children[0]
        let child = parent.Children[0]
        if parent.Rect.W != 200.0F || parent.Rect.H != 60.0F || child.Rect.W != 150.0F
        || child.Rect.H != 40.0F || child.FontSize.Px != 30.0F
        || child.LogicalLayout.Padding.Left != 15.0F {
            throw InvalidOperationException(
                "first relative layout: ${parent.Rect.W}, ${parent.Rect.H}, ${child.Rect.W}, ${child.Rect.H}, ${child.FontSize.Px}"
            )
        }
        layout.Calculate(root, 600.0F, 400.0F)
        if parent.Rect.W != 300.0F || parent.Rect.H != 100.0F || child.Rect.W != 150.0F || child.Rect.H != 60.0F {
            throw InvalidOperationException(
                "resized relative layout: ${parent.Rect.W}, ${parent.Rect.H}, ${child.Rect.W}, ${child.Rect.H}"
            )
        }
        root.BaseStyle = Style{Width: Length.Percent(100), Height: Length.Percent(100), FontSize: 24}.Entries()
        resolver.Invalidate(root, false)
        resolver.Flush()
        layout.Calculate(root, 600.0F, 400.0F)
        return parent.Rect.W == 300.0F && child.FontSize.Px == 36.0F && child.Rect.W == 180.0F
    }

    @Fact
    public func IntrinsicLengthsMeasureRetainedContent() -> UiTestThread.Check(
        check_IntrinsicLengthsMeasureRetainedContent
    )

    private func check_IntrinsicLengthsMeasureRetainedContent() bool {
        for kind in[]Length{Length.MinContent, Length.MaxContent, Length.FitContent(80)} {
            let root = Reconciler{Res: Resolver{}}.Mount(
                Container{
                    Width: 300,
                    Height: 300,
                    AlignItems: AlignItems.Start,
                    Container{
                        Width: kind,
                        FlexShrink: 0,
                        Text{Content: "alpha beta gamma", FontSize: 16, TextWrap: TextWrap.Wrap}
                    },
                    Container{
                        Height: kind,
                        Width: 100,
                        FlexShrink: 0,
                        Container{Height: 24, FlexShrink: 0},
                        Container{Height: 32, FlexShrink: 0}
                    }
                }
            )
            let layout = Layout()
            layout.Calculate(root, 300.0F, 300.0F)
            let width = root.Children[0].Rect.W
            if width <= 0.0F || !Single.IsFinite(width) || root.Children[1].Rect.H != 56.0F {
                throw InvalidOperationException("intrinsic size: $width, ${root.Children[1].Rect.H}")
            }
            layout.Calculate(root, 400.0F, 400.0F)
            if root.Children[0].Rect.W != width || root.Children[1].Rect.H != 56.0F {
                return false
            }
        }
        for kind in[]Length{Length.MinContent, Length.MaxContent, Length.FitContent(100)} {
            let declarations = []Style{
                Style{Width: kind},
                Style{Height: kind},
                Style{MinWidth: kind},
                Style{MinHeight: kind},
                Style{MaxWidth: kind},
                Style{MaxHeight: kind},
                Style{FlexBasis: kind}
            }
            for declaration in declarations {
                let root = Reconciler{Res: Resolver{}}.Mount(
                    Container{
                        Width: 300,
                        Height: 300,
                        AlignItems: AlignItems.Start,
                        Container{BasedOn: declaration, FlexShrink: 0, Container{Width: 80, Height: 24}}
                    }
                )
                Layout().Calculate(root, 300.0F, 300.0F)
                if root.Children[0].Rect.W != 80.0F || root.Children[0].Rect.H != 24.0F {
                    throw InvalidOperationException(
                        "intrinsic property: ${root.Children[0].Rect.W}, ${root.Children[0].Rect.H}"
                    )
                }
            }
        }
        return true
    }

    @Fact
    public func RelativeLengthsValidateAtAssignment() -> UiTestThread.Check(check_RelativeLengthsValidateAtAssignment)

    private func check_RelativeLengthsValidateAtAssignment() bool {
        var rejected = 0
        for value in[]Length{Length.Vw(Double.NaN), Length.Em(Double.PositiveInfinity), Length.Rem(Double.NaN)} {
            try {
                let ignored = Container{Width: value}
            } catch (_ ArgumentOutOfRangeException) {
                rejected++
            }
        }
        for value in[]Length{Length.Em(1), Length.Rem(1), Length.Vw(1), Length.Percent(10)} {
            try {
                let ignored = Container{BorderRadius: value}
            } catch (_ ArgumentOutOfRangeException) {
                rejected++
            }
        }
        for value in[]Length{
            Length.Auto,
            Length.MinContent,
            Length.MaxContent,
            Length.FitContent(10),
            Length.Percent(10)
        } {
            try {
                let ignored = value + 1
            } catch (_ ArgumentException) {
                rejected++
            }
        }
        return rejected == 12 && Length.Em(2).HasMagnitude && !Length.Em(2).IsPercent
        && (Length.Percent(20) * 2).IsPercent && (cast[Length](10) + 2).Magnitude == 12
        && (Length.Em(2) + Length.Em(3)).Magnitude == 5
    }

    @Fact
    public func CustomLayoutRearrangesWhenPixelDensityChanges() -> UiTestThread.Check(
        check_CustomLayoutRearrangesWhenPixelDensityChanges
    )

    private func check_CustomLayoutRearrangesWhenPixelDensityChanges() bool {
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 100,
                Height: 200,
                Layout: DensityFixtureLayout(),
                Container{
                    Width: 100,
                    Height: 200,
                    Container{Position: PositionType.Absolute, Top: 166, Width: 20, Height: 20},
                },
            }
        )
        let layout = Layout()
        layout.SetPixelDensity(1.5F)
        layout.Calculate(root, 100.0F, 200.0F)
        let child = root.Children[0].Children[0]
        if child.Rect.Y != 166.0F {
            return false
        }
        layout.SetPixelDensity(2.25F)
        layout.Calculate(root, 100.0F, 200.0F)
        let expected = 374.0F / 2.25F
        if child.Rect.Y != expected {
            throw InvalidOperationException("density=2.25, child=${child.Rect.Y}, expected=${expected}")
        }
        return true
    }

    @Fact
    public func ComposedTreeMapsDeclarationsAndRelayouts() -> UiTestThread.Check(
        check_ComposedTreeMapsDeclarationsAndRelayouts
    )

    private func check_ComposedTreeMapsDeclarationsAndRelayouts() bool {
        let reconciler = Reconciler{Res: Resolver{}}
        var root = reconciler.Mount(layoutScene(20.0))
        let layout = Layout()
        layout.Calculate(root, 400.0F, 296.0F)

        let percent = root.Children[1]
        let unset = root.Children[2]
        let nested = root.Children[3]
        let leaf = nested.Children[0]
        let growOne = root.Children[4]
        let growTwo = root.Children[5]
        if percent.Rect.Y != 0.0F || percent.Rect.W != 200.0F
        || unset.Rect.Y != 24.0F || unset.Rect.W != 400.0F
        || nested.Rect.Y != 48.0F || leaf.Rect.X != 5.0F || leaf.Rect.Y != 53.0F
        || growOne.Rect.Y != 82.0F || growOne.Rect.H != 70.0F
        || growTwo.Rect.Y != 156.0F || growTwo.Rect.H != 140.0F {
            return false
        }

        root = reconciler.Diff(root, layoutScene(50.0))
        layout.Calculate(root, 400.0F, 296.0F)
        return root.Children[2].Rect.Y == 54.0F
    }

    @Fact
    public func LayoutIsStableAcrossRoots() -> UiTestThread.Check(check_LayoutIsStableAcrossRoots)

    private func check_LayoutIsStableAcrossRoots() bool {
        let root = Reconciler{Res: Resolver{}}.Mount(layoutScene(20.0))
        let layout = Layout()
        layout.Calculate(root, 400.0F, 296.0F)
        let first = List[float32]()
        snapshot(root, first)

        layout.Calculate(root, 400.0F, 296.0F)
        let second = List[float32]()
        snapshot(root, second)
        if !sameSnapshot(first, second) {
            return false
        }

        let otherLayout = Layout()
        let other = Reconciler{Res: Resolver{}}.Mount(
            Container(){.Width: Length.Percent(100), Container{Width: Length.Percent(100), Height: 10},}
        )
        otherLayout.Calculate(other, 100.0F, 100.0F)
        layout.Calculate(root, 200.0F, 200.0F)
        layout.Calculate(other, 200.0F, 200.0F)
        return other.Rect.W == 200.0F && other.Children[0].Rect.W == 200.0F
    }

    @Fact
    public func NarrowRowShrinksLabelAndKeepsFixedIcon() -> UiTestThread.Check(
        check_NarrowRowShrinksLabelAndKeepsFixedIcon
    )

    private func check_NarrowRowShrinksLabelAndKeepsFixedIcon() bool {
        let label = "A long label that does not fit"
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 120,
                .Gap: 4,
                Container(){.FlexDirection: FlexDirection.Row, Text{Content: label}, Container{Width: 24, Height: 24},},
                Container(){
                    .FlexDirection: FlexDirection.Row,
                    Text{Content: label, TextWrap: TextWrap.NoWrap, TextTrimming: TextTrimming.Ellipsis},
                    Container{Width: 24, Height: 24},
                },
                Container(){
                    .FlexDirection: FlexDirection.Row,
                    .AlignItems: AlignItems.Start,
                    Text{Content: label, TextWrap: TextWrap.NoWrap},
                    Container{Width: 24, Height: 24},
                },
            }
        )
        Layout().Calculate(root, 120.0F, 200.0F)
        for i in 0 ... 2 {
            let row = root.Children[i]
            if row.Children[0].Rect.W != 96.0F || row.Children[1].Rect.W != 24.0F
            || row.Children[1].Rect.X != 96.0F {
                return false
            }
        }
        let fixedText = root.Children[2].Children[0]
        if root.Children[0].Children[0].Rect.H <= 20.0F || fixedText.Rect.W <= 120.0F
        || root.Children[2].Children[1].Rect.X < fixedText.Rect.W - 1.0F {
            return false
        }
        let volume = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 100,
                Container(){
                    .FlexDirection: FlexDirection.Row,
                    Text{Content: "Volume", FontFamily: "DejaVu Sans", FontSize: 14},
                    Container{Width: 120, Height: 10},
                },
                Container(){
                    .FlexDirection: FlexDirection.Row,
                    Text{Content: "Volume", FontFamily: "DejaVu Sans", FontSize: 14, MinWidth: 0},
                    Container{Width: 120, Height: 10},
                },
            }
        )
        Layout().Calculate(volume, 100.0F, 200.0F)
        let word = TextLayouts.For(volume.Children[0].Children[0], -1.0F)
        if volume.Children[0].Children[0].Rect.W != MathF.Ceiling(word.Width)
        || volume.Children[0].Children[0].Rect.H != MathF.Ceiling(word.Height)
        || volume.Children[1].Children[0].Rect.W >= word.Width {
            return false
        }
        let natural = List[float32]()
        for width in[]float32{400, 128} {
            for grow in[]float32{0, 1} {
                let row = Container(){.FlexDirection: FlexDirection.Row, .Gap: 8}
                for label in[]string{"HSL", "HSV", "OKLCH"} {
                    row.Children.Add(
                        Button{
                            Height: 32,
                            FlexGrow: grow,
                            Padding: Edges{Left: 12, Right: 12},
                            Text{Content: label, FontFamily: "DejaVu Sans", FontSize: 13}
                        }
                    )
                }
                let swatches = Reconciler{Res: Resolver{}}.Mount(
                    Container{Width: float64(width), AlignItems: AlignItems.Stretch, row}
                )
                Layout().Calculate(swatches, width, 100.0F)
                for i in 0 ... 3 {
                    let w = swatches.Children[0].Children[i].Rect.W
                    if natural.Count < 3 {
                        natural.Add(w)
                    } else if width == 128.0F && w != natural[i] {
                        return false
                    }
                }
            }
        }
        let bounded = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 112,
                .FlexDirection: FlexDirection.Row,
                Container{Width: 49, MinWidth: 34, FlexGrow: 1},
                Container{Width: 51, MinWidth: 34, FlexGrow: 1},
                Container{Width: 69, MinWidth: 34, FlexGrow: 1},
            }
        )
        Layout().Calculate(bounded, 112.0F, 100.0F)
        if bounded.Children[0].Rect.W != 34.0F ||
            bounded.Children[1].Rect.W != 34.0F ||
            bounded.Children[2].Rect.W != 44.0F {
            return false
        }
        let column = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 120,
                .Height: 200,
                Container{Height: 40},
                Container{Height: 300, OverflowY: Overflow.Scroll, Container{Height: 400}},
            }
        )
        Layout().Calculate(column, 120.0F, 200.0F)
        let pane = column.Children[1]
        if pane.Rect.Y != 40.0F || pane.Rect.H != 160.0F || pane.ContentH != 400.0F {
            return false
        }
        let heights = []float64{36, 19.2, 48, 19.2, 19.2, 64, 48, 48, 150, 48, 48, 48, 240}
        let scroll = Container{Width: 411, Height: 683, Overflow: Overflow.Scroll, Padding: 20, Gap: 14}
        for height in heights {
            scroll.Children.Add(Container{Height: height})
        }
        let page = Reconciler{Res: Resolver{}}.Mount(scroll)
        Layout().Calculate(page, 411.0F, 683.0F)
        for i in 0 ... heights.Length {
            if MathF.Abs(page.Children[i].Rect.H - float32(heights[i])) > 1.0F {
                return false
            }
        }
        return page.ContentH < 1010.0F
    }

    @Fact
    public func KeyedReorderRetainsLogicalLayouts() -> UiTestThread.Check(check_KeyedReorderRetainsLogicalLayouts)

    private func check_KeyedReorderRetainsLogicalLayouts() bool {
        let reconciler = Reconciler{Res: Resolver{}}
        var root = reconciler.Mount(
            Container(){
                .Width: 90,
                .Height: 20,
                .FlexDirection: FlexDirection.Row,
                Container{Key: "a", Width: 10, Height: 10},
                Container{Key: "b", Width: 20, Height: 10},
                Container{Key: "c", Width: 30, Height: 10},
            }
        )
        let layout = Layout()
        layout.Calculate(root, 90.0F, 20.0F)
        let a = root.Children[0]
        let b = root.Children[1]
        let c = root.Children[2]

        root = reconciler.Diff(
            root,
            Container(){
                .Width: 90,
                .Height: 20,
                .FlexDirection: FlexDirection.Row,
                Container{Key: "c", Width: 30, Height: 10},
                Container{Key: "a", Width: 10, Height: 10},
                Container{Key: "b", Width: 20, Height: 10},
            }
        )
        layout.MarkStructureDirty()
        layout.Calculate(root, 90.0F, 20.0F)

        if !Object.ReferenceEquals(root.Children[0], c)
        || !Object.ReferenceEquals(root.Children[1], a)
        || !Object.ReferenceEquals(root.Children[2], b) {
            throw InvalidOperationException("keyed node identity changed")
        }
        if c.Rect.X != 0.0F || a.Rect.X != 30.0F || b.Rect.X != 40.0F {
            throw InvalidOperationException(
                c.Rect.X.ToString() + "," + a.Rect.X.ToString()
                + "," + b.Rect.X.ToString()
            )
        }

        root = reconciler.Diff(
            root,
            Container(){
                .Width: 90,
                .Height: 20,
                .FlexDirection: FlexDirection.Row,
                Container{Key: "a", Width: 10, Height: 10},
                Container{Key: "d", Width: 40, Height: 10},
                Container{Key: "c", Width: 30, Height: 10},
            }
        )
        layout.MarkStructureDirty()
        layout.Calculate(root, 90.0F, 20.0F)
        if !b.Retired || root.Children.Contains(b) || !a.LogicalLayout.Valid || !c.LogicalLayout.Valid
        || root.Children[0] != a || root.Children[2] != c
        || root.Children[1].Parent != root || !root.Children[1].LogicalLayout.Valid
        || a.Rect.X != 0.0F || root.Children[1].Rect.X != 10.0F || c.Rect.X != 50.0F {
            throw InvalidOperationException("reordered logical layouts did not match retained children")
        }
        return true
    }

    @Fact
    public func StaticPositionIgnoresInsets() -> UiTestThread.Check(check_StaticPositionIgnoresInsets)

    private func check_StaticPositionIgnoresInsets() bool {
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 100,
                .Height: 100,
                Container{Position: PositionType.Static, Left: 25, Top: 25, Width: 10, Height: 10},
                Container{Position: PositionType.Relative, Left: 25, Top: 25, Width: 10, Height: 10},
            }
        )
        Layout().Calculate(root, 100.0F, 100.0F)
        let still = root.Children[0]
        let moved = root.Children[1]
        return still.Rect.X == 0.0F && still.Rect.Y == 0.0F
        && moved.Rect.X == 25.0F && moved.Rect.Y == 35.0F
    }

    @Fact
    public func LogicalEdgesRespectDirection() -> UiTestThread.Check(check_LogicalEdgesRespectDirection)

    private func check_LogicalEdgesRespectDirection() bool {
        let ltr = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 100,
                .Height: 60,
                .FlexDirection: FlexDirection.Row,
                Container{Width: 20, Height: 10, MarginStart: 10},
            }
        )
        let rtl = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 100,
                .Height: 60,
                .Direction: Direction.RightToLeft,
                .FlexDirection: FlexDirection.Row,
                Container{Width: 20, Height: 10, MarginStart: 10},
            }
        )
        let ltrPadding = Reconciler{Res: Resolver{}}.Mount(
            Container(){.Width: 100, .Height: 60, .PaddingStart: 10, Container{Width: 20, Height: 10},}
        )
        let rtlPadding = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 100,
                .Height: 60,
                .Direction: Direction.RightToLeft,
                .PaddingStart: 10,
                .FlexDirection: FlexDirection.Row,
                Container{Width: 20, Height: 10},
            }
        )
        let ltrAbsolute = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 100,
                .Height: 60,
                Container{Width: 20, Height: 10, Position: PositionType.Absolute, Start: 10},
            }
        )
        let rtlAbsolute = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 100,
                .Height: 60,
                .Direction: Direction.RightToLeft,
                Container{Width: 20, Height: 10, Position: PositionType.Absolute, Start: 10},
            }
        )
        let layout = Layout()
        layout.Calculate(ltr, 100.0F, 60.0F)
        layout.Calculate(rtl, 100.0F, 60.0F)
        layout.Calculate(ltrPadding, 100.0F, 60.0F)
        layout.Calculate(rtlPadding, 100.0F, 60.0F)
        layout.Calculate(ltrAbsolute, 100.0F, 60.0F)
        layout.Calculate(rtlAbsolute, 100.0F, 60.0F)
        if ltr.Children[0].Rect.X != 10.0F || rtl.Children[0].Rect.X != 70.0F
        || ltrPadding.Children[0].Rect.X != 10.0F || rtlPadding.Children[0].Rect.X != 70.0F
        || ltrAbsolute.Children[0].Rect.X != 10.0F || rtlAbsolute.Children[0].Rect.X != 70.0F {
            return false
        }

        let dynamicResolver = Resolver{}
        let dynamic = Reconciler{Res: dynamicResolver}.Mount(
            Container(){
                .Width: 100,
                .Height: 60,
                .FlexDirection: FlexDirection.Row,
                Container{Width: 20, Height: 10, MarginStart: 10},
            }
        )
        layout.Calculate(dynamic, 100.0F, 60.0F)
        if dynamic.Children[0].Rect.X != 10.0F {
            return false
        }
        dynamic.BaseStyle = Style{
            Width: 100,
            Height: 60,
            Direction: Direction.RightToLeft,
            FlexDirection: FlexDirection.Row,
        }.Entries()
        dynamicResolver.Invalidate(dynamic, false)
        dynamicResolver.Flush()
        layout.Calculate(dynamic, 100.0F, 60.0F)
        return dynamic.Children[0].Rect.X == 70.0F
    }

    @Fact
    public func LayoutTransitionEnvironmentCallbackContract() -> UiTestThread.Check(
        check_LayoutTransitionEnvironmentCallbackContract
    )

    private func check_LayoutTransitionEnvironmentCallbackContract() bool {
        let width = FixtureBox[float64](50.0)
        var factories int32
        let transition = LayoutTransition{
            SimulationFactory: (from float64, to float64, velocity float64) -> {
                factories++
                return LinearTimed(1.0, from, to, Easing.Linear)
            }
        }
        let window = Window{
            Size: LayoutSize(400, 200),
            Root: SizedRootFixture(() -> Container{Width: width.Value, Height: 40, LayoutTransition: transition})
        }
        window.MetricsChanged += _ -> {
            width.Value = window.Size.Width * 0.25
        }
        try {
            window.UpdateTree()
            window.UpdateTree()
            if window.Tree!!.Rect.W != 100.0F || factories != 0 {
                return false
            }
            window.Size = LayoutSize(600, 200)
            window.UpdateTree()
            window.UpdateTree()
            if window.Tree!!.Rect.W != 150.0F || factories != 0 {
                return false
            }
            if !window.PostEnvironment(
                () -> {
                    width.Value = 180.0
                }
            ) {
                return false
            }
            window.drainPostedActions()
            window.UpdateTree()
            if window.Tree!!.Rect.W != 180.0F || factories != 0 {
                return false
            }
            if !window.Post(
                () -> {
                    width.Value = 200.0
                }
            ) {
                return false
            }
            window.drainPostedActions()
            window.UpdateTree()
            return window.Tree!!.Rect.W == 180.0F && factories == 1 && window.PaintMotionPump.Active
        } finally {
            window.Close()
        }
    }

    @Fact
    public func LayoutTransitionStyleContinuationContract() -> UiTestThread.Check(
        check_LayoutTransitionStyleContinuationContract
    )

    private func check_LayoutTransitionStyleContinuationContract() bool {
        let wide = FixtureBox[bool](false)
        let other = FixtureBox[bool](false)
        var factories int32
        let transition = LayoutTransition{
            SimulationFactory: (from float64, to float64, velocity float64) -> {
                factories++
                return LinearTimed(1.0, from, to, Easing.Linear)
            }
        }
        let cell = SizedRootFixture(
            () -> Container{
                Width: Length.Percent(100),
                Height: Length.Percent(100),
                FlexDirection: FlexDirection.Row,
                Container{
                    Width: wide.Value ? 120 : 40,
                    Height: 20,
                    FlexShrink: 0,
                    TransitionDuration: TimeSpan.FromMilliseconds(1000),
                    TransitionEasing: Easing.Linear,
                    TransitionProperties: []TransitionProperty{TransitionProperty.Width},
                    LayoutTransition: transition
                },
                Container{Width: other.Value ? 80 : 40, Height: 20, FlexShrink: 0, LayoutTransition: transition},
                Container{Width: 20, Height: 20, FlexShrink: 0, LayoutTransition: transition},
            }
        )
        let window = Window{Root: cell, Size: LayoutSize(400, 200)}
        try {
            window.UpdateTree()
            let children = window.Tree!!.Children
            wide.Value = true
            window.UpdateTree(0.25)
            if children[0].Rect.W != 40.0F || factories != 0 {
                return false
            }
            window.UpdateTree(0.25)
            if children[0].Rect.W != 60.0F || children[1].Rect.X != 60.0F || factories != 0 {
                return false
            }
            other.Value = true
            window.UpdateTree(0.25)
            if children[0].Rect.W != 80.0F || children[1].Rect.X != 80.0F
            || children[1].Rect.W != 40.0F || children[2].Rect.X != 120.0F || factories != 1 {
                return false
            }
            window.UpdateTree(0.5)
            if children[0].Rect.W != 120.0F || children[1].Rect.W != 60.0F
            || children[2].Rect.X != 180.0F || factories != 1 {
                return false
            }
            window.UpdateTree(0.5)
            return children[1].Rect.W == 80.0F && children[2].Rect.X == 200.0F && factories == 1
        } finally {
            window.Close()
        }
    }

    @Fact
    public func LayoutTransitionFailedCommitContract() -> UiTestThread.Check(check_LayoutTransitionFailedCommitContract)

    private func check_LayoutTransitionFailedCommitContract() bool {
        var expanded = false
        var fail = false
        var enabled = true
        var factories int32
        let transition = LayoutTransition{
            SimulationFactory: (from float64, to float64, velocity float64) -> {
                factories++
                return LinearTimed(1.0, from, to, Easing.Linear)
            }
        }
        let failingLayout = FailingLayoutAlgorithm(() -> fail)
        let cell = SizedRootFixture(
            () -> Container{
                Width: expanded ? 240 : 160,
                Height: 100,
                LayoutTransition: enabled ? transition : nil,
                Container{Width: Length.Percent(100), Height: Length.Percent(100), Layout: failingLayout},
            }
        )
        let window = Window{Root: cell, Size: LayoutSize(400, 200)}
        try {
            window.UpdateTree()
            expanded = true
            fail = true
            cell.RequestRebuild()
            var failed = false
            try {
                window.UpdateTree()
            } catch (error InvalidOperationException) {
                if error.Message != "Failed layout presentation" {
                    rethrow
                }
                failed = true
            }
            if !failed || factories != 0 || window.PaintMotionPump.Active {
                return false
            }
            fail = false
            window.UpdateTree()
            if window.Tree!!.Rect.W != 160.0F || factories != 1 {
                return false
            }
            window.UpdateTree(1.0)
            window.UpdateTree()
            if window.Tree!!.Rect.W != 240.0F || factories != 1 {
                return false
            }
            enabled = false
            cell.RequestRebuild()
            window.UpdateTree()
            return !window.PaintMotionPump.Active && window.Tree!!.RetainedLayoutTransition == nil
        } finally {
            window.Close()
        }
    }

    @Fact
    public func LayoutTransitionRetainedTextContract() -> UiTestThread.Check(check_LayoutTransitionRetainedTextContract)

    private func check_LayoutTransitionRetainedTextContract() bool {
        let text = "one two three four five six seven eight nine ten"
        let document = TextDocument(text)
        using let controller = TextEditorController(document)
        using let baselineController = TextEditorController(TextDocument(text))
        var factories int32
        let transition = LayoutTransition{
            SimulationFactory: (from float64, to float64, velocity float64) -> {
                factories++
                return LinearTimed(1.0, from, to, Easing.Linear)
            }
        }
        let scene = (editor TextEditorController, motion LayoutTransition?) -> Container{
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            AlignItems: AlignItems.Start,
            TextEditor{
                Controller: editor,
                Width: Length.Percent(50),
                FontSize: 16,
                TextWrap: TextWrap.Wrap,
                LayoutTransition: motion
            },
            Container{Width: 40, Height: 20, LayoutTransition: motion},
        }
        let window = Window{Root: SizedRootFixture(() -> scene(controller, transition)), Size: LayoutSize(400, 200)}
        let baseline = Window{Root: SizedRootFixture(() -> scene(baselineController, nil)), Size: LayoutSize(600, 200)}
        try {
            window.UpdateTree()
            baseline.UpdateTree()
            let oldHeight = baseline.Tree!!.Children[0].Rect.H
            document.Apply(TextChange(TextRange(document.Length, 0), "\nsecond line\nthird line"))
            window.Size = LayoutSize(600, 200)
            window.UpdateTree()
            let editor = window.Tree!!.Children[0]
            let sibling = window.Tree!!.Children[1]
            let settledY = sibling.LogicalLayout.Snapped.Y
            let roundingBias = settledY - BoxGeometry.LayoutHeight(editor)
            if editor.Rect.W != 300.0F || editor.Rect.H != oldHeight
            || sibling.Rect.Y != oldHeight + roundingBias || factories != 1 {
                throw InvalidOperationException(
                    "Retained text: ${editor.Rect.W}x${editor.Rect.H}, baseline=$oldHeight, sibling=${sibling.Rect.Y}, factories=$factories"
                )
            }
            window.UpdateTree(1.0)
            return editor.Rect.H == BoxGeometry.LayoutHeight(editor) && editor.Rect.H > oldHeight
            && sibling.Rect.Y == settledY && factories == 1
        } finally {
            baseline.Close()
            window.Close()
        }
    }

    @Fact
    public func LayoutTransitionFontPublicationContract() -> UiTestThread.Check(
        check_LayoutTransitionFontPublicationContract
    )

    private func check_LayoutTransitionFontPublicationContract() bool {
        let family = "Layout transition publication"
        let content = "Miiii Wwww 0123456789"
        using let font = FontSource.FromPath(
            family,
            Path.Combine(AppContext.BaseDirectory, "Layout", "VendSans-VariableFont_wght.ttf"),
            400,
            false
        )
        let wide = FixtureBox[bool](false)
        var publish = false
        var factories int32
        let transition = LayoutTransition{
            SimulationFactory: (from float64, to float64, velocity float64) -> {
                factories++
                return LinearTimed(1.0, from, to, Easing.Linear)
            }
        }
        let cell = SizedRootFixture(
            () -> {
                if publish {
                    publish = false
                    font.Register()
                }
                return Container{
                    Width: Length.Percent(100),
                    Height: Length.Percent(100),
                    AlignItems: AlignItems.Start,
                    Text{FontFamily: family, FontSize: 24, Content: content, LayoutTransition: transition},
                    Container{Width: wide.Value ? 100 : 50, Height: 20, LayoutTransition: transition},
                }
            }
        )
        let window = Window{Root: cell, Size: LayoutSize(400, 200)}
        var oracle Node?
        try {
            window.UpdateTree()
            let text = window.Tree!!.Children[0]
            let oldWidth = text.Rect.W
            wide.Value = true
            publish = true
            window.UpdateTree()
            if text.Rect.W != oldWidth || factories != 1 {
                return false
            }
            window.UpdateTree()
            oracle = Reconciler{Res: Resolver{}}.Mount(
                Container{
                    Width: 400,
                    Height: 200,
                    AlignItems: AlignItems.Start,
                    Text{FontFamily: family, FontSize: 24, Content: content},
                }
            )
            Layout().Calculate(oracle, 400.0F, 200.0F)
            return text.Rect.W == oracle.Children[0].Rect.W && text.Rect.W != oldWidth
            && factories == 1
        } finally {
            if let tree = oracle {
                NodeLifecycle.DisposeTree(tree)
            }
            window.Close()
        }
    }

    @Fact
    public func LayoutTransitionEnvironmentContract() -> UiTestThread.Check(check_LayoutTransitionEnvironmentContract)

    private func check_LayoutTransitionEnvironmentContract() bool {
        let cell = LayoutCauseFixtureCell()
        let window = Window{Root: cell, Size: LayoutSize(400, 200)}
        let baseline = Window{Root: LayoutCauseFixtureCell{Transitions: false}, Size: LayoutSize(400, 200)}
        try {
            window.UpdateTree()
            baseline.UpdateTree()
            let baselineTarget = baseline.Tree!!.Children[1]
            let target = window.Tree!!.Children[1]
            for frame in 0 ... 8 {
                window.Size = LayoutSize(400 + frame * 2, 200)
                window.UpdateTree(0.001)
                baseline.Size = LayoutSize(400 + frame * 2, 200)
                baseline.UpdateTree(0.001)
            }
            let before = GC.GetAllocatedBytesForCurrentThread()
            for frame in 0 ... 120 {
                window.Size = LayoutSize(400 + frame % 80 * 2, 200)
                window.UpdateTree(0.001)
                if target.Rect.W != BoxGeometry.LayoutWidth(target) {
                    return false
                }
            }
            let allocated = GC.GetAllocatedBytesForCurrentThread() - before
            let baselineStart = GC.GetAllocatedBytesForCurrentThread()
            for frame in 0 ... 120 {
                baseline.Size = LayoutSize(400 + frame % 80 * 2, 200)
                baseline.UpdateTree(0.001)
                if baselineTarget.Rect.W != BoxGeometry.LayoutWidth(baselineTarget) {
                    return false
                }
            }
            let baselineBytes = GC.GetAllocatedBytesForCurrentThread() - baselineStart
            let added = allocated - baselineBytes
            if added != 0L {
                throw InvalidOperationException("Continuous resize added $added bytes")
            }
            for frame in 0 ... 20 {
                window.UiScale = 1.0 + float64(frame % 4) * 0.25
                window.UpdateTree(0.001)
                if target.Rect.W != BoxGeometry.LayoutWidth(target) {
                    return false
                }
            }
            target.MarginLeft = 11.0F
            FlexLayoutEngine.Invalidate(target)
            window.UpdateTree()
            return cell.Simulations.Count == 0 && target.Rect.X > 0.0F
            && target.Rect.W == BoxGeometry.LayoutWidth(target) && !window.PaintMotionPump.Active
        } finally {
            baseline.Close()
            window.Close()
        }
    }

    @Fact
    public func LayoutTransitionCauseAttributionContract() -> UiTestThread.Check(
        check_LayoutTransitionCauseAttributionContract
    )

    private func check_LayoutTransitionCauseAttributionContract() bool {
        for variant in 0 ... 4 {
            let cell = LayoutCauseFixtureCell{UseSized: variant >= 2, ReadMetrics: variant % 2 == 1}
            let window = Window{Root: cell, Size: LayoutSize(400, 200)}
            try {
                window.UpdateTree()
                window.Size = LayoutSize(600, 200)
                window.UpdateTree()
                let root = cell.UseSized ? window.Tree!!.Children[0] : window.Tree!!
                let parent = root.Children[0]
                let sibling = parent.Children[1]
                let environment = root.Children[1]
                let oldWidth = parent.Rect.W
                let oldX = sibling.Rect.X
                if cell.Simulations.Count != 0 || environment.Rect.W != 300.0F {
                    return false
                }
                cell.Expanded.Value = true
                window.Size = LayoutSize(800, 200)
                window.UpdateTree()
                if parent.Rect.W != oldWidth || sibling.Rect.X != oldX
                || environment.Rect.W != 400.0F || cell.Simulations.Count != 2 {
                    throw InvalidOperationException(
                        "Mixed commit variant $variant: width=${parent.Rect.W}, x=${sibling.Rect.X}, environment=${environment.Rect.W}, simulations=${cell.Simulations.Count}"
                    )
                }
                window.UpdateTree(1.0)
                let firstWidth = cell.ReadMetrics ? 180.0F : 100.0F
                if parent.Rect.W != firstWidth + 20.0F || sibling.Rect.X != firstWidth
                || cell.Simulations.Count != 2 || window.PaintMotionPump.Active {
                    return false
                }
            } finally {
                window.Close()
            }
        }
        return true
    }

    @Fact
    public func LayoutTransitionResizeContinuityContract() -> UiTestThread.Check(
        check_LayoutTransitionResizeContinuityContract
    )

    private func check_LayoutTransitionResizeContinuityContract() bool {
        let cell = LayoutCauseFixtureCell{ReadMetrics: true}
        let window = Window{Root: cell, Size: LayoutSize(400, 200)}
        try {
            window.UpdateTree()
            let sibling = window.Tree!!.Children[0].Children[1]
            cell.Expanded.Value = true
            window.UpdateTree()
            window.UpdateTree(0.25)
            let animation = cell.Simulations[0]
            let offset = float32(animation.Position(TimeSpan.FromSeconds(0.25)))
            if MathF.Abs(sibling.Rect.X - (140.0F + offset)) > 0.001F {
                return false
            }
            window.Size = LayoutSize(600, 200)
            window.UpdateTree()
            if cell.Simulations.Count != 2 || MathF.Abs(sibling.Rect.X - (160.0F + offset)) > 0.001F {
                return false
            }
            window.UpdateTree(0.25)
            let velocity = animation.Velocity(TimeSpan.FromSeconds(0.5))
            let visual = sibling.Rect.X
            cell.Expanded.Value = false
            window.Size = LayoutSize(800, 200)
            window.UpdateTree()
            if cell.Simulations.Count != 4 || sibling.Rect.X != visual
            || Math.Abs(cell.Simulations[2].InitialVelocity - velocity) > 0.000001
            || Math.Abs(cell.Simulations[2].Position(TimeSpan.Zero) - (animation.Position(TimeSpan.FromSeconds(0.5)) + 30.0)) > 0.000001 {
                return false
            }
            window.UpdateTree(1.0)
            if sibling.Rect.X != 130.0F || window.PaintMotionPump.Active {
                return false
            }
            window.PaintMotionPump.ReducedMotion = true
            cell.Expanded.Value = true
            window.UpdateTree()
            return sibling.Rect.X == 180.0F && cell.Simulations.Count == 4 && !window.PaintMotionPump.Active
        } finally {
            window.Close()
        }
    }

    @Fact
    public func LayoutTransitionGlidesComputedPosition() -> UiTestThread.Check(
        check_LayoutTransitionGlidesComputedPosition
    )

    private func check_LayoutTransitionGlidesComputedPosition() bool {
        let pump = MotionPump()
        let reconciler = Reconciler{
            Res: Resolver{},
            Pump: pump,
            RetainedInvalidated: (effects ReconcileEffects) -> { },
        }
        var root = reconciler.Mount(layoutTransitionScene(50))
        let layout = Layout()
        layout.Calculate(root, 200.0F, 40.0F)
        let target = root.Children[1]
        if target.Rect.X != 50.0F {
            return false
        }

        root = reconciler.Diff(root, layoutTransitionScene(100))
        layout.MarkStructureDirty()
        layout.Calculate(root, 200.0F, 40.0F)
        if target.Rect.X != 50.0F {
            return false
        }
        pump.Sweep(0.05)
        layout.RefreshRects(root)
        if MathF.Abs(target.Rect.X - 75.0F) > 0.01F {
            return false
        }
        pump.Sweep(0.05)
        layout.RefreshRects(root)
        return target.Rect.X == 100.0F
    }

    @Fact
    public func LayoutTransitionDescendantsStayCentered() -> UiTestThread.Check(
        check_LayoutTransitionDescendantsStayCentered
    )

    private func check_LayoutTransitionDescendantsStayCentered() bool {
        for variant in 0 ... 5 {
            let expanded = FixtureBox[bool](false)
            var parentCalls = 0
            var childCalls = 0
            let parentMotion = LayoutTransition{
                SimulationFactory: (from float64, to float64, speed float64) -> {
                    parentCalls++
                    if variant == 0 {
                        return LayoutFixtureSimulation(from, to, speed)
                    }
                    return LayoutPlacementSpeedSimulation(from, to, 220.0)
                }
            }
            let childMotion = LayoutTransition{
                SimulationFactory: (from float64, to float64, speed float64) -> {
                    childCalls++
                    return LayoutPlacementSpeedSimulation(from, to, 85.0)
                }
            }
            let parentChanges = variant != 1
            let childChanges = variant != 2
            let window = Window{
                Size: LayoutSize(400, 200),
                Root: SizedRootFixture(
                    () -> Container{
                        Width: expanded.Value && parentChanges ? (variant == 4 ? 280.4 : 280.0) : 150.0,
                        Height: 64,
                        AlignItems: AlignItems.Center,
                        JustifyContent: JustifyContent.Center,
                        LayoutTransition: parentMotion,
                        Text{
                            Content: "Centered label",
                            Width: expanded.Value && childChanges ? (variant == 4 ? 108.2 : 108.0) : 96.0,
                            Height: 24,
                            LayoutTransition: childMotion
                        },
                    }
                )
            }
            try {
                window.UpdateTree()
                let box = window.Tree!!
                let child = box.Children[0]
                expanded.Value = true
                window.UpdateTree()
                if box.Rect.W != 150.0F || child.Rect.W != 96.0F {
                    return false
                }
                for frame in 0 ... 130 {
                    if frame == 20 {
                        let before = box.Rect
                        let childBefore = child.Rect
                        expanded.Value = false
                        window.UpdateTree()
                        if box.Rect != before || child.Rect.W != childBefore.W || child.Rect.H != childBefore.H
                        || MathF.Abs(child.Rect.X - childBefore.X) > (variant == 4 ? 0.5F : 0.0F) ||
                            child.Rect.Y != childBefore.Y {
                            return false
                        }
                    }
                    let b = box.Rect
                    let c = child.Rect
                    if c.X < b.X || c.Y < b.Y || c.X + c.W > b.X + b.W || c.Y + c.H > b.Y + b.H
                    || MathF.Abs(c.X - b.X - (b.W - c.W) * 0.5F - (variant == 4 && frame < 20 ? 0.5F : 0.0F)) > 0.001F
                    || MathF.Abs(c.Y - b.Y - (b.H - c.H) * 0.5F) > 0.001F {
                        throw InvalidOperationException("Centered variant $variant frame $frame: box $b, label $c")
                    }
                    window.UpdateTree(0.01)
                }
                if box.Rect.W != 150.0F || child.Rect.W != 96.0F || window.PaintMotionPump.Active
                || parentCalls != (parentChanges ? 2 : 0) || childCalls != (childChanges ? 2 : 0) {
                    throw InvalidOperationException(
                        "Centered variant $variant: parent factory $parentCalls, child factory $childCalls"
                    )
                }
            } finally {
                window.Close()
            }
        }
        return true
    }

    @Fact
    public func LayoutTransitionSiblingPlacementContract() -> UiTestThread.Check(
        check_LayoutTransitionSiblingPlacementContract
    )

    private func check_LayoutTransitionSiblingPlacementContract() bool {
        for animated in[]bool{false, true} {
            for transitioned in[]bool{false, true} {
                var aCalls = 0
                var bCalls = 0
                let aMotion = LayoutTransition{
                    SimulationFactory: (from float64, to float64, speed float64) -> {
                        aCalls++
                        return LayoutPlacementSpeedSimulation(from, to, 100.0)
                    }
                }
                let bMotion = LayoutTransition{
                    SimulationFactory: (from float64, to float64, speed float64) -> {
                        bCalls++
                        return LinearTimed(1.0, from, to, Easing.Linear)
                    }
                }
                let scene = (width float64) -> Container{
                    Width: 240,
                    Height: 50,
                    FlexDirection: FlexDirection.Row,
                    Gap: 7,
                    Container{Width: width, FlexShrink: 0, LayoutTransition: animated ? aMotion : nil},
                    Container{
                        Width: 25,
                        FlexShrink: 0,
                        Margin: Edges{Left: 3},
                        LayoutTransition: transitioned ? bMotion : nil
                    },
                }
                let pump = MotionPump()
                let reconciler = Reconciler{Res: Resolver{}, Pump: pump}
                let layout = Layout()
                let root = reconciler.Mount(scene(50.0))
                try {
                    layout.Calculate(root, 240.0F, 50.0F)
                    reconciler.Diff(root, scene(100.0))
                    layout.Calculate(root, 240.0F, 50.0F)
                    let a = root.Children[0]
                    let b = root.Children[1]
                    let generation = root.LogicalLayout.Generation
                    for frame in 0 ... 21 {
                        let elapsed = float32(frame) * 0.05F
                        let width = animated ? MathF.Min(100.0F, 50.0F + elapsed * 100.0F) : 100.0F
                        let residual = !animated && transitioned ? -50.0F * MathF.Max(0.0F, 1.0F - elapsed) : 0.0F
                        if MathF.Abs(a.Rect.W - width) > 0.001F || MathF.Abs(
                            b.Rect.X - a.Rect.X - a.Rect.W - 10.0F - residual
                        ) > 0.001F
                        || root.LogicalLayout.Generation != generation {
                            throw InvalidOperationException(
                                "Animated A=$animated, transitioned B=$transitioned frame $frame: A ${a.Rect}, B ${b.Rect}"
                            )
                        }
                        pump.Sweep(0.05)
                        layout.RefreshRects(root)
                    }
                    if aCalls != (animated ? 1 : 0) || bCalls != (!animated && transitioned ? 1 : 0) || pump.Active {
                        return false
                    }
                } finally {
                    NodeLifecycle.DisposeTree(root)
                }
            }
        }
        return true
    }

    @Fact
    public func LayoutTransitionFlexPlacementContract() -> UiTestThread.Check(
        check_LayoutTransitionFlexPlacementContract
    )

    private func check_LayoutTransitionFlexPlacementContract() bool {
        for flex in[]FlexDirection{
            FlexDirection.Row,
            FlexDirection.RowReverse,
            FlexDirection.Column,
            FlexDirection.ColumnReverse
        } {
            for direction in[]Direction{Direction.LeftToRight, Direction.RightToLeft} {
                for justify in[]JustifyContent{
                    JustifyContent.Start,
                    JustifyContent.Center,
                    JustifyContent.End,
                    JustifyContent.SpaceBetween,
                    JustifyContent.SpaceAround,
                    JustifyContent.SpaceEvenly
                } {
                    for auto in[]bool{false, true} {
                        let transition = LayoutTransition(TimeSpan.FromMilliseconds(1000.0), Easing.Linear)
                        let scene = (width float64, height float64, motion LayoutTransition?) -> Container{
                            Width: width,
                            Height: height,
                            Direction: direction,
                            FlexDirection: flex,
                            JustifyContent: justify,
                            AlignItems: AlignItems.Center,
                            Gap: 7,
                            Padding: Edges{Left: 11, Right: 17, Top: 5, Bottom: 9},
                            BorderWidth: 3,
                            LayoutTransition: motion,
                            Container{
                                Width: 30,
                                Height: 22,
                                AlignSelf: justify == JustifyContent.SpaceEvenly ? AlignSelf.Baseline : AlignSelf.End,
                                FlexShrink: 0,
                                Margin: Edges{Left: auto ? Length{} : Length.Px(4.0), Top: 6}
                            },
                            Container{Width: 27, Height: 18, FlexShrink: 0, Margin: Edges{Right: 8, Bottom: 2}},
                            Container{Width: 24, Height: 17, Position: PositionType.Absolute, Right: 9, Bottom: 13},
                        }
                        let pump = MotionPump()
                        let reconciler = Reconciler{Res: Resolver{}, Pump: pump}
                        let layout = Layout()
                        let control = Layout()
                        layout.SetPixelDensity(0.0F)
                        control.SetPixelDensity(0.0F)
                        let root = reconciler.Mount(scene(150.0, 100.0, transition))
                        let reference = reconciler.Mount(scene(150.0, 100.0, nil))
                        try {
                            if auto {
                                root.Children[0].MarginLeft = NodeLength{Unit: LengthUnit.Auto}
                                reference.Children[0].MarginLeft = NodeLength{Unit: LengthUnit.Auto}
                            }
                            layout.Calculate(root, 500.0F, 300.0F)
                            control.Calculate(reference, 500.0F, 300.0F)
                            reconciler.Diff(root, scene(270.0, 180.0, transition))
                            if auto {
                                root.Children[0].MarginLeft = NodeLength{Unit: LengthUnit.Auto}
                                FlexLayoutEngine.Invalidate(root.Children[0])
                            }
                            layout.Calculate(root, 500.0F, 300.0F)
                            for sample in 0 ... 5 {
                                let expectedW = float32(150 + sample * 30)
                                let expectedH = float32(100 + sample * 20)
                                reconciler.Diff(reference, scene(float64(expectedW), float64(expectedH), nil))
                                if auto {
                                    reference.Children[0].MarginLeft = NodeLength{Unit: LengthUnit.Auto}
                                    FlexLayoutEngine.Invalidate(reference.Children[0])
                                }
                                control.Calculate(reference, 500.0F, 300.0F)
                                if root.Rect.W != expectedW || root.Rect.H != expectedH {
                                    return false
                                }
                                for index in 0 ... reference.Children.Count {
                                    let actual = root.Children[index].Rect
                                    let expected = reference.Children[index].Rect
                                    if MathF.Abs(actual.X - expected.X) > 0.001F || MathF.Abs(
                                        actual.Y - expected.Y
                                    ) > 0.001F {
                                        throw InvalidOperationException(
                                            "$flex $direction $justify auto=$auto, sample $sample child $index: actual $actual, expected $expected"
                                        )
                                    }
                                }
                                pump.Sweep(0.25)
                                layout.RefreshRects(root)
                            }
                        } finally {
                            NodeLifecycle.DisposeTree(root)
                            NodeLifecycle.DisposeTree(reference)
                        }
                    }
                }
            }
        }
        return true
    }

    @Fact
    public func LayoutTransitionWrappedPlacementContract() -> UiTestThread.Check(
        check_LayoutTransitionWrappedPlacementContract
    )

    private func check_LayoutTransitionWrappedPlacementContract() bool {
        for wrap in[]FlexWrap{FlexWrap.NoWrap, FlexWrap.Wrap} {
            let motion = LayoutTransition(TimeSpan.FromMilliseconds(1000.0), Easing.Linear)
            let scene = (width float64, height float64) -> Container{
                Width: width,
                Height: height,
                FlexDirection: FlexDirection.Row,
                FlexWrap: wrap,
                Padding: Edges{Top: 4},
                AlignItems: AlignItems.Stretch,
                LayoutTransition: motion,
                Container{Width: 70, Height: 20, FlexShrink: 0},
                Container{Width: 70, FlexShrink: 0},
            }
            let pump = MotionPump()
            let reconciler = Reconciler{Res: Resolver{}, Pump: pump}
            let layout = Layout()
            let root = reconciler.Mount(scene(100.0, 50.0))
            try {
                layout.Calculate(root, 250.0F, 180.0F)
                let child = root.Children[1]
                if child.Rect.X != (wrap == FlexWrap.Wrap ? 0.0F : 70.0F) {
                    return false
                }
                reconciler.Diff(root, scene(180.0, 90.0))
                layout.Calculate(root, 250.0F, 180.0F)
                let final = child.Rect
                if final.X != 70.0F || final.Y != 4.0F || (wrap == FlexWrap.NoWrap && final.H != 86.0F) {
                    return false
                }
                for sample in 0 ... 5 {
                    if child.Rect != final || root.Rect.W != float32(100 + sample * 20) {
                        return false
                    }
                    pump.Sweep(0.25)
                    layout.RefreshRects(root)
                }
            } finally {
                NodeLifecycle.DisposeTree(root)
            }
        }
        return true
    }

    @Fact
    public func LayoutTransitionPlacementResizeAllocationContract() -> UiTestThread.Check(
        check_LayoutTransitionPlacementResizeAllocationContract
    )

    private func check_LayoutTransitionPlacementResizeAllocationContract() bool {
        var baselineBytes = 0L
        for animated in[]bool{false, true} {
            let expanded = FixtureBox[bool](false)
            let transition = LayoutTransition(TimeSpan.FromMilliseconds(1000.0), Easing.Linear)
            let window = Window{
                Size: LayoutSize(400, 200),
                Root: SizedRootFixture(
                    () -> Container{
                        Width: Length.Percent(100),
                        Height: Length.Percent(100),
                        AlignItems: AlignItems.End,
                        Container{
                            Width: expanded.Value ? 280 : 150,
                            Height: 56,
                            JustifyContent: JustifyContent.Center,
                            AlignItems: AlignItems.Center,
                            LayoutTransition: animated ? transition : nil,
                            Container{Width: 56, Height: 20}
                        },
                    }
                )
            }
            try {
                window.UpdateTree()
                expanded.Value = true
                window.UpdateTree()
                for frame in 0 ... 32 {
                    window.Size = LayoutSize(400 + frame, 200)
                    window.UpdateTree(0.001)
                }
                let box = window.Tree!!.Children[0]
                let child = box.Children[0]
                let before = GC.GetAllocatedBytesForCurrentThread()
                for frame in 0 ... 120 {
                    window.Size = LayoutSize(400 + frame % 80, 200)
                    window.UpdateTree(0.001)
                    if MathF.Abs(child.Rect.X - box.Rect.X - (box.Rect.W - child.Rect.W) * 0.5F) > 0.001F {
                        return false
                    }
                }
                let bytes = GC.GetAllocatedBytesForCurrentThread() - before
                if !animated {
                    baselineBytes = bytes
                } else {
                    if bytes != baselineBytes || !window.PaintMotionPump.Active {
                        return false
                    }
                }
            } finally {
                window.Close()
            }
        }
        return true
    }

    @Fact
    public func LayoutTransitionInterpolatesWrappingBounds() -> UiTestThread.Check(
        check_LayoutTransitionInterpolatesWrappingBounds
    )

    private func check_LayoutTransitionInterpolatesWrappingBounds() bool {
        let pump = MotionPump()
        let reconciler = Reconciler{Res: Resolver{}, Pump: pump}
        let layout = Layout()
        var root = reconciler.Mount(layoutWrappingScene(false))
        try {
            layout.Calculate(root, 300.0F, 260.0F)
            let card = root.Children[1]
            let start = card.Rect
            root = reconciler.Diff(root, layoutWrappingScene(true))
            layout.MarkStructureDirty()
            layout.Calculate(root, 300.0F, 260.0F)
            let label = card.Children[0]
            let text = TextLayouts.For(label, BoxGeometry.ContentWidth(label))
            let labelWidth = label.Rect.W
            let labelHeight = label.Rect.H
            var previous = start.W
            for frame in 0 ... 21 {
                let rect = card.Rect
                let progress = float32(frame) / 20.0F
                if rect.X < 10.0F || rect.Y < 10.0F || rect.X + rect.W > 290.001F
                || rect.Y + rect.H > 250.001F || rect.W < previous
                || MathF.Abs(rect.W - (140.0F + 120.0F * progress)) > 0.01F
                || MathF.Abs(rect.H - (50.0F + 50.0F * progress)) > 0.01F {
                    throw InvalidOperationException(
                        "Wrapping bounds at frame $frame: ${rect.X},${rect.Y},${rect.W},${rect.H}"
                    )
                }
                if label.Rect.W != labelWidth || label.Rect.H != labelHeight
                || label.Rect.X != rect.X + 10.0F || label.Rect.Y != rect.Y + 10.0F
                || !Object.ReferenceEquals(text, TextLayouts.For(label, BoxGeometry.ContentWidth(label)))
                || label.HasVisualTransform || card.HasVisualTransform {
                    throw InvalidOperationException("Wrapping text geometry changed at frame $frame")
                }
                if GooTestInternals.hitTopmost(root, rect.X + rect.W * 0.5F, rect.Y + rect.H - 5.0F) != card
                || GooTestInternals.hitTopmost(root, rect.X + rect.W + 1.0F, rect.Y + rect.H * 0.5F) == card
                || GooTestInternals.hitTopmost(root, rect.X + rect.W + 1.0F, label.Rect.Y + 5.0F) == label {
                    throw InvalidOperationException("Wrapping hit bounds differ at frame $frame")
                }
                let radius = BoxGeometry.Radius(card.BorderRadius, card.BorderRadius, rect.W, rect.H)
                if radius != 20.0F || BoxGeometry.ContainsRounded(card, rect.X + 2.0F, rect.Y + 2.0F)
                || !BoxGeometry.ContainsRounded(card, rect.X + 6.0F, rect.Y + 6.0F) {
                    throw InvalidOperationException("Wrapping radius differs at frame $frame")
                }
                previous = rect.W
                if frame < 20 {
                    pump.Sweep(0.005)
                    layout.RefreshRects(root)
                }
            }
            if pump.Active || card.Rect.X != 10.0F || card.Rect.Y != 70.0F {
                throw InvalidOperationException("Wrapping transition did not settle: ${card.Rect.X},${card.Rect.Y}")
            }
            root = reconciler.Diff(root, layoutWrappingScene(false))
            layout.MarkStructureDirty()
            layout.Calculate(root, 300.0F, 260.0F)
            pump.Sweep(0.001)
            layout.RefreshRects(root)
            let allocated = GC.GetAllocatedBytesForCurrentThread()
            for frame in 0 ... 50 {
                pump.Sweep(0.001)
                layout.RefreshRects(root)
            }
            let bytes = GC.GetAllocatedBytesForCurrentThread() - allocated
            if bytes != 0L {
                throw InvalidOperationException("Wrapping transition allocated $bytes bytes")
            }
            pump.ReducedMotion = true
            pump.Sweep(0.0)
            layout.RefreshRects(root)
            return !pump.Active && card.Rect.X == start.X && card.Rect.Y == start.Y
            && card.Rect.W == start.W && card.Rect.H == start.H
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func LayoutTransitionRespectsInterpolatedOverflow() -> UiTestThread.Check(
        check_LayoutTransitionRespectsInterpolatedOverflow
    )

    private func check_LayoutTransitionRespectsInterpolatedOverflow() bool {
        for overflow in[]Overflow{Overflow.Hidden, Overflow.Scroll, Overflow.Visible} {
            let pump = MotionPump()
            let reconciler = Reconciler{Res: Resolver{}, Pump: pump}
            let layout = Layout()
            var root = reconciler.Mount(layoutWrappingScene(false, overflow: overflow))
            let compiler = VulkanSceneCompiler(64)
            try {
                layout.Calculate(root, 300.0F, 260.0F)
                compiler.Compile(root, Color.Transparent, 300.0F, 260.0F)
                root = reconciler.Diff(root, layoutWrappingScene(true, overflow: overflow))
                layout.MarkStructureDirty()
                layout.Calculate(root, 300.0F, 260.0F)
                let card = root.Children[1]
                let label = card.Children[0]
                label.BackgroundColor = Color.Rgb(255, 0, 0)
                let clipped = overflow != Overflow.Visible
                for sample in 1 ... 4 {
                    pump.Sweep(0.025)
                    layout.RefreshRects(root)
                    compiler.Compile(root, Color.Transparent, 300.0F, 260.0F)
                    let rect = card.Rect
                    if MathF.Abs(rect.W - (140.0F + 30.0F * float32(sample))) > 0.01F
                    || label.Rect.W != 240.0F {
                        throw InvalidOperationException(
                            "Overflow $overflow sample $sample: box ${rect.W}, label ${label.Rect.W}"
                        )
                    }
                    let frame = compiler.Frame
                    if clipped {
                        if frame.RectClipCount == 0 || frame.ClipMaskCount != 1 {
                            throw InvalidOperationException(
                                "Overflow $overflow: rects ${frame.RectClipCount}, masks ${frame.ClipMaskCount}"
                            )
                        }
                        let clip = frame.RectClips[0].Bounds
                        let mask = frame.ClipMasks[0]
                        if clip.X != rect.X + 2.0F || clip.Y != rect.Y + 2.0F
                        || clip.Width != rect.W - 4.0F || clip.Height != rect.H - 4.0F
                        || mask.Bounds.X != clip.X || mask.Bounds.Y != clip.Y
                        || mask.Bounds.Width != clip.Width || mask.Bounds.Height != clip.Height
                        || mask.ScaleX != clip.Width || mask.ScaleY != clip.Height {
                            throw InvalidOperationException(
                                "Overflow $overflow sample $sample: clip ${clip.X},${clip.Y},"
                                + "${clip.Width},${clip.Height}, mask ${mask.Bounds.Width},${mask.Bounds.Height},"
                                + " scale ${mask.ScaleX},${mask.ScaleY}"
                            )
                        }
                    } else if frame.RectClipCount != 0 || frame.ClipMaskCount != 0 {
                        throw InvalidOperationException("Visible overflow gained a clip")
                    }
                    var painted = false
                    var clipDepth = 0
                    var rounded = false
                    for index in 0 ... frame.DrawRefCount {
                        let draw = frame.DrawRefs[index]
                        if draw.Kind == SceneDrawKind.RectClipBegin {
                            clipDepth++
                            continue
                        }
                        if draw.Kind == SceneDrawKind.RectClipEnd {
                            clipDepth--
                            continue
                        }
                        if draw.Kind == SceneDrawKind.LayerEnd {
                            rounded = draw.ClipChainId != 0
                            continue
                        }
                        if draw.Kind != SceneDrawKind.SolidBox {
                            continue
                        }
                        let box = frame.SolidBoxes[draw.Index]
                        if box.Color != label.BackgroundColor.ToPackedRgba() {
                            continue
                        }
                        if box.Bounds.X != label.Rect.X || box.Bounds.Y != label.Rect.Y
                        || box.Bounds.Width != label.Rect.W || (clipDepth > 0) != clipped {
                            throw InvalidOperationException(
                                "Overflow $overflow: child ${box.Bounds.Width}, depth $clipDepth"
                            )
                        }
                        painted = true
                    }
                    let outside = GooTestInternals.hitTopmost(
                        root,
                        rect.X + rect.W + 1.0F,
                        label.Rect.Y + 5.0F
                    ) == label
                    if !painted || rounded != clipped || clipDepth != 0 || outside == clipped {
                        throw InvalidOperationException(
                            "Overflow $overflow: painted $painted, rounded $rounded,"
                            + " depth $clipDepth, outside $outside"
                        )
                    }
                }
                let allocated = GC.GetAllocatedBytesForCurrentThread()
                for frame in 0 ... 50 {
                    pump.Sweep(0.0001)
                    layout.RefreshRects(root)
                }
                let bytes = GC.GetAllocatedBytesForCurrentThread() - allocated
                if bytes != 0L {
                    throw InvalidOperationException("Overflow transition allocated $bytes bytes")
                }
            } finally {
                NodeLifecycle.DisposeTree(root)
            }
        }
        return true
    }

    @Fact
    public func LayoutTransitionBoundsReachMetricsAndAccessibility() -> UiTestThread.Check(
        check_LayoutTransitionBoundsReachMetricsAndAccessibility
    )

    private func check_LayoutTransitionBoundsReachMetricsAndAccessibility() bool {
        var wide = false
        let handle = ElementHandle()
        let cell = SizedRootFixture(() -> layoutWrappingScene(wide, handle))
        let window = Window{Root: cell, Size: LayoutSize(300, 260)}
        let adapter = AccessibilityTestAdapter()
        window.AccessibilityAdapter = adapter
        try {
            window.UpdateTree()
            wide = true
            cell.RequestRebuild()
            window.UpdateTree()
            window.UpdateTree(0.05)
            let card = window.Tree!!.Children[1]
            let bounds = handle.BorderBox
            guard let semantic = adapter.Tree?.Root else {
                return false
            }
            if MathF.Abs(card.Rect.W - 200.0F) > 0.01F
            || bounds.X != float64(card.Rect.X) || bounds.Y != float64(card.Rect.Y)
            || bounds.Width != float64(card.Rect.W) || bounds.Height != float64(card.Rect.H)
            || semantic.Bounds != bounds || semantic.Children[0].Bounds.Width != float64(card.Children[0].Rect.W) {
                throw InvalidOperationException(
                    "Visual width=${card.Rect.W}, metrics=$bounds, accessibility=${semantic.Bounds}"
                )
            }
            return true
        } finally {
            window.Close()
        }
    }

    @Fact
    public func LayoutTransitionSettlesInsideSized() -> UiTestThread.Check(check_LayoutTransitionSettlesInsideSized)

    private func check_LayoutTransitionSettlesInsideSized() bool {
        let scene = (columns int32, duration float64) -> {
            let grid = Container{
                Width: 680,
                Height: 680,
                FlexDirection: FlexDirection.Row,
                FlexWrap: FlexWrap.Wrap,
                Gap: 16
            }
            for index in 0 ... 16 {
                grid.Add(
                    Container{
                        Key: "tile-$index",
                        Width: (696.0 / columns) - 16.0,
                        Height: 100,
                        FlexShrink: 0,
                        LayoutTransition: LayoutTransition(TimeSpan.FromMilliseconds(duration), Easing.Linear)
                    }
                )
            }
            return Container{Width: 680, Height: 680, grid}
        }
        let pump = MotionPump()
        let reconciler = Reconciler{Res: Resolver{}, Pump: pump, RetainedInvalidated: (effects ReconcileEffects) -> { }}
        let layout = Layout()
        var root = reconciler.Mount(scene(4, 100))
        layout.Calculate(root, 680.0F, 680.0F)
        let tiles = root.Children[0].Children
        let last = tiles[15]
        let oldRect = last.Rect

        root = reconciler.Diff(root, scene(8, 100))
        layout.MarkStructureDirty()
        layout.Calculate(root, 680.0F, 680.0F)
        if !pump.Active || tiles[15] != last || last.Rect.X != oldRect.X || last.Rect.Y != oldRect.Y {
            return false
        }
        for frame in 0 ... 2 {
            pump.Sweep(0.05)
            layout.RefreshRects(root)
        }
        if pump.Active {
            return false
        }

        let truthReconciler = Reconciler{Res: Resolver{}}
        let truth = truthReconciler.Mount(scene(8, 0))
        let truthLayout = Layout()
        truthLayout.Calculate(truth, 680.0F, 680.0F)
        for index in 0 ... tiles.Count {
            let actual = tiles[index].Rect
            let expected = truth.Children[0].Children[index].Rect
            if actual.X != expected.X || actual.Y != expected.Y || actual.W != expected.W || actual.H != expected.H {
                return false
            }
        }
        return true
    }

    @Fact
    public func LayoutTransitionRetargetsWithVelocity() -> UiTestThread.Check(
        check_LayoutTransitionRetargetsWithVelocity
    )

    private func check_LayoutTransitionRetargetsWithVelocity() bool {
        let simulations = List[LayoutFixtureSimulation]()
        let factory(float64, float64, float64) -> Simulation = (from float64, to float64, velocity float64) -> {
            let simulation = LayoutFixtureSimulation(from, to, velocity)
            simulations.Add(simulation)
            return simulation
        }
        let transition = LayoutTransition{Duration: TimeSpan.FromMilliseconds(100.0), Easing: Easing.Linear, SimulationFactory: factory,}
        let pump = MotionPump()
        let reconciler = Reconciler{
            Res: Resolver{},
            Pump: pump,
            RetainedInvalidated: (effects ReconcileEffects) -> { },
        }
        var root = reconciler.Mount(layoutSimulationScene(20.0, 30.0, transition))
        let layout = Layout()
        layout.Calculate(root, 200.0F, 200.0F)
        let target = root.Children[0]
        if target.Rect.X != 20.0F || target.Rect.Y != 30.0F {
            return false
        }

        root = reconciler.Diff(root, layoutSimulationScene(100.0, 120.0, transition))
        layout.MarkStructureDirty()
        layout.Calculate(root, 200.0F, 200.0F)
        if simulations.Count != 4 || target.Rect.X != 20.0F || target.Rect.Y != 30.0F
        || target.Rect.W != 20.0F || target.Rect.H != 30.0F {
            return false
        }
        pump.Sweep(0.25)
        layout.RefreshRects(root)
        let firstX = target.Rect.X
        let firstY = target.Rect.Y
        let velocityX = simulations[0].Velocity(TimeSpan.FromSeconds(0.25))
        let velocityY = simulations[1].Velocity(TimeSpan.FromSeconds(0.25))

        root = reconciler.Diff(root, layoutSimulationScene(150.0, 40.0, transition))
        layout.MarkStructureDirty()
        layout.Calculate(root, 200.0F, 200.0F)
        if simulations.Count != 8 || MathF.Abs(target.Rect.X - firstX) > 0.001F
        || MathF.Abs(target.Rect.Y - firstY) > 0.001F
        || target.Rect.W != target.Rect.X || target.Rect.H != target.Rect.Y
        || Math.Abs(simulations[4].InitialVelocity - velocityX) > 0.000001
        || Math.Abs(simulations[5].InitialVelocity - velocityY) > 0.000001
        || simulations[6].InitialVelocity != simulations[4].InitialVelocity
        || simulations[7].InitialVelocity != simulations[5].InitialVelocity {
            return false
        }

        pump.Sweep(0.1)
        layout.RefreshRects(root)
        let secondX = target.Rect.X
        let secondY = target.Rect.Y
        let secondVelocityX = simulations[4].Velocity(TimeSpan.FromSeconds(0.1))
        let secondVelocityY = simulations[5].Velocity(TimeSpan.FromSeconds(0.1))
        root = reconciler.Diff(root, layoutSimulationScene(70.0, 80.0, transition))
        layout.MarkStructureDirty()
        layout.Calculate(root, 200.0F, 200.0F)
        if simulations.Count != 12 || MathF.Abs(target.Rect.X - secondX) > 0.001F
        || MathF.Abs(target.Rect.Y - secondY) > 0.001F
        || target.Rect.W != target.Rect.X || target.Rect.H != target.Rect.Y
        || Math.Abs(simulations[8].InitialVelocity - secondVelocityX) > 0.000001
        || Math.Abs(simulations[9].InitialVelocity - secondVelocityY) > 0.000001
        || simulations[10].InitialVelocity != simulations[8].InitialVelocity
        || simulations[11].InitialVelocity != simulations[9].InitialVelocity {
            return false
        }

        pump.ReducedMotion = true
        pump.Sweep(0.01)
        layout.RefreshRects(root)
        if pump.Active || target.Rect.X != 70.0F || target.Rect.Y != 80.0F
        || target.Rect.W != 70.0F || target.Rect.H != 80.0F {
            return false
        }
        pump.ReducedMotion = false
        root = reconciler.Diff(root, layoutSimulationScene(90.0, 100.0, transition))
        layout.MarkStructureDirty()
        layout.Calculate(root, 200.0F, 200.0F)
        if !pump.Active {
            return false
        }
        LayoutTransitions.Dispose(target)
        layout.RefreshRects(root)
        return !pump.Active && target.Rect.X == 90.0F && target.Rect.Y == 100.0F
        && target.Rect.W == 90.0F && target.Rect.H == 100.0F
    }

    @Fact
    public func LongParagraphWrapResolvesScriptsOnce() -> UiTestThread.Check(check_LongParagraphWrapResolvesScriptsOnce)

    private func check_LongParagraphWrapResolvesScriptsOnce() bool {
        let words = StringBuilder("Wrapped:")
        for i in 0 ... 1500 {
            words.Append(" word").Append(i)
        }
        let resolver = Resolver{}
        let n = Reconciler{Res: resolver}.Mount(
            Text{
                Content: "Unbroken:" + String('x', 6000) + " " + words.ToString() +
                    " \u65E5\u672C\u8A9E \u05E2\u05D1\u05E8\u05D9\u05EA",
            }
        )
        resolver.FlushEffects()
        let layout = TextLayouts.For(n, 300.0F)
        var covered = 0
        for line in layout.Lines {
            covered += line.Content.Length
        }
        return layout.Lines.Count > 100 && covered == n.Content.Length
    }

    @Fact
    public func WrappedMeasurementsMatchShapedLineWidths() -> UiTestThread.Check(
        check_WrappedMeasurementsMatchShapedLineWidths
    )

    private func check_WrappedMeasurementsMatchShapedLineWidths() bool {
        for text in[]string{
            "",
            "office cafe\u0301",
            "\u05D0\u05D1\u05D2 abc \u0633\u0644\u0627\u0645",
            "\u65E5\u672C\u8A9E \uD83D\uDE00 text",
            "a\uD83D b\uDE00"
        } {
            for direction in 0 ... 3 {
                for spacing in[]float32{-2.0F, 0.0F, 1.5F} {
                    let resolver = Resolver{}
                    let n = Reconciler{Res: resolver}.Mount(
                        Text{
                            Content: text,
                            FontSize: 16,
                            Direction: direction == 0 ? Direction.Auto : direction == 1 ? Direction.LeftToRight : Direction.RightToLeft,
                            LetterSpacing: float64(spacing),
                        }
                    )
                    let paragraph = TextAnalyses.For(n).First
                    let starts = UnicodeGraphemes.Starts(text)
                    for i in 0 ... starts.Length {
                        for j in i + 1 ... starts.Length + 1 {
                            let end = j < starts.Length ? starts[j] : text.Length
                            using let shape = TextLineShaper.Base(paragraph, starts[i], end)
                            if TextFlow.MeasureBase(paragraph, starts[i], end) != shape.Width {
                                return false
                            }
                        }
                    }
                    let layout = TextLayouts.For(n, 40.0F)
                    var covered = 0
                    for line in layout.Lines {
                        covered += line.Content.Length
                    }
                    NodeLifecycle.DisposeTree(n)
                    if covered != text.Length {
                        return false
                    }
                }
            }
        }
        return true
    }

    @Fact
    public func IdenticalTextLayoutsSurviveSiblingRetirement() -> UiTestThread.Check(
        check_IdenticalTextLayoutsSurviveSiblingRetirement
    )

    private func check_IdenticalTextLayoutsSurviveSiblingRetirement() bool {
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        var root = reconciler.Mount(
            Container(){
                Text{Key: "a", Content: "Shared wrapped text layout"},
                Text{Key: "b", Content: "Shared wrapped text layout"},
            }
        )
        resolver.FlushEffects()
        let first = TextLayouts.For(root.Children[0], 100.0F)
        let second = TextLayouts.For(root.Children[1], 100.0F)
        if !Object.ReferenceEquals(first, second) {
            return false
        }
        root = reconciler.Diff(root, Container(){Text{Key: "b", Content: "Shared wrapped text layout"},})
        resolver.FlushEffects()
        let evictPad = StringBuilder(48000)
        for w in 0 ... 450 {
            evictPad.Append(
                "evictword_0123456789_0123456789_0123456789_0123456789_0123456789_0123456789_0123456789_0123456789 "
            )
        }
        let padSuffix = evictPad.ToString()
        for i in 0 ... 42 {
            let n = reconciler.Mount(Text{Content: "Evict " + i.ToString() + " " + padSuffix})
            TextLayouts.For(n, 650.0F)
            TextLayouts.Dispose(n)
        }
        let retained = TextLayouts.For(root.Children[0], 100.0F)
        if !Object.ReferenceEquals(second, retained) {
            return false
        }
        if retained.References != 1 {
            return false
        }
        return retained.Width > 0.0F && retained.Lines.Count > 1
    }

    @Fact
    public func HiddenScrollLayoutsClearGeometry() -> UiTestThread.Check(check_HiddenScrollLayoutsClearGeometry)

    private func check_HiddenScrollLayoutsClearGeometry() bool {
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 100,
                Height: 100,
                Container{
                    Width: 100,
                    Height: 100,
                    OverflowY: Overflow.Scroll,
                    Container{Width: 100, Height: 300, FlexShrink: 0},
                },
            }
        )
        let layout = Layout()
        layout.Calculate(root, 100.0F, 100.0F)
        let scroll = root.Children[0]
        ScrollState.To(scroll, 0.0F, 150.0F, true)
        layout.RefreshRects(root)
        if scroll.ScrollY != 150.0F {
            return false
        }
        scroll.Display = Display.None
        FlexLayoutEngine.Invalidate(scroll)
        layout.MarkStructureDirty()
        layout.Calculate(root, 100.0F, 100.0F)
        return scroll.ScrollY == 0.0F && scroll.ScrollTargetY == 0.0F
        && scroll.Children[0].Rect.W == 0.0F && scroll.Children[0].Rect.H == 0.0F
        && !ScrollState.HasDemand(scroll)
    }

    @Fact
    public func PixelSnappingPreservesScrollExtent() -> UiTestThread.Check(check_PixelSnappingPreservesScrollExtent)

    private func check_PixelSnappingPreservesScrollExtent() bool {
        for density in[]float32{1.0F, 1.25F, 1.5F} {
            let root = Reconciler{Res: Resolver{}}.Mount(
                Container{
                    Width: 960,
                    Height: 640,
                    Container{
                        Position: PositionType.Absolute,
                        Left: 447.25,
                        Top: 295.25,
                        Width: 476,
                        Height: 28,
                        FlexDirection: FlexDirection.Row,
                        Gap: 2,
                        OverflowX: Overflow.Scroll,
                        Container{FlexGrow: 1, FlexBasis: 0, MinWidth: 0},
                        Container{FlexGrow: 1, FlexBasis: 0, MinWidth: 0},
                    },
                }
            )
            let layout = Layout()
            layout.SetPixelDensity(density)
            layout.Calculate(root, 960.0F, 640.0F)
            let tabs = root.Children[0]
            if GooTestInternals.maxScrollX(tabs) != 0.0F {
                throw InvalidOperationException(
                    "density=${density}, content=${tabs.ContentW}, viewport=${GooTestInternals.scrollViewportWidth(tabs)}"
                )
            }
        }
        return true
    }

    @Fact
    public func CustomLayoutScrollExtentExcludesInsets() -> UiTestThread.Check(
        check_CustomLayoutScrollExtentExcludesInsets
    )

    private func check_CustomLayoutScrollExtentExcludesInsets() bool {
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 200,
                Height: 200,
                Container{
                    Layout: LayoutMeasurementFixtureAlgorithm(),
                    Width: 100,
                    Height: 100,
                    Padding: 10,
                    OverflowY: Overflow.Scroll,
                    Container{},
                },
            }
        )

        Layout().Calculate(root, 200.0F, 200.0F)

        let scroller = root.Children[0]
        if scroller.ContentH != 80.0F {
            throw InvalidOperationException(
                "content=${scroller.ContentH}, viewport=${GooTestInternals.scrollViewportHeight(scroller)}"
            )
        }

        return true
    }

    @Fact
    public func ScrollEndShowsFractionalContentEnd() -> UiTestThread.Check(check_ScrollEndShowsFractionalContentEnd)

    private func check_ScrollEndShowsFractionalContentEnd() bool {
        for density in[]float32{1.0F, 1.25F, 1.5F} {
            let root = Reconciler{Res: Resolver{}}.Mount(
                Container{Width: 200, Height: 300, Container{Height: 100, OverflowY: Overflow.Scroll},}
            )
            let layout = Layout()
            layout.SetPixelDensity(density)
            layout.Calculate(root, 200.0F, 300.0F)
            let scroller = root.Children[0]
            for i in 0 ... 20 {
                let content = 250.0F + float32(i) * 0.05F
                ScrollState.SetExtent(scroller, 200.0F, content)
                ScrollState.To(scroller, 0.0F, 100000.0F, true)
                let end = content - GooTestInternals.scrollViewportHeight(scroller)
                let painted = TransformGeometry.ScrollOffset(
                    scroller,
                    TransformGeometry.WindowMatrix(scroller),
                    scroller.ScrollX,
                    scroller.ScrollY
                )
                    .Y
                if painted < end - 0.0001F || painted > end + 1.0F / density {
                    throw InvalidOperationException("density=${density}, end=${end}, painted=${painted}")
                }
            }
        }
        return true
    }

    @Fact
    public func ContentSizingFollowsCurrentCachedLayoutPass() -> UiTestThread.Check(
        check_ContentSizingFollowsCurrentCachedLayoutPass
    )

    private func check_ContentSizingFollowsCurrentCachedLayoutPass() bool {
        for absolute in[]bool{true, false} {
            let root = Reconciler{Res: Resolver{}}.Mount(
                Container{
                    Width: 400,
                    Height: 100,
                    Padding: Edges{Top: 16},
                    Container{
                        Position: absolute ? PositionType.Absolute : PositionType.Relative,
                        Top: absolute ? 16 : 0,
                        Width: 108,
                        FlexDirection: FlexDirection.Row,
                        Overflow: Overflow.Hidden,
                        Text{Content: "gjpqy ÁÉ", FontSize: 12, LineHeight: 1.2, TextWrap: TextWrap.NoWrap}
                    }
                }
            )
            try {
                let layout = Layout()
                let parent = root.Children[0]
                let text = parent.Children[0]
                layout.SetPixelDensity(1.0F)
                layout.Calculate(root, 400.0F, 100.0F)
                let raw = parent.LogicalLayout.Raw.H
                for intrinsic in[]bool{true, false, true, false} {
                    let size = intrinsic ? NodeLength{} : NodeLength{Unit: LengthUnit.Px, Value: raw}
                    if absolute {
                        parent.Height = size
                        FlexLayoutEngine.Invalidate(parent)
                    } else {
                        parent.FlexBasis = size
                        FlexLayoutEngine.Invalidate(root)
                    }
                    for _ in 0 ... 2 {
                        layout.Calculate(root, 400.0F, 100.0F)
                        let bottom = parent.Rect.Y + parent.Rect.H
                        let textBottom = text.Rect.Y + text.Rect.H
                        if parent.LogicalLayout.Raw.H != raw ||
                            bottom != (intrinsic ? 31.0F : 30.0F) ||
                            textBottom != 31.0F {
                            throw InvalidOperationException(
                                "absolute=$absolute, intrinsic=$intrinsic, raw=${parent.LogicalLayout.Raw.H}, bottom=$bottom, textBottom=$textBottom"
                            )
                        }
                    }
                }
            } finally {
                NodeLifecycle.DisposeTree(root)
            }
        }
        return true
    }

    @Fact
    public func ContentClipsPreservePaddingAndSnapBorderedEdges() -> UiTestThread.Check(
        check_ContentClipsPreservePaddingAndSnapBorderedEdges
    )

    private func check_ContentClipsPreservePaddingAndSnapBorderedEdges() bool {
        for mode in 0 ... 4 {
            for padding in[]float64{0, 4} {
                let root = Reconciler{Res: Resolver{}}.Mount(
                    Container{
                        Width: 400,
                        Height: 100,
                        Container{
                            Position: PositionType.Absolute,
                            Left: 0.5,
                            Top: 0.5,
                            BorderWidth: 1,
                            Padding: padding,
                            OverflowX: mode == 2 ? Overflow.Hidden : Overflow.Visible,
                            OverflowY: mode == 0 ? Overflow.Visible : (mode == 3 ? Overflow.Scroll : Overflow.Hidden),
                            FlexDirection: FlexDirection.Row,
                            Container{
                                Overflow: Overflow.Visible,
                                FlexDirection: FlexDirection.Row,
                                Text{Content: "gjpqy ÁÉ", FontSize: 12, LineHeight: 1.2, TextWrap: TextWrap.NoWrap}
                            }
                        }
                    }
                )
                try {
                    let layout = Layout()
                    layout.SetPixelDensity(1.25F)
                    layout.Calculate(root, 400.0F, 100.0F)
                    let parent = root.Children[0]
                    let text = parent.Children[0].Children[0]
                    let raw = parent.LogicalLayout.Raw
                    let border = parent.LogicalLayout.Border
                    for axis in 0 ... 2 {
                        let horizontal = axis == 0
                        let clips = horizontal ? mode == 2 : mode == 1 || mode == 2
                        let start = horizontal ? parent.Rect.X : parent.Rect.Y
                        let end = start + (horizontal ? parent.Rect.W : parent.Rect.H)
                        let rawStart = float64(horizontal ? raw.X : raw.Y)
                        let rawSize = float64(horizontal ? raw.W : raw.H)
                        let normalStart = float32(FlexLayoutEngine.PixelRound(rawStart, 1.25F))
                        let normalEnd = float32(FlexLayoutEngine.PixelRound(rawStart + rawSize, 1.25F))
                        if !clips || padding > 0 {
                            if MathF.Abs(start - normalStart) > 0.0001F || MathF.Abs(end - normalEnd) > 0.0001F {
                                throw InvalidOperationException(
                                    "Unneeded clip growth: mode=$mode, padding=$padding, axis=$axis"
                                )
                            }
                        } else {
                            let childStart = horizontal ? text.Rect.X : text.Rect.Y
                            let childEnd = childStart + (horizontal ? text.Rect.W : text.Rect.H)
                            if MathF.Abs(start * 1.25F - MathF.Round(start * 1.25F)) > 0.0001F
                            || MathF.Abs(end * 1.25F - MathF.Round(end * 1.25F)) > 0.0001F
                            || childStart < start + (horizontal ? border.Left : border.Top) - 0.0001F
                            || childEnd > end - (horizontal ? border.Right : border.Bottom) + 0.0001F {
                                throw InvalidOperationException(
                                    "Bordered clip containment: mode=$mode, axis=$axis, parent=$start..$end, measured=$childStart..$childEnd"
                                )
                            }
                        }
                    }
                } finally {
                    NodeLifecycle.DisposeTree(root)
                }
            }
        }
        return true
    }

    @Fact
    public func ContentClipsPreserveDeliberateOverflow() -> UiTestThread.Check(
        check_ContentClipsPreserveDeliberateOverflow
    )

    private func check_ContentClipsPreserveDeliberateOverflow() bool {
        for density in[]float32{1.0F, 1.5F} {
            let root = Reconciler{Res: Resolver{}}.Mount(
                Column{
                    Width: 100,
                    Height: 100,
                    Column{OverflowY: Overflow.Hidden, Container{Height: 20, Position: PositionType.Relative, Top: 40}},
                    Column{OverflowY: Overflow.Hidden, Container{Height: 20, Margin: Edges{Top: -6}}}
                }
            )
            try {
                let layout = Layout()
                layout.SetPixelDensity(density)
                layout.Calculate(root, 100.0F, 100.0F)
                let offset = root.Children[0]
                let margin = root.Children[1]
                if offset.Rect.Y != 0.0F || offset.Rect.H != 20.0F || offset.Children[0].Rect.Y != 40.0F
                || margin.Rect.Y != 20.0F || margin.Rect.H != 14.0F || margin.Children[0].Rect.Y != 14.0F {
                    throw InvalidOperationException(
                        "density=$density, relative=${offset.Rect.Y},${offset.Rect.H}, negativeMargin=${margin.Rect.Y},${margin.Rect.H}"
                    )
                }
            } finally {
                NodeLifecycle.DisposeTree(root)
            }
        }
        return true
    }

    @Fact
    public func NestedBaselinesIgnorePixelSnappedPositions() -> UiTestThread.Check(
        check_NestedBaselinesIgnorePixelSnappedPositions
    )

    private func check_NestedBaselinesIgnorePixelSnappedPositions() bool {
        let pair = (size float64) -> Container{
            Width: 100,
            FlexDirection: FlexDirection.Row,
            AlignItems: AlignItems.Baseline,
            Text{Content: "a", FontSize: 12},
            Text{Content: "b", FontSize: size}
        }
        let scene = Container{
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            Padding: Edges{Top: 229},
            Container{
                FlexDirection: FlexDirection.Row,
                AlignItems: AlignItems.Baseline,
                Padding: Edges{Top: 2},
                pair(14),
                pair(18)
            },
            Container{
                Height: 38,
                Margin: Edges{Top: 2},
                BorderWidth: Edges{Bottom: 1},
                FlexDirection: FlexDirection.Row,
                AlignItems: AlignItems.Center,
                Container{
                    Width: 502,
                    Padding: Edges{Left: 6},
                    FlexDirection: FlexDirection.Row,
                    Overflow: Overflow.Hidden,
                    Text{Content: "notes", FontSize: 12, FlexGrow: 1}
                }
            }
        }
        for density in[]float32{1.0F, 1.25F, 1.5F, 2.0F} {
            let root = Reconciler{Res: Resolver{}}.Mount(scene)
            let layout = Layout()
            layout.SetPixelDensity(density)
            for resize in 0 ... 10 {
                let width = 600.0F + float32(resize % 2)
                layout.Calculate(root, width, 800.0F)
                let fresh = Reconciler{Res: Resolver{}}.Mount(scene)
                let freshLayout = Layout()
                freshLayout.SetPixelDensity(density)
                freshLayout.Calculate(fresh, width, 800.0F)
                let actual = List[float32]()
                let expected = List[float32]()
                snapshot(root, actual)
                snapshot(fresh, expected)
                if !sameSnapshot(actual, expected) {
                    throw InvalidOperationException(
                        "density=${density}, resize=${resize}, cached=${root.Children[0].Rect.H}, fresh=${fresh.Children[0].Rect.H}"
                    )
                }
            }
        }
        return true
    }

    @Fact
    public func PixelSnappingPreservesCachedLayoutsAcrossResizes() -> UiTestThread.Check(
        check_PixelSnappingPreservesCachedLayoutsAcrossResizes
    )

    private func check_PixelSnappingPreservesCachedLayoutsAcrossResizes() bool {
        let scene = Container{
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            Container{
                Position: PositionType.Absolute,
                Left: 18,
                Bottom: 14,
                Width: 54,
                Height: 36,
                FlexDirection: FlexDirection.Row,
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.Center,
                Text{Content: "day", FontSize: 13},
            },
        }
        for changingDensity in[]bool{false, true} {
            let root = Reconciler{Res: Resolver{}}.Mount(scene)
            let layout = Layout()
            for resize in 0 ... 100 {
                let height = 800.0F + float32(resize % 2)
                let density = if changingDensity {
                    (2100.0F + float32(resize % 2) * 3.0F) / height
                } else {
                    2.625F
                }
                layout.SetPixelDensity(density)
                layout.Calculate(root, 400.0F, height)
                let fresh = Reconciler{Res: Resolver{}}.Mount(scene)
                let freshLayout = Layout()
                freshLayout.SetPixelDensity(density)
                freshLayout.Calculate(fresh, 400.0F, height)
                let actual = List[float32]()
                let expected = List[float32]()
                snapshot(root, actual)
                snapshot(fresh, expected)
                if !sameSnapshot(actual, expected) {
                    throw InvalidOperationException(
                        "resize=${resize}, density=${density}, cached=${root.Children[0].Children[0].Rect.Y}, fresh=${fresh.Children[0].Children[0].Rect.Y}"
                    )
                }
            }
        }
        return true
    }

    @Fact
    public func PixelSnappingPreservesDistantItemSizes() -> UiTestThread.Check(
        check_PixelSnappingPreservesDistantItemSizes
    )

    private func check_PixelSnappingPreservesDistantItemSizes() bool {
        for density in[]float32{1.0F, 1.5F, 2.0F} {
            let root = Reconciler{Res: Resolver{}}.Mount(
                Container{
                    Width: 100,
                    Height: 200,
                    Container{Position: PositionType.Absolute, Top: 65999672, Left: 65999672, Width: 33, Height: 33},
                }
            )
            let layout = Layout()
            layout.SetPixelDensity(density)
            layout.Calculate(root, 100.0F, 200.0F)
            let size = root.Children[0].Rect
            let expected = MathF.Floor(33.0F * density + 0.5F) / density
            if size.W != expected || size.H != expected {
                return false
            }
        }
        return true
    }

    @Fact
    public func BorderSnappingAlignsPaddingBox() -> UiTestThread.Check(check_BorderSnappingAlignsPaddingBox)

    private func check_BorderSnappingAlignsPaddingBox() bool {
        for density in[]float32{1.0F, 1.25F, 1.5F, 2.0F} {
            let root = Reconciler{Res: Resolver{}}.Mount(
                Container{Width: 100, Height: 50, BorderWidth: 1, Padding: 1, Container{FlexGrow: 1},}
            )
            let layout = Layout()
            layout.SetPixelDensity(density)
            layout.Calculate(root, 100.0F, 50.0F)
            let border = MathF.Max(1.0F, MathF.Round(density, MidpointRounding.AwayFromZero)) / density
            if BoxGeometry.PaddingEdgeLeft(root) != border || BoxGeometry.PaddingEdgeWidth(
                root
            ) != 100.0F - border - border
            || BoxGeometry.ContentLeft(root) != border + 1.0F {
                throw InvalidOperationException(
                    "density=${density}, border=${border}, paddingEdge=${BoxGeometry.PaddingEdgeLeft(root)}, contentLeft=${BoxGeometry.ContentLeft(root)}"
                )
            }
        }
        return true
    }

    @Fact
    public func CustomMeasurementsPreserveLogicalSizes() -> UiTestThread.Check(
        check_CustomMeasurementsPreserveLogicalSizes
    )

    private func check_CustomMeasurementsPreserveLogicalSizes() bool {
        for density in[]float32{1.0F, 1.5F, 2.0F} {
            let policy = LayoutMeasurementFixtureAlgorithm()
            let root = Reconciler{Res: Resolver{}}.Mount(
                Container{
                    Width: 100,
                    Height: 200,
                    Container{
                        Layout: policy,
                        TextEntry{
                            Value: "value",
                            Width: 50.25,
                            FontSize: 15.5,
                            LineHeight: 1.5,
                            Padding: 12,
                            BorderWidth: 1
                        },
                    },
                }
            )
            let layout = Layout()
            layout.SetPixelDensity(density)
            layout.Calculate(root, 100.0F, 200.0F)
            let border = MathF.Max(1.0F, MathF.Round(density, MidpointRounding.AwayFromZero)) / density
            let desired = 23.25F + (24.0F + border + border)
            let expected = MathF.Floor(desired * density + 0.5F) / density
            if policy.DesiredSize.Width != 50.25 || policy.DesiredSize.Height != float64(desired)
            || root.Children[0].Rect.H != expected || root.Children[0].Children[0].Rect.H != expected {
                throw InvalidOperationException(
                    "density=${density}, desired=${policy.DesiredSize.Width}x${policy.DesiredSize.Height}, expectedHeight=${desired}, rect=${root.Children[0].Rect.H}, child=${root.Children[0].Children[0].Rect.H}, expectedRect=${expected}"
                )
            }
        }
        return true
    }

    @Fact
    public func CustomPlacementsSnapToDevicePixelsAcrossRelayouts() -> UiTestThread.Check(
        check_CustomPlacementsSnapToDevicePixelsAcrossRelayouts
    )

    private func check_CustomPlacementsSnapToDevicePixelsAcrossRelayouts() bool {
        let scene = Container{
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            Container{
                Position: PositionType.Absolute,
                Left: 7.3,
                Top: 5,
                Width: 160,
                Height: 40,
                Padding: 1,
                Layout: LayoutPlacementFixtureAlgorithm(),
                Container{Width: 30, Height: 20},
                Container{Width: 30, Height: 20, Margin: 0.6},
            },
        }
        for density in[]float32{1.25F, 1.75F} {
            let root = Reconciler{Res: Resolver{}}.Mount(scene)
            let layout = Layout()
            layout.SetPixelDensity(density)
            layout.Calculate(root, 200.0F, 100.0F)
            let expected = List[float32]()
            snapshot(root, expected)
            for pass in 0 ... 22 {
                if pass == 20 {
                    layout.Calculate(root, 207.0F, 100.0F)
                }
                CustomLayouts.State(root.Children[0])!!.Invalidate()
                layout.Calculate(root, 200.0F, 100.0F)
                let actual = List[float32]()
                snapshot(root, actual)
                if !sameSnapshot(actual, expected) {
                    throw InvalidOperationException(
                        "density=${density}, pass=${pass}, x=${root.Children[0].Children[1].Rect.X}"
                    )
                }
            }
            for child in root.Children[0].Children {
                let x = child.Rect.X * density
                let y = child.Rect.Y * density
                if MathF.Abs(x - MathF.Round(x)) > 0.001F || MathF.Abs(y - MathF.Round(y)) > 0.001F {
                    throw InvalidOperationException("density=${density}, x=${x}, y=${y}")
                }
            }
        }
        return true
    }

    @Fact
    public func HiddenCustomLayoutsWaitForVisibleGeometry() -> UiTestThread.Check(
        check_HiddenCustomLayoutsWaitForVisibleGeometry
    )

    private func check_HiddenCustomLayoutsWaitForVisibleGeometry() bool {
        let policy = LayoutVisibilityFixtureAlgorithm()
        let reconciler = Reconciler{Res: Resolver{}}
        var root = reconciler.Mount(customVisibilityScene(policy, Display.None, "empty"))
        let layout = Layout()
        for step in 0 ... 5 {
            let shown = step == 2 || step == 4
            if step > 0 {
                root = reconciler.Diff(
                    root,
                    customVisibilityScene(policy, shown ? Display.Flex : Display.None, "pending host ${step}")
                )
            }
            layout.MarkStructureDirty()
            layout.Calculate(root, 200.0F, 100.0F)
            layout.RefreshRects(root)
            let expected = step < 2 ? 0 : step == 4 ? 2 : 1
            if policy.Arranges != expected {
                return false
            }
            if shown && (policy.FinalSize.Width != 100.0 || policy.FinalSize.Height != 40.0) {
                return false
            }
        }
        return true
    }

    private func customVisibilityScene(policy LayoutAlgorithm, display Display, content string) Blob ->
    Container{
        Width: 200,
        Height: 100,
        Container{
            Key: "table",
            Width: 100,
            Height: 40,
            Display: display,
            Container{Layout: policy, Width: Length.Percent(100), Height: Length.Percent(100), Text{Content: content},},
        },
    }

    @Fact
    public func LayoutTraitsReconcileAndInvalidateContract() -> UiTestThread.Check(
        check_LayoutTraitsReconcileAndInvalidateContract
    )

    private func check_LayoutTraitsReconcileAndInvalidateContract() bool {
        let spanKey = LayoutKey[int32](1)
        let tagKey = LayoutKey[string]()
        let reconciler = Reconciler{Res: Resolver{}}
        let childBlob = spanKey.Set(Container{Width: 20, Height: 20}, 2)
        tagKey.Set(childBlob, "a")
        if !spanKey.Has(childBlob) || spanKey.Get(childBlob) != 2 {
            return false
        }
        if !tagKey.Clear(childBlob) || tagKey.Clear(childBlob) {
            return false
        }
        tagKey.Set(childBlob, "a")

        let root = reconciler.Mount(Container{Width: 100, Height: 40, childBlob})
        try {
            var frozenRejected = false
            try {
                spanKey.Set(childBlob, 9)
            } catch (_ InvalidOperationException) {
                frozenRejected = true
            }
            if !frozenRejected {
                return false
            }

            let layout = Layout()
            layout.Calculate(root, 100.0F, 40.0F)
            let childNode = root.Children[0]
            if !childNode.HasLayoutTraits || !LayoutTraits.TryGetNode(childNode, spanKey, out var nSpan) || nSpan != 2 {
                return false
            }

            reconciler.Diff(
                root,
                Container{Width: 100, Height: 40, tagKey.Set(spanKey.Set(Container{Width: 20, Height: 20}, 2), "a")}
            )
            if !root.FlexMeasures.HasCommitted {
                return false
            }

            reconciler.Diff(
                root,
                Container{Width: 100, Height: 40, tagKey.Set(spanKey.Set(Container{Width: 20, Height: 20}, 3), "a")}
            )
            if root.FlexMeasures.HasCommitted {
                return false
            }
            if !LayoutTraits.TryGetNode(childNode, spanKey, out var updatedSpan) || updatedSpan != 3 {
                return false
            }
            layout.Calculate(root, 100.0F, 40.0F)

            reconciler.Diff(root, Container{Width: 100, Height: 40, Container{Width: 20, Height: 20}})
            if root.FlexMeasures.HasCommitted {
                return false
            }
            if childNode.HasLayoutTraits || LayoutTraits.TryGetNode(childNode, spanKey, out var fallbackSpan) ||
                fallbackSpan != 1 {
                return false
            }

            childNode.Retired = true
            NodeLifecycle.ResetForReuse(childNode)
            return !childNode.HasLayoutTraits
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func UpgradedLayoutContextConstraintsAndBaselineContract() -> UiTestThread.Check(
        check_UpgradedLayoutContextConstraintsAndBaselineContract
    )

    private func check_UpgradedLayoutContextConstraintsAndBaselineContract() bool {
        let colKey = LayoutKey[int32](0)
        let policy = UpgradedContextFixtureAlgorithm(colKey)
        let reconciler = Reconciler{Res: Resolver{}}
        let root = reconciler.Mount(
            Container{
                Width: 300,
                Height: 200,
                AlignItems: AlignItems.Start,
                Container{
                    Direction: Direction.RightToLeft,
                    Layout: policy,
                    colKey.Set(Text{Content: "Alpha Beta"}, 2),
                    Container{Display: Display.None, Width: 10, Height: 10},
                    Container{Width: 30, Height: 20},
                }
            }
        )
        try {
            let layout = Layout()
            layout.SetPixelDensity(1.5F)
            layout.Calculate(root, 300.0F, 200.0F)
            if !policy.Valid || !policy.Checked {
                return false
            }

            var invalidThrown = 0
            try {
                let _ = LayoutConstraint.AtMost(-1.0)
            } catch (_ ArgumentOutOfRangeException) {
                invalidThrown++
            }
            try {
                let _ = LayoutConstraint.Exactly(Double.PositiveInfinity)
            } catch (_ ArgumentOutOfRangeException) {
                invalidThrown++
            }
            try {
                let _ = policy.Context!!.ChildDisplay(0)
            } catch (_ InvalidOperationException) {
                invalidThrown++
            }
            try {
                let _ = policy.Context!!.GetChildTrait(0, colKey)
            } catch (_ InvalidOperationException) {
                invalidThrown++
            }
            try {
                let _ = policy.Context!!.MeasureChild(0, LayoutConstraint.Unbounded, LayoutConstraint.Unbounded)
            } catch (_ InvalidOperationException) {
                invalidThrown++
            }
            return invalidThrown == 5
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func MeasuredTextMatchesLaidOutText() -> UiTestThread.Check(check_MeasuredTextMatchesLaidOutText)

    private func check_MeasuredTextMatchesLaidOutText() bool {
        let failures = List[string]()
        for style in[]Style{
            Style{FontSize: 13.5, FontWeight: 600.0, LetterSpacing: 0.3, TextTransform: TextTransform.Uppercase},
            Style{FontSize: 16},
        } {
            for scale in[]float32{1.0F, 1.25F, 1.5F, 1.75F, 2.0F, 2.25F, 2.5F, 3.0F} {
                for start in[]float64{0.0, 0.3, 0.55} {
                    if start != 0.0 && scale != 1.25F && scale != 1.75F {
                        continue
                    }
                    for label in[]string{
                        "Settings",
                        "Large file transfer",
                        "AVATAR office ffi",
                        "1234 ([567])",
                        "(AV) [office] {ffi}",
                        "a\u0301 cafe\u0301",
                        "\u05D0\u05D1\u05D2 abc",
                        "\u0645\u0631\u062D\u0628\u0627",
                        "\u0915\u094D\u0937\u093F",
                        "\u65E5\u672C\u8A9E"
                    } {
                        let window = Window{
                            Root: LayoutTextFixtureCell(Text{BasedOn: style, Content: label}, start),
                            Size: LayoutSize(float64(600) / float64(scale), float64(100) / float64(scale)),
                            UiScale: scale
                        }
                        window.UpdateTree()
                        guard let text = window.Tree?.Children[0] else {
                            return false
                        }
                        let measured = Text.Measure(label, style).Width
                        if measured <= 0.0 || (scale == 1.0F && measured != float64(text.Rect.W)) || Math.Abs(measured - float64(text.Rect.W)) > 1.5 {
                            failures.Add(
                                "scale=${scale} start=${start} label=${label} measured=${measured} laidOut=${text.Rect.W}"
                            )
                        }
                    }
                }
            }
        }
        if failures.Count > 0 {
            throw InvalidOperationException(String.Join("; ", failures))
        }
        return true
    }

    @Fact
    public func RtlRunPlacesFirstCharacterAtTheRight() -> UiTestThread.Check(check_RtlRunPlacesFirstCharacterAtTheRight)

    private func check_RtlRunPlacesFirstCharacterAtTheRight() bool {
        let shaped = TextShaping.Shape("\u05D0\u05D1\u05D2", "", 16.0F, 400, false, 0.0F, 0)
        if shaped.Runs.Count != 1 {
            return false
        }
        let run = shaped.Runs[0]
        if !run.RightToLeft || run.Points.Length != 3 || run.Clusters[0] != 2u {
            return false
        }
        return run.Points[0].X >= 0.0F && run.Points[0].X < run.Points[1].X
        && run.Points[1].X < run.Points[2].X && run.Points[2].X < shaped.Width
        && MathF.Abs(shaped.CaretX(0, 1) - shaped.Width) < 0.01F
        && MathF.Abs(shaped.CaretX(3, 0)) < 0.01F
    }

    @Fact
    public func NestedFlexWrapIntrinsicRoundingContract() -> UiTestThread.Check(
        check_NestedFlexWrapIntrinsicRoundingContract
    )

    private func check_NestedFlexWrapIntrinsicRoundingContract() bool {
        let buildTree = (outerWidth float32) -> Row{
            Width: float64(outerWidth),
            JustifyContent: JustifyContent.SpaceBetween,
            Children: []Blob{
                Container{Width: 100, Height: 24},
                Row{
                    FlexWrap: FlexWrap.Wrap,
                    ColumnGap: 16,
                    MinWidth: 0,
                    Children: []Blob{
                        Container{Width: 110.2, Height: 24},
                        Row{
                            FlexWrap: FlexWrap.Wrap,
                            Gap: 6,
                            Padding: 10,
                            Children: []Blob{
                                Container{Width: 54.3, Height: 24},
                                Container{Width: 71.7, Height: 24},
                                Container{Width: 73.9, Height: 24},
                            },
                        },
                    },
                },
            },
        }
        let reconciler = Reconciler{Res: Resolver{}}
        let layout = Layout()
        let wide = reconciler.Mount(buildTree(700.0F))
        layout.Calculate(wide, 700.0F, 200.0F)
        let innerWide = wide.Children[1].Children[1]
        if innerWide.Children[0].Rect.Y != innerWide.Children[1].Rect.Y
        || innerWide.Children[1].Rect.Y != innerWide.Children[2].Rect.Y {
            return false
        }
        let narrow = reconciler.Mount(
            Row{
                Width: 180,
                FlexWrap: FlexWrap.Wrap,
                Gap: 6,
                Padding: 10,
                Children: []Blob{
                    Container{Width: 54.3, Height: 24},
                    Container{Width: 71.7, Height: 24},
                    Container{Width: 73.9, Height: 24},
                },
            }
        )
        layout.Calculate(narrow, 180.0F, 200.0F)
        return narrow.Children[0].Rect.Y == narrow.Children[1].Rect.Y
        && narrow.Children[2].Rect.Y > narrow.Children[0].Rect.Y
    }

    @Fact
    public func TextEntryUsesIntrinsicLineBoxHeight() -> UiTestThread.Check(check_TextEntryUsesIntrinsicLineBoxHeight)

    private func check_TextEntryUsesIntrinsicLineBoxHeight() bool {
        let reconciler = Reconciler{Res: Resolver{}}
        var root = reconciler.Mount(
            Container(){
                .Width: 200,
                TextEntry{Key: "value", Value: "hello", FontSize: 16, LineHeight: 1.25, Padding: 12, BorderWidth: 2,},
                TextEntry{
                    Key: "placeholder",
                    Placeholder: "Search",
                    FontSize: 16,
                    LineHeight: 1.25,
                    Padding: Edges{Top: Length.Percent(5), Bottom: Length.Percent(5)},
                    BorderWidth: 2,
                },
                TextEntry{
                    Key: "explicit",
                    Value: "hello",
                    Height: 31,
                    FontSize: 16,
                    LineHeight: 1.25,
                    Padding: 12,
                    BorderWidth: 2,
                },
                TextEntry{
                    Key: "auto",
                    Height: Length.Auto,
                    FontSize: 16,
                    LineHeight: 1.25,
                    Padding: 12,
                    BorderWidth: 2,
                },
            }
        )
        let layout = Layout()
        layout.Calculate(root, 200.0F, 300.0F)
        if root.Children[0].Rect.H != 48.0F
        || root.Children[1].Rect.H != 44.0F
        || root.Children[2].Rect.H != 31.0F
        || root.Children[3].Rect.H != 48.0F {
            throw InvalidOperationException(
                root.Children[0].Rect.H.ToString() + ","
                + root.Children[1].Rect.H.ToString() + "," + root.Children[2].Rect.H.ToString()
                + "," + root.Children[3].Rect.H.ToString()
            )
        }

        root = reconciler.Diff(
            root,
            Container(){
                .Width: 200,
                TextEntry{Key: "value", Value: "hello", FontSize: 20, LineHeight: 1.5, Padding: 12, BorderWidth: 2,},
                TextEntry{
                    Key: "placeholder",
                    Placeholder: "Search",
                    FontSize: 16,
                    LineHeight: 1.25,
                    Padding: Edges{Top: Length.Percent(5), Bottom: Length.Percent(5)},
                    BorderWidth: 2,
                },
                TextEntry{
                    Key: "explicit",
                    Value: "hello",
                    Height: 31,
                    FontSize: 20,
                    LineHeight: 1.5,
                    Padding: 12,
                    BorderWidth: 2,
                },
                TextEntry{
                    Key: "auto",
                    Height: Length.Auto,
                    FontSize: 16,
                    LineHeight: 1.25,
                    Padding: 12,
                    BorderWidth: 2,
                },
            }
        )
        layout.Calculate(root, 200.0F, 300.0F)
        if root.Children[0].Rect.H != 58.0F || root.Children[2].Rect.H != 31.0F {
            throw InvalidOperationException(
                root.Children[0].Rect.H.ToString() + ","
                + root.Children[2].Rect.H.ToString()
            )
        }

        let entryRoot = Reconciler{Res: Resolver{}}.Mount(
            TextEntry{Value: "hello", FontSize: 16, LineHeight: 1.25, Padding: 12, BorderWidth: 2,}
        )
        Layout().Calculate(entryRoot, 200.0F, 300.0F)
        return entryRoot.Rect.H == 48.0F
    }

    private func layoutTransitionScene(firstWidth float64) Container -> Container(){
        .Width: 200,
        .Height: 40,
        .FlexDirection: FlexDirection.Row,
        Container{Key: "first", Width: firstWidth, Height: 20},
        Container{Key: "target", Width: 20, Height: 20, LayoutTransition: LayoutTransition(TimeSpan.FromMilliseconds(100.0), Easing.Linear),},
    }

    private func layoutWrappingScene(
        wide bool,
        handle ElementHandle? = nil,
        overflow Overflow = Overflow.Hidden
    ) Container -> Container{
        Width: 300,
        Height: 260,
        Padding: 10,
        Gap: 10,
        FlexDirection: FlexDirection.Row,
        FlexWrap: FlexWrap.Wrap,
        AlignContent: AlignContent.Start,
        Container{Key: "first", Width: 130, Height: 50, FlexShrink: 0},
        Container{
            Key: "card",
            Handle: handle,
            AccessibilityName: "Wrapping card",
            HitTestSelf: true,
            Width: wide ? 260 : 140,
            Height: wide ? 100 : 50,
            FlexShrink: 0,
            Padding: 8,
            BorderWidth: 2,
            BorderRadius: 20,
            Overflow: overflow,
            BackgroundColor: Color.White,
            LayoutTransition: LayoutTransition(TimeSpan.FromMilliseconds(100), Easing.Linear),
            Text{Content: "Wrapping card", AccessibilityName: "Card label", Height: 24, OnClick: () -> { }},
        },
    }

    private func layoutSimulationScene(x float64, y float64, transition LayoutTransition) Container -> Container(){
        .Width: 200,
        .Height: 200,
        Container{
            Key: "target",
            Position: PositionType.Absolute,
            Left: x,
            Top: y,
            Width: x,
            Height: y,
            LayoutTransition: transition,
        },
    }

    private func layoutScene(firstHeight float64) Container -> Container(){
        .Width: 400,
        .Height: 296,
        .Gap: 4,
        Container{Key: "hidden", Width: 50, Height: 50, Display: Display.None},
        Container{Key: "percent", Width: Length.Percent(50), Height: firstHeight},
        Container{Key: "unset", Height: 20},
        Container(){.Key: "nested", .Height: 30, .Padding: 5, Container{Key: "leaf", Width: 10, Height: 10}},
        Container{Key: "grow-one", FlexGrow: 1.0},
        Container{Key: "grow-two", FlexGrow: 2.0},
    }

    private func snapshot(node Node, values List[float32]) {
        values.Add(float32(node.Children.Count))
        values.Add(node.Rect.X)
        values.Add(node.Rect.Y)
        values.Add(node.Rect.W)
        values.Add(node.Rect.H)
        for i in 0 ... node.Children.Count {
            snapshot(node.Children[i], values)
        }
    }

    private func sameSnapshot(a List[float32], b List[float32]) bool {
        if a.Count != b.Count {
            return false
        }
        for i in 0 ... a.Count {
            if a[i] != b[i] {
                return false
            }
        }
        return true
    }
}

internal class LayoutCauseFixtureCell : Cell {
    internal let Expanded FixtureBox[bool] = FixtureBox[bool](false)
    internal let Simulations List[LayoutFixtureSimulation] = List[LayoutFixtureSimulation]()
    internal var ReadMetrics bool
    internal var UseSized bool
    internal var Transitions bool = true
    private let transition LayoutTransition

    internal init() {
        transition = LayoutTransition{
            SimulationFactory: (from float64, to float64, velocity float64) -> {
                let simulation = LayoutFixtureSimulation(from, to, velocity)
                Simulations.Add(simulation)
                return simulation
            }
        }
    }

    protected override func Build() Blob {
        let responsive = ReadMetrics ? Host.Size.Width * 0.1 : 0.0
        if UseSized {
            return Container{Width: Length.Percent(100), Height: Length.Percent(100), content(responsive)}
        }
        return content(responsive)
    }

    private func content(responsive float64) Blob {
        let firstWidth = (Expanded.Value ? 100.0 : 50.0) + responsive
        let motion LayoutTransition? = Transitions ? transition : nil
        return Container(){
            .Width: Length.Percent(100),
            .Height: Length.Percent(100),
            .AlignItems: AlignItems.Start,
            Container(){
                .Key: "parent",
                .Height: 40,
                .FlexDirection: FlexDirection.Row,
                .LayoutTransition: motion,
                Container{Width: firstWidth, Height: 40, FlexShrink: 0},
                Container{Key: "sibling", Width: 20, Height: 40, FlexShrink: 0, LayoutTransition: motion},
            },
            Container{Key: "environment", Width: Length.Percent(50), Height: 20, LayoutTransition: motion},
        }
    }
}

internal class LayoutFixtureSimulation : Simulation {
    private let start float64
    private let target float64
    private let initialVelocity float64

    internal prop InitialVelocity float64 {
        get -> initialVelocity
    }

    internal init(start float64, target float64, initialVelocity float64) {
        this.start = start
        this.target = target
        this.initialVelocity = initialVelocity
    }

    public override func Position(elapsed TimeSpan) float64 {
        let t = Math.Clamp(elapsed.TotalSeconds, 0.0, 1.0)
        let square = t * t
        let cube = square * t
        return (2.0 * cube - 3.0 * square + 1.0) * start
        + (cube - 2.0 * square + t) * initialVelocity
        + (-2.0 * cube + 3.0 * square) * target
    }

    public override func Velocity(elapsed TimeSpan) float64 {
        let t = elapsed.TotalSeconds
        if t < 0.0 || t >= 1.0 {
            return 0.0
        }
        let square = t * t
        return (6.0 * square - 6.0 * t) * start
        + (3.0 * square - 4.0 * t + 1.0) * initialVelocity
        + (-6.0 * square + 6.0 * t) * target
    }

    public override func Done(elapsed TimeSpan) bool -> elapsed.TotalSeconds >= 1.0
}

internal class LayoutPlacementSpeedSimulation : Simulation {
    private let from float64
    private let to float64
    private let velocity float64

    init(from float64, to float64, speed float64) {
        this.from = from
        this.to = to
        velocity = Math.CopySign(speed, to - from)
    }

    public override func Position(elapsed TimeSpan) float64 -> Done(elapsed) ? to : from + velocity * elapsed.TotalSeconds

    public override func Velocity(elapsed TimeSpan) float64 -> Done(elapsed) ? 0.0 : velocity

    public override func Done(elapsed TimeSpan) bool -> Math.Abs(velocity * elapsed.TotalSeconds) >= Math.Abs(to - from)
}

internal class LayoutVisibilityFixtureAlgorithm : LayoutAlgorithm {
    internal var Arranges int32
    internal var FinalSize LayoutSize

    public func Measure(context LayoutContext, available LayoutSize) LayoutSize ->
    context.MeasureChild(0, available)

    public func Arrange(context LayoutContext, finalSize LayoutSize) {
        Arranges++
        context.MeasureChild(0, LayoutSize(Double.PositiveInfinity, Double.PositiveInfinity))
        context.MeasureChild(0, finalSize)
        context.ArrangeChild(0, ElementRect{Width: finalSize.Width, Height: finalSize.Height})
        FinalSize = finalSize
    }
}

internal class LayoutPlacementFixtureAlgorithm : LayoutAlgorithm {
    public func Measure(context LayoutContext, available LayoutSize) LayoutSize -> available

    public func Arrange(context LayoutContext, finalSize LayoutSize) {
        context.ArrangeChild(0, ElementRect{X: 22.8, Y: 3.3, Width: 30, Height: 20})
        context.ArrangeChild(1, ElementRect{X: 61.7, Y: 0.4, Width: 31.2, Height: 21.2})
    }
}

internal class LayoutMeasurementFixtureAlgorithm : LayoutAlgorithm {
    internal var DesiredSize LayoutSize

    public func Measure(context LayoutContext, available LayoutSize) LayoutSize {
        DesiredSize = context.MeasureChild(0, available)
        return DesiredSize
    }

    public func Arrange(context LayoutContext, finalSize LayoutSize) {
        context.ArrangeChild(0, ElementRect{Width: finalSize.Width, Height: finalSize.Height})
    }
}

internal class LayoutTextFixtureCell(text Text, start float64) : Cell {
    protected override func Build() Blob -> Container{AlignItems: AlignItems.Start, PaddingStart: start, text}
}

internal class DensityFixtureLayout : LayoutAlgorithm {
    public func Measure(context LayoutContext, available LayoutSize) LayoutSize -> available

    public func Arrange(context LayoutContext, finalSize LayoutSize) {
        context.ArrangeChild(0, ElementRect{Width: finalSize.Width, Height: finalSize.Height})
    }
}

internal class LengthContextFixture : LayoutAlgorithm {
    internal var Context LayoutContext?
    internal var Valid bool = true
    internal var Calls int32

    private func Check(context LayoutContext, available LayoutSize) {
        Context = context
        Calls++
        let horizontal = context.ResolveLength(Length.Percent(50), LayoutAxis.Horizontal)
        let vw = context.ResolveLength(Length.Vw(10), LayoutAxis.Horizontal)
        let em = context.ResolveLength(Length.Em(1), LayoutAxis.Horizontal)
        let vertical = context.ResolveLength(Length.Percent(25), LayoutAxis.Vertical)
        let vh = context.ResolveLength(Length.Vh(10), LayoutAxis.Vertical)
        Valid = Valid && horizontal == available.Width * 0.5 && vw == 40.0 && em == 20.0
        && vertical == available.Height * 0.25 && vh == 20.0
        && context.ResolveLength(Length.Auto, LayoutAxis.Horizontal) == nil
        && context.ResolveLength(Length.MinContent, LayoutAxis.Horizontal) == nil
    }

    public func Measure(context LayoutContext, available LayoutSize) LayoutSize {
        Check(context, available)
        return available
    }

    public func Arrange(context LayoutContext, finalSize LayoutSize) {
        Check(context, finalSize)
    }
}

internal class MixedMaximumFixture : LayoutAlgorithm {
    internal var Valid bool = true
    private var desired LayoutSize

    public func Measure(context LayoutContext, available LayoutSize) LayoutSize {
        let first = context.MeasureChild(0, available)
        let second = context.MeasureChild(0, available)
        Valid = Valid && first.Width == available.Width * 0.5
        && first.Width == second.Width && first.Height == second.Height
        desired = first
        return first
    }

    public func Arrange(context LayoutContext, finalSize LayoutSize) {
        context.ArrangeChild(0, ElementRect{Width: desired.Width, Height: desired.Height})
    }
}

internal class UnboundedLengthContextFixture : LayoutAlgorithm {
    internal var Checked bool
    internal var Valid bool = true

    public func Measure(context LayoutContext, available LayoutSize) LayoutSize {
        if Double.IsPositiveInfinity(available.Height) {
            Checked = true
            Valid = Valid && context.ResolveLength(Length.Percent(50), LayoutAxis.Vertical) == nil
            && context.ResolveLength(Length.Em(1), LayoutAxis.Vertical) == 16.0
            && context.ResolveLength(Length.Px(10), LayoutAxis.Vertical) == 10.0
        }
        let child = context.MeasureChild(0, available)
        return LayoutSize(available.Width, child.Height)
    }

    public func Arrange(context LayoutContext, finalSize LayoutSize) {
        context.ArrangeChild(0, ElementRect{Width: 10, Height: 10})
    }
}

internal class RelativeRigorFixtureCell : Cell {
    internal var Units int32 = 1
    internal var Show bool = true

    protected override func Build() Blob {
        let result = Container{
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            Container{
                Width: Length.Em(Units),
                Height: 20,
                FontSize: 20,
                Transform: Transform{TranslateX: Length.Em(Units)}
            }
        }
        if Show {
            result.Add(Container{Width: Length.Vw(50), Height: 20})
        }
        return result
    }
}

internal class RelativeLateMountFixtureCell : Cell {
    internal let Visible FixtureBox[bool] = FixtureBox[bool](false)

    protected override func Build() Blob {
        let result = Container{Width: Length.Percent(100), Height: Length.Percent(100)}
        if Visible.Value {
            result.Add(
                Container{
                    Padding: Length.Em(1),
                    FontSize: 20,
                    Width: Length.Vw(50),
                    Height: 80,
                    Container{Width: 10, Height: 10}
                }
            )
        }
        return result
    }
}

internal class FixtureBox[T any](initial T) {
    private let state State[T] = State[T](initial)
    internal prop Value T {
        get -> state.Value
        set -> state.Value = value
    }
}

internal class FailingLayoutAlgorithm(shouldFail Func[bool]) : LayoutAlgorithm {
    public func Measure(context LayoutContext, available LayoutSize) LayoutSize {
        if shouldFail() {
            throw InvalidOperationException("Failed layout presentation")
        }
        return available
    }

    public func Arrange(context LayoutContext, finalSize LayoutSize) {
        if shouldFail() {
            throw InvalidOperationException("Failed layout presentation")
        }
    }
}

internal class UpgradedContextFixtureAlgorithm(colKey LayoutKey[int32]) : LayoutAlgorithm {
    internal var Context LayoutContext?
    internal var Checked bool
    internal var Valid bool = true

    public func Measure(context LayoutContext, available LayoutSize) LayoutSize {
        Context = context
        Checked = true
        Valid = Valid && context.Direction == Direction.RightToLeft
        && context.PixelDensity == 1.5
        && context.ChildCount == 3
        && context.ChildDisplay(0) == Display.Flex
        && context.ChildDisplay(1) == Display.None
        && context.GetChildTrait(0, colKey) == 2
        && !context.HasChildTrait(1, colKey) && context.GetChildTrait(1, colKey) == 0

        let unbounded = context.MeasureChild(0, LayoutConstraint.Unbounded, LayoutConstraint.Unbounded)
        let minContent = context.MeasureChild(0, LayoutConstraint.MinContent, LayoutConstraint.Unbounded)
        let exact = context.MeasureChild(0, LayoutConstraint.Exactly(80.0), LayoutConstraint.Unbounded)
        let atMost = context.MeasureChild(0, LayoutConstraint.AtMost(120.0), LayoutConstraint.Unbounded)
        let hidden = context.MeasureChild(1, LayoutConstraint.Unbounded, LayoutConstraint.Unbounded)
        let textBaseline = context.MeasureChildBaseline(0, LayoutConstraint.AtMost(120.0), LayoutConstraint.Unbounded)
        let boxBaseline = context.MeasureChildBaseline(2, LayoutConstraint.Unbounded, LayoutConstraint.Unbounded)
        Valid = Valid && unbounded.Width > 0.0
        && minContent.Width <= unbounded.Width
        && exact.Width == 80.0
        && atMost.Width <= 120.0
        && hidden.Width == 0.0 && hidden.Height == 0.0
        && textBaseline != nil && textBaseline > 0.0
        && boxBaseline == nil
        return LayoutSize(Math.Min(120.0, available.Width), 60.0)
    }

    public func Arrange(context LayoutContext, finalSize LayoutSize) {
        Context = context
        context.ArrangeChild(0, ElementRect{X: 0, Y: 0, Width: 80, Height: 24})
        context.ArrangeChild(1, ElementRect{X: 0, Y: 0, Width: 0, Height: 0})
        context.ArrangeChild(2, ElementRect{X: 0, Y: 24, Width: 30, Height: 20})
    }
}
