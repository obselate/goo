package GooGallery

import Goo
import System
import System.Collections.Generic
import System.Numerics

public class GlassTerminalCell : Cell {
    shared {
        private let TintColors[]Vector3 = []Vector3{
            Vector3(0.018F, 0.045F, 0.072F),
            Vector3(0.0F, 0.0F, 0.0F),
            Vector3(0.015F, 0.024F, 0.038F),
            Vector3(0.035F, 0.075F, 0.160F),
            Vector3(0.020F, 0.115F, 0.070F),
            Vector3(0.095F, 0.035F, 0.125F),
            Vector3(0.012F, 0.015F, 0.020F),
        }
        private let TintNames[]string = []string{
            "Deep Navy",
            "Black (#000000)",
            "Obsidian",
            "Sapphire",
            "Emerald",
            "Amethyst",
            "Graphite",
        }
        private let BorderRadii[]float32 = []float32{0.0F, 8.0F, 12.0F, 16.0F}
        private let BorderDescs[]string = []string{"Square (0px)", "Sleek (8px)", "Native (12px)", "Modern (16px)"}
        private let OpacityValues[]float32 = []float32{1.0F, 0.98F, 0.95F, 0.90F, 0.85F}
        private let TintBtnLabels[]string = []string{
            "Ghostty",
            "Pitch Black",
            "Obsidian",
            "Sapphire",
            "Emerald",
            "Graphite",
        }
        private let TintBtnIndices[]int32 = []int32{0, 1, 2, 3, 4, 6}
        private let LightInk Color = rgb(226, 232, 240)
        private let GreenPrompt Color = rgb(74, 222, 128)
    }

    private let effect Shader
    private var window Window?
    private var cornerRadius float32 = 18.0F
    private var opacity float32 = 0.95F
    private var tintIndex int32
    private var lastAction string = "Window initialized"

    public init(effect Shader) {
        this.effect = effect
        syncShader()
    }

    internal func AttachWindow(win Window) {
        window = win
    }

    private func syncShader() {
        let tint = TintColors[Math.Clamp(tintIndex, 0, TintColors.Length - 1)]
        effect.SetParameter(2, Vector4(0.24F, 0.58F, 0.05F, cornerRadius))
        effect.SetParameter(3, Vector4(tint.X, tint.Y, tint.Z, opacity))
        effect.SetParameter(4, Vector4(0.34F, 1.0F, 0.0F, 1.0F))
    }

    private func applyAction(msg string) {
        lastAction = msg
        syncShader()
        Rebuild()
    }

    private func setCorner(r float32, label string) {
        cornerRadius = r
        applyAction("Border radius set to " + label)
    }

