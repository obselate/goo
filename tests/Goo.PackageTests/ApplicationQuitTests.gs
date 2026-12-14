package GooPackageTests

import Goo
import System
import System.Diagnostics
import System.Runtime.InteropServices
import System.Threading.Tasks

@StructLayout(LayoutKind.Explicit, Size: 128)
private struct QuitTestSdlEvent {
    @FieldOffset(0) internal var Type uint32
}

@DllImport("SDL3", EntryPoint: "SDL_PushEvent", CallingConvention: CallingConvention.Cdecl)
private func QuitTestPushEvent(ref ev QuitTestSdlEvent) uint8;

@DllImport("SDL3", EntryPoint: "SDL_GetError", CallingConvention: CallingConvention.Cdecl)
private func QuitTestGetError() nint;

private func QuitTestError() string -> Marshal.PtrToStringUTF8(QuitTestGetError()) ?? ""

internal func RunApplicationQuitTest() {
    let first = Window{Title: "Quit guard", Size: LayoutSize(320, 200), Root: EmptyTestCell{}}
    let second = Window{Title: "Quit sibling", Size: LayoutSize(320, 200), Root: EmptyTestCell{}}
    var vetoes int32
    first.OnClosing = () -> {
        vetoes++
        return false
    }
    second.OnClosing = () -> {
        vetoes++
        return false
    }
    try {
        first.Open()
        second.Open()
        RunTestWindow(first, async () -> {
            first.RequestClose()
            await NextTickAsync(first, 10.0)
            if !first.IsOpen || vetoes != 1 {
                throw InvalidOperationException("Window close did not honor its veto")
            }
            var quit = QuitTestSdlEvent{Type: 256u}
            if QuitTestPushEvent(ref quit) == uint8(0) {
                throw InvalidOperationException("Cannot queue application quit: " + QuitTestError())
            }
            await NextTickAsync(first, 25.0)
            if !first.IsOpen || !second.IsOpen || vetoes != 3 {
                throw InvalidOperationException("User-requested quit did not honor window vetoes")
            }
            quit.Type = 257u
            if QuitTestPushEvent(ref quit) == uint8(0) {
                throw InvalidOperationException("Cannot queue termination: " + QuitTestError())
            }
            let timer = Stopwatch.StartNew()
            while (first.IsOpen || second.IsOpen) && timer.Elapsed.TotalSeconds < 15 {
                try { await NextTickAsync(first, 10.0) } catch (_ OperationCanceledException) { break }
            }
        })
        if first.IsOpen || second.IsOpen || vetoes != 3 {
            throw InvalidOperationException("Termination was vetoed or left a window open")
        }
    } finally {
        first.OnClosing = nil
        second.OnClosing = nil
        CloseWindow(first)
        CloseWindow(second)
    }
    Console.WriteLine("application-quit: user veto retained, termination closes all windows")
}
