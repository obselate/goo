using System.Numerics;
using System.Reflection;
using System.Runtime.InteropServices.JavaScript;
using Goo;
using Goo.Wasm;

[assembly: System.Runtime.Versioning.SupportedOSPlatform("browser")]

using (var font = Home.Resource("SpaceGrotesk.ttf"))
using (var bytes = new MemoryStream())
{
    font.CopyTo(bytes);
    FontSource.FromMemory("Space Grotesk", bytes.ToArray()).Register();
}

BrowserWindowHost.Configure();
Application.Run(new Window { Title = "Goo | A declarative UI framework for .NET", Root = new Home() });

internal sealed record Language(string Name, string Page, Color Color);

internal sealed partial class Home : Cell
{
    private const double BlendSeconds = 0.86;
    private const string Install = "dotnet add package Goo";

    private static readonly Color Ink = Color.Rgb(9, 11, 16);
    private static readonly Color Bone = Color.Rgb(236, 237, 237);
    private static readonly Color Muted = Color.Rgb(174, 181, 194);
    private static readonly Color Line = Color.Rgb(44, 48, 58);
    private static readonly Color Raised = Color.Rgb(28, 32, 40);

    private static readonly Language[] Languages =
    [
        new("Goo", "index", Color.Rgb(129, 183, 255)),
        new("C#", "csharp", Color.Rgb(189, 151, 255)),
        new("F#", "fsharp", Color.Rgb(94, 207, 248)),
        new("G#", "gsharp", Color.Rgb(255, 164, 80)),
        new("Visual Basic", "visual-basic", Color.Rgb(91, 220, 185)),
        new("PowerShell", "powershell", Color.Rgb(242, 134, 232))
    ];

    private static readonly VectorPath Arrow = VectorPath.Parse("M4 12H20 M13 5L20 12L13 19", 24, 24);
    private static readonly VectorPath External = VectorPath.Parse("M5 19L19 5 M6 5H19V18", 24, 24);
    private static readonly VectorPath Copy = VectorPath.Parse("M9 9H20V21H9Z M15 6V3H4V15H6", 24, 24);
    private static readonly VectorPath Check = VectorPath.Parse("M4 12L10 18L20 6", 24, 24);
    private static readonly VectorPath Cross = VectorPath.Parse("M6 6L18 18 M18 6L6 18", 24, 24);
    private static readonly VectorPath Pause = VectorPath.Parse("M8 5V19 M16 5V19", 24, 24);
    private static readonly VectorPath Play = VectorPath.Parse("M6 4L19 12L6 20Z", 24, 24);

    private readonly SvgSource logo = Artwork("goo_light_type.svg");
    private readonly SvgSource mark = Artwork("goo_light_icon.svg");
    private readonly Shader hero = new("Hero.frag");
    private readonly double[] previous = [1, 0, 0, 0, 0, 0];
    private ImageSource? poster;
    private int selected;
    private double changed = -BlendSeconds;
    private double gazeX;
    private double gazeY;
    private bool? copied;

    internal static Stream Resource(string name) =>
        Assembly.GetExecutingAssembly().GetManifestResourceStream(name)
        ?? throw new InvalidOperationException($"Missing {name}");

    private static SvgSource Artwork(string name)
    {
        using var stream = Resource(name);
        return SvgSource.Load(stream);
    }

    [JSImport("globalThis.location.assign")]
    internal static partial void Navigate(string url);

    protected override void Mounted()
    {
        if (Host.SupportsShaders)
        {
            hero.Playing = Host.Preferences.ReducedMotion != true;
        }
        else
        {
            using var stream = Resource("mascot.png");
            poster = ImageSource.FromStream(stream);
        }

        Rebuild();
    }

    protected override void Unmounting() => poster?.Dispose();

    // The shader blends from the previous weights to the selected language with the same curve.
    private void Choose(int index)
    {
        var now = hero.Elapsed.TotalSeconds;
        var t = Math.Clamp((now - changed) / BlendSeconds, 0, 1);
        var blend = t * t * (3 - 2 * t);
        for (var i = 0; i < previous.Length; i++) previous[i] *= 1 - blend;
        previous[selected] += blend;

        selected = index == selected ? 0 : index;
        changed = hero.Playing ? now : now - BlendSeconds;
    }

    private void SetGaze(PointerEvent pointer)
    {
        gazeX = Math.Clamp(pointer.Position.X / Host.Size.Width - 0.732, -0.36, 0.36);
        gazeY = Math.Clamp(pointer.Position.Y / Host.Size.Height - 0.49, -0.36, 0.36);
        SetView();
        SkipRebuild();
    }