    protected override func Build() Blob {
        syncShader()
        let isSq = cornerRadius <= 0.001F
        let btnR = isSq ? 2 : 12
        let stop = (k string, fill Color, b Color, hov Color, fn Action) -> Button{
            Key: k,
            Width: 13,
            Height: 13,
            BorderRadius: 999,
            BorderWidth: 1,
            BorderColor: b,
            BackgroundColor: fill,
            HoverStyle: Style{BackgroundColor: hov},
            OnClick: fn,
        }
        let header = () -> Row{
            AlignItems: AlignItems.Center,
            Gap: 8,
            GalleryTheme.Mono("xaz@archlinux", 13, GreenPrompt, 700),
            GalleryTheme.Mono("~/Projects/goo-gsharp", 13, rgb(56, 189, 248), 600),
            GalleryTheme.Mono("(main)", 12, rgb(192, 132, 252), 600),
        }
        let prompt = (cmd string) -> Column{
            Gap: 3,
            header(),
            Row{
                AlignItems: AlignItems.Center,
                Gap: 8,
                GalleryTheme.Mono("❯", 13, GreenPrompt, 700),
                GalleryTheme.Mono(cmd, 13, rgb(254, 240, 138), 600),
            },
        }
        let git = (st string, file string) -> Row{
            AlignItems: AlignItems.Center,
            Gap: 10,
            GalleryTheme.Mono(" " + st, 12, rgb(251, 191, 36), 700),
            GalleryTheme.Mono(file, 12, LightInk, 500),
        }
        let line = (s string, c Color, w int32) -> Container(){Text{
                Content: s,
                FontFamily: "monospace",
                FontSize: 12,
                FontWeight: w,
                LineHeight: 1.4,
                Color: c
            },
        }
        let dockBtn = (lbl string, act bool, fn Action) -> Button{
            Key: "dock-$lbl",
            Padding: hEdges(9, 4),
            BorderRadius: btnR,
            BorderWidth: 1,
            BorderColor: act ? rgba(56, 189, 248, 120) : Color.Transparent,
            BackgroundColor: act ? rgba(56, 189, 248, 40) : rgba(255, 255, 255, 10),
            HoverStyle: Style{BackgroundColor: act ? rgba(56, 189, 248, 55) : rgba(255, 255, 255, 24)},
            OnClick: fn,
            GalleryTheme.Mono(lbl, 10, act ? rgb(56, 189, 248) : LightInk, act ? 700 : 500),
        }
        let lblCol = rgba(148, 163, 184, 200)
        let div = () -> Container{Width: 1, Height: 18, BackgroundColor: rgba(255, 255, 255, 20)}
        let dock = List[Blob](){GalleryTheme.Mono("BORDER:", 10, lblCol, 700)}
        let bLbls = "Square 8px 12px 16px".Split(' ')
        for i in 0 ... 4 {
            let r = BorderRadii[i]
            let desc = BorderDescs[i]
            let act = r <= 0.001F ? isSq : MathF.Abs(cornerRadius - r) < 0.1F
            dock.Add(dockBtn(bLbls[i], act, () -> setCorner(r, desc)))
        }
        dock.Add(div())
        dock.Add(GalleryTheme.Mono("OPACITY:", 10, lblCol, 700))
        let oLbls = "100% 98% 95% 90% 85%".Split(' ')
        for i in 0 ... 5 {
            let v = OpacityValues[i]
            let lbl = oLbls[i]
            dock.Add(
                dockBtn(
                    lbl,
                    MathF.Abs(opacity - v) < 0.01F,
                    () -> {
                        opacity = v
                        applyAction("Window opacity set to " + lbl)
                    }
                )
            )
        }
        dock.Add(div())
        dock.Add(GalleryTheme.Mono("TINT:", 10, lblCol, 700))
        for i in 0 ... TintBtnLabels.Length {
            let idx = TintBtnIndices[i]
            dock.Add(
                dockBtn(
                    TintBtnLabels[i],
                    tintIndex == idx,
                    () -> {
                        tintIndex = idx
                        applyAction("Tint color set to " + TintNames[Math.Clamp(idx, 0, TintNames.Length - 1)])
                    }
                )
            )
        }
        return Container{
            Key: "glass-terminal-root",
            Width: pct(100),
            Height: pct(100),
            BorderRadius: int32(Math.Max(cornerRadius, 0.0F)),
            Overflow: Overflow.Hidden,
            Position: PositionType.Relative,
            BackgroundColor: Color.Transparent,
            Shader: effect,
            Row{
                Key: "custom-titlebar",
                Width: pct(100),
                Height: 36,
                DragsWindow: true,
                Position: PositionType.Relative,
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.SpaceBetween,
                Padding: hEdges(16),
                BackgroundColor: Color.Transparent,
                Row{
                    AlignItems: AlignItems.Center,
                    Gap: 8,
                    stop(
                        "btn-close",
                        rgb(255, 95, 86),
                        rgb(224, 68, 62),
                        rgb(255, 120, 112),
                        () -> window?.RequestClose()
                    ),
                    stop(
                        "btn-min",
                        rgb(255, 189, 46),
                        rgb(222, 161, 35),
                        rgb(255, 205, 80),
                        () -> {
                            if let w = window {
                                w.State = WindowState.Minimized
                            }
                        }
                    ),
                    stop(
                        "btn-max",
                        rgb(39, 201, 63),
                        rgb(26, 171, 41),
                        rgb(65, 218, 90),
                        () -> {
                            if let w = window {
                                w.State = w.State == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized
                            }
                        }
                    ),
                },
                GalleryTheme.Mono("xaz@archlinux: ~/Projects/goo-gsharp (fish)", 12, rgba(226, 232, 240, 180), 500),
                Button{
                    Key: "quick-corner-toggle",
                    Padding: hEdges(9, 4),
                    BorderRadius: isSq ? 2 : 6,
                    BackgroundColor: rgba(255, 255, 255, 14),
                    HoverStyle: Style{BackgroundColor: rgba(255, 255, 255, 30)},
                    OnClick: () -> {
                        if isSq {
                            setCorner(12.0F, "12px (Native)")
                        } else {
                            setCorner(0.0F, "0px (Square)")
                        }
                    },
                    GalleryTheme.Mono(
                        isSq ? "⬚ SQUARE (0px)" : "◯ ROUND (${cornerRadius.ToString("F0")}px)",
                        10,
                        LightInk,
                        600
                    ),
                },
            },
            Container{
                Key: "terminal-canvas",
                FlexGrow: 1,
                Padding: Edges{Left: 22, Right: 22, Top: 18, Bottom: 72},
                Gap: 6,
                OverflowY: Overflow.Scroll,
                BackgroundColor: Color.Transparent,
                line("Welcome to fish, the friendly interactive shell", rgb(148, 163, 184), 400),
                line("Type help for instructions on how to use fish", rgba(148, 163, 184, 180), 400),
                Container{Height: 6},
                prompt("uname -srm"),
                line("Linux 6.8.0-generic x86_64 [Vulkan 1.3 / Slang 2026.16]", LightInk, 400),
                Container{Height: 6},
                prompt("git status --short"),
                git("M", "Goo/Rendering/Vulkan/VulkanWindowTarget.Swapchain.gs"),
                git("M", "apps/Goo.Gallery/Shaders/terminal_glass.slang"),
                git("M", "apps/Goo.Gallery/GlassTerminalWindow.gs"),
                Container{Height: 6},
                prompt("ghostty +show-config | grep -E 'theme|background'"),
                line("✓ Theme   : Ghostty GitHub Dark (#101216)", rgb(108, 164, 248), 600),
                line("✓ Opacity : 95% (matching Ghostty background-opacity = 0.95)", rgb(86, 211, 100), 600),
                line("✓ Blur    : Active (matching Ghostty background-blur = true)", rgb(201, 209, 217), 600),
                line("✓ Surface : Translucent Vulkan 1.3 Swapchain (zero-blink resize)", rgb(201, 209, 217), 600),
                Container{Height: 6},
                Column{
                    Gap: 3,
                    header(),
                    Row{
                        AlignItems: AlignItems.Center,
                        Gap: 8,
                        GalleryTheme.Mono("❯", 13, GreenPrompt, 700),
                        Container{Width: 8, Height: 16, BackgroundColor: rgb(248, 250, 252)},
                        GalleryTheme.Mono(" [Live Terminal Session • $lastAction]", 12, rgba(148, 163, 184, 160), 500),
                    },
                },
            },
            Container{
                Key: "floating-dock-wrapper",
                Position: PositionType.Absolute,
                Left: 0,
                Right: 0,
                Bottom: 14,
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.Center,
                Row{
                    Key: "floating-control-dock",
                    Padding: hEdges(14, 8),
                    BorderRadius: isSq ? 3 : 18,
                    BackgroundColor: rgba(10, 15, 26, 210),
                    BorderWidth: 1,
                    BorderColor: rgba(255, 255, 255, 14),
                    AlignItems: AlignItems.Center,
                    Gap: 12,
                    Children: dock,
                },
            },
        }
    }
}

public class GlassTerminalWindow {
    shared {
        public func Run() {
            let root = GlassTerminalCell(Shader("Shaders/terminal_glass.slang"){.BackdropOutset: 24.0})
            let w = Window{
                Title: "Ghostty — Goo Glass Terminal",
                Size: LayoutSize(1180, 740),
                MinSize: LayoutSize(640, 420),
                Decorated: false,
                Backdrop: WindowBackdrop.Transparent,
                Resizable: true,
                ResizeBand: 8.0F,
                VSync: true,
                Background: Color.Transparent,
                Root: root,
            }
            root.AttachWindow(w)
            w.Open()
            Application.Run(w)
        }
    }
}
