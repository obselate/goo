import Goo
import Goo.Embedding
import System
import Xunit

class VulkanSceneCompilerAbiTests {
    @Fact
    func WarmCompileAllocatesZeroBytes() {
        let root = Node(){
            Kind = NodeKind.Container,
            Rect = Rect{X: 0.0F, Y: 0.0F, W: 320.0F, H: 180.0F},
            BackgroundGradient = LinearGradient(135.0, Color.Rgb(24, 42, 88), Color.Rgb(214, 164, 72)),
            OverflowX = Overflow.Hidden,
            OverflowY = Overflow.Hidden,
        }
        let child = Node(){
            Kind = NodeKind.Button,
            Parent = root,
            Rect = Rect{X: 20.0F, Y: 20.0F, W: 120.0F, H: 60.0F},
            BackgroundColor = Color.Rgb(42, 72, 132),
            BorderTopWidth = NodeLength{Unit: LengthUnit.Px, Value: 2.0F}, BorderRightWidth = NodeLength{Unit: LengthUnit.Px, Value: 2.0F}, BorderBottomWidth = NodeLength{Unit: LengthUnit.Px, Value: 2.0F}, BorderLeftWidth = NodeLength{Unit: LengthUnit.Px, Value: 2.0F},
            BorderTopColor = Color.Rgb(220, 220, 220), BorderRightColor = Color.Rgb(220, 220, 220),
            BorderBottomColor = Color.Rgb(220, 220, 220), BorderLeftColor = Color.Rgb(220, 220, 220),
        }
        root.AddChild(child)
        let compiler = VulkanSceneCompiler(8)
        for _ in 0 ... 9 { let _ = compiler.Compile(root, Color.Transparent, 320.0F, 180.0F) }
        let before = GC.GetAllocatedBytesForCurrentThread()
        let result = compiler.Compile(root, Color.Transparent, 320.0F, 180.0F)
        let allocated = GC.GetAllocatedBytesForCurrentThread() - before
        Assert.Equal(2, result.VisibleNodeCount)
        Assert.True(result.DrawCount > 0)
        Assert.False(result.HasUnsupported)
        Assert.Equal(0L, allocated)
    }

