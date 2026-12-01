import Goo
import System
import System.IO
import Xunit

class TextEngineRetentionTests {
    @Fact
    func WrappedAndRichTextRetainCachedSegmentsAndInvalidateOnLayoutOrStyleChanges() {
        using let font = FontSource.FromPath(
            "TextEngineRetainFont",
            400,
            false,
            Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf"),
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
                Width: Length(wrapWidth),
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
            400,
            false,
            Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf"),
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
            Assert.True(spacedHandle.TryCopyTextRangeRects(TextRange(0, 6), TextCoordinateSpace.Element, rects.AsSpan(), out var matchCount))
            Assert.Equal(1, matchCount)
            let matchRight = rects[0].X + rects[0].Width

            Assert.True(spacedHandle.TryCopyTextRangeRects(TextRange(6, 1), TextCoordinateSpace.Element, rects.AsSpan(), out var gapCount))
            Assert.Equal(1, gapCount)
            let gapLeft = rects[0].X

            Assert.True(spacedHandle.TryCopyTextRangeRects(TextRange(7, 17), TextCoordinateSpace.Element, rects.AsSpan(), out var mentionCount))
            Assert.Equal(1, mentionCount)
            let mentionLeft = rects[0].X

            Assert.True(plainHandle.TryCopyTextRangeRects(TextRange(6, 1), TextCoordinateSpace.Element, rects.AsSpan(), out var plainGapCount))
            Assert.Equal(1, plainGapCount)
            let plainGapLeft = rects[0].X

            Assert.True(plainHandle.TryCopyTextRangeRects(TextRange(7, 17), TextCoordinateSpace.Element, rects.AsSpan(), out var plainMentionCount))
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
            400,
            false,
            Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf"),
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
                Width: Percent(100),
                Height: Percent(100),
                Blob.Sized((size LayoutSize) -> {
                    measuredInBuild = host!!.MeasureText(String('M', 64), Style{FontFamily: family, FontSize: 14})
                    return Container{Width: size.Width, Height: size.Height}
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
}
