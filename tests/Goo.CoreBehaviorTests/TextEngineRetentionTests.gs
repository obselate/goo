import Goo
import System
import System.Collections.Generic
import System.IO
import System.Runtime.InteropServices
import Xunit

class TextEngineRetentionTests {
    @Fact
    func WrappedAndRichTextRetainCachedSegmentsAndInvalidateOnLayoutOrStyleChanges() {
        using let font = FontSource.FromPath(
            "TextEngineRetainFont",
            Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf"),
            400,
            false,
            0u,
            []FontVariation{FontVariation("wght", 400.0F)}
        )
        font.Register()
        let richPlain = []TextStyleRange{
            TextStyleRange(TextRange(0, 5), Style{Color: Color.Rgb(220, 40, 40)}),
            TextStyleRange(TextRange(6, 4), Style{Color: Color.Rgb(40, 120, 240)}),
        }
        let richUnderlined = []TextStyleRange{
            TextStyleRange(
                TextRange(0, 5),
                Style{Color: Color.Rgb(220, 40, 40), TextDecoration: TextDecoration.Underline}
            ),
        }
        let create = (
            wrapWidth float64,
            align TextAlign,
            rich[]TextStyleRange,
            decorated[]TextStyleRange,
            siblingTick Color
        ) -> Container{
            Width: 320,
            Height: 320,
            Container{Key: "tick", Width: 8, Height: 8, BackgroundColor: siblingTick},
            Text{
                Key: "wrapped",
                Content: "Alpha beta gamma delta epsilon zeta",
                FontFamily: "TextEngineRetainFont",
                FontSize: 16,
                LineHeight: 1.25,
                Width: Length.Px(wrapWidth),
                Height: 120,
                TextWrap: TextWrap.Wrap,
                TextAlign: align,
            },
            Text{
                Key: "richPlain",
                Content: "Hello Rich World",
                FontFamily: "TextEngineRetainFont",
                FontSize: 16,
                LineHeight: 1.25,
                Width: 200,
                Height: 60,
                TextWrap: TextWrap.Wrap,
                StyleRanges: rich,
            },
            Text{
                Key: "richDecorated",
                Content: "Underlined Rich",
                FontFamily: "TextEngineRetainFont",
                FontSize: 16,
                LineHeight: 1.25,
                Width: 200,
                Height: 40,
                TextWrap: TextWrap.Wrap,
                StyleRanges: decorated,
            },
        }
        using let atlasSet = VulkanTextAtlasSet(262144uL)
        let textScene = VulkanTextScene(atlasSet)
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let root = reconciler.Mount(create(96.0, TextAlign.Start, richPlain, richUnderlined, Color.Rgb(1, 2, 3)))
        let compiler = VulkanSceneCompiler(64)
        compiler.SetTextScene(textScene)
        try {
            let layoutEngine = Layout()
            layoutEngine.Calculate(root, 320.0F, 320.0F)

            // Wrapped node must lay out onto multiple lines.
            let wrappedNode = root.Children[1]
            let wrappedLayout = TextLayouts.For(wrappedNode, BoxGeometry.ContentWidth(wrappedNode))
            Assert.True(wrappedLayout.Lines.Count > 1)

            // Frame 1: builds retained snapshots for all 3 text nodes (wrapped, richPlain, richDecorated).
            compiler.Compile(root, Color.Transparent, 320.0F, 320.0F)
            Assert.Equal(3uL, compiler.RetainedTextRebuildCount)
            Assert.Equal(0uL, compiler.RetainedTextHitCount)
            Assert.Equal(0uL, compiler.RetainedTextFallbackCount)
            Assert.True(compiler.Frame.CachedTextSegmentCount >= wrappedLayout.Lines.Count + 1)

            // Verify zero per-glyph ResourceRefs amplification across all emitted segments in frame.
            var totalRuns int32 = 0
            for idx in 0 ... compiler.Frame.CachedTextSegmentCount {
                let seg = compiler.Frame.CachedTextSegments[idx].Segment!!
                totalRuns = totalRuns + seg.RunCount
            }
            Assert.Equal(totalRuns, compiler.Frame.ResourceRefCount)

            // Frame 2: untouched tree hits paint cache for all 3 text nodes.
            compiler.Compile(root, Color.Transparent, 320.0F, 320.0F)
            Assert.Equal(0, compiler.CacheCompileCount)
            Assert.True(compiler.CacheHitCount > 0)
            Assert.Equal(3uL, compiler.RetainedTextHitCount)

            // Frame 3: dirty sibling forces root recompile -> all 3 unchanged text nodes hit self-cache!
            reconciler.Diff(root, create(96.0, TextAlign.Start, richPlain, richUnderlined, Color.Rgb(9, 8, 7)))
            resolver.FlushEffects()
            compiler.Compile(root, Color.Transparent, 320.0F, 320.0F)
            Assert.Equal(6uL, compiler.RetainedTextHitCount)
            Assert.Equal(3uL, compiler.RetainedTextRebuildCount)

            // Frame 4: change wrap width and rich span color -> invalidates and rebuilds 2 nodes, hits 1 unchanged.
            let updatedRich = []TextStyleRange{
                TextStyleRange(TextRange(0, 5), Style{Color: Color.Rgb(30, 180, 90)}),
                TextStyleRange(TextRange(6, 4), Style{Color: Color.Rgb(40, 120, 240)}),
            }
            reconciler.Diff(root, create(180.0, TextAlign.Center, updatedRich, richUnderlined, Color.Rgb(9, 8, 7)))
            resolver.FlushEffects()
            layoutEngine.Calculate(root, 320.0F, 320.0F)
            compiler.Compile(root, Color.Transparent, 320.0F, 320.0F)
            Assert.True(compiler.RetainedTextInvalidationCount >= 2uL)
            Assert.Equal(5uL, compiler.RetainedTextRebuildCount)
            Assert.Equal(7uL, compiler.RetainedTextHitCount)

            // Frame 5: dirty sibling again -> hits retained snapshots at updated layout/styles.
            reconciler.Diff(root, create(180.0, TextAlign.Center, updatedRich, richUnderlined, Color.Rgb(12, 13, 14)))
            resolver.FlushEffects()
            compiler.Compile(root, Color.Transparent, 320.0F, 320.0F)
            Assert.Equal(10uL, compiler.RetainedTextHitCount)

            // Unmount tree -> ForgetOwner recycles segments into pool; mounting a fresh text reuses a pooled segment instance.
            let retiredSegment = compiler.Frame.CachedTextSegments[0].Segment!!
            let retiredRecordCapacity = retiredSegment.Records.Length
            NodeLifecycle.DisposeTree(root)

            let replacement = reconciler.Mount(
                Container{
                    Width: 320,
                    Height: 160,
                    Text{
                        Key: "freshWrapped",
                        Content: "Alpha beta gamma delta",
                        FontFamily: "TextEngineRetainFont",
                        FontSize: 16,
                        LineHeight: 1.25,
                        Width: 180,
                        Height: 120,
                        TextWrap: TextWrap.Wrap,
                    },
                }
            )
            try {
                layoutEngine.Calculate(replacement, 320.0F, 160.0F)
                compiler.Compile(replacement, Color.Transparent, 320.0F, 160.0F)
                Assert.True(compiler.Frame.CachedTextSegmentCount >= 1)
                var reusedAny = false
                for segIdx in 0 ... compiler.Frame.CachedTextSegmentCount {
                    if Object.ReferenceEquals(retiredSegment, compiler.Frame.CachedTextSegments[segIdx].Segment) {
                        reusedAny = true
                    }
                }
                Assert.True(reusedAny || retiredRecordCapacity > 4096)
            } finally {
                NodeLifecycle.DisposeTree(replacement)
            }
        } finally {
            if root.MountGeneration > 0uL {
                NodeLifecycle.DisposeTree(root)
            }
        }
    }

