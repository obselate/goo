package Goo.Website

import Goo
import Goo.Wasm
import System
import System.Collections.Generic
import System.IO
import System.Reflection
import System.Runtime.InteropServices.JavaScript

func Resource(name string) Stream -> Assembly.GetExecutingAssembly().GetManifestResourceStream(name)
?? throw InvalidOperationException("Missing $name")

func Main() {
    using let font = Resource("SpaceGrotesk.ttf")
    using let bytes = MemoryStream()
    font.CopyTo(bytes)
    FontSource.FromMemory("Space Grotesk", bytes.ToArray()).Register()
    if OperatingSystem.IsBrowser() {
        BrowserWindowHost.Configure()
    }
    Application.Run(Window{Title: "Goo | A declarative UI framework for .NET", Root: Home()})
}

func Artwork(name string) SvgSource {
    using let reader = StreamReader(Resource(name))
    return SvgSource.Parse(reader.ReadToEnd())
}

class Clock : Simulation {
    /// Returns elapsed playback time in seconds.
    public override func Position(elapsed float64) float64 -> elapsed

    /// Advances at normal speed.
    public override func Velocity(elapsed float64) float64 -> 1.0

    /// Loops until paused.
    public override func Done(elapsed float64) bool -> false
}

class Home : Cell {
    private let browser JSObject = JSHost.GlobalThis.GetPropertyAsJSObject("website") ??
        throw InvalidOperationException("Missing browser bridge")
    private let logo SvgSource = Artwork("goo_light_type.svg")
    private let mark SvgSource = Artwork("goo_light_icon.svg")
    private let ink Color = Color.Rgb(9, 11, 16)
    private let bone Color = Color.Rgb(236, 237, 237)
    private let muted Color = Color.Rgb(174, 181, 194)
    private let line Color = Color.Rgb(44, 48, 58)
    private let names[]string = []string{"Goo", "C#", "F#", "G#", "Visual Basic", "PowerShell"}
    private let pages[]string = []string{"index", "csharp", "fsharp", "gsharp", "visual-basic", "powershell"}
    private let colors[]Color = []Color{
        Color.Rgb(129, 183, 255),
        Color.Rgb(189, 151, 255),
        Color.Rgb(94, 207, 248),
        Color.Rgb(255, 164, 80),
        Color.Rgb(91, 220, 185),
        Color.Rgb(242, 134, 232)
    }
    private let arrow VectorPath = VectorPath.Parse("M4 12H20 M13 5L20 12L13 19", 24.0, 24.0)
    private let external VectorPath = VectorPath.Parse("M5 19L19 5 M6 5H19V18", 24.0, 24.0)
    private let copy VectorPath = VectorPath.Parse("M9 9H20V21H9Z M15 6V3H4V15H6", 24.0, 24.0)
    private let pause VectorPath = VectorPath.Parse("M8 5V19 M16 5V19", 24.0, 24.0)
    private let play VectorPath = VectorPath.Parse("M6 4L19 12L6 20Z", 24.0, 24.0)
    private let hero ShaderEffect = ShaderEffect(
        ShaderEffectProgram.Load(Assembly.GetExecutingAssembly(), "Shaders/hero")
    )
    private var poster ImageSource?
    private let clock Anim[float64]
    private var selected int32
    private let startWeights[]float64 = []float64{1, 0, 0, 0, 0, 0}
    private let weights[]float64 = [6]float64
    private var changed float64 = -1.0
    private var running bool
    private var gpu bool
    private var gazeX float64
    private var gazeY float64

    public init() {
        clock = Animate(0.0)
    }

    protected override func Mounted() {
        gpu = browser.GetPropertyAsString("renderer") == "webgpu"
        if !gpu {
            using let stream = Resource("mascot.png")
            poster = ImageSource.Decode(stream)
        } else if Host.Preferences.ReducedMotion != true {
            toggle()
        }
        Rebuild()
    }

    protected override func Unmounting() {
        poster?.Dispose()
    }

    private func toggle() {
        running = !running
        if !running {
            clock.Pause()
            changed = clock.Value - 1.0
        } else if clock.IsPaused {
            clock.Resume()
        } else {
            clock.To(1e9, (from float64, target float64, velocity float64) -> Clock())
        }
    }

    private func sample(time float64) {
        let t = if running {
            Math.Clamp((time - changed) / 0.86, 0.0, 1.0)
        } else {
            1.0
        }
        let blend = t * t * (3.0 - 2.0 * t)
        for i in 0 ... startWeights.Length {
            weights[i] = startWeights[i] * (1.0 - blend)
        }
        weights[selected] += blend
    }