    private void SetView() => Set(1, gazeX, gazeY, Host.Size.Width / Host.Size.Height, 0.36);

    private void Set(int slot, double x, double y, double z = 0, double w = 0)
    {
        Vector4 value = default;
        value.X = (float)x;
        value.Y = (float)y;
        value.Z = (float)z;
        value.W = (float)w;
        hero.SetParameter(slot, value);
    }

    private async Task CopyInstall(CancellationToken cancellation)
    {
        copied = await Host.Clipboard.WriteTextAsync(Install, cancellation);
        Rebuild();
        await Task.Delay(TimeSpan.FromSeconds(1.5), cancellation);
        copied = null;
    }

    protected override Blob Build()
    {
        var (w, h) = (Host.Size.Width, Host.Size.Height);
        var pad = w * 0.064;
        var size = Math.Clamp(w / 82, 14, 18);

        return new Container(
            Illustration(w, h),
            new Button(() => Choose((selected + 1) % Languages.Length))
            {
                Position = PositionType.Absolute,
                Left = w * 0.575,
                Right = pad,
                Top = 90,
                Bottom = 110,
                Cursor = Cursor.Pointer,
                AccessibilityName = "Next language",
                BackgroundColor = Color.Transparent
            },
            Playback(pad),
            Header(pad, size, w < 1020),
            Intro(pad, size, Math.Max(32, Math.Min(w * 0.065, (h - 305) * 0.27))),
            new Container
            {
                Position = PositionType.Absolute,
                Left = pad,
                Right = pad,
                Bottom = 108,
                Height = 1,
                BackgroundColor = Line
            },
            Picker(pad, size, w < 1020)
        )
        {
            Width = Length.Percent(100),
            Height = Length.Percent(100),
            BackgroundColor = Ink,
            Position = PositionType.Relative,
            OnPointerMove = SetGaze
        };
    }

    private Element Illustration(double w, double h)
    {
        if (!Host.SupportsShaders)
        {
            return new Image
            {
                Source = poster,
                Fit = ContentFit.Contain,
                Position = PositionType.Absolute,
                Left = w * 0.61,
                Top = h * 0.49 - w * 0.15,
                Width = w * 0.3,
                Height = w * 0.3
            };
        }

        Set(0, selected, changed);
        SetView();
        Set(2, previous[0], previous[1], previous[2], previous[3]);
        Set(3, previous[4], previous[5]);
        return new Container
        {
            Position = PositionType.Absolute,
            Left = w * 0.36,
            Right = 0,
            Top = 0,
            Bottom = 0,
            Shader = hero
        };
    }

    private Button Playback(double pad) => new(
        () => hero.Playing = !hero.Playing,
        Icon(hero.Playing ? Pause : Play, 17, Bone))
    {
        Display = Host.SupportsShaders ? Display.Flex : Display.None,
        Position = PositionType.Absolute,
        Right = pad,
        Bottom = 124,
        Width = 36,
        Height = 36,
        BorderRadius = 18,
        BackgroundColor = Raised,
        AccessibilityName = hero.Playing ? "Pause animation" : "Play animation",
        AlignItems = AlignItems.Center,
        JustifyContent = JustifyContent.Center,
        Cursor = Cursor.Pointer,
        HoverStyle = new Style { BackgroundColor = Line }
    };

    private Row Header(double pad, double size, bool narrow) => new(
        new Button(
            () => Choose(0),
            new Row(
                new Svg(mark) { Width = 34, Height = 35 },
                new Svg(logo) { Width = 65, Height = 27 })
            {
                Gap = 9,
                AlignItems = AlignItems.Center
            })
        {
            AccessibilityName = "Goo home",
            Cursor = Cursor.Pointer,
            BackgroundColor = Color.Transparent
        },
        new Container { FlexGrow = 1 },
        Link("Docs", "docs/index.html", size),
        Link("Examples", "examples/index.html", size),
        Link("API", "api/index.html", size),
        Link("Playground", "playground/index.html", size),
        Link("GitHub", "https://github.com/obselate/goo", size))
    {
        Position = PositionType.Absolute,
        Left = pad,
        Right = pad,
        Top = 0,
        Height = 82,
        AlignItems = AlignItems.Center,
        Gap = narrow ? 0 : 8
    };

