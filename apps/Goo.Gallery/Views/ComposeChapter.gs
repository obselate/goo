package GooGallery

import Goo
import Gsharp.Extensions.Go
import System
import System.Collections.Generic
import System.Threading

open class ComposeChapterCell : Cell[ComposeChapter], IDisposable {
    shared {
        private let FibValues[]int32 = []int32{1, 1, 2, 3, 5, 8, 13, 21}
        private let Orientations[]string = []string{"landscape", "portrait", "landscape flipped", "portrait flipped",}
        private let TileColors[]Color = []Color{rgb(225, 112, 80), rgb(74, 159, 168), rgb(202, 164, 70)}
        private let PosterDuration TimeSpan = TimeSpan.FromMilliseconds(180)
    }

    private let tiles List[GallerySpecimenTile] = List[GallerySpecimenTile](8)
    private var rotation float64
    private var posterWidth float64 = 1040.0
    private var orientation int32
    private var shuffleState int64 = 173
    private var workerGen int32
    private let lifetime CancellationTokenSource = CancellationTokenSource()
    private let posterReflows[]GalleryPosterReflowItem = [5]GalleryPosterReflowItem

    public init() {
        for i in 0 ... FibValues.Length {
            tiles.Add(GallerySpecimenTile(i, FibValues[i]))
        }
        for i in 0 ... 5 {
            posterReflows[i] = GalleryPosterReflowItem(Animate(Point{}))
        }
    }

    /// Releases poster geometry subscriptions.
    public func Dispose() {
        workerGen++
        lifetime.Cancel()
        lifetime.Dispose()
        for item in posterReflows {
            item.Dispose()
        }
    }

    private func rankTiles(snapshot List[GallerySpecimenTile], gen int32, window Window, token CancellationToken) {
        try {
            using let cancel = CancellationTokenSource.CreateLinkedTokenSource(token, window.Closed)
            let count = snapshot.Count
            let output = chan[GalleryTileWorkerResult](count)
            scope {
                for tile in snapshot {
                    cancel.Token.ThrowIfCancellationRequested()
                    go GalleryRankTile(tile.Index, tile.Value, gen, output)
                }
            }
            let ranks = Dictionary[int32, int64](count)
            for _ in 0 ... count {
                let res = <-output
                ranks.Add(res.Index, res.Rank)
            }
            snapshot.Sort(
                (l, r) -> {
                    let rk = ranks[l.Index].CompareTo(ranks[r.Index])
                    return rk == 0 ? l.Index.CompareTo(r.Index) : rk
                }
            )
            cancel.Token.ThrowIfCancellationRequested()
            Application.Post(
                () -> {
                    if gen != workerGen {
                        return
                    }
                    tiles.Clear()
                    tiles.AddRange(snapshot)
                    Rebuild()
                }
            )
        } catch (_ OperationCanceledException) { } catch (err Exception) {
            Console.Error.WriteLine(err)
        }
    }

    private func tileContent(window Window?) Blob {
        let layW = orientation % 2 == 0 ? 34.0 : 21.0
        let layH = orientation % 2 == 0 ? 21.0 : 34.0
        let tileItems = List[Blob](tiles.Count)
        for slot in 0 ... tiles.Count {
            let t = tiles[slot]
            let p = galleryFibonacciPlacement(slot, orientation)
            tileItems.Add(
                Container{
                    Key: "tile-${t.Index}",
                    Position: PositionType.Absolute,
                    Left: pct(p.Left / layW * 100.0),
                    Top: pct(p.Top / layH * 100.0),
                    Width: pct(p.Size / layW * 100.0),
                    Height: pct(p.Size / layH * 100.0),
                    MinWidth: 0,
                    MinHeight: 0,
                    BorderWidth: 1,
                    BorderColor: rgba(8, 8, 10, 180),
                    BackgroundColor: TileColors[t.Value % 3],
                    Transform: Transform{Rotate: rotation},
                    TransitionDuration: TimeSpan.FromMilliseconds(350),
                    TransitionEasing: Easing.EaseInOut,
                    JustifyContent: JustifyContent.Center,
                    AlignItems: AlignItems.Center,
                    Overflow: Overflow.Hidden,
                    GalleryTheme.Txt(
                        t.Value.ToString(),
                        slot < 2 ? 8 : (slot < 4 ? 10 : 14),
                        GalleryTheme.Background,
                        700
                    ),
                }
            )
        }
        return Column{
            Width: GalleryTheme.Full,
            FlexGrow: 1,
            FlexShrink: 1,
            MinHeight: 0,
            Gap: 14,
            Row{
                FlexWrap: FlexWrap.Wrap,
                Gap: 8,
                GalleryTheme.GhostButton(
                    "Orientation: " + Orientations[orientation],
                    () -> {
                        orientation = (orientation + 1) % 4
                        Rebuild()
                    }
                ),
                GalleryTheme.GhostButton(
                    "Rotate 90° · ${int32(rotation) % 360}°",
                    () -> {
                        rotation += 90.0
                        Rebuild()
                    }
                ),
                GalleryTheme.GhostButton(
                    "Swap ends",
                    () -> {
                        if tiles.Count < 2 {
                            return
                        }
                        let tmp = tiles[0]
                        tiles[0] = tiles[tiles.Count - 1]
                        tiles[tiles.Count - 1] = tmp
                        Rebuild()
                    }
                ),
                GalleryTheme.GhostButton(
                    "Shuffle",
                    () -> {
                        var i = tiles.Count - 1
                        while i > 0 {
                            shuffleState = (shuffleState * 1103515245 + 12345) % 2147483629
                            let j = int32(shuffleState % int64(i + 1))
                            let tmp = tiles[i]
                            tiles[i] = tiles[j]
                            tiles[j] = tmp
                            i--
                        }
                        Rebuild()
                    }
                ),
                GalleryTheme.GhostButton(
                    "Go workers",
                    () -> {
                        if let w = window {
                            workerGen++
                            let snap = List[GallerySpecimenTile](tiles)
                            let gen = workerGen
                            let tok = lifetime.Token
                            go rankTiles(snap, gen, w, tok)
                        }
                    }
                ),
            },
            Container{
                Width: GalleryTheme.Full,
                MinWidth: 0,
                MinHeight: 0,
                FlexGrow: 1,
                FlexShrink: 1,
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.Center,
                Container{
                    Height: GalleryTheme.Full,
                    MaxWidth: GalleryTheme.Full,
                    MinWidth: 0,
                    MinHeight: 0,
                    AspectRatio: orientation % 2 == 0 ? 34.0 / 21.0 : 21.0 / 34.0,
                    Position: PositionType.Relative,
                    Overflow: Overflow.Hidden,
                    BackgroundColor: rgb(8, 8, 10),
                    BorderWidth: 1,
                    BorderColor: GalleryTheme.BorderStrong,
                    BorderRadius: 8,
                    Children: tileItems,
                },
            },
        }
    }

