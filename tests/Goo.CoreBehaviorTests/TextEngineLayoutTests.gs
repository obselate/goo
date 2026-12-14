import Goo
import System
import System.Diagnostics
import Xunit

class TextEngineLayoutTests {
    @Fact
    func HandledTextSharesCacheWithoutEagerGeometryAndAnswersQueries() {
        let beforeLayoutStats = TextLayouts.CacheStats()
        let h1 = ElementHandle()
        let h2 = ElementHandle()
        let content = "Handled shared layout specimen for caret, hit test, and selection range queries"
        let reconciler = Reconciler{Res: Resolver{}}
        let root = reconciler.Mount(
            Container{
                Width: 260,
                Height: 300,
                Text{Key: "t1", Content: content, FontSize: 16, Handle: h1},
                Text{Key: "t2", Content: content, FontSize: 16, Handle: h2},
                Text{Key: "plain", Content: content, FontSize: 16},
            }
        )
        try {
            Layout{}.Calculate(root, 260.0F, 300.0F)
            let n1 = root.Children[0]
            let n2 = root.Children[1]
            let nPlain = root.Children[2]
            Assert.True(n1.HasElementHandle)
            Assert.True(n2.HasElementHandle)
            Assert.False(nPlain.HasElementHandle)

            let l1 = TextLayouts.For(n1, 260.0F)
            let l2 = TextLayouts.For(n2, 260.0F)
            let lPlain = TextLayouts.For(nPlain, 260.0F)

            // ElementHandle must not block shared cache or wipe layout upon attach/detach!
            Assert.Same(l1, l2)
            Assert.Same(l1, lPlain)
            Assert.True(l1.Lines.Count > 1)
            for li in 0 ... l1.Lines.Count {
                Assert.True(l1.Lines[li].DisplayEnd >= l1.Lines[li].DisplayStart)
                Assert.Equal(l1.Lines[li].Content.Length, l1.Lines[li].DisplayEnd - l1.Lines[li].DisplayStart)
            }

            let afterStats = TextLayouts.CacheStats()
            Assert.True(afterStats.Hits >= beforeLayoutStats.Hits + 2L)

            // Binding and detaching another ElementHandle must NOT invalidate n1's layout!
            let hReplacement = ElementHandle()
            ElementHandles.Bind(n1, hReplacement, nil)
            Assert.Same(l1, n1.TextLayout)
            ElementHandles.Bind(n1, h1, nil)
            Assert.Same(l1, n1.TextLayout)

            // Lazy geometry must still answer GetTextCaretRect, GetTextPositionAt, GetTextRangeRects accurately
            let startRectOpt = h1.GetTextCaretRect(
                TextPosition(0, TextAffinity.Downstream),
                TextCoordinateSpace.Element
            )
            Assert.NotNull(startRectOpt)
            let startRect = startRectOpt!!
            let midRectOpt = h1.GetTextCaretRect(
                TextPosition(10, TextAffinity.Downstream),
                TextCoordinateSpace.Element
            )
            Assert.NotNull(midRectOpt)
            let midRect = midRectOpt!!
            Assert.True(midRect.X > startRect.X)

            let hitPoint = Point{X: midRect.X + 0.5, Y: midRect.Y + midRect.Height * 0.5}
            let hitPos = h1.GetTextPositionAt(hitPoint, TextCoordinateSpace.Element)
            Assert.NotNull(hitPos)
            Assert.InRange(hitPos!!.Offset, 9, 11)

            let rects = [16]ElementRect
            Assert.True(
                h1.TryCopyTextRangeRects(
                    TextRange(0, content.Length),
                    rects,
                    out var required,
                    TextCoordinateSpace.Element
                )
            )
            Assert.Equal(l1.Lines.Count, required)
            for rIdx in 0 ... required {
                Assert.True(rects[rIdx].Width > 0.0)
                Assert.True(rects[rIdx].Height > 0.0)
            }
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    func SharedLayoutAndRunShapeCachesAdmitPlainLongStyledAndIntervalResizes() {
        let longText = "LongParagraph " + String('m', 1200) + " tail words for wrapping cache admission"
        let reconciler = Reconciler{Res: Resolver{}}
        let r1 = TextStyleRange(TextRange(0, 5), Style{Color: Color.Rgb(255, 0, 0)})
        let r2 = TextStyleRange(
            TextRange(6, 5),
            Style{Color: Color.Rgb(0, 128, 255), TextDecoration: TextDecoration.Underline}
        )
        let richRanges = []TextStyleRange{r1, r2}

        let root = reconciler.Mount(
            Container{
                Width: 640,
                Height: 800,
                // Long >1024 plain pair
                Text{Key: "long1", Content: longText, FontSize: 15},
                Text{Key: "long2", Content: longText, FontSize: 15},
                // Styled rich pair with handle
                Text{
                    Key: "rich1",
                    Content: "alpha beta gamma",
                    FontSize: 16,
                    StyleRanges: richRanges,
                    Handle: ElementHandle()
                },
                Text{Key: "rich2", Content: "alpha beta gamma", FontSize: 16, StyleRanges: richRanges},
                // Wrapped text for interval resize hits
                Text{Key: "wrap", Content: "one two three four five six seven eight", FontSize: 16},
            }
        )
        let richSibling = reconciler.Mount(
            Text{
                Key: "rich3",
                Content: "alpha beta gamma",
                FontSize: 16,
                StyleRanges: richRanges,
                Handle: ElementHandle(),
            }
        )
        try {
            let resolver = Resolver{}
            resolver.FlushEffects()
            Layout{}.Calculate(root, 640.0F, 800.0F)

            let long1 = TextLayouts.For(root.Children[0], 300.0F)
            let long2 = TextLayouts.For(root.Children[1], 300.0F)
            Assert.Same(long1, long2)
            Assert.True(long1.Lines.Count > 1)

            // Coalescing check: rich1/rich2 have paint-only spans (color + underline) with identical font,
            // so rich1/rich2 share the same TextLayout and do not retain duplicate line.Shape!
            let richNode1 = root.Children[2]
            let richNode2 = root.Children[3]
            let rl1 = TextLayouts.For(richNode1, 300.0F)
            let rl2 = TextLayouts.For(richNode2, 300.0F)
            Assert.Same(rl1, rl2)
            Assert.NotNull(rl1.Rich)
            Assert.Null(rl1.Lines[0].Shape)
            Assert.Equal(4, rl1.Rich!!.Lines[0].Runs.Count)

            // Fresh sibling with ElementHandle hits the shared layout cache directly!
            let beforeRichHits = TextLayouts.CacheStats()
            let rl3 = TextLayouts.For(richSibling, 300.0F)
            Assert.Same(rl1, rl3)
            let afterRichStats = TextLayouts.CacheStats()
            Assert.True(afterRichStats.Hits > beforeRichHits.Hits)
            Assert.True(afterRichStats.Bytes > 0L)
            Assert.True(afterRichStats.Entries > 0)

            // Interval-width cache hit for wrapped text when resizing within [CacheMinWidth, CacheMaxWidth)
            let wrapNode = root.Children[4]
            let wrappedInitial = TextLayouts.For(wrapNode, 180.0F)
            Assert.True(wrappedInitial.Lines.Count > 1)
            let safeResize = (
                wrappedInitial.CacheMinWidth + MathF.Min(
                    wrappedInitial.CacheMaxWidth,
                    wrappedInitial.CacheMinWidth + 5.0F
                )
            ) * 0.5F
            if safeResize >= wrappedInitial.CacheMinWidth && safeResize < wrappedInitial.CacheMaxWidth {
                let wrappedHit = TextLayouts.For(wrapNode, safeResize)
                Assert.Same(wrappedInitial, wrappedHit)
            }
            // Crossing a break threshold misses and re-wraps accurately
            let crossBreak = TextLayouts.For(wrapNode, wrappedInitial.CacheMaxWidth + 40.0F)
            Assert.False(Object.ReferenceEquals(wrappedInitial, crossBreak))

            // Run shape cache hits for repeated identical isolated words/tokens
            let beforeRun = TextShaping.RunShapeCacheStats()
            let _ = TextShaping.Shape("repeated_token", "sans-serif", 16.0F, 400, false, 0.0F, 1)
            let _ = TextShaping.Shape("repeated_token", "sans-serif", 16.0F, 400, false, 0.0F, 1)
            let afterRun = TextShaping.RunShapeCacheStats()
            Assert.True(afterRun.Hits > beforeRun.Hits)
            Assert.True(afterRun.Bytes > 0L)
            Assert.True(afterRun.Entries > 0)
        } finally {
            NodeLifecycle.DisposeTree(richSibling)
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    func BidiRichTextSharesLayoutAndAnswersHandleQueries() {
        let h1 = ElementHandle()
        let content = "Shape  مرحبا بالعالم"
        let r1 = TextStyleRange(TextRange(0, 3), Style{Color: Color.Rgb(255, 0, 0)})
        let r2 = TextStyleRange(
            TextRange(7, 12),
            Style{Color: Color.Rgb(0, 200, 0), TextDecoration: TextDecoration.Underline}
        )
        let richRanges = []TextStyleRange{r1, r2}

        let reconciler = Reconciler{Res: Resolver{}}
        let root = reconciler.Mount(
            Container{
                Width: 640,
                Height: 160,
                Text{Key: "bidi1", Content: content, FontSize: 28, StyleRanges: richRanges, Handle: h1},
                Text{Key: "bidi2", Content: content, FontSize: 28, StyleRanges: richRanges},
            }
        )
        try {
            Layout{}.Calculate(root, 640.0F, 160.0F)
            let l1 = TextLayouts.For(root.Children[0], 640.0F)
            let l2 = TextLayouts.For(root.Children[1], 640.0F)
            Assert.Same(l1, l2)
            Assert.NotNull(l1.Rich)
            let runs = l1.Rich!!.Lines[0].Runs
            Assert.Equal(4, runs.Count)
            // Visual placement for Arabic runs must stay non-negative and keep run[3] to the left of run[2].
            Assert.True(runs[3].X >= runs[1].X + 40.0F)
            Assert.True(runs[2].X >= runs[3].X)

            let arabicCaretOpt = h1.GetTextCaretRect(
                TextPosition(10, TextAffinity.Downstream),
                TextCoordinateSpace.Element
            )
            Assert.NotNull(arabicCaretOpt)
            let arabicCaret = arabicCaretOpt!!
            Assert.True(arabicCaret.X > 0.0)
            let hitPt = Point{X: arabicCaret.X - 1.0, Y: arabicCaret.Y + arabicCaret.Height * 0.5}
            let hitPos = h1.GetTextPositionAt(hitPt, TextCoordinateSpace.Element)
            Assert.NotNull(hitPos)
            Assert.InRange(hitPos!!.Offset, 0, content.Length)

            let rects = [8]ElementRect
            Assert.True(
                h1.TryCopyTextRangeRects(TextRange(0, content.Length), rects, out var req, TextCoordinateSpace.Element)
            )
            Assert.Equal(4, req)
            var totalW = 0.0
            for idx in 0 ... req {
                Assert.True(rects[idx].Width > 0.0)
                Assert.True(rects[idx].X >= 0.0)
                totalW = totalW + rects[idx].Width
            }
            Assert.True(totalW > 180.0 && Math.Abs(totalW - float64(l1.Lines[0].Width)) < 1.0)
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    func WrappedLayoutReshapesSafelyAcrossKerningBreak() {
        using let font = FontSource.FromPath(
            "FlexConfUnitWrap",
            System.IO.Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf"),
            400,
            false,
            0u,
            []FontVariation{FontVariation("wght", 400.0F)}
        )
        font.Register()
        let reconciler = Reconciler{Res: Resolver{}}
        let root = reconciler.Mount(
            Container{
                Width: 64,
                Height: 200,
                Text{
                    Key: "wrapKerning",
                    Content: "Flex box",
                    FontFamily: "FlexConfUnitWrap",
                    FontSize: 12,
                    LineHeight: 1.2,
                    MinWidth: 0,
                    TextWrap: TextWrap.Wrap,
                },
            }
        )
        try {
            let textNode = root.Children[0]
            let layout908 = TextLayouts.For(textNode, 9.08F)
            Assert.Equal(7, layout908.Lines.Count)
            Assert.Equal("F", layout908.Lines[0].Content)
            Assert.Equal("l", layout908.Lines[1].Content)
            Assert.True(layout908.CacheMaxWidth < 9.5F)

            let layout906 = TextLayouts.For(textNode, 9.0625F)
            Assert.Same(layout908, layout906)

            let layoutWider = TextLayouts.For(textNode, 10.5F)
            Assert.False(Object.ReferenceEquals(layout908, layoutWider))
            Assert.Equal("Fl", layoutWider.Lines[0].Content)
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    func EllipsisTruncationAcrossScriptsAndWidths() {
        let fontPath = System.IO.Path.Combine(AppContext.BaseDirectory, "Layout/VendSans-VariableFont_wght.ttf")
        using let font = FontSource.FromMemory("GooEllipsisFixture", System.IO.File.ReadAllBytes(fontPath))
        font.Register()
        let samples = []string{
            "office café affine ffi ffl AVATAR To Wa typography",
            "שלום עולם טקסט ארוך לבדיקת חיתוך ושמירה על אותיות",
            "مرحبا بالعالم العربية لاختبار النص الطويل والاتصال",
            "Title שלום 123 العربية office café mixed directions",
            "Emoji 👩🏽‍💻 family 👨‍👩‍👧‍👦 flags 🇺🇸🇸🇪 and 😀 end",
            "Combining á ạ̈ क्‍षि हिन्दी বাংলা ภาษาไทย end",
            "漢字かなカナ 中文测试 文本截断 日本語 한국어 글자 end",
            "office café",
        }
        let steps = []int32{0, 10, 25, 50, 75, 95, 100, 105}
        var cacheReuses = 0
        for text in samples {
            for direction in[]int32{0, 1, 2} {
                for spacing in[]float32{0f, 0.75f, -0.5f} {
                    using let whole = TextShaping.Shape(text, font.Family, 21f, 400, false, spacing, direction)
                    for step in steps {
                        let width = whole.Width * float32(step) / 100f
                        let node = Node{
                            Content: text,
                            FontFamily: font.Family,
                            FontSize: NodeLength{Unit: LengthUnit.Px, Value: 14f},
                            TextScaleFactor: 1.5f,
                            FontWeight: 400,
                            Direction: Direction(direction),
                            LetterSpacing: NodeLength{Unit: LengthUnit.Px, Value: spacing},
                            TextWrap: TextWrap.NoWrap,
                            TextTrimming: TextTrimming.Ellipsis,
                        }
                        let paragraph = TextAnalyses.For(node).Paragraph(0)
                        let line = TextLayouts.shapeNoWrap(node, paragraph, width)
                        let expected = if whole.Width <= width {
                            text
                        } else {
                            ReferenceEllipsis(text, font.Family, spacing, direction, width)
                        }
                        Assert.Equal(expected, line.Content)
                        using let expectedShape = TextShaping.Shape(
                            expected,
                            font.Family,
                            21f,
                            400,
                            false,
                            spacing,
                            TextShaping.BaseDirection(text, direction)
                        )
                        let actual = line.Shape!!
                        Assert.True(SameEllipsisShape(expectedShape, actual))
                        actual.Dispose()

                        let prior = TextLayouts.shape(node, paragraph, 0, text.Length)
                        let clamped = TextLayouts.ellipsizeClampedLine(node, prior, width)
                        let expectedClamped = ReferenceEllipsis(text, font.Family, spacing, direction, width)
                        using let clampedShape = TextShaping.Shape(
                            expectedClamped,
                            font.Family,
                            21f,
                            400,
                            false,
                            spacing,
                            TextShaping.BaseDirection(text, direction)
                        )
                        let actualClamped = clamped.Shape!!
                        Assert.Equal(expectedClamped, clamped.Content)
                        Assert.True(SameEllipsisShape(clampedShape, actualClamped))
                        actualClamped.Dispose()

                        let cached = TextLayouts.For(node, width)
                        let limit = Single.IsFinite(cached.WidthLimit) ? cached.WidthLimit : whole.Width + 1f
                        for paintWidth in[]float32{
                            MathF.Max(0f, MathF.BitDecrement(limit)),
                            limit,
                            width + 1f / 3f,
                            MathF.Max(0f, width - 1f / 3f),
                        } {
                            let painted = TextLayouts.For(node, paintWidth)
                            let expectedPaint = whole.Width <= paintWidth ? text
                            : ReferenceEllipsis(text, font.Family, spacing, direction, paintWidth)
                            using let expectedPaintShape = TextShaping.Shape(
                                expectedPaint,
                                font.Family,
                                21f,
                                400,
                                false,
                                spacing,
                                TextShaping.BaseDirection(text, direction)
                            )
                            Assert.Equal(expectedPaint, painted.Lines[0].Content)
                            Assert.True(SameEllipsisShape(expectedPaintShape, painted.Lines[0].Shape!!))
                            if paintWidth >= cached.MinWidth && paintWidth < cached.WidthLimit {
                                Assert.Same(cached, painted)
                                cacheReuses++
                            }
                        }
                        TextLayouts.Dispose(node)
                    }
                }
            }
        }
        Assert.True(cacheReuses > 0)
    }

    private func ReferenceEllipsis(text string, family string, spacing float32, direction int32, width float32) string {
        let elements = UnicodeGraphemes.Starts(text)
        let resolved = TextShaping.BaseDirection(text, direction)
        if elements.Length == 0 || TextShaping.MeasureLineUncached(
            "…",
            0,
            1,
            family,
            21f,
            400,
            false,
            spacing,
            resolved,
            ""
        ) > width {
            return "…"
        }
        var low = 0
        var high = elements.Length
        while low < high {
            let middle = low + (high - low + 1) / 2
            let end = middle < elements.Length ? elements[middle] : text.Length
            let candidate = text.Substring(0, end) + "…"
            if TextShaping.MeasureLineUncached(
                candidate,
                0,
                candidate.Length,
                family,
                21f,
                400,
                false,
                spacing,
                resolved,
                ""
            ) <= width {
                low = middle
            } else {
                high = middle - 1
            }
        }
        return text.Substring(0, low < elements.Length ? elements[low] : text.Length) + "…"
    }

    private func SameEllipsisShape(expected ShapedText, actual ShapedText) bool {
        if expected.Width != actual.Width || expected.Ascent != actual.Ascent
        || expected.Descent != actual.Descent || expected.RightToLeft != actual.RightToLeft
        || expected.Runs.Count != actual.Runs.Count {
            return false
        }
        for index in 0 ... expected.Runs.Count {
            let a = expected.Runs[index]
            let b = actual.Runs[index]
            if a.Text != b.Text || a.Family != b.Family || a.LogicalStart != b.LogicalStart
            || a.RightToLeft != b.RightToLeft || a.VisualStart != b.VisualStart
            || a.VisualEnd != b.VisualEnd || a.Glyphs.Length != b.Glyphs.Length {
                return false
            }
            for glyph in 0 ... a.Glyphs.Length {
                if a.Glyphs[glyph] != b.Glyphs[glyph] || a.Clusters[glyph] != b.Clusters[glyph]
                || a.Points[glyph] != b.Points[glyph] {
                    return false
                }
            }
        }
        return true
    }
}