    private Column Intro(double pad, double size, double headline)
    {
        var language = Languages[selected];
        var title = selected == 0 ? "Your language." : $"In {language.Name}.";
        var action = selected == 0 ? "Get started" : $"{language.Name} example";
        var (copyText, copyIcon) = copied switch
        {
            true => ("Copied", Check),
            false => ("The browser blocked copying", Cross),
            null => ($"Copy {Install}", Copy)
        };
        var page = selected == 0 ? "docs/index.html" : $"examples/{language.Page}.html";

        return new Column(
            new Container(Label("Your UI.", headline, 700, Bone, -headline * 0.062)) { Height = headline },
            new Container(Label(title, headline, 700, language.Color, -headline * 0.062)) { Height = headline * 1.2 },
            new Container { Height = size * 1.2 },
            Label("Goo is a declarative UI framework for .NET.", size * 1.29, 450, Muted, -0.4),
            Label("Build desktop and web apps without XAML.", size * 1.29, 450, Muted, -0.4),
            new Container { Height = size * 2.1 },
            new Row(
                Command(action, () => Navigate(page), Bone, language.Color,
                    Label(action, size, 700, Ink),
                    Icon(Arrow, 20, Ink)),
                Command(copyText, () => Run(CopyInstall, "copy"), Color.Rgb(25, 29, 37), Line,
                    new Text(
                        new TextSpan("dotnet", new Style { Color = Languages[0].Color }),
                        " add package ",
                        new TextSpan("Goo", new Style { Color = Languages[4].Color }))
                    {
                        FontFamily = "Space Grotesk",
                        FontSize = size * 0.92,
                        FontWeight = 500,
                        Color = Bone
                    },
                    Icon(copyIcon, 18, Muted)))
            {
                Gap = 12
            })
        {
            Position = PositionType.Absolute,
            Left = pad,
            Top = 82,
            Bottom = 108,
            AlignItems = AlignItems.Start,
            JustifyContent = JustifyContent.Center
        };
    }

    private Row Picker(double pad, double size, bool narrow) => new(
        [
            new Container(Label("Choose a language", size, 500, Muted))
            {
                Display = narrow ? Display.None : Display.Flex
            },
            ..Enumerable.Range(1, Languages.Length - 1).Select(i => Choice(i, size))
        ])
    {
        Position = PositionType.Absolute,
        Left = pad,
        Right = pad,
        Bottom = 0,
        Height = 108,
        AlignItems = AlignItems.Center,
        JustifyContent = JustifyContent.SpaceBetween
    };

    private Button Choice(int index, double size) => new(
        () => Choose(index),
        new Row(
            new Container { Width = 9, Height = 9, BorderRadius = 5, BackgroundColor = Languages[index].Color },
            Label(Languages[index].Name, size, 650, Bone))
        {
            AlignItems = AlignItems.Center,
            Gap = 10
        })
    {
        Cursor = Cursor.Pointer,
        AccessibilityName = Languages[index].Name,
        BackgroundColor = index == selected ? Line : Color.Transparent,
        AlignItems = AlignItems.Center,
        JustifyContent = JustifyContent.Center,
        Height = 46,
        BorderRadius = 23,
        Padding = new Edges(0, size),
        HoverStyle = new Style { BackgroundColor = Raised }
    };

    private static Button Command(string name, Action onClick, Color background, Color hover, params Blob[] content) =>
        new(onClick, new Row(content) { Gap = 16, AlignItems = AlignItems.Center })
        {
            BackgroundColor = background,
            BorderRadius = 12,
            Height = 54,
            Padding = new Edges(0, 18),
            Cursor = Cursor.Pointer,
            AccessibilityName = name,
            JustifyContent = JustifyContent.Center,
            AlignItems = AlignItems.Center,
            HoverStyle = new Style { BackgroundColor = hover }
        };

    private static Button Link(string text, string url, double size) => new(
        () => Navigate(url),
        new Row(
            Label(text, size, 600, Bone),
            new Container(Icon(External, 16, Bone))
            {
                Display = url.StartsWith("https://") ? Display.Flex : Display.None
            })
        {
            Gap = 5,
            AlignItems = AlignItems.Center
        })
    {
        AccessibilityName = text,
        Cursor = Cursor.Pointer,
        BackgroundColor = Color.Transparent,
        Height = 42,
        Padding = new Edges(0, 12),
        BorderRadius = 12,
        TransitionDuration = TimeSpan.FromMilliseconds(155),
        JustifyContent = JustifyContent.Center,
        AlignItems = AlignItems.Center,
        HoverStyle = new Style { BackgroundColor = Line }
    };

    private static Text Label(string text, double size, int weight, Color color, double spacing = 0) => new(text)
    {
        FontFamily = "Space Grotesk",
        FontWeight = weight,
        FontSize = size,
        Color = color,
        LetterSpacing = spacing,
        TextWrap = TextWrap.NoWrap
    };

    private static Shape Icon(VectorPath path, double size, Color color) =>
        new(path, stroke: new Stroke(color, 2, StrokeCap.Round, StrokeJoin.Round)) { Width = size, Height = size };
}