    private func posterCap(
        text string,
        color Color,
        weight int32 = 800,
        spacing float64 = 0.9,
        size float64 = 10
    ) Text -> Text{Content: text, FontSize: size, FontWeight: weight, LetterSpacing: spacing, Color: color}

    private func posterType(
        text string,
        size float64,
        color Color,
        spacing float64 = -1.5,
        lh float64 = 1.0,
        weight int32 = 850
    ) Text -> Text{
        Content: text,
        FontSize: size,
        TransitionDuration: PosterDuration,
        TransitionEasing: Easing.EaseInOut,
        TransitionProperties: GalleryPosterTransitions.Type,
        FontWeight: weight,
        LetterSpacing: spacing,
        LineHeight: lh,
        Color: color,
    }

    private func posterMod(
        key string,
        idx int32,
        h float64,
        grow float64,
        shrink float64,
        basis float64,
        minW float64,
        bg Color,
        items List[Blob],
        row bool = false,
        align AlignItems = AlignItems.Stretch,
        pad float64 = 16
    ) Container {
        let off = posterReflows[idx].Offset
        return Container{
            Key: key,
            Handle: posterReflows[idx].Handle,
            Transform: Transform{TranslateX: off.X, TranslateY: off.Y},
            Height: h,
            FlexGrow: grow,
            FlexShrink: shrink,
            FlexBasis: basis,
            MinWidth: minW,
            TransitionDuration: PosterDuration,
            TransitionEasing: Easing.EaseInOut,
            TransitionProperties: GalleryPosterTransitions.Module,
            Padding: row ? hEdges(18) : hEdges(pad, pad),
            FlexDirection: row ? FlexDirection.Row : FlexDirection.Column,
            AlignItems: row ? AlignItems.Center : align,
            JustifyContent: JustifyContent.SpaceBetween,
            BackgroundColor: bg,
            Children: items,
        }
    }