    @Fact
    func TextHintingAt12PxPreservesVisibleGlyphExtentsAndAtlasEncoding() {
        let fontPath = Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf")
        using let fontData = FontData.FromPath(fontPath)
        using let font = VulkanTextFont(fontData, 12u, 0u, nil)
        Assert.True(font.OutlineHintingAvailable)
        let options = VulkanTextShapingOptions{
            Direction: 4u,
            Script: 0x4C61746Eu,
            Language: "en",
            ClusterLevel: 0u,
            Flags: 0u,
            Features: nil,
        }
        let shapingWorkspace = VulkanTextShapingWorkspace(32)
        let shaped = font.ShapeInto("Ag", options, shapingWorkspace)
        Assert.Equal(VulkanTextProviderAbi.Success, shaped.Status)
        Assert.True(shapingWorkspace.GlyphCount >= 2)

        let workspace12 = VulkanTextProviderWorkspace([4096]uint8)
        let res12 = font.EncodeGlyphInto(shapingWorkspace.GlyphBuffer[0].GlyphId, workspace12, 768)
        Assert.Equal(VulkanTextProviderAbi.Success, res12.Status)
        Assert.True(res12.Count > 0)
        Assert.True(workspace12.GlyphExtents.Width > 0)
        Assert.True(workspace12.GlyphExtents.Height < 0)

        let workspace40 = VulkanTextProviderWorkspace([4096]uint8)
        let res40 = font.EncodeGlyphInto(shapingWorkspace.GlyphBuffer[0].GlyphId, workspace40, 0)
        Assert.Equal(VulkanTextProviderAbi.Success, res40.Status)
        Assert.True(res40.Count > 0)
        Assert.True(workspace40.GlyphExtents.Width > 0)
        Assert.True(workspace40.GlyphExtents.Height < 0)

        // Ensure 12px (768 in 26.6 fixed-point) hinted extents didn't collapse compared to design units.
        let ratio = float64(Math.Abs(workspace12.GlyphExtents.Height)) / float64(
            Math.Abs(workspace40.GlyphExtents.Height)
        )
        Assert.InRange(ratio, 0.5, 1.5)
    }

    @Fact
    func TextFrameSlotResidentRangePreservationMatchesAppendAndSwap() {
        let historyIds = []uint64{1uL, 2uL, 0uL, 0uL}
        let historyVersions = []uint64{1uL, 1uL, 0uL, 0uL}
        let historyFirsts = []int32{0, 5, 0, 0}
        let historyCounts = []int32{5, 7, 0, 0}
        let historyClips = []int32{0, 0, 0, 0}

        // Append C(id=3, v=1, 12..16, clip=0): A and B reuse resident ranges, C is dirty.
        let candIds = []uint64{1uL, 2uL, 3uL}
        let candVersions = []uint64{1uL, 1uL, 1uL}
        let candFirsts = []int32{0, 5, 12}
        let candCounts = []int32{5, 7, 4}
        let candClips = []int32{0, 0, 0}

        var historyCursor int32 = 0
        Assert.True(
            VulkanTextResidentRangeMatcher.MatchesCandidate(
                historyIds,
                historyVersions,
                historyFirsts,
                historyCounts,
                historyClips,
                2,
                candIds[0],
                candVersions[0],
                candFirsts[0],
                candCounts[0],
                candClips[0],
                ref historyCursor
            )
        )
        Assert.True(
            VulkanTextResidentRangeMatcher.MatchesCandidate(
                historyIds,
                historyVersions,
                historyFirsts,
                historyCounts,
                historyClips,
                2,
                candIds[1],
                candVersions[1],
                candFirsts[1],
                candCounts[1],
                candClips[1],
                ref historyCursor
            )
        )
        Assert.False(
            VulkanTextResidentRangeMatcher.MatchesCandidate(
                historyIds,
                historyVersions,
                historyFirsts,
                historyCounts,
                historyClips,
                2,
                candIds[2],
                candVersions[2],
                candFirsts[2],
                candCounts[2],
                candClips[2],
                ref historyCursor
            )
        )

        // Commit [A, B, C] to history, then swap B -> B'(v=2, same size 5..12) and change clip on A:
        historyIds[2] = 3uL
        historyVersions[2] = 1uL
        historyFirsts[2] = 12
        historyCounts[2] = 4
        historyClips[2] = 0
        candClips[0] = 1
        candVersions[1] = 2uL

        historyCursor = 0
        Assert.False(
            VulkanTextResidentRangeMatcher.MatchesCandidate(
                historyIds,
                historyVersions,
                historyFirsts,
                historyCounts,
                historyClips,
                3,
                candIds[0],
                candVersions[0],
                candFirsts[0],
                candCounts[0],
                candClips[0],
                ref historyCursor
            )
        )
        Assert.False(
            VulkanTextResidentRangeMatcher.MatchesCandidate(
                historyIds,
                historyVersions,
                historyFirsts,
                historyCounts,
                historyClips,
                3,
                candIds[1],
                candVersions[1],
                candFirsts[1],
                candCounts[1],
                candClips[1],
                ref historyCursor
            )
        )
        Assert.True(
            VulkanTextResidentRangeMatcher.MatchesCandidate(
                historyIds,
                historyVersions,
                historyFirsts,
                historyCounts,
                historyClips,
                3,
                candIds[2],
                candVersions[2],
                candFirsts[2],
                candCounts[2],
                candClips[2],
                ref historyCursor
            )
        )
    }