    @Fact
    func OverflowBorderScissorContract() {
        let makeBox = (x float32, y float32, size float32, radius float32) -> Node(){
            Kind = NodeKind.Container,
            Rect = Rect{X: x, Y: y, W: size, H: size},
            BackgroundColor = Color.Rgb(30, 30, 34),
            BorderRadius = NodeLength{Unit: LengthUnit.Px, Value: radius},
            BorderTopWidth = NodeLength{Unit: LengthUnit.Px, Value: 1.0F}, BorderRightWidth = NodeLength{Unit: LengthUnit.Px, Value: 1.0F}, BorderBottomWidth = NodeLength{Unit: LengthUnit.Px, Value: 1.0F}, BorderLeftWidth = NodeLength{Unit: LengthUnit.Px, Value: 1.0F},
            BorderTopColor = Color.White, BorderRightColor = Color.White,
            BorderBottomColor = Color.White, BorderLeftColor = Color.White,
            OverflowX = Overflow.Hidden, OverflowY = Overflow.Hidden,
        }
        // Regime 1: square scissor (radius 0)
        // Regime 2: rounded analytic elision (radius 8, inset child does not overlap corners)
        // Regime 3: rounded offscreen layer promotion (radius 8, child at origin overlaps corner with border)
        for mode in 0 ... 3 {
            let radius = mode == 0 ? 0.0F : 8.0F
            let childPos = mode == 1 ? 10.0F : 0.0F
            let root = makeBox(0.0F, 0.0F, 100.0F, radius)
            let child = makeBox(childPos, childPos, 80.0F, radius)
            child.Parent = root
            root.AddChild(child)
            let compiler = VulkanSceneCompiler(8)
            let _ = compiler.Compile(root, Color.Transparent, 100.0F, 100.0F)
            let expectLayer = mode == 2
            Assert.Equal(expectLayer ? 2 : 0, compiler.Frame.LayerCount)

            var rectDepth = 0
            var layerDepth = 0
            var sawRootBorder = false
            var sawChildBorder = false
            var sawLayerEndWithClip = false
            var rootBorderDraw = -1
            var childPaintDraw = -1
            for i in 0 ... compiler.Frame.DrawRefCount {
                let draw = compiler.Frame.DrawRefs[i]
                if draw.Kind == SceneDrawKind.RectClipBegin { rectDepth++ }
                else if draw.Kind == SceneDrawKind.RectClipEnd { rectDepth-- }
                else if draw.Kind == SceneDrawKind.LayerBegin { layerDepth++ }
                else if draw.Kind == SceneDrawKind.LayerEnd {
                    layerDepth--
                    if draw.ClipChainId != 0 { sawLayerEndWithClip = true }
                } else if draw.Kind == SceneDrawKind.PerEdgeBorder {
                    let border = compiler.Frame.PerEdgeBorders[draw.Index]
                    Assert.Equal(radius, border.RadiusTopLeft)
                    if border.Bounds.Width == 100.0F {
                        Assert.False(sawRootBorder)
                        Assert.Equal(100.0F, border.Bounds.Height)
                        Assert.Equal(0, rectDepth)
                        Assert.Equal(0, layerDepth)
                        Assert.Equal(0, draw.ClipChainId)
                        sawRootBorder = true
                        rootBorderDraw = i
                    } else {
                        Assert.False(sawChildBorder)
                        Assert.Equal(80.0F, border.Bounds.Width)
                        Assert.Equal(80.0F, border.Bounds.Height)
                        Assert.Equal(1, rectDepth)
                        if mode == 0 {
                            Assert.Equal(0, layerDepth)
                            Assert.Equal(0, draw.ClipChainId)
                        } else if mode == 1 {
                            Assert.Equal(0, layerDepth)
                            Assert.True(draw.ClipChainId != 0)
                        } else {
                            Assert.Equal(1, layerDepth)
                            Assert.Equal(0, draw.ClipChainId)
                        }
                        sawChildBorder = true
                    }
                } else if childPaintDraw < 0 && draw.Kind == (radius == 0.0F ? SceneDrawKind.SolidBox : SceneDrawKind.RoundedBox) {
                    let width = radius == 0.0F
                        ? compiler.Frame.SolidBoxes[draw.Index].Bounds.Width
                        : compiler.Frame.RoundedBoxes[draw.Index].Bounds.Width
                    if width == 80.0F { childPaintDraw = i }
                }
            }
            Assert.Equal(0, rectDepth)
            Assert.Equal(0, layerDepth)
            Assert.True(sawRootBorder)
            Assert.True(sawChildBorder)
            Assert.True(childPaintDraw >= 0)
            if expectLayer {
                Assert.True(sawLayerEndWithClip)
                Assert.True(rootBorderDraw > childPaintDraw)
            } else {
                Assert.True(childPaintDraw > rootBorderDraw)
            }
        }
    }

