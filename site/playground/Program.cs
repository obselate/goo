using System.Reflection;
using System.Runtime.InteropServices.JavaScript;
using Goo;
using Goo.Wasm;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.VisualBasic;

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
    internal static string Run(string source, bool visualBasic)
    {
        try
        {
            var name = $"Play{++revision}";
            const OutputKind library = OutputKind.DynamicallyLinkedLibrary;
            Compilation compilation = visualBasic
                ? VisualBasicCompilation.Create(name, [VisualBasicSyntaxTree.ParseText(source)], References,
                    new VisualBasicCompilationOptions(library, concurrentBuild: false))
                : CSharpCompilation.Create(name, [CSharpSyntaxTree.ParseText(source)], References,
                    new CSharpCompilationOptions(library, concurrentBuild: false));
            using var stream = new MemoryStream();
            var result = compilation.Emit(stream);
            if (!result.Success)
                return string.Join("\n", result.Diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error).Take(5));

            return Load(stream.ToArray());
        }
        catch (Exception error)
        {
            return error.GetBaseException().Message;
        }
    }

    [JSExport]
    internal static string Load(byte[] bytes)
    {
        try
        {
            var assembly = Assembly.Load(bytes);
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
