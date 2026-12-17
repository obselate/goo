package GooGallery

import Goo
import System
import System.Collections.Generic
import System.Numerics

internal sealed class GlassMaterialBackdrop : View {
    protected override func Build() Blob {
        let lines = List[Blob]()
        for i in 0 ... 7 {
            lines.Add(
                Container{
                    Position: PositionType.Absolute,
                    Left: -100,
                    Top: 250 + i * 28,
                    Width: 1300,
                    Height: i == 3 ? 4 : 1,
                    BackgroundColor: rgba(255, 255, 255, i == 3 ? 170 : 78),
                    Transform: Transform{Rotate: -22},
                }
            )
        }
        let orb = (sz float64, ang float64, c1 Color, c2 Color, l Length, r Length, top Length, bot Length) ->
        Container{
            Position: PositionType.Absolute,
            Left: l,
            Right: r,
            Top: top,
            Bottom: bot,
            Width: sz,
            Height: sz,
            BorderRadius: sz * 0.5,
            BackgroundGradient: LinearGradient(ang, c1, c2),
        }
        let a = Length.Auto
        return absFill(
            rgb(226, 239, 235),
            List[Blob](){
                orb(390, 35, rgb(73, 173, 154), rgb(168, 221, 203), -90, a, 72, a),
                orb(430, 140, rgb(112, 129, 204), rgb(185, 205, 237), a, -82, -96, a),
                orb(430, 25, rgb(79, 159, 190), rgb(169, 216, 227), a, 118, a, -142),
                Container{
                    Position: PositionType.Absolute,
                    Left: 72,
                    Right: 72,
                    Top: 150,
                    Height: 1,
                    BackgroundColor: rgba(38, 78, 91, 72)
                },
                Container{
                    Position: PositionType.Absolute,
                    Left: 158,
                    Top: 68,
                    Bottom: 62,
                    Width: 1,
                    BackgroundColor: rgba(38, 78, 91, 58)
                },
                Container{
                    Position: PositionType.Absolute,
                    Right: 188,
                    Top: 104,
                    Bottom: 88,
                    Width: 1,
                    BackgroundColor: rgba(38, 78, 91, 45)
                },
                absFill(Color.Transparent, lines),
                Text{
                    Content: "Material study",
                    Position: PositionType.Absolute,
                    Left: 72,
                    Top: 72,
                    FontFamily: GalleryTheme.GalleryFontFamily,
                    FontSize: 18,
                    FontWeight: 650,
                    Color: rgba(32, 66, 74, 190),
                },
                Text{
                    Content: "Liquid glass and terminal glass",
                    Position: PositionType.Absolute,
                    Left: 72,
                    Top: 116,
                    FontFamily: "monospace",
                    FontSize: 11,
                    FontWeight: 600,
                    Color: rgba(32, 66, 74, 126),
                },
                Text{
                    Content: "goo",
                    Position: PositionType.Absolute,
                    Right: 76,
                    Bottom: 36,
                    FontFamily: GalleryTheme.GalleryFontFamily,
                    FontSize: 112,
                    FontWeight: 700,
                    LetterSpacing: -7,
                    Color: rgba(41, 83, 95, 42),
                },
            },
            key: "glass-lab-backdrop",
            clip: true
        )
    }

    protected override func ShouldRebuild(previous View) bool -> false
}

internal data struct GlassMaterialPanel(LiquidEffect Shader, TerminalEffect Shader, InitialTerminal bool) { }

internal class GlassMaterialPanelCell : Cell[GlassMaterialPanel] {
    private let surfaceHandle ElementHandle = ElementHandle{}
    private var terminalMode bool
    private var initialized bool

    protected override func PropsChanged(previous GlassMaterialPanel) {
        if !initialized {
            terminalMode = Props.InitialTerminal
            initialized = true
        }
    }

    private func selectedFx() Shader -> terminalMode ? Props.TerminalEffect : Props.LiquidEffect

    private func gTxt(s string, sz float64, c Color, w int32 = 500) Text ->
    Text{Content: s, FontFamily: GalleryTheme.GalleryFontFamily, FontSize: sz, FontWeight: w, Color: c}

    private func mono(s string, c Color, bold bool = false) Text -> GalleryTheme.Mono(s, 12, c, bold ? 650 : 450)