    private func posterContent() Blob {
        let narrow = posterWidth < 760.0
        let paper = rgb(238, 233, 219)
        let ink = rgb(12, 13, 15)
        let acid = rgb(211, 239, 80)
        let mSz = narrow ? 50.0 : 72.0
        return Column{
            Width: GalleryTheme.Full,
            FlexGrow: 1,
            FlexShrink: 1,
            MinHeight: 0,
            Gap: 14,
            Cell.Mount[GalleryRange, GalleryRangeCell](
                GalleryRange(
                    "Poster width",
                    380,
                    1120,
                    posterWidth,
                    10,
                    (v float64) -> {
                        posterWidth = v
                        Rebuild()
                    }
                ),
                "poster-width"
            ),
            Container{
                Key: "poster-stage",
                Width: GalleryTheme.Full,
                MinWidth: 0,
                MinHeight: 0,
                FlexGrow: 1,
                FlexShrink: 1,
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.Center,
                Column{
                    Key: "poster",
                    Width: posterWidth,
                    MaxWidth: GalleryTheme.Full,
                    MinWidth: 0,
                    Height: narrow ? 600 : 540,
                    TransitionDuration: PosterDuration,
                    TransitionEasing: Easing.EaseInOut,
                    TransitionProperties: GalleryPosterTransitions.Frame,
                    Position: PositionType.Relative,
                    BackgroundColor: ink,
                    BorderWidth: 1,
                    BorderColor: rgb(88, 88, 94),
                    Overflow: Overflow.Hidden,
                    Row{
                        Key: "poster-head",
                        Width: GalleryTheme.Full,
                        Height: 52,
                        MinHeight: 52,
                        Padding: hEdges(18),
                        AlignItems: AlignItems.Center,
                        JustifyContent: JustifyContent.SpaceBetween,
                        BackgroundColor: paper,
                        BorderWidth: Edges{Bottom: 2},
                        BorderColor: ink,
                        posterCap("MODULAR / SYSTEM 03", ink, 750, 1.2, 11),
                        posterCap("${int32(posterWidth)} PX", ink, 750, 1.2, 11),
                    },
                    Row{
                        Key: "poster-grid",
                        Width: GalleryTheme.Full,
                        MinWidth: 0,
                        MinHeight: 0,
                        FlexGrow: 1,
                        FlexShrink: 1,
                        Padding: 10,
                        FlexWrap: FlexWrap.Wrap,
                        Gap: 10,
                        RowGap: 10,
                        ColumnGap: 10,
                        AlignItems: AlignItems.Stretch,
                        AlignContent: AlignContent.SpaceBetween,
                        BackgroundColor: ink,
                        posterMod(
                            "poster-form",
                            0,
                            narrow ? 220 : 268,
                            3,
                            1,
                            narrow ? 320 : 500,
                            180,
                            rgb(63, 86, 235),
                            List[Blob](){
                                posterCap("FLEX-GROW 3 / BASIS 500", paper, 700, 1.0),
                                posterType("FORM", narrow ? 58 : 88, paper, -3.5, 0.85),
                            },
                            pad: 18
                        ),
                        posterMod(
                            "poster-align",
                            1,
                            narrow ? 150 : 268,
                            1,
                            1,
                            narrow ? 140 : 220,
                            84,
                            acid,
                            List[Blob](){
                                posterCap("ALIGN / END", ink, 750, 0.8),
                                Container{
                                    Width: mSz,
                                    Height: mSz,
                                    BorderRadius: mSz * 0.5,
                                    TransitionDuration: PosterDuration,
                                    TransitionEasing: Easing.EaseInOut,
                                    TransitionProperties: GalleryPosterTransitions.Marker,
                                    BackgroundColor: ink,
                                    AlignItems: AlignItems.Center,
                                    JustifyContent: JustifyContent.Center,
                                    posterType("03", narrow ? 14 : 22, acid, 0, 1, 800),
                                },
                            },
                            align: AlignItems.End
                        ),
                        posterMod(
                            "poster-flow",
                            2,
                            narrow ? 130 : 180,
                            2,
                            1,
                            narrow ? 220 : 360,
                            150,
                            rgb(244, 92, 70),
                            List[Blob](){
                                posterType("FLOW", narrow ? 40 : 62, ink, -2.4),
                                Column{
                                    AlignItems: AlignItems.End,
                                    Gap: 2,
                                    posterCap("WRAP", ink, 800, 0.8),
                                    posterCap("SHRINK 1", ink, 800, 0.8),
                                },
                            },
                            row: true
                        ),
                        posterMod(
                            "poster-gap",
                            3,
                            narrow ? 120 : 180,
                            1,
                            1,
                            narrow ? 100 : 160,
                            76,
                            paper,
                            List[Blob](){posterCap("GAP", ink), posterType("08", narrow ? 34 : 52, ink)}
                        ),
                        posterMod(
                            "poster-wrap",
                            4,
                            narrow ? 120 : 180,
                            1,
                            2,
                            narrow ? 100 : 150,
                            72,
                            rgb(31, 32, 37),
                            List[Blob](){
                                posterCap("COL", GalleryTheme.InkMuted),
                                posterType("12", narrow ? 34 : 52, paper),
                            }
                        ),
                    },
                    Container{
                        Key: "poster-badge",
                        Position: PositionType.Absolute,
                        Right: 16,
                        Bottom: 16,
                        ZIndex: 3,
                        Padding: hEdges(10, 6),
                        BackgroundColor: acid,
                        BorderWidth: 1,
                        BorderColor: ink,
                        posterCap("ABS / PINNED", ink, 850, 0.9, 9),
                    },
                },
            },
        }
    }

    protected override func Build() Blob -> Props.Showcase == 0
    ? GallerySpecimen(
        "Keyed Fibonacci tiles",
        "Reorient, rotate, shuffle, swap, or race workers while keyed identity survives.",
        tileContent(Props.Window)
    )
    : GallerySpecimen(
        "Live modular poster",
        "Drag the width and watch basis, grow, shrink, wrapping, gaps, "
        + "alignment, and the pinned badge negotiate space.",
        posterContent()
    )
}
