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

public sealed class Greeter : Cell
{
    private string name = "", greeting = "";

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

Tests do not run the app's `Main`, so register fonts here.

```csharp
// MyApp.Tests/Setup.cs
using Goo;

[TestClass]
public static class Setup
{
    [AssemblyInitialize]
    public static void Run(TestContext context) =>
        FontSource.FromPath("App Font", Path.Combine(AppContext.BaseDirectory, "AppFont.ttf")).Register();
}
```

`AppFont.ttf` is a font file that `MyApp` copies to its output. System fonts differ between machines, and so do pictures drawn with them.

## Click, type, and check text

`HeadlessWindowHost` runs a window without a display. It finds elements in the [accessibility tree](accessibility.md) by role and label, as a screen reader does.

```csharp
// MyApp.Tests/GreeterTests.cs
using Goo;
using Goo.Embedding;

[TestClass]
public class GreeterTests
{
    [TestMethod]
    public void GreetsTheTypedName()
    {
        using var host = new HeadlessWindowHost(new Greeter());

        host.Click(AccessibilityRole.TextInput, "Your name");
        host.TypeText("Ada");
        host.Click(AccessibilityRole.Button, "Greet");

        Assert.IsNotNull(host.Find(AccessibilityRole.Text, "Hello, Ada!"));
    }
}
```

For other keys, call `host.Input.KeyPress` and `host.Input.KeyRelease`, then `host.RenderFrame()`.

Async handlers and timers finish in real time. Run frames until the result appears:

```csharp
Assert.IsTrue(SpinWait.SpinUntil(() =>
{
    host.RenderFrame();
    return host.Find(AccessibilityRole.Text, "Hello, Ada!") != null;
}, TimeSpan.FromSeconds(5)));
```

## Compare a picture

`Capture` copies what the window shows. The first run saves the picture and fails. Check the file and commit it. Later runs compare every pixel.

```csharp
// MyApp.Tests/PictureTests.cs
using System.Runtime.CompilerServices;
using Goo;
using Goo.Embedding;

[TestClass]
public class PictureTests
{
    [TestMethod]
    public void Greeting()
    {
        using var host = new HeadlessWindowHost(new Greeter(), width: 320, height: 200);
        host.Click(AccessibilityRole.TextInput, "Your name");
        host.TypeText("Ada");
        host.Click(AccessibilityRole.Button, "Greet");

        AssertPicture(host.Capture(), "greeting.png");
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

## Run in CI

Run `dotnet test MyApp.Tests`. On Linux, these tests need no compositor, X server, or GPU driver. Text that does not use a registered font needs a system font.
