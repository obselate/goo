# Test an app without a display

Goo can lay out, click, type into, and draw a `Cell` in an ordinary test project. No window opens. These examples use C# and MSTest.

```sh
dotnet new mstest -o MyApp.Tests
dotnet add MyApp.Tests reference MyApp
```

The examples test this `Cell` from `MyApp`:

```csharp
// MyApp/Greeter.cs
using Goo;

public sealed class Greeter(string greeting = "") : Cell
{
    private string name = "";

    protected override Blob Build() => new Column(
        new TextEntry { Value = name, OnChange = value => name = value, Accessibility = new() { Name = "Your name" } },
        new Button(() => greeting = $"Hello, {name}!", new Text("Greet")),
        new Text(greeting)
    )
    { Padding = 16, Gap = 8, FontFamily = "App Font" };
}
```

## Set up once

Replace the generated `MSTestSettings.cs`. All live Goo windows must share a thread, so tests cannot run in parallel.

```csharp
// MyApp.Tests/MSTestSettings.cs
[assembly: DoNotParallelize]
```

Tests do not run the app's `Main`, so choose the renderer and register fonts here. Set `Renderer` before the first window or session.

```csharp
// MyApp.Tests/Setup.cs
using Goo;

[TestClass]
public static class Setup
{
    [AssemblyInitialize]
    public static void Run(TestContext context)
    {
        Application.Renderer = RendererPreference.Software;
        FontSource.FromPath("App Font", Path.Combine(AppContext.BaseDirectory, "AppFont.ttf")).Register();
    }
}
```

`AppFont.ttf` is a font file that `MyApp` copies to its output. System fonts differ between machines, and so do pictures drawn with them.

## Click, type, and check text

Add a host that stands in for the window. It finds elements in the [accessibility tree](accessibility.md) by role and name, as a screen reader does.

```csharp
// MyApp.Tests/TestHost.cs
using Goo;
using Goo.Embedding;

sealed class TestHost : EmbeddedWindowHost, AccessibilityAdapter
{
    private AccessibilityTree? tree;

    public TestHost(Cell root, int width = 320, int height = 200)
    {
        AccessibilityAdapter = this;
        new Window { Root = root }.Attach(this);
        Resize(width, height, width, height);
        SetFocused(true);
        Pump();
    }

    public void Update(AccessibilityTree value) => tree = value;

    protected override void RequestFrame() { }

    public void Pump() => RenderFrame(TimeSpan.FromMilliseconds(16));

    public AccessibilityNode Find(AccessibilityRole role, string name = "") =>
        All(tree?.Root).Single(node => node.Role == role && node.Name == name);

    public void Click(AccessibilityNode node)
    {
        var x = node.Bounds.X + node.Bounds.Width / 2;
        var y = node.Bounds.Y + node.Bounds.Height / 2;
        Input.PointerPress(1, PointerDevice.Mouse, x, y, PointerButton.Primary, KeyModifiers.None, 1);
        Input.PointerRelease(1, PointerDevice.Mouse, x, y, PointerButton.Primary, KeyModifiers.None, 0);
        Pump();
    }

    public void Type(string text)
    {
        Assert.IsTrue(Input.CommitText(text), "No text field has focus.");
        Pump();
    }

    private static IEnumerable<AccessibilityNode> All(AccessibilityNode? node) =>
        node is null ? [] : node.Children.SelectMany(All).Prepend(node);
}
```

```csharp
// MyApp.Tests/GreeterTests.cs
using Goo;

[TestClass]
public class GreeterTests
{
    [TestMethod]
    public void GreetsTheTypedName()
    {
        using var host = new TestHost(new Greeter());

        host.Click(host.Find(AccessibilityRole.TextInput, "Your name"));
        host.Type("Ada");
        host.Click(host.Find(AccessibilityRole.Button, "Greet"));

        Assert.AreEqual("Hello, Ada!", host.Find(AccessibilityRole.Text).Value);
    }
}
```

`Text` keeps its content in `Value`. Call `Find` again after each step, because the tree changes. For other keys, call `Input.KeyPress` and `Input.KeyRelease`, then `Pump`.

Async handlers and timers finish in real time. Pump until the result appears:

```csharp
Assert.IsTrue(SpinWait.SpinUntil(() =>
{
    host.Pump();
    return host.Find(AccessibilityRole.Text).Value == "Hello, Ada!";
}, TimeSpan.FromSeconds(5)));
```

## Compare a picture

The first run saves the picture and fails. Check the file and commit it. Later runs compare every pixel.

```csharp
// MyApp.Tests/PictureTests.cs
using System.Runtime.CompilerServices;
using Goo;

[TestClass]
public class PictureTests
{
    [TestMethod]
    public async Task Greeting()
    {
        using var session = OffscreenRenderSession.Create()!;
        var options = new OffscreenRenderOptions(new LayoutSize(320, 200), background: Color.White);
        var capture = await session.RenderAsync(new Greeter("Hello, Ada!"), options);

        AssertPicture(capture!, "greeting.png");
    }

    private static void AssertPicture(WindowCapture actual, string name, [CallerFilePath] string source = "")
    {
        var path = Path.Combine(Path.GetDirectoryName(source)!, name);
        if (!File.Exists(path))
        {
            actual.SavePng(path);
            Assert.Fail($"Saved {path}. Check it, then run again.");
        }

        using var expected = ImageSource.FromFile(path);
        var pixels = new byte[expected.Width * expected.Height * 4];
        expected.CopyPixels(pixels);
        if (actual.Width == expected.Width && actual.Pixels.AsSpan().SequenceEqual(pixels)) return;

        actual.SavePng(path + ".actual.png");
        Assert.Fail($"The picture changed. Compare {path} with {path}.actual.png.");
    }
}
```

A session draws a new `Cell`, not one that is mounted in a host. Pass the state to show through its constructor.

## Run in CI

Run `dotnet test MyApp.Tests`. On Linux, these tests need no compositor, X server, or GPU driver. Text that does not use a registered font needs a system font.