    private func choose(index int32) {
        sample(clock.Value)
        Array.Copy(weights, startWeights, weights.Length)
        selected = if index == selected {
            0
        } else {
            index
        }
        changed = if running {
            clock.Value
        } else {
            clock.Value - 1.0
        }
    }

    private func navigate(url string) {
        browser.SetProperty("href", url)
    }

    private func label(text string, size float64, weight int32, color Color, spacing float64 = 0.0) Blob -> Text{
        Content: text,
        FontFamily: "Space Grotesk",
        FontWeight: weight,
        FontSize: size,
        Color: color,
        LetterSpacing: spacing,
        TextWrap: TextWrap.NoWrap
    }

    private func icon(path VectorPath, size float64, color Color) Blob -> Shape{
        Width: size,
        Height: size,
        Path: path,
        Stroke: Stroke(Paint(color), 2.0, StrokeCap.Round, StrokeJoin.Round)
    }

    private func link(text string, url string, size float64) Blob -> Button{
        AccessibilityName: text,
        Cursor: Cursor.Pointer,
        BackgroundColor: Color.Transparent,
        Height: 42,
        Padding: Edges{Left: 12, Right: 12},
        BorderRadius: 12,
        TransitionMs: 155,
        JustifyContent: JustifyContent.Center,
        AlignItems: AlignItems.Center,
        HoverStyle: Style{BackgroundColor: line},
        OnClick: () -> navigate(url),
        Row{
            Gap: 5,
            AlignItems: AlignItems.Center,
            label(text, size, 600, bone),
            if url.StartsWith("https://") {
                icon(external, 16, bone)
            } else {
                Container{Display: Display.None}
            }
        }
    }

    private func header(pad float64, size float64, narrow bool) Blob -> Row{
        Position: PositionType.Absolute,
        Left: pad,
        Right: pad,
        Top: 0,
        Height: 82,
        AlignItems: AlignItems.Center,
        Gap: if narrow {
            0.0
        } else {
            8.0
        },
        Button{
            AccessibilityName: "Goo home",
            Cursor: Cursor.Pointer,
            BackgroundColor: Color.Transparent,
            OnClick: () -> choose(0),
            Row{
                Gap: 9,
                AlignItems: AlignItems.Center,
                Svg{Source: mark, Width: 34, Height: 35},
                Svg{Source: logo, Width: 65, Height: 27}
            }
        },
        Container{FlexGrow: 1},
        link("Docs", "docs/index.html", size),
        link("Examples", "examples/index.html", size),
        link("API", "api/index.html", size),
        link("Playground", "playground/index.html", size),
        link("GitHub", "https://github.com/obselate/goo", size),
        Button{
            Display: if gpu {
                Display.Flex
            } else {
                Display.None
            },
            Width: 36,
            Height: 36,
            BorderRadius: 18,
            BackgroundColor: Color.Rgb(28, 32, 40),
            AccessibilityName: if running {
                "Pause animation"
            } else {
                "Play animation"
            },
            AlignItems: AlignItems.Center,
            JustifyContent: JustifyContent.Center,
            Cursor: Cursor.Pointer,
            HoverStyle: Style{BackgroundColor: line},
            OnClick: () -> toggle(),
            icon(
                if running {
                    pause
                } else {
                    play
                },
                17,
                bone
            )
        }
    }

    private func language(i int32, size float64) Blob -> Button{
        Cursor: Cursor.Pointer,
        AccessibilityName: names[i],
        BackgroundColor: if i == selected {
            line
        } else {
            Color.Transparent
        },
        AlignItems: AlignItems.Center,
        JustifyContent: JustifyContent.Center,
        Height: 46,
        BorderRadius: 23,
        Padding: Edges{Left: size, Right: size},
        HoverStyle: Style{BackgroundColor: Color.Rgb(28, 32, 40)},
        OnClick: () -> choose(i),
        Row{
            AlignItems: AlignItems.Center,
            Gap: 10,
            Container{Width: 9, Height: 9, BorderRadius: 5, BackgroundColor: colors[i]},
            label(names[i], size, 650, bone)
        }
    }

