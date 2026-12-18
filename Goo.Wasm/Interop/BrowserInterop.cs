using System;
using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;
using System.Threading.Tasks;

namespace Goo.Wasm.Interop;

[SupportedOSPlatform("browser")]
internal static partial class BrowserInterop
{
    [JSImport("initialize", "goo-wasm")]
    public static partial Task<int> Initialize(
        string canvas,
        [JSMarshalAs<JSType.Array<JSType.String>>] string[] shaders,
        [JSMarshalAs<JSType.Function<JSType.Number>>] Action<double> frame,
        [JSMarshalAs<JSType.Function<JSType.Number, JSType.Number, JSType.Number>>]
        Action<double, double, double> resize,
        [JSMarshalAs<JSType.Function<JSType.Number, JSType.Number, JSType.Number>>]
        Action<int, double, double> spatial,
        [JSMarshalAs<JSType.Function<JSType.Number, JSType.String, JSType.Number>>] Action<int, string, int> text);

    [JSImport("schedule", "goo-wasm")]
    public static partial void Schedule(int host, double delaySeconds);

    [JSImport("submit", "goo-wasm")]
    public static partial void Submit(int host, int packetPointer);

    [JSImport("registerEffect", "goo-wasm")]
    public static partial void RegisterEffect(int host, int pipelineId, string wgsl, bool replacesBackdrop);

    [JSImport("isSoftware", "goo-wasm")]
    public static partial bool IsSoftware(int host);

    [JSImport("present2d", "goo-wasm")]
    public static partial void Present2D(int host, int rgbaPointer, int x, int y, int width, int height);

    [JSImport("setCursor", "goo-wasm")]
    public static partial void SetCursor(int host, int cursor);

    [JSImport("setTitle", "goo-wasm")]
    public static partial void SetTitle(string title);

    [JSImport("startTextInput", "goo-wasm")]
    public static partial void StartTextInput(int host);

    [JSImport("stopTextInput", "goo-wasm")]
    public static partial void StopTextInput(int host);

    [JSImport("setImeArea", "goo-wasm")]
    public static partial void SetImeArea(int host, int x, int y, int width, int height);

    [JSImport("syncPreferences", "goo-wasm")]
    public static partial void SyncPreferences(int host);

    [JSImport("setClipboardCache", "goo-wasm")]
    public static partial void SetClipboardCache(int host, string text, bool writeSystem);

    [JSImport("readSystemClipboard", "goo-wasm")]
    [return: JSMarshalAs<JSType.Promise<JSType.String>>]
    public static partial Task<string?> ReadSystemClipboard(int host);

    [JSImport("writeSystemClipboard", "goo-wasm")]
    [return: JSMarshalAs<JSType.Promise<JSType.Boolean>>]
    public static partial Task<bool> WriteSystemClipboard(string text);

    [JSImport("openUri", "goo-wasm")]
    public static partial bool OpenUri(string url);

    [JSImport("pickFiles", "goo-wasm")]
    [return: JSMarshalAs<JSType.Promise<JSType.String>>]
    public static partial Task<string?> PickFiles(string accept, bool multiple);

    [JSImport("saveFile", "goo-wasm")]
    public static partial bool SaveFile(string name, string base64);

    [JSImport("dispose", "goo-wasm")]
    public static partial void Dispose(int host);
}
