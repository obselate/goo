package GooPackageSmoke

import Goo
import System
import System.Threading.Tasks

func RunNativeDialogsSmoke() {
    let owner = Window{ Title: "Native dialog owner", Size: LayoutSize(160, 90), Root: EmptySmokeCell{} }
    let options = MessageBoxOptions{ Title: "Native dialog smoke", Buttons: []MessageBoxButton{
        MessageBoxButton{ Id: 7, Text: "Accept", Default: true },
        MessageBoxButton{ Id: 9, Text: "Cancel", Cancel: true },
    } }
    var pending Task[MessageBoxResult]? = nil
    var callbackRan = false
    try {
        owner.Open()
        RunSmokeWindow(owner, async () -> {
            await NextTickAsync(owner)
            let shown = NativeDialogs.ShowMessageBoxAsync(owner, options)
            pending = shown
            if OperatingSystem.IsLinux() {
                if !shown.IsCompleted || shown.Result.Status != MessageBoxStatus.Unsupported
                    || shown.Result.ButtonId != -1 {
                    throw InvalidOperationException("Wayland must reject owned message boxes without blocking the owner")
                }
            } else {
                if shown.IsCompleted {
                    throw InvalidOperationException("Native display must be posted after the modal lease is acquired")
                }
                let busy = NativeDialogs.ShowMessageBoxAsync(owner, options).Result
                if busy.Status != MessageBoxStatus.Busy || busy.ButtonId != -1 {
                    throw InvalidOperationException("An accepted native modal operation must block a second operation")
                }
                owner.Post(() -> { callbackRan = true })
                owner.RequestClose()
            }
        })
        if !OperatingSystem.IsLinux() {
            let shown = pending!!
            if !shown.IsCompleted || shown.Result.Status != MessageBoxStatus.OwnerClosed
                || shown.Result.ButtonId != -1 || callbackRan {
                throw InvalidOperationException("Owner close must complete the pending box before queued application actions")
            }
        }
    } finally {
        if !CloseWindow(owner) { throw InvalidOperationException("Native dialog smoke owner did not close") }
    }
    Console.WriteLine("native-dialogs: owned platform result and modal launch lifetime passed")
}