    @Fact
    func PortalZIndexRetentionContract() {
        let root = Node(){
            Kind = NodeKind.Container,
            Rect = Rect{X: 0.0F, Y: 0.0F, W: 200.0F, H: 100.0F},
            BackgroundColor = Color.Rgb(18, 24, 36),
        }
        let source = Node(){
            Kind = NodeKind.Container, Parent = root,
            Rect = Rect{X: 0.0F, Y: 0.0F, W: 20.0F, H: 20.0F},
            Opacity = 0.0F, OverflowX = Overflow.Hidden, OverflowY = Overflow.Hidden,
        }
        let foreground = Node(){
            Kind = NodeKind.Container, Parent = root,
            Rect = Rect{X: 80.0F, Y: 10.0F, W: 70.0F, H: 50.0F},
            BackgroundColor = Color.Rgb(180, 40, 40),
        }
        let makePortal = (z int32, x float32, color Color) -> {
            let portal = Node(){
                Kind = NodeKind.Container, IsPortal = true, Parent = source,
                Rect = Rect{X: x, Y: 20.0F, W: 60.0F, H: 40.0F}, ZIndex = z,
            }
            let content = Node(){
                Kind = NodeKind.Container, Parent = portal,
                Rect = Rect{X: x, Y: 20.0F, W: 60.0F, H: 40.0F}, BackgroundColor = color,
            }
            portal.AddChild(content)
            source.AddChild(portal)
            return portal
        }
        let first = makePortal(5, 70.0F, Color.Rgb(30, 170, 80))
        let _ = makePortal(5, 90.0F, Color.Rgb(40, 90, 210))
        root.AddChild(source)
        root.AddChild(foreground)
        let overlay = Node(){
            Kind = NodeKind.Container, Rect = Rect{X: 0.0F, Y: 0.0F, W: 200.0F, H: 100.0F}, HitTestSelf = false,
        }
        Portals.Sync(root, overlay)
        let warm = VulkanSceneCompiler(8)
        let _ = warm.Compile(root, overlay, Color.Transparent, 200.0F, 100.0F)
        let _ = warm.Compile(root, overlay, Color.Transparent, 200.0F, 100.0F)
        Assert.Equal(0, warm.CacheCompileCount)
        Assert.True(warm.CacheHitCount > 0)
        AssertPortalOrder(warm.Frame, Color.Rgb(30, 170, 80), Color.Rgb(40, 90, 210))

        first.ZIndex = 10
        let warmResult = warm.Compile(root, overlay, Color.Transparent, 200.0F, 100.0F)
        let cold = VulkanSceneCompiler(8)
        let coldResult = cold.Compile(root, overlay, Color.Transparent, 200.0F, 100.0F)
        Assert.False(warmResult.HasUnsupported || coldResult.HasUnsupported)
        AssertPortalOrder(warm.Frame, Color.Rgb(40, 90, 210), Color.Rgb(30, 170, 80))
        Assert.Equal(cold.Frame.DrawRefCount, warm.Frame.DrawRefCount)
        for i in 0 ... cold.Frame.DrawRefCount {
            let left = cold.Frame.DrawRefs[i]
            let right = warm.Frame.DrawRefs[i]
            Assert.Equal(left.Kind, right.Kind)
            Assert.Equal(left.Flags, right.Flags)
            Assert.Equal(left.ClipChainId, right.ClipChainId)
            Assert.True(cold.Frame.SolidBoxes[left.Index].Equals(warm.Frame.SolidBoxes[right.Index]))
        }
    }

    @Fact
    func RetainedPrimitiveSpanInvalidationAndSiblingReorder() {
        let root = Node(){Kind = NodeKind.Container, Rect = Rect{X: 0.0F, Y: 0.0F, W: 320.0F, H: 180.0F}}
        let solid = Node(){
            Kind = NodeKind.Container, Parent = root,
            Rect = Rect{X: 10.0F, Y: 10.0F, W: 80.0F, H: 30.0F}, BackgroundColor = Color.Rgb(32, 64, 128),
        }
        let rounded = Node(){
            Kind = NodeKind.Container, Parent = root,
            Rect = Rect{X: 100.0F, Y: 10.0F, W: 80.0F, H: 30.0F}, BackgroundColor = Color.Rgb(64, 96, 160), BorderRadius = NodeLength{Unit: LengthUnit.Px, Value: 5.0F},
        }
        let border = Node(){
            Kind = NodeKind.Container, Parent = root,
            Rect = Rect{X: 190.0F, Y: 10.0F, W: 80.0F, H: 30.0F},
            BorderTopWidth = NodeLength{Unit: LengthUnit.Px, Value: 2.0F}, BorderRightWidth = NodeLength{Unit: LengthUnit.Px, Value: 2.0F}, BorderBottomWidth = NodeLength{Unit: LengthUnit.Px, Value: 2.0F}, BorderLeftWidth = NodeLength{Unit: LengthUnit.Px, Value: 2.0F},
            BorderTopColor = Color.Rgb(220, 220, 220), BorderRightColor = Color.Rgb(220, 220, 220),
            BorderBottomColor = Color.Rgb(220, 220, 220), BorderLeftColor = Color.Rgb(220, 220, 220),
        }
        root.AddChild(solid)
        root.AddChild(rounded)
        root.AddChild(border)
        let compiler = VulkanSceneCompiler(8)
        let _ = compiler.Compile(root, Color.Transparent, 320.0F, 180.0F)
        var exactRebuildChunks = 0
        for index in 0 ... compiler.Frame.ChunkCount {
            let chunk = compiler.Frame.Chunks[index]
            if chunk.DrawCount == 0 || chunk.CachedHit { continue }
            exactRebuildChunks++
            Assert.NotEqual(0uL, chunk.ContentKey)
        }
        Assert.True(exactRebuildChunks >= 3)

        let stable = compiler.Compile(root, Color.Transparent, 320.0F, 180.0F)
        Assert.Equal(3, stable.DrawCount)
        Assert.Equal(0, compiler.CacheCompileCount)
        Assert.True(compiler.CacheHitCount >= 3)

        solid.BumpScenePaintVersion()
        rounded.BumpScenePaintVersion()
        border.BumpScenePaintVersion()
        let before = compiler.Frame.RecordOperations
        let rebuilt = compiler.Compile(root, Color.Transparent, 320.0F, 180.0F)
        Assert.Equal(3, rebuilt.DrawCount)
        Assert.Equal(3uL, compiler.Frame.RecordOperations - before)

        let _ = compiler.Compile(root, Color.Transparent, 320.0F, 180.0F)
        var exactHitChunks = 0
        for index in 0 ... compiler.Frame.ChunkCount {
            let chunk = compiler.Frame.Chunks[index]
            if chunk.DrawCount != 0 && chunk.CachedHit { exactHitChunks++ }
        }
        Assert.Equal(3, exactHitChunks)
        Assert.Equal(0, compiler.CacheCompileCount)

        root.EnsureChildren().RemoveAt(0)
        root.AddChild(solid)
        Stacking.InvalidateStructure(root)
        let _ = compiler.Compile(root, Color.Transparent, 320.0F, 180.0F)
        Assert.Equal(SceneDrawKind.RoundedBox, compiler.Frame.DrawRefs[0].Kind)
        Assert.Equal(SceneDrawKind.PerEdgeBorder, compiler.Frame.DrawRefs[1].Kind)
        Assert.Equal(SceneDrawKind.SolidBox, compiler.Frame.DrawRefs[2].Kind)

        let _ = compiler.Compile(root, Color.Transparent, 320.0F, 180.0F)
        Assert.Equal(0, compiler.CacheCompileCount)
        Assert.True(compiler.CacheHitCount >= 3)
    }

