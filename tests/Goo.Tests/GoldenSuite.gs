package GooTests

import Goo
import System
import System.Collections.Generic
import System.Diagnostics
import System.Globalization
import System.IO
import System.Linq
import System.Reflection
import System.Text
import System.Threading

internal sealed class GoldenSceneDef {
    internal let Name string
    internal let LogicalWidth int32
    internal let LogicalHeight int32
    internal let Scale float64
    internal let Background Color
    internal let BuildCell Func[Cell]

    internal init(name string, w int32, h int32, scale float64, bg Color, buildCell Func[Cell]) {
        Name = name
        LogicalWidth = w
        LogicalHeight = h
        Scale = scale
        Background = bg
        BuildCell = buildCell
    }
}

internal sealed class LambdaCell : Cell {
    private let build Func[Blob]
    internal init(build Func[Blob]) { this.build = build }
    protected override func Build() Blob -> build()
}

internal shared class GoldenSuite {
    private var fontRegistered bool
    private var checkerImage ImageSource?
    private var photoImage ImageSource?
    private var sampleSvg SvgSource?

    internal var TotalGoldenPixels int64

    internal func EnsureAssets() {
        if !fontRegistered {
            let fontPath = TestPaths.Asset("VendSans-VariableFont_wght.ttf")
            let font = FontSource.FromPath("VendSansGolden", fontPath)
            font.Register()
            fontRegistered = true
        }
        if checkerImage == nil {
            let w = 32
            let h = 32
            let px = [w * h * 4]uint8
            for y in 0 ... h {
                for x in 0 ... w {
                    let i = (y * w + x) * 4
                    let alt = ((x / 8) + (y / 8)) % 2 == 0
                    px[i] = if alt { 245 } else { 32 }
                    px[i + 1] = if alt { 120 } else { 180 }
                    px[i + 2] = if alt { 50 } else { 235 }
                    px[i + 3] = 255
                }
            }
            checkerImage = ImageSource(w, h, px)
        }
        if photoImage == nil {
            photoImage = ImageSource.FromFile(TestPaths.Asset("local-rgba.png"))
        }
        if sampleSvg == nil {
            sampleSvg = SvgSource.Parse(
                "<svg viewBox=\"0 0 64 64\">" +
                "<rect x=\"4\" y=\"4\" width=\"56\" height=\"56\" rx=\"12\" fill=\"#1f3a5f\" stroke=\"#66c2ff\" stroke-width=\"3\"/>" +
                "<circle cx=\"24\" cy=\"26\" r=\"11\" fill=\"#ff6b6b\"/>" +
                "<polygon points=\"42,14 54,48 30,48\" fill=\"#ffd166\"/>" +
                "</svg>"
            )
        }
    }

    internal func Scenes()[]GoldenSceneDef {
        EnsureAssets()
        let bg = Color.Rgb(16, 20, 28)
        let img = checkerImage!!
        let png = photoImage!!
        let svg = sampleSvg!!

        return []GoldenSceneDef{
            // 1. Solid rects, fractional coordinates, pixel snapping, opacity, alpha compositing.
            GoldenSceneDef("01_solid_alpha_snap", 256, 192, 1.0, bg, () -> LambdaCell(() -> Container{
                Width: Length.Px(256), Height: Length.Px(192), BackgroundColor: bg,
                Children: []Blob{
                    Container{ Position: PositionType.Absolute, Left: Length.Px(12), Top: Length.Px(12), Width: Length.Px(100), Height: Length.Px(70), BackgroundColor: Color.Rgb(230, 72, 72) },
                    Container{ Position: PositionType.Absolute, Left: Length.Px(62.5), Top: Length.Px(42.5), Width: Length.Px(100), Height: Length.Px(70), BackgroundColor: Color.Rgba(64, 180, 255, 160) },
                    Container{ Position: PositionType.Absolute, Left: Length.Px(120), Top: Length.Px(84), Width: Length.Px(112), Height: Length.Px(82), BackgroundColor: Color.Rgb(80, 220, 130), Opacity: 0.65 },
                    Container{ Position: PositionType.Absolute, Left: Length.Px(20), Top: Length.Px(132), Width: Length.Px(88), Height: Length.Px(42), BackgroundColor: Color.Rgba(255, 210, 60, 200) }
                }
            })),

            // 2. Rounded corners (uniform & per-corner), borders (uniform & per-edge), outlines.
            GoldenSceneDef("02_corners_borders", 256, 192, 1.0, bg, () -> LambdaCell(() -> Row{
                Width: Length.Px(256), Height: Length.Px(192), Padding: Edges(14), Gap: Length.Px(12), BackgroundColor: bg,
                Children: []Blob{
                    Container{
                        Width: Length.Px(106), Height: Length.Px(164),
                        BackgroundColor: Color.Rgb(34, 46, 68),
                        BorderRadius: Length.Px(18),
                        BorderWidth: Edges(3),
                        BorderColor: Edges[Color](Color.Rgb(102, 204, 255)),
                        OutlineWidth: Length.Px(2),
                        OutlineOffset: Length.Px(4),
                        OutlineColor: Color.Rgb(255, 190, 80)
                    },
                    Container{
                        Width: Length.Px(106), Height: Length.Px(164),
                        BackgroundColor: Color.Rgb(46, 34, 62),
                        BorderTopLeftRadius: Length.Px(28), BorderTopRightRadius: Length.Px(4),
                        BorderBottomRightRadius: Length.Px(28), BorderBottomLeftRadius: Length.Px(10),
                        BorderWidth: Edges(2, 6, 4, 8),
                        BorderColor: Edges[Color](Color.Rgb(255, 110, 160)),
                        BorderStyle: BorderStyle.Solid
                    }
                }
            })),

            // 3. Linear & radial gradients with multi-stop color interpolation.
            GoldenSceneDef("03_gradients", 256, 192, 1.0, bg, () -> LambdaCell(() -> Column{
                Width: Length.Px(256), Height: Length.Px(192), Padding: Edges(12), Gap: Length.Px(12), BackgroundColor: bg,
                Children: []Blob{
                    Container{
                        Width: Length.Px(232), Height: Length.Px(76), BorderRadius: Length.Px(12),
                        BackgroundGradient: LinearGradient(
                            35.0,
                            GradientStop(0.0, Color.Rgb(255, 65, 108)),
                            GradientStop(0.5, Color.Rgb(255, 195, 40)),
                            GradientStop(1.0, Color.Rgb(45, 200, 255))
                        )
                    },
                    Container{
                        Width: Length.Px(232), Height: Length.Px(80), BorderRadius: Length.Px(12),
                        BackgroundGradient: RadialGradient(
                            0.35, 0.45, 0.75,
                            GradientStop(0.0, Color.Rgb(255, 255, 220)),
                            GradientStop(0.45, Color.Rgb(80, 170, 255)),
                            GradientStop(1.0, Color.Rgb(20, 30, 80))
                        )
                    }
                }
            })),

            // 4. Drop shadows, inset shadows, elevation, layered shadow blur & spread.
            GoldenSceneDef("04_shadows_elevation", 256, 192, 1.0, Color.Rgb(236, 240, 246), () -> LambdaCell(() -> Row{
                Width: Length.Px(256), Height: Length.Px(192), Padding: Edges(24), Gap: Length.Px(24),
                AlignItems: AlignItems.Center, BackgroundColor: Color.Rgb(236, 240, 246),
                Children: []Blob{
                    Container{
                        Width: Length.Px(92), Height: Length.Px(120), BorderRadius: Length.Px(14),
                        BackgroundColor: Color.Rgb(255, 255, 255),
                        BoxShadows: []BoxShadow{
                            BoxShadow(0, 8, 18, Color.Rgba(18, 32, 64, 96), 2.0, false),
                            BoxShadow(0, 2, 4, Color.Rgba(18, 32, 64, 56), 0.0, false)
                        }
                    },
                    Container{
                        Width: Length.Px(92), Height: Length.Px(120), BorderRadius: Length.Px(14),
                        BackgroundColor: Color.Rgb(220, 228, 240),
                        BoxShadows: []BoxShadow{
                            BoxShadow(4, 6, 12, Color.Rgba(20, 40, 80, 110), 1.0, true)
                        }
                    }
                }
            })),

            // 5. Nested clips (rect, rounded-rect, overflow hidden) & transforms.
            GoldenSceneDef("05_clips_transforms", 256, 192, 1.0, bg, () -> LambdaCell(() -> Container{
                Width: Length.Px(256), Height: Length.Px(192), BackgroundColor: bg,
                Children: []Blob{
                    Container{
                        Position: PositionType.Absolute, Left: Length.Px(16), Top: Length.Px(16),
                        Width: Length.Px(104), Height: Length.Px(160), BorderRadius: Length.Px(22),
                        Overflow: Overflow.Hidden, BackgroundColor: Color.Rgb(30, 40, 58),
                        Children: []Blob{
                            Container{
                                Position: PositionType.Absolute, Left: Length.Px(-12), Top: Length.Px(18),
                                Width: Length.Px(130), Height: Length.Px(60), BackgroundColor: Color.Rgb(255, 95, 95),
                                Transform: Transform.Rotation(18.0)
                            },
                            Container{
                                Position: PositionType.Absolute, Left: Length.Px(20), Top: Length.Px(92),
                                Width: Length.Px(90), Height: Length.Px(90), BorderRadius: Length.Px(14),
                                BackgroundColor: Color.Rgb(70, 210, 180)
                            }
                        }
                    },
                    Container{
                        Position: PositionType.Absolute, Left: Length.Px(148), Top: Length.Px(46),
                        Width: Length.Px(76), Height: Length.Px(76), BorderRadius: Length.Px(10),
                        BackgroundColor: Color.Rgb(120, 130, 255),
                        Transform: Transform{ Rotate: -24.0, ScaleX: 1.15, ScaleY: 0.85, SkewX: 8.0 }
                    }
                }
            })),

            // 6. Blend modes & isolated opacity layers.
            GoldenSceneDef("06_blend_opacity_layers", 256, 192, 1.0, bg, () -> LambdaCell(() -> Container{
                Width: Length.Px(256), Height: Length.Px(192), BackgroundColor: bg,
                Children: []Blob{
                    Container{ Position: PositionType.Absolute, Left: Length.Px(18), Top: Length.Px(20), Width: Length.Px(96), Height: Length.Px(96), BorderRadius: Length.Px(48), BackgroundColor: Color.Rgb(255, 60, 110) },
                    Container{ Position: PositionType.Absolute, Left: Length.Px(66), Top: Length.Px(20), Width: Length.Px(96), Height: Length.Px(96), BorderRadius: Length.Px(48), BackgroundColor: Color.Rgb(50, 190, 255), BlendMode: BlendMode.Screen },
                    Container{ Position: PositionType.Absolute, Left: Length.Px(42), Top: Length.Px(64), Width: Length.Px(96), Height: Length.Px(96), BorderRadius: Length.Px(48), BackgroundColor: Color.Rgb(255, 220, 60), BlendMode: BlendMode.Multiply },
                    Container{
                        Position: PositionType.Absolute, Left: Length.Px(168), Top: Length.Px(32),
                        Width: Length.Px(72), Height: Length.Px(128), BorderRadius: Length.Px(12),
                        BackgroundColor: Color.Rgb(70, 140, 255), Opacity: 0.72,
                        Children: []Blob{
                            Container{ Position: PositionType.Absolute, Left: Length.Px(12), Top: Length.Px(16), Width: Length.Px(48), Height: Length.Px(48), BackgroundColor: Color.Rgb(255, 90, 60) },
                            Container{ Position: PositionType.Absolute, Left: Length.Px(24), Top: Length.Px(48), Width: Length.Px(48), Height: Length.Px(48), BackgroundColor: Color.Rgb(90, 255, 160) }
                        }
                    }
                }
            })),

            // 7. Vector Shape paths (star, polygon, dashed stroke, caps/joins) & SVG rendering.
            GoldenSceneDef("07_vectors_svg", 256, 192, 1.0, bg, () -> LambdaCell(() -> Row{
                Width: Length.Px(256), Height: Length.Px(192), Padding: Edges(14), Gap: Length.Px(12),
                AlignItems: AlignItems.Center, BackgroundColor: bg,
                Children: []Blob{
                    Shape{
                        Path: VectorPath.Star(5, 0.44),
                        Fill: Paint(Color.Rgb(255, 200, 60)),
                        Stroke: Stroke.Dashed(Paint(Color.Rgb(255, 90, 90)), 2.5, []float64{6.0, 3.0}, 0.0, StrokeCap.Round, StrokeJoin.Round),
                        Width: Length.Px(96), Height: Length.Px(96)
                    },
                    Svg{ Source: svg, Fit: ContentFit.Contain, Width: Length.Px(116), Height: Length.Px(116) }
                }
            })),

            // 8. Raster images across all ContentFit modes (Fill, Contain, Cover, None, ScaleDown).
            GoldenSceneDef("08_images_contentfit", 256, 192, 1.0, bg, () -> LambdaCell(() -> Container{
                Width: Length.Px(256), Height: Length.Px(192), Padding: Edges(10), Gap: Length.Px(8),
                BackgroundColor: bg,
                Layout: Grid([]GridTrack{GridTrack.Fr(1.0), GridTrack.Fr(1.0), GridTrack.Fr(1.0)}, []GridTrack{GridTrack.Fr(1.0), GridTrack.Fr(1.0)}),
                Children: []Blob{
                    Image{ Source: img, Fit: ContentFit.Fill, BackgroundColor: Color.Rgb(28, 34, 46) },
                    Image{ Source: img, Fit: ContentFit.Contain, BackgroundColor: Color.Rgb(28, 34, 46) },
                    Image{ Source: img, Fit: ContentFit.Cover, BackgroundColor: Color.Rgb(28, 34, 46) },
                    Image{ Source: img, Fit: ContentFit.None, BackgroundColor: Color.Rgb(28, 34, 46) },
                    Image{ Source: img, Fit: ContentFit.Contain, PixelsPerUnit: 2.0, BackgroundColor: Color.Rgb(28, 34, 46) },
                    Image{ Source: png, Fit: ContentFit.Contain, BackgroundColor: Color.Rgb(28, 34, 46) }
                }
            })),

            // 9. Shaped text (VendSans variable font, BiDi/RTL, weights, wrap, decorations, TextSpan, TextShadow).
            GoldenSceneDef("09_shaped_text_bidi", 256, 192, 1.0, bg, () -> LambdaCell(() -> Column{
                Width: Length.Px(256), Height: Length.Px(192), Padding: Edges(12), Gap: Length.Px(8), BackgroundColor: bg,
                Children: []Blob{
                    Text{
                        Content: "Goo Fast Visual Gate",
                        FontFamily: "VendSansGolden", FontSize: 18.0, FontWeight: 700,
                        Color: Color.Rgb(240, 246, 255),
                        TextShadows: []TextShadow{TextShadow(0, 2, 3, Color.Rgba(0, 0, 0, 180))}
                    },
                    Text(
                        TextSpan("Rich ", Style{ FontFamily: "VendSansGolden", FontSize: 13.0, Color: Color.Rgb(110, 210, 255), FontWeight: 700 }),
                        TextSpan("Underlined", Style{ FontFamily: "VendSansGolden", FontSize: 13.0, Color: Color.Rgb(255, 185, 80), TextDecoration: TextDecoration.Underline }),
                        TextSpan(" & Strike", Style{ FontFamily: "VendSansGolden", FontSize: 13.0, Color: Color.Rgb(255, 110, 130), TextDecoration: TextDecoration.LineThrough })
                    ){ FontFamily = "VendSansGolden", FontSize = 13.0 },
                    Text{
                        Content: "Wrapping text across lines to verify HarfBuzz shaping and line layout cleanly.",
                        FontFamily: "VendSansGolden", FontSize: 12.0, Color: Color.Rgb(190, 204, 224),
                        TextWrap: TextWrap.Wrap
                    },
                    Text{
                        Content: "Truncated long line with ellipsis trimming enabled here",
                        FontFamily: "VendSansGolden", FontSize: 12.0, Color: Color.Rgb(130, 230, 175),
                        TextWrap: TextWrap.NoWrap, TextTrimming: TextTrimming.Ellipsis
                    }
                }
            })),

            // 10. Complex composite dashboard UI (cards, buttons, badges, grid, chart bars, shadows, gradients).
            GoldenSceneDef("10_dashboard_composite", 256, 192, 1.0, Color.Rgb(14, 18, 26), () -> LambdaCell(() -> Column{
                Width: Length.Px(256), Height: Length.Px(192), Padding: Edges(10), Gap: Length.Px(8),
                BackgroundColor: Color.Rgb(14, 18, 26),
                Children: []Blob{
                    Row{
                        Height: Length.Px(28), AlignItems: AlignItems.Center, JustifyContent: JustifyContent.SpaceBetween,
                        Padding: Edges(0, 8), BorderRadius: Length.Px(6), BackgroundColor: Color.Rgb(26, 33, 48),
                        Children: []Blob{
                            Text{ Content: "Goo Telemetry", FontFamily: "VendSansGolden", FontSize: 12.0, FontWeight: 700, Color: Color.Rgb(235, 242, 255) },
                            Container{
                                Padding: Edges(2, 6), BorderRadius: Length.Px(8), BackgroundColor: Color.Rgb(32, 150, 96),
                                Children: []Blob{ Text{ Content: "LIVE", FontFamily: "VendSansGolden", FontSize: 9.0, FontWeight: 700, Color: Color.Rgb(255, 255, 255) } }
                            }
                        }
                    },
                    Row{
                        Gap: Length.Px(8), Height: Length.Px(54),
                        Children: []Blob{
                            Container{
                                FlexGrow: 1.0, Padding: Edges(8), BorderRadius: Length.Px(8),
                                BackgroundGradient: LinearGradient(135.0, Color.Rgb(34, 62, 120), Color.Rgb(22, 34, 64)),
                                BoxShadows: []BoxShadow{BoxShadow(0, 4, 10, Color.Rgba(0, 0, 0, 120))},
                                Children: []Blob{
                                    Column{
                                        Gap: Length.Px(2),
                                        Children: []Blob{
                                            Text{ Content: "FPS", FontFamily: "VendSansGolden", FontSize: 9.0, Color: Color.Rgb(160, 190, 240) },
                                            Text{ Content: "120.0", FontFamily: "VendSansGolden", FontSize: 16.0, FontWeight: 700, Color: Color.Rgb(255, 255, 255) }
                                        }
                                    }
                                }
                            },
                            Container{
                                FlexGrow: 1.0, Padding: Edges(8), BorderRadius: Length.Px(8),
                                BackgroundColor: Color.Rgb(28, 36, 52), BorderWidth: Edges(1), BorderColor: Edges[Color](Color.Rgb(64, 84, 118)),
                                Children: []Blob{
                                    Column{
                                        Gap: Length.Px(2),
                                        Children: []Blob{
                                            Text{ Content: "MEM", FontFamily: "VendSansGolden", FontSize: 9.0, Color: Color.Rgb(160, 190, 240) },
                                            Text{ Content: "18 MB", FontFamily: "VendSansGolden", FontSize: 16.0, FontWeight: 700, Color: Color.Rgb(110, 235, 180) }
                                        }
                                    }
                                }
                            }
                        }
                    },
                    Container{
                        FlexGrow: 1.0, Padding: Edges(8), BorderRadius: Length.Px(8), BackgroundColor: Color.Rgb(22, 28, 42),
                        Children: []Blob{
                            Row{
                                Width: Length.Percent(100), Height: Length.Percent(100), Gap: Length.Px(6), AlignItems: AlignItems.End,
                                Children: []Blob{
                                    Container{ FlexGrow: 1.0, Height: Length.Percent(35), BorderRadius: Length.Px(3), BackgroundColor: Color.Rgb(64, 150, 255) },
                                    Container{ FlexGrow: 1.0, Height: Length.Percent(62), BorderRadius: Length.Px(3), BackgroundColor: Color.Rgb(80, 185, 255) },
                                    Container{ FlexGrow: 1.0, Height: Length.Percent(88), BorderRadius: Length.Px(3), BackgroundColor: Color.Rgb(90, 220, 175) },
                                    Container{ FlexGrow: 1.0, Height: Length.Percent(54), BorderRadius: Length.Px(3), BackgroundColor: Color.Rgb(255, 195, 70) },
                                    Container{ FlexGrow: 1.0, Height: Length.Percent(76), BorderRadius: Length.Px(3), BackgroundColor: Color.Rgb(255, 110, 130) },
                                    Container{ FlexGrow: 1.0, Height: Length.Percent(95), BorderRadius: Length.Px(3), BackgroundColor: Color.Rgb(165, 120, 255) }
                                }
                            }
                        }
                    }
                }
            })),

            // 11. Custom Painter canvas drawing (rects, circles, arcs, arrows, bezier).
            GoldenSceneDef("11_painter_canvas", 256, 192, 1.0, bg, () -> LambdaCell(() -> Shape{
                Width: Length.Px(256), Height: Length.Px(192),
                Draw: (p Painter, sz LayoutSize) -> {
                    p.Fill = Paint(Color.Rgb(24, 32, 48))
                    p.Rect(0, 0, sz.Width, sz.Height)

                    p.Fill = Paint(LinearGradient(0.0, Color.Rgb(55, 130, 255), Color.Rgb(140, 80, 255)))
                    p.Rect(14, 14, 100, 72, 12)

                    p.Fill = Paint(Color.Rgb(255, 195, 65))
                    p.Stroke = Stroke.Solid(Paint(Color.Rgb(255, 255, 255)), 2.5)
                    p.Circle(186, 56, 36)

                    p.Fill = nil
                    p.Stroke = Stroke.Solid(Paint(Color.Rgb(90, 235, 175)), 3.0, StrokeCap.Round)
                    p.Arc(Point(64, 136), 34, 0.0, 240.0)
                    p.Arrow(Point(116, 140), Point(236, 140), 10.0)
                    p.Stroke = Stroke.Solid(Paint(Color.Rgb(255, 110, 140)), 2.0)
                    p.Bezier(Point(116, 172), Point(156, 112), Point(196, 182), Point(236, 152))
                }
            })),

            // 12. HiDPI 2.0x scale rendering (128x96 logical -> 256x192 physical pixels).
            GoldenSceneDef("12_hidpi_scale2x", 128, 96, 2.0, bg, () -> LambdaCell(() -> Column{
                Width: Length.Px(128), Height: Length.Px(96), Padding: Edges(8), Gap: Length.Px(6), BackgroundColor: bg,
                Children: []Blob{
                    Container{
                        Width: Length.Px(112), Height: Length.Px(34), BorderRadius: Length.Px(8),
                        BackgroundColor: Color.Rgb(38, 56, 86), BorderWidth: Edges(1), BorderColor: Edges[Color](Color.Rgb(120, 210, 255)),
                        Padding: Edges(6),
                        Children: []Blob{
                            Text{ Content: "HiDPI 2x", FontFamily: "VendSansGolden", FontSize: 12.0, FontWeight: 700, Color: Color.Rgb(255, 255, 255) }
                        }
                    },
                    Row{
                        Gap: Length.Px(6),
                        Children: []Blob{
                            Container{ Width: Length.Px(53), Height: Length.Px(38), BorderRadius: Length.Px(6), BackgroundColor: Color.Rgb(240, 88, 98) },
                            Container{ Width: Length.Px(53), Height: Length.Px(38), BorderRadius: Length.Px(6), BackgroundColor: Color.Rgb(72, 210, 148) }
                        }
                    }
                }
            }))
        }
    }

    internal func RegisterSoftwareGoldens(runner TestRunner, updateGoldens bool) {
        runner.Add("Goldens", "RenderAndVerifyAll12SoftwareGoldenScenesExact", () -> RunSoftwareGoldens(updateGoldens), false)
        runner.Add("Goldens", "SinglePixelDetectorCatchesOneLsbChange", () -> VerifySinglePixelOneLsbDetection(), false)
    }

    internal func RegisterGpuGoldens(runner TestRunner) {
        runner.Add("GpuGoldens", "RenderAndVerifyAll12GpuOffscreenParity", () -> RunGpuParity(), false)
        if OperatingSystem.IsWindows() {
            runner.Add("GpuGoldens", "PopupWindowRoundedCornersAreTransparent",
                () -> RunPopupWindowRoundedCornersAreTransparent(), false)
        }
    }

    private func RunPopupWindowRoundedCornersAreTransparent() {
        let winField = Check.NotNull(
            typeof(PopupWindow).GetField("window", BindingFlags.Instance | BindingFlags.NonPublic),
            "PopupWindow.window field not found")
        let owner = Window{
            Title: "PopupCornerOwner",
            Size: LayoutSize(200, 140),
            Decorated: false,
            Root: LambdaCell(() -> Container{
                Width: Length.Percent(100), Height: Length.Percent(100),
                BackgroundColor: Color.Rgb(235, 238, 242),
            }),
        }
        let _ = owner.Open()
        var popup PopupWindow? = nil
        var captureTask System.Threading.Tasks.Task[WindowCapture?]? = nil
        var captured WindowCapture? = nil
        var failure Exception? = nil
        var opened = false
        var pollTimer WindowTimer? = nil
        let guardTimer = owner.After(TimeSpan.FromSeconds(5.0), () -> {
            failure ??= TestFailureException("PopupWindowRoundedCornersAreTransparent timed out (opened=$opened hasTask=${captureTask != nil})")
            pollTimer?.Dispose()
            popup?.Dispose()
            owner.Close()
        })
        owner.FramePresented += () -> {
            if opened { return }
            opened = true
            let card = LambdaCell(() -> Container{
                FlexGrow: 1.0,
                BorderRadius: Length.Px(14),
                BackgroundColor: Color.White,
                BorderWidth: Length.Px(1),
                BorderColor: Color.Rgb(200, 200, 200),
            })
            let p = PopupWindow(owner, card, PopupKind.Tooltip)
            popup = p
            let popupWin = Check.NotNull(winField.GetValue(p) as Window?, "PopupWindow hosted Window was nil")
            popupWin.Theme = Theme{ BackgroundColor: Color.Rgb(240, 240, 240) }
            if !p.Open(ElementRect(10.0, 10.0, 40.0, 24.0), LayoutSize(120.0, 48.0), nil, PortalPlacement.BottomStart) {
                failure ??= TestFailureException("PopupWindow.Open returned false")
                owner.Close()
                return
            }
            popupWin.FramePresented += () -> {
                if captureTask != nil { return }
                captureTask = popupWin.CaptureAsync()
                pollTimer = owner.Every(TimeSpan.FromMilliseconds(16.0), () -> {
                    if let t = captureTask && t.IsCompleted {
                        pollTimer?.Dispose()
                        try { captured = t.GetAwaiter().GetResult() }
                        catch (ex Exception) { failure ??= ex }
                        popup?.Dispose()
                        owner.Close()
                    }
                })
            }
        }
        try {
            Application.Run(owner)
        } finally {
            pollTimer?.Dispose()
            guardTimer.Dispose()
            popup?.Dispose()
            if owner.IsOpen { owner.Close() }
        }
        if let err = failure { throw err }
        let cap = Check.NotNull(captured, "PopupWindow capture was nil")
        Check.True(cap.Width >= 80 && cap.Height >= 32, "Unexpected popup capture size ${cap.Width}x${cap.Height}")
        let px = (x int32, y int32) -> {
            let idx = y * cap.RowBytes + x * 4
            return (cap.Pixels[idx], cap.Pixels[idx + 1], cap.Pixels[idx + 2], cap.Pixels[idx + 3])
        }
        let (cr, cg, cb, ca) = px(cap.Width / 2, cap.Height / 2)
        Check.True(cr >= uint8(250) && cg >= uint8(250) && cb >= uint8(250) && ca == uint8(255),
            "Popup center must be opaque white, got ($cr,$cg,$cb,$ca)")
        let corners = [](int32, int32){
            (0, 0), (cap.Width - 1, 0), (0, cap.Height - 1), (cap.Width - 1, cap.Height - 1)
        }
        for (cx, cy) in corners {
            let (r, g, b, a) = px(cx, cy)
            Check.True(r == uint8(0) && g == uint8(0) && b == uint8(0) && a == uint8(0),
                "Popup outer rounded corner ($cx,$cy) must be transparent (0,0,0,0), got ($r,$g,$b,$a)")
        }
    }

    private func RenderAllWithSession(session OffscreenRenderSession, scenes[]GoldenSceneDef) Dictionary[string, WindowCapture] {
        let results = Dictionary[string, WindowCapture](StringComparer.Ordinal)
        for s in scenes {
            let opts = OffscreenRenderOptions(LayoutSize(s.LogicalWidth, s.LogicalHeight), s.Scale, s.Background)
            let task = session.RenderAsync(s.BuildCell(), opts)
            while !task.IsCompleted {
                session.Service()
                Thread.Yield()
            }
            let cap = Check.NotNull(task.GetAwaiter().GetResult(), "Offscreen render returned nil for scene '${s.Name}'")
            Check.Equal(int32(Math.Round(float64(s.LogicalWidth) * s.Scale)), cap.Width)
            Check.Equal(int32(Math.Round(float64(s.LogicalHeight) * s.Scale)), cap.Height)
            results[s.Name] = cap
        }
        return results
    }

    private func RunSoftwareGoldens(updateGoldens bool) {
        let scenes = Scenes()
        let goldensDir = TestPaths.GoldensDir(updateGoldens)
        let shaFile = Path.Combine(goldensDir, "goldens.sha256.txt")
        let diffDir = Path.Combine(Path.GetTempPath(), "goo-golden-diffs")

        let t0 = Stopwatch.GetTimestamp()
        using let session = Check.NotNull(OffscreenRenderSession.Create(), "Software OffscreenRenderSession.Create() returned nil")
        Check.Equal(RenderingDeviceKind.Cpu, session.RenderingDevice.Kind)
        let frames = RenderAllWithSession(session, scenes)
        let renderMs = Stopwatch.GetElapsedTime(t0).TotalMilliseconds

        var totalPx = 0L
        if updateGoldens {
            Directory.CreateDirectory(goldensDir)
            let lines = List[string]()
            for s in scenes {
                let cap = frames[s.Name]
                let rgba = cap.Pixels.ToArray()
                totalPx += int64(cap.Width) * int64(cap.Height)
                let sha = PngCodec.Sha256Hex(rgba)
                lines.Add("${s.Name}|${cap.Width}x${cap.Height}|$sha")
                File.WriteAllBytes(Path.Combine(goldensDir, "${s.Name}.png"), PngCodec.EncodeRgba(cap.Width, cap.Height, rgba))
            }
            File.WriteAllText(shaFile, string.Join('\n', lines) + "\n", UTF8Encoding(false))
            TotalGoldenPixels = totalPx
            Console.WriteLine("GOLDENS_UPDATED|scenes=${scenes.Length}|pixels=$totalPx|render_ms=${renderMs.ToString("F2", CultureInfo.InvariantCulture)}")
            return
        }

        Check.True(File.Exists(shaFile), "Missing canonical golden manifest at $shaFile (run with --update-goldens)")
        let manifest = Dictionary[string, string](StringComparer.Ordinal)
        for line in File.ReadAllLines(shaFile) {
            if string.IsNullOrWhiteSpace(line) { continue }
            let parts = line.Split('|')
            Check.Equal(3, parts.Length, "Invalid golden manifest line: $line")
            manifest[parts[0]] = parts[2]
        }

        let reports = [scenes.Length]PixelDiffReport
        let actualShas = [scenes.Length]string
        let expectedShas = [scenes.Length]string
        System.Threading.Tasks.Parallel.For(0, scenes.Length, (i int32) -> {
            let s = scenes[i]
            let cap = frames[s.Name]
            let actual = cap.Pixels.ToArray()
            let pngPath = Path.Combine(goldensDir, "${s.Name}.png")
            Check.True(File.Exists(pngPath), "Missing golden PNG: $pngPath")
            let (gw, gh, expected) = PngCodec.DecodeRgba(File.ReadAllBytes(pngPath))
            Check.Equal(cap.Width, gw, "Golden width mismatch for ${s.Name}")
            Check.Equal(cap.Height, gh, "Golden height mismatch for ${s.Name}")
            expectedShas[i] = manifest[s.Name]
            actualShas[i] = PngCodec.Sha256Hex(actual)
            reports[i] = PngCodec.CompareExact(s.Name, cap.Width, cap.Height, expected, actual, diffDir)
        })
        for i in 0 ... scenes.Length {
            let cap = frames[scenes[i].Name]
            totalPx += int64(cap.Width) * int64(cap.Height)
            if !reports[i].IsExactMatch || actualShas[i] != expectedShas[i] {
                throw TestFailureException(reports[i].FormatFailure())
            }
            Check.Equal(expectedShas[i], actualShas[i], "SHA-256 exact match for ${scenes[i].Name}")
        }

        TotalGoldenPixels = totalPx
        Console.WriteLine("GOLDENS_SOFTWARE|scenes=${scenes.Length}|pixels=$totalPx|changed=0|render_ms=${renderMs.ToString("F2", CultureInfo.InvariantCulture)}")
    }

    private func VerifySinglePixelOneLsbDetection() {
        let scenes = Scenes()
        let first = scenes[0]
        using let session = Check.NotNull(OffscreenRenderSession.Create(), "OffscreenRenderSession.Create() returned nil")
        let opts = OffscreenRenderOptions(LayoutSize(first.LogicalWidth, first.LogicalHeight), first.Scale, first.Background)
        let cap = Check.NotNull(session.RenderAsync(first.BuildCell(), opts).GetAwaiter().GetResult())
        let baseline = cap.Pixels.ToArray()
        let mutated = cap.Pixels.ToArray()

        let targetX = 73
        let targetY = 41
        let idx = (targetY * cap.Width + targetX) * 4
        let origG = mutated[idx + 1]
        mutated[idx + 1] = origG ^ uint8(1)

        let diffDir = Path.Combine(Path.GetTempPath(), "goo-1lsb-selftest")
        let report = PngCodec.CompareExact(first.Name, cap.Width, cap.Height, baseline, mutated, diffDir)

        Check.False(report.IsExactMatch, "1-LSB mutation MUST fail exact comparison")
        Check.Equal(1, report.ChangedPixels, "Exactly 1 pixel must be reported changed")
        Check.Equal(targetX, report.FirstX, "Exact X coordinate must match")
        Check.Equal(targetY, report.FirstY, "Exact Y coordinate must match")
        Check.Equal(1, report.MaxChannelDelta, "Max channel delta must be exactly 1 LSB")
        Check.Equal(0, report.DeltaR)
        Check.Equal(1, Math.Abs(report.DeltaG))
        Check.Equal(0, report.DeltaB)
        Check.Equal(0, report.DeltaA)
        Check.NotEqual(report.ExpectedSha256, report.ActualSha256)
        Check.True(File.Exists(report.DiffPngPath), "Diff PNG must be written on mismatch")

        Console.WriteLine(
            "SINGLE_PIXEL_PROOF|scene=${first.Name}|xy=($targetX,$targetY)|expected=${report.ExpectedHex}|actual=${report.ActualHex}|maxDelta=${report.MaxChannelDelta}|changed=${report.ChangedPixels}|caught=true"
        )
    }

    private func RunGpuParity() {
        let scenes = Scenes()
        let goldensDir = TestPaths.GoldensDir(false)
        let diffDir = Path.Combine(Path.GetTempPath(), "goo-gpu-diffs")

        let t0 = Stopwatch.GetTimestamp()
        using let session = Check.NotNull(OffscreenRenderSession.Create(), "GPU OffscreenRenderSession.Create() returned nil (check GPU driver / VK_ICD_FILENAMES)")
        let device = session.RenderingDevice
        let frames = RenderAllWithSession(session, scenes)
        let renderMs = Stopwatch.GetElapsedTime(t0).TotalMilliseconds

        var totalPx = 0L
        var maxMae = 0.0
        for s in scenes {
            let cap = frames[s.Name]
            let actual = cap.Pixels.ToArray()
            totalPx += int64(cap.Width) * int64(cap.Height)

            let pngPath = Path.Combine(goldensDir, "${s.Name}.png")
            Check.True(File.Exists(pngPath), "Missing canonical software golden PNG: $pngPath")
            let (gw, gh, expected) = PngCodec.DecodeRgba(File.ReadAllBytes(pngPath))
            Check.Equal(cap.Width, gw)
            Check.Equal(cap.Height, gh)

            let report = PngCodec.CompareExact(s.Name, cap.Width, cap.Height, expected, actual, diffDir)
            if report.MeanAbsError > maxMae { maxMae = report.MeanAbsError }
            Check.True(
                report.MeanAbsError <= 0.5 && report.MaxChannelDelta <= 4,
                "GPU (${device.Name}) vs Software parity exceeded threshold on '${s.Name}': mae=${report.MeanAbsError.ToString("F4", CultureInfo.InvariantCulture)} maxDelta=${report.MaxChannelDelta} changed=${report.ChangedPixels}/${report.TotalPixels} diff=${report.DiffPngPath}"
            )
            Console.WriteLine(
                "GPU_PARITY|scene=${s.Name}|size=${cap.Width}x${cap.Height}|mae=${report.MeanAbsError.ToString("F4", CultureInfo.InvariantCulture)}|maxDelta=${report.MaxChannelDelta}|changed=${report.ChangedPixels}/${report.TotalPixels}"
            )
        }
        VerifyDynamicFragmentedTextParity(session, diffDir)
        Console.WriteLine(
            "GOLDENS_GPU|device=${device.Name}|kind=${device.Kind}|scenes=${scenes.Length}|pixels=$totalPx|max_mae=${maxMae.ToString("F4", CultureInfo.InvariantCulture)}|render_ms=${renderMs.ToString("F2", CultureInfo.InvariantCulture)}"
        )
    }

    private func RenderOneWithSession(session OffscreenRenderSession, cell Cell, opts OffscreenRenderOptions) WindowCapture {
        let task = session.RenderAsync(cell, opts)
        while !task.IsCompleted {
            session.Service()
            Thread.Yield()
        }
        return Check.NotNull(task.GetAwaiter().GetResult(), "Offscreen render returned nil")
    }

    private func VerifyDynamicFragmentedTextParity(session OffscreenRenderSession, diffDir string) {
        let bg = Color.Rgb(18, 22, 30)
        let opts = OffscreenRenderOptions(LayoutSize(256, 192), 1.0, bg)
        let mk = (labels []string, topAccent Color, botAccent Color) -> LambdaCell(() -> Column{
            Width: Length.Px(256), Height: Length.Px(192), Padding: Edges(10), Gap: Length.Px(6), BackgroundColor: bg,
            Children: []Blob{
                Container{ Width: Length.Px(20), Height: Length.Px(12), BackgroundColor: topAccent },
                Text{ Content: labels[0], FontFamily: "VendSansGolden", FontSize: Length.Px(14), Color: Color.White },
                Text{ Content: labels[1], FontFamily: "VendSansGolden", FontSize: Length.Px(14), Color: Color.Rgb(180, 220, 255) },
                Text{ Content: labels[2], FontFamily: "VendSansGolden", FontSize: Length.Px(14), Color: Color.Rgb(255, 210, 140) },
                Text{ Content: labels[3], FontFamily: "VendSansGolden", FontSize: Length.Px(14), Color: Color.Rgb(140, 240, 180) },
                Text{ Content: labels[4], FontFamily: "VendSansGolden", FontSize: Length.Px(14), Color: Color.Rgb(240, 160, 200) },
                Text{ Content: labels[5], FontFamily: "VendSansGolden", FontSize: Length.Px(14), Color: Color.White },
                Container{ Width: Length.Px(20), Height: Length.Px(12), BackgroundColor: botAccent },
            }
        })
        let finalLabels = []string{ "Done 0", "Expanded Label One 1234", "Mid 2", "Longer Label Three 5678", "End 4", "Final Five 9012" }
        let _ = RenderOneWithSession(session, mk([]string{ "A0", "B1", "C2", "D3", "E4", "F5" }, Color.Rgb(255, 60, 60), Color.Rgb(60, 120, 255)), opts)
        let _ = RenderOneWithSession(session, mk([]string{ "A0", "Expanded Label One 1234", "C2", "Longer Label Three 5678", "E4", "Final Five 9012" }, Color.Rgb(60, 255, 120), Color.Rgb(255, 180, 40)), opts)
        let fragmented = RenderOneWithSession(session, mk(finalLabels, Color.Rgb(90, 200, 255), Color.Rgb(255, 90, 180)), opts)
        using let fresh = Check.NotNull(OffscreenRenderSession.Create(), "Fresh GPU OffscreenRenderSession.Create() returned nil")
        let clean = RenderOneWithSession(fresh, mk(finalLabels, Color.Rgb(90, 200, 255), Color.Rgb(255, 90, 180)), opts)
        let report = PngCodec.CompareExact("dynamic_fragmented_text", clean.Width, clean.Height, clean.Pixels.ToArray(), fragmented.Pixels.ToArray(), diffDir)
        Check.True(report.IsExactMatch, "Fragmented multi-frame text render diverged from clean render: ${report.FormatFailure()}")
    }
}