    @Fact
    func RichSpanLetterSpacingFollowsSpanInsteadOfPrecedingIt() {
        using let font = FontSource.FromPath(
            "TextEngineLetterSpacingFont",
            Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf"),
            400,
            false,
            0u,
            []FontVariation{FontVariation("wght", 400.0F)}
        )
        font.Register()
        let spacedHandle = ElementHandle{}
        let plainHandle = ElementHandle{}
        let cell = SizedRootFixture(() -> {
            let spaced = Text(
                TextSpan("match ", Style{}),
                TextSpan(" ", Style{LetterSpacing: 18}),
                TextSpan("(CustomLayout.gs)", Style{})
            )
            spaced.Handle = spacedHandle
            spaced.FontFamily = "TextEngineLetterSpacingFont"
            spaced.FontSize = 16
            spaced.LineHeight = 1.25
            spaced.TextWrap = TextWrap.NoWrap

            let plain = Text(
                TextSpan("match ", Style{}),
                TextSpan(" ", Style{}),
                TextSpan("(CustomLayout.gs)", Style{})
            )
            plain.Handle = plainHandle
            plain.FontFamily = "TextEngineLetterSpacingFont"
            plain.FontSize = 16
            plain.LineHeight = 1.25
            plain.TextWrap = TextWrap.NoWrap

            return Column{
                Width: 400,
                Height: 120,
                spaced,
                plain,
            }
        })
        let window = Window{Root: cell, Size: LayoutSize(400, 120)}
        try {
            window.UpdateTree()
            let rects = [4]ElementRect
            Assert.True(spacedHandle.TryCopyTextRangeRects(TextRange(0, 6), rects.AsSpan(), out var matchCount, TextCoordinateSpace.Element))
            Assert.Equal(1, matchCount)
            let matchRight = rects[0].X + rects[0].Width

            Assert.True(spacedHandle.TryCopyTextRangeRects(TextRange(6, 1), rects.AsSpan(), out var gapCount, TextCoordinateSpace.Element))
            Assert.Equal(1, gapCount)
            let gapLeft = rects[0].X

            Assert.True(spacedHandle.TryCopyTextRangeRects(TextRange(7, 17), rects.AsSpan(), out var mentionCount, TextCoordinateSpace.Element))
            Assert.Equal(1, mentionCount)
            let mentionLeft = rects[0].X

            Assert.True(plainHandle.TryCopyTextRangeRects(TextRange(6, 1), rects.AsSpan(), out var plainGapCount, TextCoordinateSpace.Element))
            Assert.Equal(1, plainGapCount)
            let plainGapLeft = rects[0].X

            Assert.True(plainHandle.TryCopyTextRangeRects(TextRange(7, 17), rects.AsSpan(), out var plainMentionCount, TextCoordinateSpace.Element))
            Assert.Equal(1, plainMentionCount)
            let plainMentionLeft = rects[0].X

            Assert.InRange(Math.Abs(gapLeft - matchRight), 0.0, 0.1)
            Assert.InRange(Math.Abs((mentionLeft - gapLeft) - (plainMentionLeft - plainGapLeft) - 18.0), 0.0, 0.2)
        } finally {
            window.Close()
        }
    }

    @Fact
    func MeasureTextInsideBuildSeesNewlyRegisteredFontInSameFrame() {
        let family = "MeasureTextSameFrameFont"
        using let font = FontSource.FromPath(
            family,
            Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf"),
            400,
            false,
            0u,
            []FontVariation{FontVariation("wght", 400.0F)}
        )
        var measuredInBuild = 0.0
        var registered = false
        var host Window? = nil
        let cell = SizedRootFixture(() -> {
            if !registered {
                registered = true
                font.Register()
            }
            return Container{
                Width: Length.Percent(100),
                Height: Length.Percent(100),
                Cell.Scope(() -> {
                    measuredInBuild = host!!.MeasureText(String('M', 64), Style{FontFamily: family, FontSize: 14})
                    return Container{Width: Length.Percent(100), Height: Length.Percent(100)}
                }),
            }
        })
        let window = Window{Root: cell, Size: LayoutSize(400, 200)}
        host = window
        try {
            window.UpdateTree()
            let measuredAfter = window.MeasureText(String('M', 64), Style{FontFamily: family, FontSize: 14})
            Assert.True(measuredInBuild > 0.0)
            Assert.Equal(measuredAfter, measuredInBuild)
        } finally {
            window.Close()
        }
    }