    @Fact
    func DamageJournalAndBackdropBlurExpansion() {
        for behind in []bool{false, true} {
            let root = Node(){Kind = NodeKind.Container, Rect = Rect{X: 0.0F, Y: 0.0F, W: 320.0F, H: 180.0F}}
            let panel = Node(){Kind = NodeKind.Container, Parent = root, Rect = Rect{X: 50.0F, Y: 40.0F, W: 200.0F, H: 100.0F}, BackdropBlur = 4.0F}
            let child = Node(){
                Kind = NodeKind.Container, Parent = behind ? root : panel,
                Rect = Rect{X: 80.0F, Y: 60.0F, W: 30.0F, H: 20.0F}, BackgroundColor = Color.Rgb(200, 80, 40),
            }
            if behind { root.AddChild(child) } else { panel.AddChild(child) }
            root.AddChild(panel)
            let compiler = VulkanSceneCompiler(8)
            let before = compiler.Compile(root, Color.Black, 320.0F, 180.0F).FrameVersion
            let _ = compiler.BuildDamage(0uL, before, 1.0F, 1.0F, 320u, 180u, out _, out _)
            child.BackgroundColor = Color.Rgba(40, 180, 120, 128)
            child.BumpScenePaintVersion()
            let after = compiler.Compile(root, Color.Black, 320.0F, 180.0F).FrameVersion
            let hasDamage = compiler.BuildDamage(before, after, 1.0F, 1.0F, 320u, 180u, out var region, out var fullRedraw)
            Assert.True(hasDamage)
            Assert.False(fullRedraw)
            let expected = behind
                ? VulkanDamageRegion{X: 38, Y: 28, Width: 224, Height: 124}
                : VulkanDamageRegion{X: 80, Y: 60, Width: 30, Height: 20}
            Assert.Equal(expected.X, region.X)
            Assert.Equal(expected.Y, region.Y)
            Assert.Equal(expected.Width, region.Width)
            Assert.Equal(expected.Height, region.Height)
        }

        const width = 320u
        const height = 180u
        let journal = VulkanSceneDamageJournal(4)
        let oldBounds = ConservativeBounds{X: 20.0F, Y: 30.0F, Width: 40.0F, Height: 20.0F}
        let newBounds = ConservativeBounds{X: 22.0F, Y: 34.0F, Width: 60.0F, Height: 20.0F}
        journal.BeginVersion(1uL)
        journal.EndVersion()
        AssertJournalFull(journal, 0uL, 1uL, 1.0F, width, height)
        AssertJournalNone(journal, 1uL, 1uL, 1.0F, width, height)
        AssertJournalFull(journal, 1uL, 1uL, 2.0F, width, height)
        AssertJournalFull(journal, 1uL, 1uL, 2.0F, width * 2u, height)
        journal.BeginVersion(2uL)
        journal.EndVersion()
        AssertJournalFull(journal, 1uL, 2uL, 1.0F, width, height)
        journal.BeginVersion(3uL)
        journal.EndVersion()
        AssertJournalNone(journal, 2uL, 3uL, 1.0F, width, height)
        journal.BeginVersion(4uL)
        journal.AddChange(oldBounds, true, newBounds, true)
        journal.EndVersion()
        Assert.True(journal.BuildSince(3uL, 4uL, 1.0F, 1.0F, width, height, out var bounded, out var boundedFull))
        Assert.False(boundedFull)
        Assert.Equal(20, bounded.X)
        Assert.Equal(30, bounded.Y)
        Assert.Equal(62, bounded.Width)
        Assert.Equal(24, bounded.Height)

        let gap = VulkanSceneDamageJournal(2)
        gap.BeginVersion(1uL)
        gap.EndVersion()
        AssertJournalFull(gap, 0uL, 1uL, 1.0F, width, height)
        gap.BeginVersion(2uL)
        gap.EndVersion()
        AssertJournalNone(gap, 1uL, 2uL, 1.0F, width, height)
        gap.BeginVersion(3uL)
        gap.EndVersion()
        AssertJournalFull(gap, 1uL, 3uL, 1.0F, width, height)

        journal.Reset()
        journal.BeginVersion(5uL)
        journal.EndVersion()
        AssertJournalFull(journal, 5uL, 5uL, 1.0F, width, height)

        let retry = VulkanSceneDamageJournal(2)
        retry.BeginVersion(1uL)
        retry.EndVersion()
        AssertJournalFull(retry, 0uL, 1uL, 1.0F, width, height)
        retry.BeginVersion(2uL)
        retry.AddChange(oldBounds, true, newBounds, true)
        AssertJournalFull(retry, 1uL, 2uL, 1.0F, width, height)
        retry.EndVersion()
    }