    protected override func Build() Blob {
        let tm = terminalMode
        let pInk = tm ? rgb(242, 247, 250) : rgb(24, 53, 62)
        let sInk = tm ? rgba(196, 211, 220, 230) : rgba(31, 70, 80, 225)
        let aInk = tm ? rgb(116, 221, 200) : rgb(25, 113, 91)
        let modeBtn = (label string, term bool) -> {
            let act = tm == term
            return Button{
                Key: term ? "terminal-glass" : "liquid-glass",
                Height: 36,
                Padding: hEdges(16),
                BorderRadius: 18,
                BorderWidth: 1,
                BorderColor: act ? rgba(39, 72, 82, 62) : rgba(39, 72, 82, 24),
                BackgroundColor: act ? rgba(249, 253, 252, 218) : rgba(249, 253, 252, 160),
                HoverStyle: Style{BackgroundColor: rgba(249, 253, 252, 236)},
                OnClick: () -> {
                    if terminalMode == term {
                        return
                    }
                    terminalMode = term
                    selectedFx().SetParameter(1, Vector4(0.5F, 0.5F, 0.0F, 0.0F))
                    Rebuild()
                },
                gTxt(label, 13, act ? rgb(27, 54, 63) : rgba(27, 54, 63, 220), act ? 650 : 500),
            }
        }
        let radius = tm ? 18 : 30
        let shaderBox = absFill(Color.Transparent, List[Blob](), r: radius)
        shaderBox.Shader = selectedFx()
        let contentBox = absFill(
            Color.Transparent,
            List[Blob](){
                Row{
                    Height: 54,
                    Padding: hEdges(20),
                    AlignItems: AlignItems.Center,
                    Gap: 10,
                    BorderWidth: Edges{Bottom: 1},
                    BorderColor: Edges[Color]{Bottom: tm ? rgba(226, 238, 242, 28) : rgba(31, 70, 80, 34)},
                    Container{Width: 9, Height: 9, BorderRadius: 5, BackgroundColor: rgb(112, 213, 174)},
                    gTxt("Goo", 14, pInk, 650),
                    gTxt("Development workspace", 12, sInk, 400),
                    Container{FlexGrow: 1},
                    Container{
                        Padding: hEdges(10, 5),
                        BorderRadius: 12,
                        BackgroundColor: rgba(109, 222, 166, 22),
                        mono("ready", aInk, true),
                    },
                },
                Row{
                    FlexGrow: 1,
                    MinHeight: 0,
                    Container{
                        Width: 176,
                        Padding: Edges{Left: 18, Top: 18, Right: 14},
                        Gap: 12,
                        BorderWidth: Edges{Right: 1},
                        BorderColor: Edges[Color]{Right: tm ? rgba(226, 238, 242, 24) : rgba(31, 70, 80, 32)},
                        GalleryTheme.Mono("Workspace", 9, sInk, 700),
                        gTxt("goo-gsharp", 14, pInk, 650),
                        mono("  Goo", sInk),
                        mono("  Rendering", sInk),
                        Container{
                            Padding: Edges{Left: 8, Top: 7, Bottom: 7},
                            BorderRadius: 7,
                            BackgroundColor: tm ? rgba(116, 196, 176, 24) : rgba(25, 113, 91, 20),
                            mono("  Vulkan", aInk, true),
                        },
                        mono("  Shaders", sInk),
                        mono("  tests", sInk),
                    },
                    Container{
                        FlexGrow: 1,
                        MinWidth: 0,
                        Padding: Edges{Left: 22, Top: 20, Right: 22},
                        Gap: 10,
                        mono("~/Projects/goo-gsharp", sInk),
                        mono("$ goo verify --target gallery", pInk, true),
                        Row{
                            AlignItems: AlignItems.Center,
                            Gap: 9,
                            Container{Width: 7, Height: 7, BorderRadius: 4, BackgroundColor: rgb(109, 222, 166)},
                            mono("checks passed", aInk, true),
                            mono("  0 warnings  ·  0 errors", sInk),
                        },
                        mono("$ git status --short", pInk, true),
                        mono(" M  apps/Goo.Gallery", tm ? rgba(157, 196, 233, 188) : rgb(47, 96, 150)),
                        Container{Height: 5},
                        mono("$ _", pInk, true),
                    },
                },
                Row{
                    Height: 34,
                    Padding: hEdges(18),
                    AlignItems: AlignItems.Center,
                    Gap: 14,
                    BorderWidth: Edges{Top: 1},
                    BorderColor: Edges[Color]{Top: tm ? rgba(226, 238, 242, 22) : rgba(31, 70, 80, 28)},
                    mono("main", tm ? rgba(157, 196, 233, 178) : rgb(47, 96, 150)),
                    mono("Vulkan", sInk),
                    Container{FlexGrow: 1},
                    mono("UTF-8", sInk),
                },
            },
            r: radius,
            clip: true
        )
        contentBox.BorderWidth = 1
        contentBox.BorderColor = tm ? Color.Transparent : rgba(255, 255, 255, 40)
        return Container{
            Width: GalleryTheme.Full,
            MaxWidth: 760,
            Gap: 18,
            AlignItems: AlignItems.Center,
            Row{
                AlignItems: AlignItems.Center,
                Gap: 8,
                Padding: 4,
                BorderRadius: 23,
                BackgroundColor: rgba(240, 249, 247, 122),
                BoxShadows: []BoxShadow{BoxShadow{OffsetY: 10, Blur: 30, Spread: -14, Color: rgba(34, 70, 80, 58)},},
                modeBtn("Liquid glass", false),
                modeBtn("Terminal glass", true),
            },
            Container{
                Width: GalleryTheme.Full,
                MaxWidth: 700,
                Height: 420,
                Position: PositionType.Relative,
                Handle: surfaceHandle,
                BorderRadius: radius,
                BackgroundColor: Color.Transparent,
                BoxShadows: []BoxShadow{
                    BoxShadow{
                        OffsetY: 30,
                        Blur: 64,
                        Spread: -18,
                        Color: tm ? rgba(10, 25, 40, 102) : rgba(28, 60, 71, 28),
                    },
                    BoxShadow{
                        OffsetY: 1,
                        Blur: 1,
                        Inset: true,
                        Color: tm ? rgba(210, 232, 244, 48) : rgba(255, 255, 255, 28),
                    },
                },
                OnPointerMove: (e PointerEvent) -> {
                    let uv = GalleryTheme.PointerUv(surfaceHandle, e)
                    selectedFx().SetParameter(1, Vector4(float32(uv.X), float32(uv.Y), float32(e.Pressure), 0.0F))
                },
                shaderBox,
                contentBox,
            },
            gTxt(
                tm ? "Quiet contrast for focused work" : "Responsive lensing over the scene beneath",
                12,
                rgba(35, 68, 77, 154)
            ),
        }
    }
}