    @Fact
    func TransparentTextEditorRecordsDamageOnEditCaretAndScroll() {
        let family = "TransparentEditorDamageFont"
        using let font = FontSource.FromPath(
            family,
            Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf"),
            400,
            false,
            0u,
            []FontVariation{FontVariation("wght", 400.0F)}
        )
        font.Register()
        using let controller = TextEditorController(TextDocument(""))
        let create = () -> Container{
            Width: 320,
            Height: 160,
            BackgroundColor: Color.Rgb(32, 32, 32),
            TextEditor{
                Key: "composer",
                Controller: controller,
                Width: 260,
                Height: 80,
                BackgroundColor: Color.Transparent,
                Color: Color.White,
                FontFamily: family,
                FontSize: 16,
                LineHeight: 1.25,
                ShowLineNumbers: true,
            },
        }
        using let atlasSet = VulkanTextAtlasSet(262144uL)
        let textScene = VulkanTextScene(atlasSet)
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let root = reconciler.Mount(create())
        let compiler = VulkanSceneCompiler(64)
        compiler.SetTextScene(textScene)
        try {
            let layoutEngine = Layout()
            layoutEngine.Calculate(root, 320.0F, 160.0F)
            let editorNode = root.Children[0]
            editorNode.Focused = true
            editorNode.BlinkT = 0.0F
            editorNode.MarkSceneDirty()

            let f1 = compiler.Compile(root, Color.Transparent, 320.0F, 160.0F)
            let v1 = f1.FrameVersion
            Assert.True(compiler.Frame.CachedTextSegmentCount >= 1)
            Assert.True(compiler.Frame.CachedTextSegments[0].Segment!!.GlyphCount > 0)
            var region VulkanDamageRegion
            var fullRedraw bool
            Assert.True(compiler.BuildDamage(0uL, v1, 1.0F, 1.0F, 320u, 160u, out region, out fullRedraw))

            // Typing into a transparent TextEditor must record partial damage covering the editor.
            controller.Focus()
            controller.Execute(TextCommand{Kind: TextCommandKind.Insert, Text: "Hello world"})
            layoutEngine.Calculate(root, 320.0F, 160.0F)
            let f2 = compiler.Compile(root, Color.Transparent, 320.0F, 160.0F)
            Assert.True(compiler.Frame.CachedTextSegmentCount >= 2)
            Assert.True(compiler.LastCompileDamaged)
            Assert.True(compiler.BuildDamage(v1, f2.FrameVersion, 1.0F, 1.0F, 320u, 160u, out region, out fullRedraw))
            Assert.False(fullRedraw)
            Assert.False(region.IsEmpty)
            Assert.True(region.Width >= 200 && region.Height >= 60)

            // Scrolling the editor must keep editor content chunk bounds inside the viewport and record damage.
            controller.Execute(TextCommand{Kind: TextCommandKind.Insert, Text: "\nL2\nL3\nL4\nL5\nL6\nL7\nL8\nL9\nL10"})
            layoutEngine.Calculate(root, 320.0F, 160.0F)
            editorNode.ScrollY = 120.0F
            editorNode.PlacedScrollY = 120.0F
            editorNode.MarkSceneDirty()
            let f3 = compiler.Compile(root, Color.Transparent, 320.0F, 160.0F)
            Assert.True(compiler.LastCompileDamaged)
            Assert.True(compiler.BuildDamage(f2.FrameVersion, f3.FrameVersion, 1.0F, 1.0F, 320u, 160u, out region, out fullRedraw))
            Assert.False(region.IsEmpty)
            let editorOwner = compiler.OwnerId(editorNode)
            var foundScrolledChunkInViewport = false
            for idx in 0 ... compiler.Frame.ChunkCount {
                let c = compiler.Frame.Chunks[idx]
                if c.OwnerId == editorOwner && c.DrawCount > 0 && !c.Bounds.IsEmpty {
                    if c.Bounds.Bottom > editorNode.Rect.Y && c.Bounds.Y < editorNode.Rect.Y + editorNode.Rect.H {
                        foundScrolledChunkInViewport = true
                    }
                }
            }
            Assert.True(foundScrolledChunkInViewport)

            // Caret blink toggle must also record editor damage.
            editorNode.BlinkT = 0.7F
            editorNode.MarkSceneDirty()
            let f4 = compiler.Compile(root, Color.Transparent, 320.0F, 160.0F)
            Assert.True(compiler.LastCompileDamaged)
            Assert.True(compiler.BuildDamage(f3.FrameVersion, f4.FrameVersion, 1.0F, 1.0F, 320u, 160u, out region, out fullRedraw))
            Assert.False(region.IsEmpty)
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    func ResourceDeferredDoesNotCommitPartialDamageVersion() {
        let family = "ResourceDeferredDamageFont"
        using let font = FontSource.FromPath(
            family,
            Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf"),
            400,
            false,
            0u,
            []FontVariation{FontVariation("wght", 400.0F)}
        )
        font.Register()
        let create = (content string) -> Container{
            Width: 240,
            Height: 80,
            Text{
                Key: "label",
                Content: content,
                FontFamily: family,
                FontSize: 16,
                LineHeight: 1.25,
                Width: 200,
                Height: 40,
            },
        }
        let staging = System.Runtime.InteropServices.Marshal.AllocHGlobal(262144)
        try {
            using let atlasSet = VulkanTextAtlasSet(262144uL, 0uL, false, staging)
            let textScene = VulkanTextScene(atlasSet)
            let resolver = Resolver{}
            let reconciler = Reconciler{Res: resolver}
            let root = reconciler.Mount(create("AAA"))
            let compiler = VulkanSceneCompiler(64)
            compiler.SetTextScene(textScene)
            try {
                let layoutEngine = Layout()
                layoutEngine.Calculate(root, 240.0F, 80.0F)

                // Frame 1 uploads 'A' and leaves the atlas upload pending (in flight).
                textScene.BeginCompile(0uL, 1.0F)
                let f1 = compiler.Compile(root, Color.Transparent, 240.0F, 80.0F)
                Assert.False(textScene.ResourceDeferred)
                var region VulkanDamageRegion
                var fullRedraw bool
                Assert.True(compiler.BuildDamage(0uL, f1.FrameVersion, 1.0F, 1.0F, 240u, 80u, out region, out fullRedraw))
                textScene.PrepareUpload()
                let atlas = atlasSet.AtlasAt(0)
                Assert.True(atlas.UploadPending)

                // Frame 2 introduces a brand-new glyph while Frame 1's upload is still pending -> ResourceDeferred.
                reconciler.Diff(root, create("AAA ZZZ"))
                resolver.FlushEffects()
                layoutEngine.Calculate(root, 240.0F, 80.0F)
                textScene.BeginCompile(0uL, 1.0F)
                let f2 = compiler.Compile(root, Color.Transparent, 240.0F, 80.0F)
                Assert.True(textScene.ResourceDeferred)
                Assert.False(compiler.LastCompileDamaged)
                Assert.Equal(f1.FrameVersion, f2.FrameVersion)

                // Clear the pending upload and recompile -> must produce full redraw for all images at f1.
                Assert.True(atlas.AbortUpload(VkCommandBuffer.Null))
                textScene.RestoreUpload()
                textScene.BeginCompile(1uL, 1.0F)
                let f3 = compiler.Compile(root, Color.Transparent, 240.0F, 80.0F)
                Assert.False(textScene.ResourceDeferred)
                Assert.True(compiler.LastCompileDamaged)
                Assert.True(compiler.BuildDamage(f1.FrameVersion, f3.FrameVersion, 1.0F, 1.0F, 240u, 80u, out region, out fullRedraw))
                Assert.True(fullRedraw)
            } finally {
                NodeLifecycle.DisposeTree(root)
            }
        } finally {
            System.Runtime.InteropServices.Marshal.FreeHGlobal(staging)
        }
    }

    @Fact
    func SubtreeSliceDoesNotCacheUnfittedTextAnimationFrame() {
        let family = "SubtreeSliceUnfittedFont"
        using let font = FontSource.FromPath(
            family,
            Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf"),
            400,
            false,
            0u,
            []FontVariation{FontVariation("wght", 400.0F)}
        )
        font.Register()
        let create = (size int32) -> {
            let root = Container{
                Width: 320,
                Height: 240,
                BackgroundColor: Color.Black,
                FlexDirection: FlexDirection.Column,
            }
            for i in 0 ... 8 {
                root.Children.Add(Text{
                    Key: "t-" + i.ToString(),
                    Content: "Agjmpy " + i.ToString(),
                    FontFamily: family,
                    FontSize: size,
                    Height: 24,
                    Color: Color.White,
                })
            }
            return root
        }
        using let atlasSet = VulkanTextAtlasSet(262144uL)
        let textScene = VulkanTextScene(atlasSet)
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let root = reconciler.Mount(create(12))
        let compiler = VulkanSceneCompiler(64)
        compiler.SetTextScene(textScene)
        try {
            let layoutEngine = Layout()
            layoutEngine.Calculate(root, 320.0F, 240.0F)

            textScene.BeginCompile(0uL, 1.0F)
            compiler.Compile(root, Color.Transparent, 320.0F, 240.0F)
            Assert.False(textScene.RedrawRequired)

            textScene.BeginCompile(0uL, 1.0F)
            compiler.Compile(root, Color.Transparent, 320.0F, 240.0F)
            Assert.True(compiler.SubtreeSliceHitCount >= 1)

            reconciler.Diff(root, create(14))
            resolver.FlushEffects()
            layoutEngine.Calculate(root, 320.0F, 240.0F)
            textScene.BeginCompile(0uL, 1.0F)
            compiler.Compile(root, Color.Transparent, 320.0F, 240.0F)
            Assert.False(textScene.RedrawRequired)

            reconciler.Diff(root, create(16))
            resolver.FlushEffects()
            layoutEngine.Calculate(root, 320.0F, 240.0F)
            textScene.BeginCompile(0uL, 1.0F)
            compiler.Compile(root, Color.Transparent, 320.0F, 240.0F)
            Assert.True(textScene.RedrawRequired)
            Assert.Equal(0, compiler.SubtreeSliceHitCount)

            textScene.BeginCompile(0uL, 1.0F)
            compiler.Compile(root, Color.Transparent, 320.0F, 240.0F)
            Assert.Equal(0, compiler.SubtreeSliceHitCount)
            Assert.False(textScene.RedrawRequired)

            textScene.BeginCompile(0uL, 1.0F)
            compiler.Compile(root, Color.Transparent, 320.0F, 240.0F)
            Assert.True(compiler.SubtreeSliceHitCount >= 1)
            Assert.False(textScene.RedrawRequired)
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    func FontSourceRegistrationIdempotenceAndConflictRejection() {
        let fontPath = Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf")
        let bytes = File.ReadAllBytes(fontPath)
        let variations = []FontVariation{FontVariation("wght", 400f)}
        using let source = FontSource.FromMemory("GooAbiRegistration", bytes, 400, false, 0u, variations)
        source.Register()
        let generation = FontRegistry.Generation
        source.Register()
        using let repeated = FontSource.FromMemory(" gooabiregistration ", bytes, 400, false, 0u, variations)
        repeated.Register()
        repeated.Dispose()
        Assert.True(source.IsRegistered)
        Assert.Equal(generation, FontRegistry.Generation)
        let differentBytes = [bytes.Length + 1]uint8
        Array.Copy(bytes, differentBytes, bytes.Length)
        for candidate in []FontSource{
            FontSource.FromMemory(source.Family, differentBytes, 400, false, 0u, variations),
            FontSource.FromMemory(source.Family, bytes, 400, false, 1u, variations),
            FontSource.FromMemory(source.Family, bytes, 400, false, 0u, []FontVariation{FontVariation("wdth", 400f)}),
            FontSource.FromMemory(source.Family, bytes, 400, false, 0u, []FontVariation{FontVariation("wght", 500f)}),
            FontSource.FromMemory(source.Family, bytes),
        } {
            using let current = candidate
            Assert.Throws[InvalidOperationException](() -> current.Register())
            Assert.False(current.IsRegistered)
            Assert.Equal(generation, FontRegistry.Generation)
        }
        using let shaped = TextShaping.Shape("office", source.Family, 16f, 400, false, 0f, 1)
        Assert.False(shaped.HasMissingGlyph)
        Assert.True(shaped.GlyphCount > 0)
    }

    @Fact
    func FontCacheSharingSymlinkVariationAndSizeCap() {
        let fontPath = Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf")
        {
            using let familyOnly = TextShaping.Shape("office", fontPath, 16f, 400, false, 0f, 1)
            Assert.True(familyOnly.Runs.Count > 0)
            Assert.Equal("sans-serif", familyOnly.Runs[0].Family)
        }
        let oversizedPath = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N") + ".ttf")
        let aliasPath = oversizedPath + ".alias.ttf"
        try {
            File.Copy(fontPath, oversizedPath)
            if OperatingSystem.IsLinux() { File.CreateSymbolicLink(aliasPath, oversizedPath) }
            {
                using let pathSource = FontSource.FromPath("GooAbiPath", oversizedPath, 400, false, 0u,
                    []FontVariation{FontVariation("wght", 400f)})
                using let aliasSource = FontSource.FromPath("GooAbiPathAlias",
                    if OperatingSystem.IsLinux() { aliasPath } else { oversizedPath },
                    700, false, 0u, []FontVariation{FontVariation("wght", 700f)})
                File.Delete(oversizedPath)
                Assert.False(pathSource.IsRegistered)
                pathSource.Register()
                aliasSource.Register()
                let firstRegistration = FontRegistry.Resolve("GooAbiPath", 400, false)!!
                let aliasRegistration = FontRegistry.Resolve("GooAbiPathAlias", 700, false)!!
                Assert.Same(firstRegistration.Bytes, aliasRegistration.Bytes)
                using let shapedPath = TextShaping.Shape("office", "GooAbiPath", 16f, 400, false, 0f, 1)
                Assert.False(shapedPath.HasMissingGlyph)
                Assert.True(shapedPath.GlyphCount > 0)
                using let shapedAlias = TextShaping.Shape("office", "GooAbiPathAlias", 16f, 700, false, 0f, 1)
                Assert.False(shapedAlias.HasMissingGlyph)
                Assert.NotEqual(shapedPath.Width, shapedAlias.Width)
                pathSource.Dispose()
                GC.Collect()
                GC.WaitForPendingFinalizers()
                let workspace = VulkanTextShapingWorkspace(16)
                let result = shapedPath.Runs[0].Provider.ShapeInto(
                    "office", VulkanTextShapingOptions{Direction: 4u}, workspace)
                Assert.Equal(VulkanTextProviderAbi.Success, result.Status)
                Assert.True(result.Count > 0)
            }
            File.Copy(fontPath, oversizedPath)
            {
                using let stream = File.OpenWrite(oversizedPath)
                stream.Write([]uint8{98, 97, 100, 33})
            }
            Assert.Throws[ArgumentOutOfRangeException](() -> {
                using let replacement = FontSource.FromPath("GooAbiReplacement", oversizedPath)
                replacement.Register()
            })
            File.Delete(oversizedPath)
            File.Copy(fontPath, oversizedPath)
            {
                using let stream = File.OpenWrite(oversizedPath)
                stream.SetLength(int64(VulkanTextFont.MaxFontBytes) + 1L)
            }
            Assert.Throws[InvalidDataException](() -> {
                using let _ = FontSource.FromPath("GooAbiRejected", oversizedPath)
            })
        } finally {
            if File.Exists(oversizedPath) { File.Delete(oversizedPath) }
            if File.Exists(aliasPath) { File.Delete(aliasPath) }
        }
        let cacheBudget = TextShaping.PrimaryFaceCacheByteBudgetForTests()
        let callerBytes = File.ReadAllBytes(fontPath)
        let oversizedBytes = [checked(int32(cacheBudget) + 1)]uint8
        Array.Copy(callerBytes, oversizedBytes, callerBytes.Length)
        using let source = FontSource.FromMemory("GooAbiOwned", callerBytes)
        callerBytes[0] = uint8(int32(callerBytes[0]) ^ 0xFF)
        source.Register()
        Assert.True(source.IsRegistered)
        {
            using let shaped = TextShaping.Shape("office café", "GooAbiOwned", 16f, 400, false, 0f, 1)
            Assert.False(shaped.HasMissingGlyph)
            Assert.True(shaped.Runs.Count > 0)
            let activeProvider = shaped.Runs[0].Provider
            source.Dispose()
            Assert.False(source.IsRegistered)
            Assert.True(source.IsDisposed)
            let ws = VulkanTextShapingWorkspace(16)
            let res = activeProvider.ShapeInto("A", VulkanTextShapingOptions{Direction: 4u, Script: 0x4C61746Eu, Language: "en"}, ws)
            Assert.Equal(VulkanTextProviderAbi.Success, res.Status)
            Assert.True(res.Count > 0)
        }
        let cacheBefore = TextShaping.PrimaryFaceCacheBytesForTests()
        let countBefore = TextShaping.PrimaryFaceCacheCountForTests()
        Assert.True(cacheBefore <= cacheBudget)
        using let oversizedSource = FontSource.FromMemory("GooAbiOversized", oversizedBytes)
        oversizedSource.Register()
        using let oversizedShaped = TextShaping.Shape("office café", "GooAbiOversized", 16f, 400, false, 0f, 1)
        Assert.False(oversizedShaped.HasMissingGlyph)
        Assert.Equal(cacheBefore, TextShaping.PrimaryFaceCacheBytesForTests())
        Assert.Equal(countBefore, TextShaping.PrimaryFaceCacheCountForTests())
        let oversizedProvider = oversizedShaped.Runs[0].Provider
        oversizedSource.Dispose()
        let oversizedWs = VulkanTextShapingWorkspace(16)
        let oversizedRes = oversizedProvider.ShapeInto("A", VulkanTextShapingOptions{Direction: 4u, Script: 0x4C61746Eu, Language: "en"}, oversizedWs)
        Assert.Equal(VulkanTextProviderAbi.Success, oversizedRes.Status)
        Assert.True(TextShaping.PrimaryFaceCacheBytesForTests() <= cacheBudget)
    }

    @Fact
    func SystemFontResolverWeightClampFallbackAndEviction() {
        let fontPath = Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf")
        let family = "GooSystemVariableWeight"
        let root = Path.Combine(Path.GetTempPath(), "goo-sysweight-" + Guid.NewGuid().ToString("N"))
        Directory.CreateDirectory(root)
        let copiedPath = Path.Combine(root, family + ".ttf")
        File.Copy(fontPath, copiedPath)
        {
            using let padded = File.OpenWrite(copiedPath)
            padded.SetLength(20L * 1024L * 1024L)
        }
        let overrideFonts = List[string]{copiedPath}
        let defaultResolver = SystemFontResolvers.Current()
        if let sans = defaultResolver.Find("sans-serif", 400, false) { overrideFonts.Add(sans) }
        if let cjk = defaultResolver.Find("NotoSansCJK-Regular", 400, false) { overrideFonts.Add(cjk) }
        SystemFontResolvers.SetTestOverride(FileSystemFontResolver(overrideFonts.ToArray()))
        try {
            Assert.Equal(copiedPath, SystemFontResolvers.Current().Find(family, 600, false))
            using let light = TextShaping.Shape("office", family, 32f, 300, false, 0f, 1)
            using let semibold = TextShaping.Shape("office", family, 32f, 600, false, 0f, 1)
            using let below = TextShaping.Shape("office", family, 32f, 100, false, 0f, 1)
            using let maximum = TextShaping.Shape("office", family, 32f, 700, false, 0f, 1)
            using let above = TextShaping.Shape("office", family, 32f, 900, false, 0f, 1)
            using let fallback = TextShaping.Shape("office", "MissingWeightFixture, " + family, 32f, 600, false, 0f, 1)
            Assert.False(light.HasMissingGlyph || semibold.HasMissingGlyph)
            Assert.NotEqual(light.Width, semibold.Width)
            Assert.Equal(light.Width, below.Width)
            Assert.Equal(maximum.Width, above.Width)
            Assert.Equal(semibold.Width, fallback.Width)

            using let source = FontSource.FromMemory("GooExplicitVariableWeight", File.ReadAllBytes(fontPath), 600, false,
                0u, []FontVariation{FontVariation("wght", 300f)})
            source.Register()
            using let explicitWeight = TextShaping.Shape("office", source.Family, 32f, 600, false, 0f, 1)
            Assert.Equal(light.Width, explicitWeight.Width)

            for families in []string{source.Family + ", " + family, family + ", MissingPreloadFixture"} {
                for weight in []int32{400, 700} {
                    let _ = TextShaping.Metrics(families, 14f, weight, false)
                    TextShaping.FallbackPreloadForTests().GetAwaiter().GetResult()
                }
                File.Move(copiedPath, copiedPath + ".retained")
                try {
                    for pass in 0 ... 4 {
                        for weight in []int32{400, 700} {
                            let text = "备注 页面切换输入 " + pass.ToString()
                            Assert.True(TextShaping.MeasureLineUncached(text, 0, text.Length,
                                families, 14f, weight, false, 0f, 1) > 0f)
                        }
                    }
                    Assert.True(TextShaping.PrimaryFaceCacheBytesForTests() <= TextShaping.PrimaryFaceCacheByteBudgetForTests())
                } finally {
                    File.Move(copiedPath + ".retained", copiedPath)
                }
            }
            TextShaping.FallbackPreloadForTests().GetAwaiter().GetResult()
            using let retained = TextShaping.Shape("office", family, 32f, 300, false, 0f, 1)
            for weight in 1 ... 66 {
                let _ = TextShaping.Metrics(source.Family, 14f, weight, false)
            }
            using let reused = TextShaping.Shape("office", family, 32f, 300, false, 0f, 1)
            Assert.Same(retained.Runs[0].Provider, reused.Runs[0].Provider)
        } finally {
            TextShaping.FallbackPreloadForTests().GetAwaiter().GetResult()
            SystemFontResolvers.SetTestOverride(nil)
            if Directory.Exists(root) { Directory.Delete(root, true) }
        }
    }

    @Fact
    func FontScrollCacheAndSingleOpenPerFallbackFile() {
        if !OperatingSystem.IsLinux() { return }
        let systemResolver = SystemFontResolvers.Current()
        let systemCjk = systemResolver.Find("NotoSansCJK-Regular", 400, false)
        let systemEmoji = systemResolver.Find("NotoColorEmoji", 400, false)
        if systemCjk == nil || systemEmoji == nil { return }
        let fontPath = Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf")
        let root = Path.Combine(Path.GetTempPath(), "goo-fontscroll-" + Guid.NewGuid().ToString("N"))
        Directory.CreateDirectory(root)
        let tempCjk = Path.Combine(root, "GooScrollNotoSansCJK-Regular" + Path.GetExtension(systemCjk))
        let tempEmoji = Path.Combine(root, "GooScrollNotoColorEmoji" + Path.GetExtension(systemEmoji))
        File.Copy(systemCjk, tempCjk)
        File.Copy(systemEmoji, tempEmoji)
        let families = "GooScrollNotoSansCJK-Regular, GooScrollNotoColorEmoji"
        SystemFontResolvers.SetTestOverride(FileSystemFontResolver([]string{tempCjk, tempEmoji}))
        using let opens = FontScrollOpenCounter(tempCjk, tempEmoji)
        let heapBytes = TextShaping.PrimaryFaceCacheBytesForTests()
        using let eviction = FontSource.FromMemory("GooFontScrollEviction", File.ReadAllBytes(fontPath))
        eviction.Register()
        let cell = FontScrollTestCell(families)
        let window = Window{Root: cell, Size: LayoutSize(384, 72)}
        window.SmoothScrolling = false
        let retained = List[ShapedText]()
        try {
            for weight in 400 ... 408 {
                let shaped = TextShaping.Shape("备注 😀", families, 16f, weight, false, 0f, 1)
                Assert.False(shaped.HasMissingGlyph)
                Assert.True(shaped.Runs.Count >= 2)
                retained.Add(shaped)
                TextShaping.FallbackPreloadForTests().GetAwaiter().GetResult()
                opens.Drain()
            }
            Assert.True(TextShaping.PrimaryFaceCacheBytesForTests() <= heapBytes)
            window.UpdateTree()
            for index in []int32{3, 6, 9, 0, 3, 0} {
                Assert.True(cell.Handle.ScrollToItem(index.ToString()))
                window.UpdateTree()
                opens.Drain()
                Assert.Equal(float64(index) * 24.0, cell.Handle.ScrollOffset.Y)
            }
            TextShaping.FallbackPreloadForTests().GetAwaiter().GetResult()
            for weight in 1 ... 66 { let _ = TextShaping.Metrics(eviction.Family, 16f, weight, false) }
            for index in 0 ... retained.Count {
                using let shaped = TextShaping.Shape("备注 😀", families, 16f, 400 + index, false, 0f, 1)
                Assert.False(shaped.HasMissingGlyph)
                Assert.Equal(retained[index].Width, shaped.Width)
                Assert.Equal(retained[index].Runs.Count, shaped.Runs.Count)
                for runIndex in 0 ... shaped.Runs.Count {
                    Assert.Same(retained[index].Runs[runIndex].Provider, shaped.Runs[runIndex].Provider)
                }
                opens.Drain()
            }
            using let generation = FontSource.FromPath("GooFontScrollGeneration", tempCjk)
            generation.Register()
            for weight in 400 ... 408 {
                using let shaped = TextShaping.Shape("备注 😀", families, 16f, weight, false, 0f, 1)
                Assert.False(shaped.HasMissingGlyph)
                TextShaping.FallbackPreloadForTests().GetAwaiter().GetResult()
                opens.Drain()
            }
            Assert.Equal(1, opens.CjkOpens)
            Assert.Equal(1, opens.EmojiOpens)
        } finally {
            TextShaping.FallbackPreloadForTests().GetAwaiter().GetResult()
            window.Close()
            for shaped in retained { shaped.Dispose() }
            SystemFontResolvers.SetTestOverride(nil)
            if Directory.Exists(root) { Directory.Delete(root, true) }
        }
    }

    @Fact
    func DefaultSansSerifShapesInstalledCjkAndMatchesWindowsCjkStems() {
        let yuGothic = Path.Combine("fonts", "YuGothR.ttc")
        let malgun = Path.Combine("fonts", "malgun.ttf")
        let yaHei = Path.Combine("fonts", "msyh.ttc")
        let jhengHei = Path.Combine("fonts", "msjh.ttc")
        let windowsResolver = FileSystemFontResolver([]string{yuGothic, malgun, yaHei, jhengHei})
        Assert.Equal(yuGothic, windowsResolver.Find("Yu Gothic", 400, false))
        Assert.Equal(malgun, windowsResolver.Find("Malgun Gothic", 400, false))
        Assert.Equal(yaHei, windowsResolver.Find("Microsoft YaHei", 400, false))
        Assert.Equal(jhengHei, windowsResolver.Find("Microsoft JhengHei", 400, false))
        if !OperatingSystem.IsLinux() { return }
        if SystemFontResolvers.Current().Find("Noto Sans CJK", 400, false) == nil { return }
        using let ja = TextShaping.Shape("2026年6月 日 月 火 水 木 金 土", "sans-serif", 24f, 400, false, 0f, 1)
        using let ko = TextShaping.Shape("오후 02:30", "sans-serif", 24f, 400, false, 0f, 1)
        Assert.False(ja.HasMissingGlyph)
        Assert.False(ko.HasMissingGlyph)
    }
}

private class FontScrollTestCell : Cell {
    internal let Handle ElementHandle = ElementHandle{}
    private let source FontScrollTestSource

    internal init(families string) {
        source = FontScrollTestSource(families)
    }

    protected override func Build() Blob -> Virtual(){Source = source, Handle = Handle, Width = 384, Height = 72}
}

private class FontScrollTestSource : VirtualSource {
    private let state FontScrollTestState

    internal init(families string) {
        state = FontScrollTestState(families)
    }

    public func State(current VirtualState?) VirtualState -> state
}

private class FontScrollTestState : VirtualState {
    private let families string
    private var first int32 = -1
    private var pending int32

    internal init(families string) {
        this.families = families
    }

    public override func Realize(viewport VirtualViewport, output VirtualOutput) {
        pending = int32(viewport.ScrollOffset.Y / 24.0)
        for index in pending ... Math.Min(pending + 3, 24) {
            output.Add(VirtualItem{
                Key: index.ToString(), Index: index, Y: float64(index) * 24.0, Width: 384, Height: 24,
                Content: Text{Content: "备注 😀 " + index.ToString(), FontFamily: families, FontSize: 16, FontWeight: 400 + index % 8},
            })
        }
        output.ContentSize = LayoutSize(384, 576)
        output.ItemCount = 24
    }

    public override func NeedsRealize(viewport VirtualViewport) bool -> int32(viewport.ScrollOffset.Y / 24.0) != first
    public override func OffsetOf(viewport VirtualViewport, key string) Point? ->
        Int32.TryParse(key, out var index) && index >= 0 && index < 24 ? Point{X: 0, Y: float64(index) * 24.0} : nil
    public override func Commit() { first = pending }
}

private unsafe sealed class FontScrollOpenCounter : IDisposable {
    private let descriptor int32
    private let cjkWatch int32
    private let emojiWatch int32
    internal var CjkOpens int32
    internal var EmojiOpens int32

    internal init(cjkPath string, emojiPath string) {
        descriptor = Initialize(0x80800)
        if descriptor < 0 { throw IOException("Cannot watch font opens") }
        cjkWatch = Watch(descriptor, cjkPath, 0x30u)
        emojiWatch = Watch(descriptor, emojiPath, 0x30u)
        if cjkWatch < 0 || emojiWatch < 0 {
            Dispose()
            throw IOException("Cannot watch fixture font files")
        }
    }

    internal func Drain() {
        let events *uint32 = stackalloc[1024]uint32
        var length = int32(Read(descriptor, nint(events), nuint(4096)))
        while length > 0 {
            var index = 0
            while index * 4 < length {
                if (events[index + 1] & 0x20u) != 0u {
                    if int32(events[index]) == cjkWatch { CjkOpens++ }
                    if int32(events[index]) == emojiWatch { EmojiOpens++ }
                }
                index = index + 4 + int32(events[index + 3] / 4u)
            }
            length = int32(Read(descriptor, nint(events), nuint(4096)))
        }
    }

    public func Dispose() { Close(descriptor) }

    shared {
        @DllImport("libc", EntryPoint: "inotify_init1")
        private func Initialize(flags int32) int32;
        @DllImport("libc", EntryPoint: "inotify_add_watch", CharSet: CharSet.Ansi)
        private func Watch(descriptor int32, path string, mask uint32) int32;
        @DllImport("libc", EntryPoint: "read")
        private func Read(descriptor int32, buffer nint, length nuint) nint;
        @DllImport("libc", EntryPoint: "close")
        private func Close(descriptor int32) int32;
    }
}