    private func AssertPortalOrder(frame SceneFrame, first Color, second Color) {
        Assert.Equal(4, frame.DrawRefCount)
        let expected = []uint32{
            Color.Rgb(18, 24, 36).ToPackedRgba(),
            Color.Rgb(180, 40, 40).ToPackedRgba(),
            first.ToPackedRgba(),
            second.ToPackedRgba(),
        }
        for i in 0 ... expected.Length {
            let draw = frame.DrawRefs[i]
            Assert.Equal(SceneDrawKind.SolidBox, draw.Kind)
            Assert.Equal(expected[i], frame.SolidBoxes[draw.Index].Color)
        }
    }

    private func AssertJournalNone(journal VulkanSceneDamageJournal, applied uint64, current uint64, scaleX float32, width uint32, height uint32) {
        let hasDamage = journal.BuildSince(applied, current, scaleX, 1.0F, width, height, out var region, out var full)
        Assert.False(hasDamage)
        Assert.False(full)
        Assert.True(region.IsEmpty)
    }

    private func AssertJournalFull(journal VulkanSceneDamageJournal, applied uint64, current uint64, scaleX float32, width uint32, height uint32) {
        let hasDamage = journal.BuildSince(applied, current, scaleX, 1.0F, width, height, out var region, out var full)
        Assert.True(hasDamage)
        Assert.True(full)
        Assert.Equal(0, region.X)
        Assert.Equal(0, region.Y)
        Assert.Equal(int32(width), region.Width)
        Assert.Equal(int32(height), region.Height)
    }