    protected override func Build() Blob {
        let w = float64(Host.NativeWidth)
        let h = float64(Host.NativeHeight)
        let pad = w * 0.064
        let narrow = w < 1020
        let size = Math.Clamp(w / 82.0, 14.0, 18.0)
        let headline = Math.Max(32.0, Math.Min(w * 0.065, (h - 305) * 0.27))
        let title = if selected == 0 {
            "Your language."
        } else {
            "In ${names[selected]}."
        }
        let action = if selected == 0 {
            "Get started"
        } else {
            "${names[selected]} example"
        }
        return Container{
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            BackgroundColor: ink,
            Position: PositionType.Relative,
            OnPointerMove: (e PointerEvent) -> {
                gazeX = Math.Clamp(e.Position.X / w - 0.732, -0.36, 0.36)
                gazeY = Math.Clamp(e.Position.Y / h - 0.49, -0.36, 0.36)
            },
            Cell.Scope(() -> illustration(w, h)),
            Button{
                Position: PositionType.Absolute,
                Left: w * 0.575,
                Right: pad,
                Top: 90,
                Bottom: 110,
                Cursor: Cursor.Pointer,
                AccessibilityName: "Next language",
                BackgroundColor: Color.Transparent,
                OnClick: () -> choose((selected + 1) % names.Length)
            },
            header(pad, size, narrow),
            Column{
                Position: PositionType.Absolute,
                Left: pad,
                Top: 82,
                Bottom: 108,
                AlignItems: AlignItems.Start,
                JustifyContent: JustifyContent.Center,
                Container{Height: headline, label("Your UI.", headline, 700, bone, -headline * 0.062)},
                Container{Height: headline * 1.2, label(title, headline, 700, colors[selected], -headline * 0.062)},
                Container{Height: size * 1.2},
                label("Goo is a declarative UI framework for .NET.", size * 1.29, 450, muted, -0.4),
                label("Build desktop and web apps without XAML.", size * 1.29, 450, muted, -0.4),
                Container{Height: size * 2.1},
                Row{
                    Gap: 12,
                    Button{
                        BackgroundColor: bone,
                        BorderRadius: 12,
                        Height: 54,
                        Padding: Edges{Left: 20, Right: 20},
                        Cursor: Cursor.Pointer,
                        AccessibilityName: action,
                        JustifyContent: JustifyContent.Center,
                        AlignItems: AlignItems.Center,
                        HoverStyle: Style{BackgroundColor: colors[selected]},
                        OnClick: () -> navigate(
                            if selected == 0 {
                                "docs/index.html"
                            } else {
                                "examples/${pages[selected]}.html"
                            }
                        ),
                        Row{Gap: 14, AlignItems: AlignItems.Center, label(action, size, 700, ink), icon(arrow, 20, ink)}
                    },
                    Button{
                        BackgroundColor: Color.Rgb(25, 29, 37),
                        BorderRadius: 12,
                        Height: 54,
                        Padding: Edges{Left: 14, Right: 14},
                        Cursor: Cursor.Pointer,
                        AccessibilityName: "Copy dotnet add package Goo",
                        JustifyContent: JustifyContent.Center,
                        AlignItems: AlignItems.Center,
                        HoverStyle: Style{BackgroundColor: line},
                        OnClick: () -> browser.SetProperty("copy", "dotnet add package Goo"),
                        Row{
                            Gap: 18,
                            AlignItems: AlignItems.Center,
                            Text(
                                TextSpan("dotnet", Style{Color: colors[0]}),
                                " add package ",
                                TextSpan("Goo", Style{Color: colors[4]})
                            ){.FontFamily: "Space Grotesk", .FontSize: size * 0.92, .FontWeight: 500, .Color: bone},
                            icon(copy, 18, muted)
                        }
                    }
                }
            },
            Container{
                Position: PositionType.Absolute,
                Left: pad,
                Right: pad,
                Bottom: 108,
                Height: 1,
                BackgroundColor: line
            },
            Row{
                Position: PositionType.Absolute,
                Left: pad,
                Right: pad,
                Bottom: 0,
                Height: 108,
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.SpaceBetween,
                if !narrow {
                    label("Choose a language", size, 500, muted)
                } else {
                    Container{Display: Display.None}
                },
                language(1, size),
                language(2, size),
                language(3, size),
                language(4, size),
                language(5, size)
            }
        }
    }

    private func illustration(w float64, h float64) Blob {
        if gpu {
            let time = clock.Value
            sample(time)
            hero.SetParameter(0, time, float64(selected), weights[selected])
            hero.SetParameter(2, weights[0], weights[1], weights[2], weights[3])
            hero.SetParameter(3, weights[4], weights[5])
            hero.SetParameter(1, gazeX, gazeY, w / h, 0.36)
            return Container{
                Position: PositionType.Absolute,
                Left: w * 0.36,
                Right: 0,
                Top: 0,
                Bottom: 0,
                ShaderEffect: hero
            }
        }
        return Image{
            Source: poster,
            Fit: ContentFit.Contain,
            Position: PositionType.Absolute,
            Left: w * 0.61,
            Top: h * 0.49 - w * 0.15,
            Width: w * 0.3,
            Height: w * 0.3
        }
    }
}
