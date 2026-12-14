package GooPackageSmoke

import Goo
import System
import System.Diagnostics
import System.Runtime.InteropServices
import System.Threading.Tasks

@StructLayout(LayoutKind.Explicit, Size: 128)
private struct QuitSmokeSdlEvent {
    @FieldOffset(0) internal var Type uint32
}

@DllImport("SDL3", EntryPoint: "SDL_PushEvent", CallingConvention: CallingConvention.Cdecl)
private unsafe func QuitSmokePushEvent(ev *QuitSmokeSdlEvent) uint8;

@DllImport("SDL3", EntryPoint: "SDL_GetError", CallingConvention: CallingConvention.Cdecl)
private func QuitSmokeGetError() nint;

private func QuitSmokeError() string -> Marshal.PtrToStringUTF8(QuitSmokeGetError()) ?? ""

internal unsafe func RunApplicationQuitSmoke() {
    let first = Window{Title: "Quit guard", Size: LayoutSize(320, 200), Root: EmptySmokeCell{}}
    let second = Window{Title: "Quit sibling", Size: LayoutSize(320, 200), Root: EmptySmokeCell{}}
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
        RunSmokeWindow(first, async () -> {
            first.RequestClose()
            await NextTickAsync(first, 10.0)
            if !first.IsOpen || vetoes != 1 {
                throw InvalidOperationException("Window close did not honor its veto")
            }
            var quit = QuitSmokeSdlEvent{Type: 256u}
            if QuitSmokePushEvent(&quit) == uint8(0) {
                throw InvalidOperationException("Cannot queue application quit: " + QuitSmokeError())
            }
            await NextTickAsync(first, 25.0)
            if !first.IsOpen || !second.IsOpen || vetoes != 3 {
                throw InvalidOperationException("User-requested quit did not honor window vetoes")
            }
            quit.Type = 257u
            if QuitSmokePushEvent(&quit) == uint8(0) {
                throw InvalidOperationException("Cannot queue termination: " + QuitSmokeError())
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
