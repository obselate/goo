import Goo
import System
import Xunit

public class Wave2bContractTests {
    private func ParseViaSpanParsable[T ISpanParsable[T]](text string) T ->
        T.Parse(text.AsSpan(), nil)

    private func TryParseViaSpanParsable[T ISpanParsable[T]](text string) (bool, T) {
        var parsed T
        let ok = T.TryParse(text.AsSpan(), nil, &parsed)
        return (ok, parsed)
    }

    private func TryParseViaParsable[T IParsable[T]](text string) (bool, T) {
        var parsed T
        let ok = T.TryParse(text, nil, &parsed)
        return (ok, parsed)
    }

    private func ParseViaParsable[T IParsable[T]](text string) T ->
        T.Parse(text, nil)

    @Fact
    public func LengthParseAndTryParseRoundTripAllUnits() {
        let cases = [](string, Length){
            ("unset", default(Length)),
            ("  UNSET  ", default(Length)),
            ("auto", Length.Auto),
            ("min-content", Length.MinContent),
            ("max-content", Length.MaxContent),
            ("fit-content(120px)", Length.FitContent(120.0)),
            ("fit-content( 42.5 )", Length.FitContent(42.5)),
            ("0", Length.Px(0.0)),
            ("16", Length.Px(16.0)),
            ("-12.5px", Length.Px(-12.5)),
            ("50%", Length.Percent(50.0)),
            ("1.5em", Length.Em(1.5)),
            ("2rem", Length.Rem(2.0)),
            ("25vw", Length.Vw(25.0)),
            ("75vh", Length.Vh(75.0)),
            ("10vmin", Length.Vmin(10.0)),
            ("90vmax", Length.Vmax(90.0)),
        }
        for (input, expected) in cases {
            let parsedStr = Length.Parse(input)
            let parsedSpan = Length.Parse(input.AsSpan())
            Assert.True(Length.TryParse(input, out var tryStr))
            Assert.True(Length.TryParse(input.AsSpan(), out var trySpan))
            Assert.Equal(expected, parsedStr)
            Assert.Equal(expected, parsedSpan)
            Assert.Equal(expected, tryStr)
            Assert.Equal(expected, trySpan)

            let roundTripped = Length.Parse(expected.ToString())
            Assert.Equal(expected, roundTripped)
        }

        Assert.False(Length.TryParse(nil, out _))
        for bad in []string{"", "   ", "12pt", "NaNpx", "Infinitypx", "fit-content()", "fit-content(abc)", "fit-content(10%)"} {
            Assert.False(Length.TryParse(bad, out _))
            Assert.False(Length.TryParse(bad.AsSpan(), out _))
            Assert.Throws[FormatException](() -> { let _ = Length.Parse(bad) })
            Assert.Throws[FormatException](() -> { let _ = Length.Parse(bad.AsSpan()) })
        }
        Assert.True(VectorPath.TryParse("M 0 0 L 10 10 Z", out var parsedPath))
        Assert.NotEqual(default(VectorPath), parsedPath)
        Assert.True(VectorPath.TryParse("M 0 0 L 10 10 Z".AsSpan(), out var parsedSpanPath))
        Assert.Equal(parsedPath, parsedSpanPath)
        Assert.True(VectorPath.TryParse("M 0 0 L 10 10", 24.0, 24.0, out var sizedPath))
        Assert.Equal(24.0, sizedPath.ViewBoxWidth)
        Assert.False(VectorPath.TryParse(nil, out _))
        Assert.False(VectorPath.TryParse("", out _))
        Assert.False(VectorPath.TryParse("M 0 0 L 10 10", -1.0, 24.0, out _))
    }

    @Fact
    public func GenericISpanParsableWorksForColorLengthAndVectorPath() {
        let color = ParseViaSpanParsable[Color]("#112233")
        Assert.Equal(Color.Rgb(0x11, 0x22, 0x33), color)
        Assert.Equal(color, ParseViaParsable[Color]("#112233"))
        let (colorOk, colorVal) = TryParseViaSpanParsable[Color]("rgb(10, 20, 30)")
        Assert.True(colorOk)
        Assert.Equal(Color.Rgb(10, 20, 30), colorVal)
        let (badColorOk, _) = TryParseViaSpanParsable[Color]("not-a-color")
        Assert.False(badColorOk)

        let length = ParseViaSpanParsable[Length]("32.5px")
        Assert.Equal(Length.Px(32.5), length)
        Assert.Equal(Length.Auto, ParseViaParsable[Length]("auto"))
        let (lenOk, lenVal) = TryParseViaSpanParsable[Length]("50%")
        Assert.True(lenOk)
        Assert.Equal(Length.Percent(50.0), lenVal)
        let (badLenOk, _) = TryParseViaSpanParsable[Length]("bogus")
        Assert.False(badLenOk)

        let path = ParseViaSpanParsable[VectorPath]("M 0 0 L 10 10 Z")
        Assert.NotEqual(default(VectorPath), path)
        Assert.Equal(path, ParseViaParsable[VectorPath]("M 0 0 L 10 10 Z"))
        let (pathOk, pathVal) = TryParseViaSpanParsable[VectorPath]("M 1 2 L 3 4")
        Assert.True(pathOk)
        Assert.NotEqual(default(VectorPath), pathVal)
        let (badPathOk, _) = TryParseViaSpanParsable[VectorPath]("")
        Assert.False(badPathOk)
    }

    @Fact
    public func TextDocumentUndoGroupCoalescesNestedAndIsIdempotent() {
        let doc = TextDocument("start")

        {
            using let outer = doc.UndoGroup()
            doc.Apply(TextChange(TextRange(5, 0), " one"))
            {
                using let inner = doc.UndoGroup()
                doc.Apply(TextChange(TextRange(doc.Length, 0), " two"))
            }
            doc.Apply(TextChange(TextRange(doc.Length, 0), " three"))
        }

        Assert.Equal("start one two three", doc.GetText())
        Assert.True(doc.Undo())
        Assert.Equal("start", doc.GetText())
        Assert.False(doc.CanUndo)
        Assert.True(doc.Redo())
        Assert.Equal("start one two three", doc.GetText())

        // Double-Dispose on the same scope must be a no-op and not corrupt an enclosing scope.
        using let guardOuter = doc.UndoGroup()
        var innerScope = doc.UndoGroup()
        doc.Apply(TextChange(TextRange(doc.Length, 0), "!"))
        innerScope.Dispose()
        innerScope.Dispose()
        doc.Apply(TextChange(TextRange(doc.Length, 0), "?"))
        guardOuter.Dispose()

        Assert.Equal("start one two three!?", doc.GetText())
        Assert.True(doc.Undo())
        Assert.Equal("start one two three", doc.GetText())

        // Default struct Dispose must be a safe no-op.
        var emptyScope = default(UndoGroupScope)
        emptyScope.Dispose()
    }
}
