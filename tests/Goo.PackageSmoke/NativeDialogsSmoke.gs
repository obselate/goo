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
    var pending Task[int32?]? = nil
    try {
        owner.Open()
        RunSmokeWindow(owner, async () -> {
            await NextTickAsync(owner)
            let shown = owner.ShowMessageBoxAsync(options)
            pending = shown
            if OperatingSystem.IsLinux() {
                if !shown.IsCompleted || shown.Result != nil {
                    throw InvalidOperationException("Wayland must reject owned message boxes without blocking the owner")
                }
            } else {
                if shown.IsCompleted {
                    throw InvalidOperationException("Native display must be posted after the modal lease is acquired")
                }
                let busy = owner.ShowMessageBoxAsync(options).Result
                if busy != nil {
                    throw InvalidOperationException("An accepted native modal operation must block a second operation")
                }
                owner.RequestClose()
            }
        })
        if !OperatingSystem.IsLinux() {
            let shown = pending!!
            if !shown.IsCompleted || shown.Result != nil {
                throw InvalidOperationException("Owner close must complete the pending box with nil")
            }
        }
    } finally {
        if !CloseWindow(owner) { throw InvalidOperationException("Native dialog smoke owner did not close") }
    }
    Console.WriteLine("native-dialogs: owned platform result and modal launch lifetime passed")
}
