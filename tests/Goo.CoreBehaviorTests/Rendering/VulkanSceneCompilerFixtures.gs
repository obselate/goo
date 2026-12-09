package Goo

import System
import System.Runtime.CompilerServices
import Xunit

public class VulkanSceneCompilerFixtures {
    @Fact
    public func TranslationSnappingComposesInWindowSpaceContract() -> UiTestThread.Check(
        check_TranslationSnappingComposesInWindowSpaceContract
    )

    private func check_TranslationSnappingComposesInWindowSpaceContract() bool {
        let chain = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 100,
                Height: 100,
                Transform: Transform{TranslateX: 0.4},
                TransformOriginX: 0,
                Container{
                    Width: 100,
                    Height: 100,
                    Transform: Transform{TranslateX: 0.3},
                    TransformOriginX: 0,
                    Container{
                        Width: 100,
                        Height: 100,
                        Transform: Transform{TranslateX: -0.3},
                        TransformOriginX: 0,
                        Container{Width: 20, Height: 20, Transform: Transform{TranslateX: 0.1}, TransformOriginX: 0},
                    },
                },
            }
        )
        try {
            let layout = Layout()
            layout.SetPixelDensity(1.25F)
            layout.Calculate(chain, 100.0F, 100.0F)
            var current = chain
            var total = 0.0F
            var previous = 0.0F
            for move in[]float32{0.4F, 0.3F, -0.3F, 0.1F} {
                total += move
                let expected = MathF.Round(total * 1.25F) / 1.25F
                if TransformGeometry.WindowMatrix(current).TX != expected
                || TransformGeometry.Matrix(current).TX != expected - previous {
                    return false
                }
                previous = expected
                if current.Children.Count > 0 {
                    current = current.Children[0]
                }
            }
        } finally {
            NodeLifecycle.DisposeTree(chain)
        }
        for transform in[]Transform{
            Transform{TranslateX: 0.4},
            Transform{TranslateX: 0.4, Scale: 1.5},
            Transform{TranslateX: 0.4, Rotate: 90},
            Transform{TranslateX: 0.4, SkewX: 10},
        } {
            let root = Reconciler{Res: Resolver{}}.Mount(
                Container{
                    Width: 100,
                    Height: 100,
                    Transform: transform,
                    TransformOriginX: 0,
                    TransformOriginY: 0,
                    Container{
                        Width: 20,
                        Height: 20,
                        BackgroundColor: Color.White,
                        Transform: Transform{TranslateX: 0.4},
                        TransformOriginX: 0,
                        TransformOriginY: 0
                    },
                }
            )
            try {
                let layout = Layout()
                layout.SetPixelDensity(1.25F)
                layout.Calculate(root, 100.0F, 100.0F)
                let child = root.Children[0]
                let local = TransformGeometry.Matrix(child)
                let outer = TransformGeometry.Matrix(root)
                let world = TransformGeometry.WindowMatrix(child)
                let pure = transform.Scale == 1 && transform.Rotate == 0 && transform.SkewX == 0
                if pure {
                    if world.TX * 1.25F != 1.0F || local.TX != 0.8F || outer.TX != 0.0F {
                        return false
                    }
                } else if local.TX != 0.4F || outer.TX != 0.4F
                || world.TX != outer.A * 0.4F + outer.TX {
                    return false
                }
                let compiler = VulkanSceneCompiler(64)
                compiler.Compile(root, Color.Transparent, 100.0F, 100.0F)
                if compiler.Frame.TransformCount != 2 {
                    return false
                }
                let drawn = compiler.Frame.Transforms[1]
                let parent = compiler.Frame.Transforms[drawn.ParentIndex]
                if drawn.TX != local.TX || parent.TX != outer.TX
                || parent.A * drawn.TX + parent.C * drawn.TY + parent.TX != world.TX {
                    return false
                }
            } finally {
                NodeLifecycle.DisposeTree(root)
            }
        }
        for move in[]float32{-1.3F, -0.4F, 0.1F, 0.4F, 0.6F, 1.3F} {
            let root = Reconciler{Res: Resolver{}}.Mount(
                Container{
                    Width: 100,
                    Height: 100,
                    Transform: Transform{TranslateX: float64(move)},
                    TransformOriginX: 0,
                    TransformOriginY: 0,
                    Container{
                        Width: 20,
                        Height: 20,
                        Transform: Transform{Scale: 1.5, TranslateX: 0.4},
                        TransformOriginX: 0,
                        TransformOriginY: 0
                    },
                }
            )
            try {
                let layout = Layout()
                layout.SetPixelDensity(move == 0.1F ? 0.0F : 1.25F)
                layout.Calculate(root, 100.0F, 100.0F)
                let density = TransformGeometry.PixelDensity(root)
                if move == 0.1F && density != 1.0F {
                    return false
                }
                let parent = TransformGeometry.WindowMatrix(root)
                let child = TransformGeometry.WindowMatrix(root.Children[0])
                if parent.TX * density != MathF.Round(move * density)
                || MathF.Abs((parent.TX - move) * density) > 0.5F
                || child.TX != parent.TX + 0.4F {
                    return false
                }
            } finally {
                NodeLifecycle.DisposeTree(root)
            }
        }
        return true
    }

    @Fact
    public func TransparentLeafChunksMatchGenericPaint() -> UiTestThread.Check(
        check_TransparentLeafChunksMatchGenericPaint
    )

    private func check_TransparentLeafChunksMatchGenericPaint() bool {
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 120,
                Height: 100,
                Container{Width: 40, Height: 20, Opacity: 0.5, BorderRadius: 8},
                Container{Width: 40, Height: 20, BackgroundColor: Color.White},
            }
        )
        try {
            Layout().Calculate(root, 120.0F, 100.0F)
            let compiler = VulkanSceneCompiler(64)
            let actual = compiler.Compile(root, Color.Transparent, 120.0F, 100.0F)
            root.Children[0].Hovered = true
            let oracle = VulkanSceneCompiler(64)
            let expected = oracle.Compile(root, Color.Transparent, 120.0F, 100.0F)
            if actual.ChunkCount != expected.ChunkCount || actual.DrawCount != expected.DrawCount
            || actual.VisibleNodeCount != expected.VisibleNodeCount
            || actual.EmittedNodeCount != expected.EmittedNodeCount
            || actual.UnsupportedPrimitiveCount != expected.UnsupportedPrimitiveCount {
                return false
            }
            for index in 0 ... compiler.Frame.ChunkCount {
                let left = compiler.Frame.Chunks[index]
                let right = oracle.Frame.Chunks[index]
                if left.OwnerId != right.OwnerId || left.ContentKey != right.ContentKey
                || left.TransformKey != right.TransformKey
                || left.DrawCount != right.DrawCount || left.ResourceCount != right.ResourceCount {
                    return false
                }
            }
            let leaf = root.Children[0]
            leaf.Hovered = false
            leaf.BackgroundColor = Color.White
            leaf.BumpScenePaintVersion()
            compiler.Compile(root, Color.Transparent, 120.0F, 100.0F)
            if compiler.Frame.SolidBoxCount + compiler.Frame.RoundedBoxCount != 2 {
                return false
            }
            leaf.BackgroundColor = Color.Transparent
            leaf.BumpScenePaintVersion()
            compiler.Compile(root, Color.Transparent, 120.0F, 100.0F)
            return compiler.Frame.SolidBoxCount == 1 && compiler.Frame.RoundedBoxCount == 0
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func OpaqueViewportRootSkipsCoveredBackground() -> UiTestThread.Check(
        check_OpaqueViewportRootSkipsCoveredBackground
    )

    private func check_OpaqueViewportRootSkipsCoveredBackground() bool {
        let resolver = Resolver{}
        let root = Reconciler{Res: resolver}.Mount(
            Container{Width: 100, Height: 100, BackgroundColor: Color.Rgb(255, 0, 0),}
        )
        resolver.FlushEffects()
        Layout().Calculate(root, 100.0F, 100.0F)
        try {
            let compiler = VulkanSceneCompiler(64)
            if compiler.Compile(root, Color.Black, 100.0F, 100.0F).BackgroundDrawn {
                return false
            }
            root.Opacity = 0.5F
            root.BumpScenePaintVersion()
            if !compiler.Compile(root, Color.Black, 100.0F, 100.0F).BackgroundDrawn {
                return false
            }
            if compiler.Frame.SolidBoxes[compiler.Frame.SolidBoxCount - 1].Opacity != 0.5F {
                return false
            }
            root.Opacity = 1.0F
            root.BorderRadius = Length.Px(8)
            root.BumpScenePaintVersion()
            if !compiler.Compile(root, Color.Black, 100.0F, 100.0F).BackgroundDrawn {
                return false
            }
            root.BorderRadius = Length.Px(0)
            root.BumpScenePaintVersion()
            return compiler.Compile(root, Color.Black, 101.0F, 100.0F).BackgroundDrawn
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func OwnerIdentitySurvivesCompilerHandoff() -> UiTestThread.Check(check_OwnerIdentitySurvivesCompilerHandoff)

    private func check_OwnerIdentitySurvivesCompilerHandoff() bool {
        let resolver = Resolver{}
        let root = Reconciler{Res: resolver}.Mount(
            Container{Width: 100, Height: 100, BackgroundColor: Color.Rgb(255, 0, 0),}
        )
        resolver.FlushEffects()
        Layout().Calculate(root, 100.0F, 100.0F)
        try {
            let first = VulkanSceneCompiler(64)
            let second = VulkanSceneCompiler(64)
            let firstId = first.Compile(root, Color.Transparent, 100.0F, 100.0F).RootOwnerId
            let secondId = second.Compile(root, Color.Transparent, 100.0F, 100.0F).RootOwnerId
            if firstId == 0uL || secondId == 0uL {
                return false
            }
            if first.Compile(root, Color.Transparent, 100.0F, 100.0F).RootOwnerId != firstId {
                return false
            }
            return second.Compile(root, Color.Transparent, 100.0F, 100.0F).RootOwnerId == secondId
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func ReboundMountGetsFreshCompilerOwners() -> UiTestThread.Check(check_ReboundMountGetsFreshCompilerOwners)

    private func check_ReboundMountGetsFreshCompilerOwners() bool {
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let root = reconciler.Mount(Container{Width: 100, Height: 100, BackgroundColor: Color.Rgb(255, 0, 0),})
        Layout().Calculate(root, 100.0F, 100.0F)
        try {
            let first = VulkanSceneCompiler(64)
            let second = VulkanSceneCompiler(64)
            let priorFirstId = first.Compile(root, Color.Transparent, 100.0F, 100.0F).RootOwnerId
            let priorSecondId = second.Compile(root, Color.Transparent, 100.0F, 100.0F).RootOwnerId
            if priorFirstId == 0uL || priorSecondId == 0uL {
                return false
            }
            NodeLifecycle.DisposeTree(root)
            if !root.TryBeginRebind() {
                return false
            }
            let color = Color.Rgb(0, 0, 255)
            let rebound = reconciler.Diff(root, Container{Width: 100, Height: 100, BackgroundColor: color,})
            if !Object.ReferenceEquals(root, rebound) {
                return false
            }
            Layout().Calculate(root, 100.0F, 100.0F)
            let firstId = first.Compile(root, Color.Transparent, 100.0F, 100.0F).RootOwnerId
            if firstId == 0uL || firstId == priorFirstId || first.Frame.SolidBoxCount != 1
            || first.Frame.SolidBoxes[0].Color != color.ToPackedRgba() {
                return false
            }
            let secondId = second.Compile(root, Color.Transparent, 100.0F, 100.0F).RootOwnerId
            if secondId == 0uL || secondId == priorSecondId || second.Frame.SolidBoxCount != 1
            || second.Frame.SolidBoxes[0].Color != color.ToPackedRgba() {
                return false
            }
            return first.Compile(root, Color.Transparent, 100.0F, 100.0F).RootOwnerId == firstId
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func RectangleUpdatesPreserveFloatBits() -> UiTestThread.Check(check_RectangleUpdatesPreserveFloatBits)

    private func check_RectangleUpdatesPreserveFloatBits() bool {
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{Width: 100, Height: 100, BackgroundColor: Color.Rgb(255, 0, 0),}
        )
        Layout().Calculate(root, 100.0F, 100.0F)
        try {
            let compiler = VulkanSceneCompiler(64)
            compiler.Compile(root, Color.Transparent, 100.0F, 100.0F)
            var bounds = root.Rect
            bounds.X = BitConverter.Int32BitsToSingle(int32.MinValue)
            root.Rect = bounds
            compiler.Compile(root, Color.Transparent, 100.0F, 100.0F)
            return compiler.Frame.SolidBoxCount == 1
            && BitConverter.SingleToInt32Bits(compiler.Frame.SolidBoxes[0].Bounds.X) == int32.MinValue
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func DirtySubtreeRecompileMatchesFresh() -> UiTestThread.Check(check_DirtySubtreeRecompileMatchesFresh)

    private func check_DirtySubtreeRecompileMatchesFresh() bool {
        let create = (clipped bool, color Color) -> Container{
            Width: 120,
            Height: 100,
            Container{
                Key: "changed",
                Width: 50,
                Height: 40,
                BackgroundColor: color,
                OverflowX: clipped ? Overflow.Hidden : Overflow.Visible,
                OverflowY: clipped ? Overflow.Hidden : Overflow.Visible,
            },
            Container{
                Key: "retained",
                Width: 50,
                Height: 40,
                OverflowX: Overflow.Hidden,
                OverflowY: Overflow.Hidden,
                Container{Width: 20, Height: 20, BackgroundColor: Color.White},
            },
        }
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let root = reconciler.Mount(create(false, Color.Black))
        let oracleRoot = Reconciler{Res: Resolver{}}.Mount(create(true, Color.White))
        try {
            Layout().Calculate(root, 120.0F, 100.0F)
            let compiler = VulkanSceneCompiler(64)
            compiler.Compile(root, Color.Transparent, 120.0F, 100.0F)
            compiler.Compile(root, Color.Transparent, 120.0F, 100.0F)
            if compiler.CacheCompileCount != 0 || compiler.CacheHitCount <= 0
            || compiler.RetainedOwnerCount != 4 {
                return false
            }
            let precedingVersion = compiler.LastResult.FrameVersion
            var region VulkanDamageRegion
            var fullRedraw bool
            if !compiler.BuildDamage(0uL, precedingVersion, 1.0F, 1.0F, 120u, 100u, out region, out fullRedraw) ||
                !fullRedraw {
                return false
            }
            reconciler.Diff(root, create(false, Color.White))
            resolver.FlushEffects()
            Layout().Calculate(root, 120.0F, 100.0F)
            let changed = compiler.Compile(root, Color.Transparent, 120.0F, 100.0F)
            let changedOwner = compiler.OwnerId(root.Children[0])
            let retainedOwner = compiler.OwnerId(root.Children[1].Children[0])
            var changedVerified = false
            var retainedVerified = false
            for index in 0 ... compiler.Frame.ChunkCount {
                let chunk = compiler.Frame.Chunks[index]
                if chunk.OwnerId == changedOwner && chunk.DrawCount > 0 {
                    if !chunk.Dirty || chunk.CachedHit {
                        return false
                    }
                    changedVerified = true
                }
                if chunk.OwnerId == retainedOwner && chunk.DrawCount > 0 {
                    if chunk.Dirty || !chunk.CachedHit {
                        return false
                    }
                    retainedVerified = true
                }
            }
            if !changedVerified || !retainedVerified {
                return false
            }
            if !compiler.BuildDamage(
                precedingVersion,
                changed.FrameVersion,
                1.0F,
                1.0F,
                120u,
                100u,
                out region,
                out fullRedraw
            ) ||
                fullRedraw ||
                region.IsEmpty {
                return false
            }
            reconciler.Diff(root, create(true, Color.White))
            resolver.FlushEffects()
            Layout().Calculate(root, 120.0F, 100.0F)
            compiler.Compile(root, Color.Transparent, 120.0F, 100.0F)
            if compiler.CacheHitCount < 2 || compiler.CacheCompileCount < 1 {
                return false
            }
            Layout().Calculate(oracleRoot, 120.0F, 100.0F)
            let oracle = VulkanSceneCompiler(64)
            oracle.Compile(oracleRoot, Color.Transparent, 120.0F, 100.0F)
            let actual = compiler.Frame
            let expected = oracle.Frame
            if actual.DrawRefCount != expected.DrawRefCount {
                return false
            }
            for index in 0 ... actual.DrawRefCount {
                let left = actual.DrawRefs[index]
                let right = expected.DrawRefs[index]
                if left.Kind != right.Kind || left.Flags != right.Flags || left.ClipChainId != right.ClipChainId
                || actual.DrawContentDigest(left) != expected.DrawContentDigest(right) {
                    return false
                }
            }
            return compiler.RangeRetainedBytes <= 16L * 1024L * 1024L
            && compiler.RangePeakBytes <= 16L * 1024L * 1024L
        } finally {
            NodeLifecycle.DisposeTree(root)
            NodeLifecycle.DisposeTree(oracleRoot)
        }
    }

    @Fact
    public func AnimatedStrokeRetainsResidentSibling() -> UiTestThread.Check(check_AnimatedStrokeRetainsResidentSibling)

    private func check_AnimatedStrokeRetainsResidentSibling() bool {
        let owner = VectorPathNormalizedOwner(1, 1, 0.0, 0.0, 20.0, 20.0)
        let path = VectorPath.CreateMutableNormalized(owner, 0.0, 0.0, 20.0, 20.0)
        let curves = []PathQuadratic{PathGeometry.Quadratic(2.0F, 10.0F, 10.0F, 10.0F, 18.0F, 10.0F)}
        let contours = []PathContour{PathGeometry.Contour(0, 1, false)}
        if !path.UpdateNormalized(curves, 1, contours, 1) {
            return false
        }
        let siblingPath = VectorPath.Parse("M 2 2 L 18 2 L 10 18 Z", 20.0, 20.0)
        let create = (end float64) -> Container{
            Width: 100,
            Height: 100,
            Container{
                Width: 20,
                Height: 20,
                Shape{Width: 20, Height: 20, Path: path, Stroke: Stroke(Color.White, 2.0), StrokeEnd: end,}
            },
            Container{Width: 20, Height: 20, Shape{Width: 20, Height: 20, Path: siblingPath, Fill: Color.White,}},
        }
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let root = reconciler.Mount(create(1.0))
        let compiler = VulkanSceneCompiler(64)
        let frame = compiler.Frame
        let compile = () -> compiler.Compile(root, Color.Transparent, 100.0F, 100.0F)
        let changeStroke = (end float64) -> {
            reconciler.Diff(root, create(end))
            resolver.FlushEffects()
        }
        try {
            Layout().Calculate(root, 100.0F, 100.0F)
            compile()
            if frame.AnalyticPathBandCount != 2 {
                return false
            }
            let strokeEncodingId = frame.AnalyticPathBands[0].Encoding!!.EncodingId
            var previousRevision = frame.AnalyticPathBands[0].GeometryRevision
            let siblingEncodingId = frame.AnalyticPathBands[1].Encoding!!.EncodingId
            let siblingRevision = frame.AnalyticPathBands[1].GeometryRevision
            for end in[]float64{0.8, 0.6, 0.4} {
                changeStroke(end)
                if compile().PathResourceDeferred || compiler.CacheHitCount == 0 || compiler.CacheCompileCount == 0
                || frame.AnalyticPathBandCount != 2 {
                    return false
                }
                let current = frame.AnalyticPathBands[0]
                if current.Encoding!!.EncodingId != strokeEncodingId
                || current.GeometryRevision <= previousRevision
                || frame.AnalyticPathBands[1].Encoding!!.EncodingId != siblingEncodingId
                || frame.AnalyticPathBands[1].GeometryRevision != siblingRevision {
                    return false
                }
                previousRevision = current.GeometryRevision
                if end == 0.4 {
                    if compile().PathResourceDeferred || compiler.CacheCompileCount != 0 || compiler.CacheHitCount == 0
                    || frame.AnalyticPathBandCount != 2
                    || frame.AnalyticPathBands[0].Encoding!!.EncodingId != strokeEncodingId
                    || frame.AnalyticPathBands[0].GeometryRevision != previousRevision {
                        return false
                    }
                }
            }
            changeStroke(0.2)
            if compile().PathResourceDeferred || compiler.CacheHitCount == 0
            || frame.AnalyticPathBandCount != 2 {
                return false
            }
            let stroke = root.Children[0].Children[0]
            let expected = PathBandEncoder.EnsureEncoded(
                ShapeGeometry.Stroke(stroke, ShapeGeometry.Resolve(stroke, stroke.Rect))
            )!!
            let current = frame.AnalyticPathBands[0]
            if current.Encoding!!.EncodingId != strokeEncodingId
            || current.GeometryRevision <= previousRevision
            || current.Encoding!!.EncodingId != expected.EncodingId
            || current.GeometryRevision != expected.GeometryRevision
            || current.AtlasWordCount != uint32(expected.WordCount) {
                return false
            }
            compile()
            return compiler.CacheHitCount > 0 && compiler.CacheCompileCount == 0 && frame.AnalyticPathBandCount == 2
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func LayerPaintCoverageSurvivesViewportClipping() -> UiTestThread.Check(
        check_LayerPaintCoverageSurvivesViewportClipping
    )

    private func check_LayerPaintCoverageSurvivesViewportClipping() bool {
        let create = (height int32) -> Container{
            Width: 100,
            Height: 100,
            Opacity: 0.5,
            BackgroundColor: Color.Black,
            Container{
                Position: PositionType.Absolute,
                Left: 0,
                Top: 0,
                Width: 80,
                Height: Length.Px(float64(height)),
                BackgroundColor: Color.White,
            },
        }
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let root = reconciler.Mount(create(300))
        try {
            Layout().Calculate(root, 100.0F, 100.0F)
            let compiler = VulkanSceneCompiler(64)
            compiler.Compile(root, Color.Transparent, 100.0F, 100.0F)
            compiler.Compile(root, Color.Transparent, 100.0F, 100.0F)
            if compiler.CacheHitCount != 1 || compiler.CacheCompileCount != 1
            || compiler.Frame.LayerCount != 2 {
                return false
            }
            let retained = compiler.Frame.Layers[0]
            if compiler.Frame.Layer(0).Bounds.Height != 100.0F
            || retained.Bounds.Height != 300.0F || retained.ExtentHeight != 100u {
                return false
            }
            reconciler.Diff(root, create(400))
            resolver.FlushEffects()
            Layout().Calculate(root, 100.0F, 100.0F)
            compiler.Compile(root, Color.Transparent, 100.0F, 100.0F)
            let changed = compiler.Frame.Layers[0]
            return changed.Bounds.Height == 400.0F && compiler.Frame.Layer(0).Bounds.Height == 100.0F
            && changed.ExtentHeight == 100u
            && compiler.Frame.LayerCoverage.Length <= compiler.LastResult.VisibleNodeCount * 2
            && compiler.RangePeakBytes <= 16L * 1024L * 1024L
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func ScrollOffsetRetainsCanonicalContent() -> UiTestThread.Check(check_ScrollOffsetRetainsCanonicalContent)

    private func check_ScrollOffsetRetainsCanonicalContent() bool {
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 100,
                Height: 100,
                OverflowY: Overflow.Scroll,
                Container{Width: 80, Height: 80, FlexShrink: 0, BackgroundColor: Color.White},
                Container{Width: 80, Height: 80, FlexShrink: 0, BackgroundColor: Color.Black},
                Container{Width: 80, Height: 80, FlexShrink: 0, BackgroundColor: Color.White},
            }
        )
        try {
            let layout = Layout()
            layout.Calculate(root, 100.0F, 100.0F)
            let compiler = VulkanSceneCompiler(64)
            compiler.Compile(root, Color.Transparent, 100.0F, 100.0F)
            let first = root.Children[0]
            let bounds = first.Rect
            let paintVersion = first.ScenePaintVersion
            root.ScrollY = 37.5F
            root.ScrollTargetY = 37.5F
            layout.RefreshRects(root)
            compiler.Compile(root, Color.Transparent, 100.0F, 100.0F)
            return first.Rect.Y == bounds.Y && first.ScenePaintVersion == paintVersion
            && TransformGeometry.BoundsToWindow(first).Y == bounds.Y - 38.0F
            && compiler.CacheHitCount > 0 && compiler.CacheCompileCount == 1
            && compiler.Frame.Transforms.Length <= compiler.LastResult.VisibleNodeCount * 3
            && compiler.RangePeakBytes <= 16L * 1024L * 1024L
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func PopulatedContainerSurvivesPaintCacheCompaction() -> UiTestThread.Check(
        check_PopulatedContainerSurvivesPaintCacheCompaction
    )

    private func check_PopulatedContainerSurvivesPaintCacheCompaction() bool {
        let targetColor = Color.Rgb(200, 100, 50)
        let targetPacked = targetColor.ToPackedRgba()
        let build = (populated bool, withBorder bool) -> {
            let churn = Container{Key: "churn", Width: 100, Height: 64}
            for i in 0 ... 32 {
                churn.Children.Add(
                    Container{
                        Width: 2,
                        Height: 2,
                        BackgroundColor: Color.White,
                        BorderWidth: withBorder ? 1 : 0,
                        BorderColor: Color.Black,
                    }
                )
            }
            let row = Container{Key: "row", Width: 100}
            if populated {
                row.Children.Add(Container{Width: 80, Height: 24, BackgroundColor: targetColor,})
            }
            return Container{Width: 120, Height: 120, row, churn}
        }
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let root = reconciler.Mount(build(false, false))
        try {
            let layout = Layout()
            resolver.FlushEffects()
            layout.Calculate(root, 120.0F, 120.0F)
            let compiler = VulkanSceneCompiler(64)
            compiler.Compile(root, Color.Transparent, 120.0F, 120.0F)

            reconciler.Diff(root, build(true, false))
            resolver.FlushEffects()
            layout.Calculate(root, 120.0F, 120.0F)
            compiler.Compile(root, Color.Transparent, 120.0F, 120.0F)

            var compacted = false
            for step in 0 ... 140 {
                let churn = root.Children[1]
                let withBorder = (step & 1) == 1
                for i in 0 ... churn.Children.Count {
                    let item = churn.Children[i]
                    let w = Length.Px(withBorder ? 1.0 : 0.0)
                    item.BorderLeftWidth = NodeLength{Unit: w.Unit, Value: w.Value}
                    item.BorderTopWidth = NodeLength{Unit: w.Unit, Value: w.Value}
                    item.BorderRightWidth = NodeLength{Unit: w.Unit, Value: w.Value}
                    item.BorderBottomWidth = NodeLength{Unit: w.Unit, Value: w.Value}
                    item.BumpScenePaintVersion()
                }
                compiler.Compile(root, Color.Transparent, 120.0F, 120.0F)
                if step > 4 && compiler.CacheCompileCount >= 25 {
                    compacted = true
                    break
                }
            }
            if !compacted {
                return false
            }

            compiler.Compile(root, Color.Transparent, 120.0F, 120.0F)
            let oracle = VulkanSceneCompiler(64)
            oracle.Compile(root, Color.Transparent, 120.0F, 120.0F)
            if compiler.Frame.SolidBoxCount != oracle.Frame.SolidBoxCount {
                return false
            }
            var foundTarget = false
            for i in 0 ... compiler.Frame.SolidBoxCount {
                if compiler.Frame.SolidBoxes[i].Color == targetPacked {
                    foundTarget = true
                    break
                }
            }
            return foundTarget
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func OffscreenOverflowVisibleSubtreeBlockCullingAndScrollDamage() -> UiTestThread.Check(
        check_OffscreenOverflowVisibleSubtreeBlockCullingAndScrollDamage
    )

    private func check_OffscreenOverflowVisibleSubtreeBlockCullingAndScrollDamage() bool {
        let scroller = Column{Width: 400, Height: 200, OverflowY: Overflow.Scroll, OverflowX: Overflow.Hidden,}
        for i in 0 ... 100 {
            let color = Color.Rgb((i * 37) % 255, (i * 73) % 255, (i * 19 + 40) % 255)
            scroller.Children.Add(
                Row{
                    Key: "row-" + i.ToString(),
                    Width: 400,
                    Height: 50,
                    FlexShrink: 0.0,
                    BoxShadow: BoxShadow{OffsetY: 1.0, Blur: 3.0, Color: Color.Rgba(0, 0, 0, 20)},
                    Row{Width: 200, Height: 50, Container{Width: 40, Height: 20, BackgroundColor: color},},
                }
            )
        }
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let root = reconciler.Mount(scroller)
        try {
            let layout = Layout()
            resolver.FlushEffects()
            layout.Calculate(root, 400.0F, 200.0F)
            if root.SubtreeChildBlocks == nil || !root.SubtreeHitBlocksValid {
                return false
            }

            let hadReplacesBefore = ShaderEffectProgram.HasReplacesBackdropPrograms
            let _ = BackdropBlurEffect.Shared
            if !hadReplacesBefore && ShaderEffectProgram.HasReplacesBackdropPrograms {
                return false
            }

            let compiler = VulkanSceneCompiler(128)
            let first = compiler.Compile(root, Color.White, 400.0F, 200.0F)
            if first.SkippedNodeCount < 90 || first.VisibleNodeCount >= 40 {
                return false
            }

            root.ScrollY = 1000.0F
            root.PlacedScrollY = 1000.0F
            let scrolled = compiler.Compile(root, Color.White, 400.0F, 200.0F)
            if !compiler.LastCompileDamaged || scrolled.SkippedNodeCount < 90 || scrolled.VisibleNodeCount >= 40 {
                return false
            }

            let oracle = VulkanSceneCompiler(128)
            let expected = oracle.Compile(root, Color.White, 400.0F, 200.0F)
            if scrolled.DrawCount != expected.DrawCount || compiler.Frame.SolidBoxCount != oracle.Frame.SolidBoxCount {
                return false
            }

            let visibleRow = root.Children[21]
            visibleRow.HasVisualTransform = true
            if visibleRow.SubtreeCullable || root.SubtreeCullable {
                return false
            }
            return true
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func RetainedCleanSubtreeSliceMatchesOracleAndInvalidatesOnDirty() -> UiTestThread.Check(
        check_RetainedCleanSubtreeSliceMatchesOracleAndInvalidatesOnDirty
    )

    private func check_RetainedCleanSubtreeSliceMatchesOracleAndInvalidatesOnDirty() bool {
        let left = Column{Key: "left", Width: 200, Height: 200}
        let right = Column{Key: "right", Width: 200, Height: 200}
        for i in 0 ... 12 {
            left.Children.Add(Container{Width: 180, Height: 14, BackgroundColor: Color.Rgb(20 + i * 10, 80, 160)})
            right.Children.Add(Container{Width: 180, Height: 14, BackgroundColor: Color.Rgb(160, 80, 20 + i * 10)})
        }
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let root = reconciler.Mount(Row{Width: 400, Height: 200, left, right})
        try {
            let layout = Layout()
            resolver.FlushEffects()
            layout.Calculate(root, 400.0F, 200.0F)

            let compiler = VulkanSceneCompiler(128)
            compiler.Compile(root, Color.Transparent, 400.0F, 200.0F)
            compiler.Compile(root, Color.Transparent, 400.0F, 200.0F)
            if compiler.SubtreeSliceHitCount < 1 {
                return false
            }

            let updatedColor = Color.Rgb(240, 30, 50)
            let target = root.Children[1].Children[2]
            target.BackgroundColor = updatedColor
            target.BumpScenePaintVersion()

            let actual = compiler.Compile(root, Color.Transparent, 400.0F, 200.0F)
            if compiler.SubtreeSliceHitCount < 1 || !compiler.LastCompileDamaged {
                return false
            }

            let oracle = VulkanSceneCompiler(128)
            let expected = oracle.Compile(root, Color.Transparent, 400.0F, 200.0F)
            if actual.ChunkCount != expected.ChunkCount
            || actual.DrawCount != expected.DrawCount
            || compiler.Frame.SolidBoxCount != oracle.Frame.SolidBoxCount {
                return false
            }
            let targetPacked = updatedColor.ToPackedRgba()
            var foundUpdated = false
            for i in 0 ... compiler.Frame.SolidBoxCount {
                if compiler.Frame.SolidBoxes[i].Color == targetPacked {
                    foundUpdated = true
                    break
                }
            }
            return foundUpdated
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func DeepLeafHoverAndScrollRetainAncestorAndSubtreeCaches() -> UiTestThread.Check(
        check_DeepLeafHoverAndScrollRetainAncestorAndSubtreeCaches
    )

    private func check_DeepLeafHoverAndScrollRetainAncestorAndSubtreeCaches() bool {
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        var current Blob = Container{Key: "leaf", Width: 40, Height: 20, BackgroundColor: Color.Rgb(20, 40, 200),}
        for depth in 0 ... 10 {
            current = Container{
                Key: "lvl-" + depth.ToString(),
                Width: 200,
                Height: 100,
                BackgroundColor: Color.Rgb(10 + depth * 4, 20 + depth * 4, 30 + depth * 4),
                current,
            }
        }
        let deepRoot = reconciler.Mount(current)
        try {
            resolver.FlushEffects()
            Layout().Calculate(deepRoot, 200.0F, 100.0F)
            let compiler = VulkanSceneCompiler(64)
            let _ = compiler.Compile(deepRoot, Color.Transparent, 200.0F, 100.0F)
            let _ = compiler.Compile(deepRoot, Color.Transparent, 200.0F, 100.0F)
            if compiler.CacheCompileCount != 0 {
                return false
            }
            var leaf = deepRoot
            while leaf.Children.Count > 0 {
                leaf = leaf.Children[0]
            }
            leaf.BackgroundColor = Color.Rgb(220, 50, 30)
            leaf.BumpScenePaintVersion()
            let _ = compiler.Compile(deepRoot, Color.Transparent, 200.0F, 100.0F)
            if compiler.CacheCompileCount != 1 || compiler.CacheHitCount < 10 {
                return false
            }
        } finally {
            NodeLifecycle.DisposeTree(deepRoot)
        }

        let scroller = Column{Width: 400, Height: 300, OverflowY: Overflow.Scroll, OverflowX: Overflow.Hidden,}
        for i in 0 ... 40 {
            let row = Row{Key: "srow-" + i.ToString(), Width: 400, Height: 40, FlexShrink: 0.0}
            for c in 0 ... 8 {
                row.Children.Add(
                    Container{Width: 40, Height: 20, BackgroundColor: Color.Rgb((i * 17 + c * 23) % 255, 80, 140),}
                )
            }
            scroller.Children.Add(row)
        }
        let scrollResolver = Resolver{}
        let scrollRoot = Reconciler{Res: scrollResolver}.Mount(scroller)
        try {
            scrollResolver.FlushEffects()
            Layout().Calculate(scrollRoot, 400.0F, 300.0F)
            let compiler = VulkanSceneCompiler(256)
            let _ = compiler.Compile(scrollRoot, Color.White, 400.0F, 300.0F)
            let _ = compiler.Compile(scrollRoot, Color.White, 400.0F, 300.0F)
            scrollRoot.ScrollY = 12.0F
            scrollRoot.PlacedScrollY = 12.0F
            let scrolled = compiler.Compile(scrollRoot, Color.White, 400.0F, 300.0F)
            if compiler.SubtreeSliceHitCount < 1 || !compiler.LastCompileDamaged {
                return false
            }
            let oracle = VulkanSceneCompiler(256)
            let expected = oracle.Compile(scrollRoot, Color.White, 400.0F, 300.0F)
            return scrolled.DrawCount == expected.DrawCount
            && compiler.Frame.SolidBoxCount == oracle.Frame.SolidBoxCount
        } finally {
            NodeLifecycle.DisposeTree(scrollRoot)
        }
    }

    @Fact
    public func HasAutoFocusSubtreeAndBlockHitTestingContract() -> UiTestThread.Check(
        check_HasAutoFocusSubtreeAndBlockHitTestingContract
    )

    private func check_HasAutoFocusSubtreeAndBlockHitTestingContract() bool {
        let list = Column{Width: 400, Height: 200, OverflowY: Overflow.Scroll, OverflowX: Overflow.Hidden}
        for i in 0 ... 100 {
            list.Children.Add(Button{Key: "hit-" + i.ToString(), Width: 400, Height: 50, FlexShrink: 0.0})
        }
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let root = reconciler.Mount(list)
        try {
            let layout = Layout()
            resolver.FlushEffects()
            layout.Calculate(root, 400.0F, 200.0F)
            if root.HasAutoFocusSubtree || !root.SubtreeHitBlocksValid {
                return false
            }

            let focus = FocusManager()
            focus.AfterTreeUpdated(root, resolver)
            if focus.FocusedNode() != nil {
                return false
            }

            guard let topHit = GooTestInternals.hitTopmost(root, 100.0F, 75.0F) else {
                return false
            }
            if topHit.Key != "hit-1" {
                return false
            }

            root.ScrollY = 1000.0F
            root.PlacedScrollY = 1000.0F
            guard let scrolledHit = GooTestInternals.hitTopmost(root, 100.0F, 75.0F) else {
                return false
            }
            if scrolledHit.Key != "hit-21" {
                return false
            }
        } finally {
            NodeLifecycle.DisposeTree(root)
        }

        let hiddenResolver = Resolver{}
        let hiddenReconciler = Reconciler{Res: hiddenResolver}
        let hiddenRoot = hiddenReconciler.Mount(
            Column{
                Width: 200,
                Height: 100,
                Container{
                    Key: "panel",
                    Width: 200,
                    Height: 100,
                    Visibility: Visibility.Hidden,
                    Button{Key: "auto-btn", Width: 100, Height: 40, AutoFocus: true},
                },
            }
        )
        try {
            hiddenResolver.FlushEffects()
            if !hiddenRoot.HasAutoFocusSubtree {
                return false
            }
            let focus = FocusManager()
            focus.AfterTreeUpdated(hiddenRoot, hiddenResolver)
            if focus.FocusedNode() != nil || !hiddenRoot.HasAutoFocusSubtree {
                return false
            }

            hiddenRoot.Children[0].Visibility = Visibility.Visible
            focus.AfterTreeUpdated(hiddenRoot, hiddenResolver)
            return focus.FocusedNode()?.Key == "auto-btn"
        } finally {
            NodeLifecycle.DisposeTree(hiddenRoot)
        }
    }

    @Fact
    public func OverflowFadeAndTextTrimmingFadeContract() -> UiTestThread.Check(
        check_OverflowFadeAndTextTrimmingFadeContract
    )

    private func check_OverflowFadeAndTextTrimmingFadeContract() bool {
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let root = reconciler.Mount(
            Column{
                Width: 220,
                Height: 200,
                Container{
                    Key: "scroll-fade",
                    Width: 200,
                    Height: 100,
                    OverflowY: Overflow.Scroll,
                    OverflowFade: Edges{Top: 24, Bottom: 24},
                    Container{Width: 200, Height: 300, FlexShrink: 0, BackgroundColor: Color.Rgb(40, 120, 220)},
                },
                Text{
                    Key: "text-fade-over",
                    Content: "A very long sidebar heading that definitely overflows 120px width",
                    Width: 120,
                    Height: 24,
                    TextWrap: TextWrap.NoWrap,
                    TextTrimming: TextTrimming.Fade,
                },
                Text{
                    Key: "text-fade-fit",
                    Content: "Short",
                    Width: 120,
                    Height: 24,
                    TextWrap: TextWrap.NoWrap,
                    TextTrimming: TextTrimming.Fade,
                },
                Text{
                    Key: "text-fade-rtl",
                    Content: "A very long heading forced right to left to verify inline end fade",
                    Width: 120,
                    Height: 24,
                    Direction: Direction.RightToLeft,
                    TextWrap: TextWrap.NoWrap,
                    TextTrimming: TextTrimming.Fade,
                    OverflowFade: Edges{Left: 18},
                },
            }
        )
        try {
            using let atlasSet = VulkanTextAtlasSet(262144uL)
            let textScene = VulkanTextScene(atlasSet)
            let layout = Layout()
            resolver.FlushEffects()
            layout.Calculate(root, 220.0F, 200.0F)
            let scroller = root.Children[0]
            let compiler = VulkanSceneCompiler(256)
            compiler.SetTextScene(textScene)
            let first = compiler.Compile(root, Color.White, 220.0F, 200.0F)
            if first.UnsupportedNodeCount != 0 || compiler.Frame.LayerCount != 0 {
                return false
            }
            var linearCount = 0
            var foundScrollAtTop = false
            var foundRtlFade = false
            for i in 0 ... compiler.Frame.ClipMaskCount {
                let mask = compiler.Frame.ClipMasks[i]
                if mask.LinearMask {
                    linearCount++
                    if mask.RadiusTopLeft == 0.0F && mask.RadiusBottomRight == 24.0F {
                        foundScrollAtTop = true
                    }
                    if mask.RadiusBottomLeft == 18.0F && mask.RadiusTopRight == 0.0F {
                        foundRtlFade = true
                    }
                }
            }
            if !foundScrollAtTop || !foundRtlFade || linearCount != 3 {
                return false
            }
            scroller.ScrollY = 10.0F
            scroller.PlacedScrollY = 10.0F
            let _ = compiler.Compile(root, Color.White, 220.0F, 200.0F)
            var foundClampedMid = false
            for i in 0 ... compiler.Frame.ClipMaskCount {
                let mask = compiler.Frame.ClipMasks[i]
                if mask.LinearMask && mask.RadiusTopLeft == 10.0F && mask.RadiusBottomRight == 24.0F {
                    foundClampedMid = true
                }
            }
            if !foundClampedMid {
                return false
            }
            scroller.ScrollY = 200.0F
            scroller.PlacedScrollY = 200.0F
            let _ = compiler.Compile(root, Color.White, 220.0F, 200.0F)
            var foundScrollAtBottom = false
            for i in 0 ... compiler.Frame.ClipMaskCount {
                let mask = compiler.Frame.ClipMasks[i]
                if mask.LinearMask && mask.RadiusTopLeft == 24.0F && mask.RadiusBottomRight == 0.0F {
                    foundScrollAtBottom = true
                }
            }
            if !foundScrollAtBottom {
                return false
            }
            let rtlText = root.Children[3]
            let rtlWidth = BoxGeometry.ContentWidth(rtlText)
            let rtlLayout = TextLayouts.For(rtlText, rtlWidth)
            return rtlLayout.Width > rtlWidth && root.Children[1].TextTrimming == TextTrimming.Fade
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func RoundedClipElisionAndLayerReasonsContract() -> UiTestThread.Check(
        check_RoundedClipElisionAndLayerReasonsContract
    )

    private func check_RoundedClipElisionAndLayerReasonsContract() bool {
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let root = reconciler.Mount(
            Column{
                Width: 300,
                Height: 300,
                Container{
                    Key: "elided-card",
                    Width: 200,
                    Height: 80,
                    BorderRadius: 16,
                    Overflow: Overflow.Hidden,
                    BackgroundColor: Color.Rgb(30, 40, 50),
                    Padding: 20,
                    TextEntry{Key: "unfocused-entry", Value: "hello", Width: 140, Height: 24},
                },
                Container{
                    Key: "promoted-opacity",
                    Width: 120,
                    Height: 60,
                    Opacity: 0.7,
                    BackgroundColor: Color.Rgb(200, 60, 60),
                    Container{Width: 100, Height: 40, BackgroundColor: Color.Rgb(60, 200, 60)},
                },
                Container{
                    Key: "promoted-corner",
                    Width: 120,
                    Height: 60,
                    BorderRadius: 20,
                    Overflow: Overflow.Hidden,
                    BackgroundColor: Color.Rgb(20, 30, 40),
                    Container{Width: 120, Height: 60, BackgroundColor: Color.Rgb(200, 120, 40)},
                },
            }
        )
        try {
            using let atlasSet = VulkanTextAtlasSet(262144uL)
            let textScene = VulkanTextScene(atlasSet)
            let layout = Layout()
            resolver.FlushEffects()
            layout.Calculate(root, 300.0F, 300.0F)
            let compiler = VulkanSceneCompiler(256)
            compiler.SetTextScene(textScene)
            let _ = compiler.Compile(root, Color.White, 300.0F, 300.0F)
            let elided = root.Children[0]
            let promotedOpacity = root.Children[1]
            let promotedCorner = root.Children[2]
            if compiler.LayerPromotionReasons(elided) != VulkanLayerPromotionReasons.None {
                return false
            }
            if VulkanLayerPromotionFormatting.Format(compiler.LayerPromotionReasons(promotedOpacity)) != "opacity" {
                return false
            }
            if VulkanLayerPromotionFormatting.Format(
                compiler.LayerPromotionReasons(promotedCorner)
            ) != "rounded-corner" {
                return false
            }
            let summary = compiler.FormatLayerPromotionProfile()
            if !summary.Contains("total=2") || !summary.Contains("opacity=1") || !summary.Contains("rounded_corner=1") {
                return false
            }
            let second = compiler.Compile(root, Color.White, 300.0F, 300.0F)
            return second.UnsupportedNodeCount == 0 && compiler.LayerPromotionReasons(
                elided
            ) == VulkanLayerPromotionReasons.None
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }
}