    @Fact
    func PaintSlotTransformAndOutlineInvalidateSubtreeCullingAndHitTesting() {
        let cell = TransformCullCell()
        let window = Window{ Root: cell, Size: LayoutSize(200, 100) }
        try {
            window.UpdateTree()
            let root = window.Tree!!
            let outer = cell.OuterHandle.AttachedNode()!!
            let child = cell.ChildHandle.AttachedNode()!!
            Assert.True(outer.SubtreeCullable)
            Assert.True(outer.HitContained)
            Assert.True(child.SubtreeCullable)

            let compiler = VulkanSceneCompiler(64)
            compiler.Compile(root, Color.Black, 200.0F, 100.0F)
            Assert.Equal(2, compiler.Frame.SolidBoxCount)

            cell.TranslateAnim.Set(Point{ X: 160.0, Y: 0.0 })
            window.UpdateTree()

            Assert.False(child.SubtreeCullable)
            Assert.False(outer.SubtreeCullable)
            Assert.False(child.HitContained)
            Assert.False(outer.HitContained)
            Assert.False(child.PaintContained)
            Assert.False(outer.PaintContained)

            PlatformInput.For(window).PointerMove(0, PointerDevice.Mouse, 60.0, 20.0, KeyModifiers.None, 0.0F)
            PlatformInput.For(window).PointerPress(0, PointerDevice.Mouse, 60.0, 20.0, PointerButton.Primary, KeyModifiers.None, 1.0F)
            PlatformInput.For(window).PointerRelease(0, PointerDevice.Mouse, 60.0, 20.0, PointerButton.Primary, KeyModifiers.None, 0.0F)
            window.UpdateTree()
            Assert.Equal(1, cell.ChildClicks)

            compiler.Compile(root, Color.Black, 200.0F, 100.0F)
            Assert.Equal(3, compiler.Frame.SolidBoxCount)

            cell.TranslateAnim.Set(Point{ X: 0.0, Y: 0.0 })
            window.UpdateTree()
            Assert.False(child.HasVisualTransform)
            Assert.False(child.SubtreeCullable)

            let outlined = cell.OutlineHandle.AttachedNode()!!
            Assert.True(outlined.SubtreeCullable)
            Assert.True(outlined.PaintContained)
            cell.ShowOutline = true
            cell.RequestRebuild()
            window.UpdateTree()
            Assert.True(outlined.HasOutlineState)
            Assert.False(outlined.SubtreeCullable)
            Assert.False(outlined.PaintContained)
        } finally {
            window.Close()
        }
    }

    @Fact
    func VulkanTimestampClampsOverflowAndHandlesWraparound() {
        Assert.Equal(uint64.MaxValue, VulkanTimestamp.Nanoseconds(uint64.MaxValue, 1000.0F))
        Assert.Equal(0uL, VulkanTimestamp.Nanoseconds(100uL, 0.0F))
        Assert.Equal(0uL, VulkanTimestamp.Nanoseconds(100uL, -1.0F))
        Assert.Equal(0uL, VulkanTimestamp.Nanoseconds(100uL, float32.NaN))
        Assert.Equal(0uL, VulkanTimestamp.Nanoseconds(100uL, float32.PositiveInfinity))

        let mask32 = VulkanTimestamp.BuildMask(32u)
        Assert.Equal(0xFFFF_FFFFuL, mask32)
        Assert.Equal(15uL, VulkanTimestamp.ElapsedTicks(0xFFFF_FFF6uL, 5uL, mask32))
    }
}

internal class TransformCullCell : Cell {
    internal let OuterHandle ElementHandle = ElementHandle()
    internal let ChildHandle ElementHandle = ElementHandle()
    internal let OutlineHandle ElementHandle = ElementHandle()
    internal let TranslateAnim Anim[Point]
    internal var ShowOutline bool
    internal var ChildClicks int32

    init() {
        TranslateAnim = Animate(Point{})
    }

    protected override func Build() Blob {
        let outlined = Container{
            Handle: OutlineHandle, Position: PositionType.Absolute,
            Left: 10, Top: 70, Width: 40, Height: 20, BackgroundColor: Color.Rgb(40, 80, 220),
        }
        if ShowOutline {
            outlined.OutlineWidth = Length.Px(6)
            outlined.OutlineColor = Color.Rgb(40, 200, 80)
        }
        return Container{
            Width: 200, Height: 100, Position: PositionType.Relative,
            Container{
                Handle: OuterHandle, Position: PositionType.Absolute,
                Left: -120, Top: 0, Width: 80, Height: 60, Overflow: Overflow.Visible,
                Container{
                    Handle: ChildHandle, Width: 80, Height: 60, BackgroundColor: Color.Rgb(220, 40, 60),
                    Animated: AnimatedStyle{ Translate: TranslateAnim },
                    OnClick: () -> { ChildClicks++ },
                },
            },
            outlined,
        }
    }
}
