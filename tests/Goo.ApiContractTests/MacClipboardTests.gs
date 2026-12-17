import System
import System.Diagnostics
import System.Reflection
import System.Runtime.InteropServices
import System.Text
import Goo
import Xunit

public sealed class MacClipboardTests {
    @Fact
    public func NativePasteboardRoundTripsRichFormatsImagesAndFileUrls() {
        if !OperatingSystem.IsMacOS() { return }
        let library = NativeLibrary.Load("/System/Library/Frameworks/AppKit.framework/AppKit")
        let pool = objc_autoreleasePoolPush()
        try {
            let plain = Encoding.UTF8.GetBytes("clipboard héllo")
            let html = Encoding.UTF8.GetBytes("<b>clipboard héllo</b>")
            let rtf = Encoding.ASCII.GetBytes(`{\rtf1 clipboard hello}`)
            let png = Convert.FromBase64String(
                "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAG0lEQVR4nGN4YKDwX+GCRwOD"
                    + "QcKD/x8OGPwHAEr2CTbQb4AmAAAAAElFTkSuQmCC")
            let representations = []TransferRepresentation{
                TransferRepresentation("text/plain;charset=utf-8", plain),
                TransferRepresentation("text/plain", plain),
                TransferRepresentation("text/html", html),
                TransferRepresentation("text/rtf", rtf),
                TransferRepresentation("image/png", png),
                TransferRepresentation("application/x-goo-test", []uint8{0, 1, 2, 0, 255}),
                TransferRepresentation("application/x-goo-empty", ReadOnlyMemory[uint8].Empty)
            }
            let uris = []Uri{Uri(Environment.ProcessPath!!), Uri(typeof(Window).Assembly.Location)}
            let data = TransferData(representations, uris)
            var written = InvokeRaw("WriteTransfer", data, ClipboardIntent.Copy)
            Assert.True(StatusName(written) == "Success", ErrorText(written))
            Assert.Equal[uint8](plain, ReadNativeFormat("public.utf8-plain-text"))
            Assert.Equal[uint8](html, ReadNativeFormat("public.html"))
            Assert.Equal[uint8](rtf, ReadNativeFormat("public.rtf"))
            Assert.Equal[uint8](png, ReadNativeFormat("public.png"))
            for representation in representations {
                Assert.Equal[uint8](representation.Bytes.ToArray(), ReadNativeFormat("io.github.obselate.goo.mime."
                    + Convert.ToHexString(Encoding.ASCII.GetBytes(representation.ContentType))))
            }
            let formats = InvokeRaw("Query")
            Assert.True(StatusName(formats) == "Success", ErrorText(formats))
            Assert.True(GetProp[bool](formats, "HasImage") && GetProp[bool](formats, "HasFiles"))
            let formatNames = GetProp[System.Collections.Generic.IReadOnlyList[string]](formats, "Formats")
            Assert.Contains("text/html", formatNames)
            Assert.Contains("text/rtf", formatNames)
            Assert.Contains("application/x-goo-test", formatNames)
            let types = []string{"text/plain;charset=utf-8", "text/plain", "text/html", "text/rtf", "image/png",
                "application/x-goo-test", "application/x-goo-empty", "text/uri-list"}
            let read = InvokeRaw("ReadTransfer", cast[object](types))
            Assert.True(StatusName(read) == "Success", ErrorText(read))
            Assert.Equal(ClipboardIntent.Copy, GetProp[ClipboardIntent](read, "Intent"))
            let readData = GetProp[TransferData](read, "Data")
            Assert.Equal[Uri](uris, readData.Uris)
            Assert.Equal(representations.Length, readData.Representations.Count)
            for i in 0 ... representations.Length {
                Assert.Equal[uint8](representations[i].Bytes.ToArray(), readData.Representations[i].Bytes.ToArray())
            }
            let alias = InvokeRaw("ReadTransfer", cast[object]([]string{"application/rtf"}))
            Assert.True(StatusName(alias) == "Success", ErrorText(alias))
            Assert.Equal[uint8](rtf, Assert.Single(GetProp[TransferData](alias, "Data").Representations).Bytes.ToArray())
            let cut = InvokeRaw("WriteTransfer", data, ClipboardIntent.Cut)
            Assert.Equal("Unsupported", StatusName(cut))
            Assert.Equal[uint8](html, ReadNativeFormat("public.html"))
            written = InvokeRaw("WriteTransfer",
                TransferData([]TransferRepresentation{representations[0]}, Array.Empty[Uri]()), ClipboardIntent.Copy)
            Assert.True(StatusName(written) == "Success", ErrorText(written))
            Assert.Equal[uint8](html, readData.Representations[2].Bytes.ToArray())
            let child = Environment.GetEnvironmentVariable("GOO_CLIPBOARD_CHILD")
            if !string.IsNullOrEmpty(child) { ReadAfterSourceExit(child) }
        } finally {
            objc_autoreleasePoolPop(pool)
            NativeLibrary.Free(library)
        }
    }

