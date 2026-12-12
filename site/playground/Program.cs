using System.Reflection;
using System.Runtime.InteropServices.JavaScript;
using Goo;
using Goo.Wasm;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

[assembly: System.Runtime.Versioning.SupportedOSPlatform("browser")]

BrowserWindowHost.Configure();
Application.Run(new Window { Root = Preview.Instance, Title = "Playground | Goo" });

internal sealed partial class Preview : Cell
{
    internal static readonly Preview Instance = new();
    private static readonly List<MetadataReference> References = [];
    private static int revision;
    private Cell? current;

    [JSExport]
    internal static void Reference(byte[] bytes) => References.Add(MetadataReference.CreateFromImage(bytes));

    [JSExport]
    internal static string Run(string source)
    {
        try
        {
            var tree = CSharpSyntaxTree.ParseText(source);
            var compilation = CSharpCompilation.Create($"Play{++revision}", [tree], References,
                new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary, optimizationLevel: OptimizationLevel.Release, concurrentBuild: false));
            using var stream = new MemoryStream();
            var result = compilation.Emit(stream);
            if (!result.Success)
                return string.Join("\n", result.Diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error).Take(5));

            var assembly = Assembly.Load(stream.ToArray());
            var type = assembly.GetTypes().FirstOrDefault(t => !t.IsAbstract && t.IsSubclassOf(typeof(Cell)));
            if (type == null) return "Define a class that inherits Goo.Cell.";
            Instance.current = (Cell)Activator.CreateInstance(type)!;
            Instance.Rebuild();
            return "";
        }
        catch (Exception error)
        {
            return error.GetType().Name + ": " + error.GetBaseException().Message;
        }
    }

    protected override Blob Build() => current is { } cell
        ? Mount<Cell>(() => cell, cell.GetType().Assembly.FullName)
        : new Container { BackgroundColor = Color.Rgb(24, 31, 43) };
}