internal class GlassMaterialRootCell : Cell {
    private let liquid Shader
    private let terminal Shader
    private let initTerm bool

    internal init(liquid Shader, terminal Shader, initTerm bool) {
        this.liquid = liquid
        this.terminal = terminal
        this.initTerm = initTerm
    }

    protected override func Build() Blob -> Container{
        Width: GalleryTheme.Full,
        Height: GalleryTheme.Full,
        Position: PositionType.Relative,
        Padding: hEdges(28),
        AlignItems: AlignItems.Center,
        JustifyContent: JustifyContent.Center,
        BackgroundColor: rgb(226, 239, 235),
        GlassMaterialBackdrop{},
        Cell.Mount[GlassMaterialPanel, GlassMaterialPanelCell](
            GlassMaterialPanel(liquid, terminal, initTerm),
            "glass-material-panel"
        ),
    }
}

public class GlassMaterialWindow {
    shared {
        private func makeEffect(path string, p2 Vector4, p3 Vector4, p4 Vector4) Shader {
            let fx = Shader(path){.BackdropOutset: 24.0}
            fx.SetParameter(1, Vector4(0.5F, 0.5F, 0.0F, 0.0F))
            fx.SetParameter(2, p2)
            fx.SetParameter(3, p3)
            fx.SetParameter(4, p4)
            return fx
        }

        public func CreateWindow() Window {
            let liquid = makeEffect(
                "Shaders/liquid_glass.slang",
                Vector4(0.18F, 0.10F, 0.0F, 30.0F),
                Vector4(0.94F, 0.97F, 1.0F, 1.0F),
                Vector4(1.2F, 1.0F, 0.0F, 1.0F)
            )
            let terminal = makeEffect(
                "Shaders/terminal_glass.slang",
                Vector4(0.24F, 0.58F, 0.05F, 18.0F),
                Vector4(0.018F, 0.045F, 0.072F, 1.0F),
                Vector4(0.34F, 1.0F, 0.0F, 1.0F)
            )
            let req = Environment.GetEnvironmentVariable("GOO_GLASS_MATERIAL")
            if req != nil && req != "liquid" && req != "terminal" {
                throw ArgumentException("GOO_GLASS_MATERIAL must be liquid or terminal")
            }
            return Window{
                Title: "Glass materials",
                Size: LayoutSize(1120, 760),
                Resizable: true,
                VSync: true,
                Background: rgb(226, 239, 235),
                Root: GlassMaterialRootCell(liquid, terminal, req == "terminal"),
            }
        }

        public func Run() {
            let w = CreateWindow()
            w.Open()
            Application.Run(w)
        }
    }
}