    shared {
        private func ReadAfterSourceExit(executable string) {
            let start = ProcessStartInfo(executable)
            start.UseShellExecute = false
            start.RedirectStandardOutput = true
            start.RedirectStandardError = true
            start.ArgumentList.Add("--case")
            start.ArgumentList.Add("clipboard-data")
            start.ArgumentList.Add("--clipboard-preserve")
            using let child = Process.Start(start)!!
            let output = child.StandardOutput.ReadToEndAsync()
            let error = child.StandardError.ReadToEndAsync()
            try { Assert.True(child.WaitForExit(60000), "Pasteboard source did not exit.") }
            finally { if !child.HasExited { child.Kill(entireProcessTree: true) } }
            Assert.True(child.ExitCode == 0, output.GetAwaiter().GetResult() + error.GetAwaiter().GetResult())
            let read = InvokeRaw("ReadTransfer", cast[object]([]string{
                "text/plain;charset=utf-8", "text/html", "image/png", "application/x-goo-empty", "text/uri-list"}))
            Assert.True(StatusName(read) == "Success", ErrorText(read))
            Assert.Equal(ClipboardIntent.Copy, GetProp[ClipboardIntent](read, "Intent"))
            let readData = GetProp[TransferData](read, "Data")
            Assert.Equal(Uri(executable), Assert.Single(readData.Uris))
            Assert.Equal(4, readData.Representations.Count)
            Assert.Equal("clipboard plain", Encoding.UTF8.GetString(readData.Representations[0].Bytes.Span))
            Assert.Equal("<b>clipboard plain</b>", Encoding.UTF8.GetString(readData.Representations[1].Bytes.Span))
            Assert.True(readData.Representations[3].Bytes.IsEmpty)
        }

        private func ReadNativeFormat(name string) []uint8 {
            let type = CFStringCreateWithCString(nint(0), name, 0x08000100u)
            Assert.NotEqual[nint](nint(0), type)
            try {
                let board = Send(objc_getClass("NSPasteboard"), sel_registerName("generalPasteboard"))
                let data = SendArg(board, sel_registerName("dataForType:"), type)
                Assert.NotEqual[nint](nint(0), data)
                let bytes = [checked(int32(CFDataGetLength(data)))]uint8
                if bytes.Length > 0 { Marshal.Copy(CFDataGetBytePtr(data), bytes, 0, bytes.Length) }
                return bytes
            } finally { CFRelease(type) }
        }

        @DllImport("/usr/lib/libobjc.A.dylib")
        private func objc_getClass(name string) nint;

        @DllImport("/usr/lib/libobjc.A.dylib")
        private func sel_registerName(name string) nint;

        @DllImport("/usr/lib/libobjc.A.dylib")
        private func objc_autoreleasePoolPush() nint;

        @DllImport("/usr/lib/libobjc.A.dylib")
        private func objc_autoreleasePoolPop(pool nint);

        @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
        private func Send(receiver nint, selector nint) nint;

        @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
        private func SendArg(receiver nint, selector nint, argument nint) nint;

        @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
        private func CFStringCreateWithCString(allocator nint, value string, encoding uint32) nint;

        @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
        private func CFRelease(value nint);

        @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
        private func CFDataGetLength(data nint) nint;

        @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
        private func CFDataGetBytePtr(data nint) nint;

        private func InvokeRaw(name string, arguments ...object?) object -> typeof(Window).Assembly
            .GetType("Goo.ClipboardTransfer", true)!!
            .GetMethod(name, BindingFlags.Static | BindingFlags.NonPublic)!!
            .Invoke(nil, arguments)!!

        private func GetProp[T](target object, name string) T -> cast[T](target.GetType()
            .GetProperty(name, BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic)!!
            .GetValue(target)!!)

        private func StatusName(target object) string -> target.GetType()
            .GetProperty("Status", BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic)!!
            .GetValue(target)!!.ToString()!!

        private func ErrorText(target object) string -> GetProp[string](target, "Error")
    }
}
