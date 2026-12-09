package Goo

import Hexa.NET.SDL3
import System
import System.Collections.Generic
import System.Runtime.InteropServices
import System.Threading
import Xunit

public unsafe class ApplicationActivationFixtures {
    @Fact
    public func ProcessQueueOwnsStartupAndForwardedData() -> UiTestThread.Check(
        check_ProcessQueueOwnsStartupAndForwardedData
    )

    private func check_ProcessQueueOwnsStartupAndForwardedData() bool {
        let owner = Environment.CurrentManagedThreadId
        let received = List[ApplicationActivation]()
        var wrongThread = false
        var nestedPost ActivationPostStatus = ActivationPostStatus.NotInitialized
        let callback Action[ApplicationActivation] = (value) -> {
            if Environment.CurrentManagedThreadId != owner {
                wrongThread = true
            }
            received.Add(value)
            if value.NotificationId == "message-7" {
                nestedPost = Application.PostActivation(ApplicationActivation{Payload: "next batch"})
                Application.DrainActivations()
            }
        }
        try {
            Application.ResetActivationsForTest()
            if Application.PostActivation(ApplicationActivation{}) != ActivationPostStatus.NotInitialized {
                return false
            }
            if Application.InitializeActivation(
                ApplicationActivation{IsInitial: true}
            ) != WindowOperationResult.Accepted {
                return false
            }
            let documents = []Uri{Uri("content://provider/document/42")}
            let arguments = []string{"", "two words", "\u03bb"}
            let request = ApplicationActivation{
                Kind: ApplicationActivationKind.OpenDocuments,
                IsInitial: true,
                Documents: documents,
                Arguments: arguments,
                WorkingDirectory: "/sender",
            }
            if Application.PostActivation(request) != ActivationPostStatus.Accepted {
                return false
            }
            documents[0] = Uri("file:///changed")
            arguments[1] = "changed"
            Application.DrainActivations()
            if Application.HasPendingActivation {
                return false
            }
            Application.Activated += callback
            if received.Count != 0 {
                return false
            }
            Application.DrainActivations()
            if received.Count != 1 || wrongThread {
                return false
            }
            let first = received[0]
            if !first.IsInitial || first.Kind != ApplicationActivationKind.OpenDocuments
            || first.Documents[0].OriginalString != "content://provider/document/42"
            || first.Arguments[0] != "" || first.Arguments[1] != "two words"
            || first.Arguments[2] != "\u03bb" || first.WorkingDirectory != "/sender" {
                return false
            }
            var posted ActivationPostStatus = ActivationPostStatus.NotInitialized
            var rejectedThread = false
            let worker = Thread(
                () -> {
                    posted = Application.PostActivation(
                        ApplicationActivation{
                            Kind: ApplicationActivationKind.Notification,
                            NotificationId: "message-7",
                            Payload: "opaque",
                        }
                    )
                    try {
                        Application.DrainActivations()
                    } catch (_ InvalidOperationException) {
                        rejectedThread = true
                    }
                }
            )
            worker.Start()
            worker.Join()
            if posted != ActivationPostStatus.Accepted || !rejectedThread || received.Count != 1 {
                return false
            }
            Application.DrainActivations()
            if received.Count != 2 || wrongThread || received[1].NotificationId != "message-7"
            || received[1].Payload != "opaque" {
                return false
            }
            if nestedPost != ActivationPostStatus.Accepted {
                return false
            }
            Application.DrainActivations()
            if received.Count != 3 || received[2].Payload != "next batch" {
                return false
            }
            let large = ApplicationActivation{Payload: String('x', 65537)}
            if Application.PostActivation(large) != ActivationPostStatus.TooLarge {
                return false
            }
            for i in 0 ... 1024 {
                if Application.PostActivation(ApplicationActivation{}) != ActivationPostStatus.Accepted {
                    return false
                }
            }
            if Application.PostActivation(ApplicationActivation{}) != ActivationPostStatus.QueueFull {
                return false
            }
            Application.CloseActivations()
            if Application.PostActivation(ApplicationActivation{}) != ActivationPostStatus.Closed {
                return false
            }
            Application.DrainActivations()
            if received.Count != 3 {
                return false
            }
            if Application.InitializeActivation(ApplicationActivation{Kind: ApplicationActivationKind.Arguments})
            != WindowOperationResult.Accepted {
                return false
            }
            Application.DrainActivations()
            return received.Count == 4 && !received[3].IsInitial && !wrongThread && NativeOpenRequests(received)
        } finally {
            Application.ResetActivationsForTest()
            Application.Activated -= callback
        }
    }

    private func NativeOpenRequests(received List[ApplicationActivation]) bool {
        Application.CloseActivations()
        if Application.InitializeActivation(ApplicationActivation{IsInitial: true})
        != WindowOperationResult.Accepted {
            return false
        }
        SendNative(SDLEventType.DropBegin)
        SendNative(SDLEventType.DropFile, "/home/goo/document one.txt")
        SendNative(SDLEventType.DropFile, "/home/goo/document two.txt")
        SendNative(SDLEventType.DropComplete)
        Application.DrainActivations()
        if received.Count != 5 || received[4].Kind != ApplicationActivationKind.OpenDocuments
        || !received[4].IsInitial || received[4].Documents.Count != 2
        || received[4].Documents[0].LocalPath != "/home/goo/document one.txt"
        || received[4].Documents[1].LocalPath != "/home/goo/document two.txt" {
            return false
        }
        SendNative(SDLEventType.DropBegin)
        SendNative(SDLEventType.DropFile, "goo://document/42?label=λ")
        SendNative(SDLEventType.DropComplete)
        Application.DrainActivations()
        if received.Count != 6 || received[5].Kind != ApplicationActivationKind.OpenUri
        || received[5].IsInitial || received[5].Target?.OriginalString != "goo://document/42?label=λ" {
            return false
        }
        SendNative(SDLEventType.DropBegin, windowId: 37u)
        SendNative(SDLEventType.DropFile, "goo://not-an-activation", windowId: 37u)
        SendNative(SDLEventType.DropComplete, windowId: 37u)
        SendNative(SDLEventType.DropBegin)
        SendNative(SDLEventType.DropFile, "not an absolute URI")
        SendNative(SDLEventType.DropFile, "/home/goo/rejected.txt")
        SendNative(SDLEventType.DropComplete)
        SendNative(SDLEventType.DropBegin)
        SendNative(SDLEventType.DropFile, String('x', 65537))
        SendNative(SDLEventType.DropComplete)
        Application.DrainActivations()
        if received.Count != 6 {
            return false
        }
        SendNative(SDLEventType.DropBegin)
        SendNative(SDLEventType.DropFile, "/home/goo/next.txt")
        SendNative(SDLEventType.DropComplete)
        Application.DrainActivations()
        if received.Count != 7 || received[6].Documents[0].LocalPath != "/home/goo/next.txt" {
            return false
        }
        SendNative(SDLEventType.DropBegin)
        SendNative(SDLEventType.DropFile, "/home/goo/old-lifetime.txt")
        SdlApplicationActivation.Reset()
        Application.CloseActivations()
        if Application.InitializeActivation(ApplicationActivation{IsInitial: true})
        != WindowOperationResult.Accepted {
            return false
        }
        SendNative(SDLEventType.DropFile, "/home/goo/new-lifetime.txt")
        SendNative(SDLEventType.DropComplete)
        Application.DrainActivations()
        return received.Count == 8 && received[7].IsInitial && received[7].Documents.Count == 1
        && received[7].Documents[0].LocalPath == "/home/goo/new-lifetime.txt"
    }

    @Fact
    public func ActivationArgumentsRejectInvalidInputsContract() -> UiTestThread.Check(
        check_ActivationArgumentsRejectInvalidInputsContract
    )

    private func check_ActivationArgumentsRejectInvalidInputsContract() bool {
        let directory = Environment.CurrentDirectory
        let invalidArguments = [][]string{
            []string{"--goo-open-uri", "relative.txt"},
            []string{"--goo-open-documents"},
            []string{"--goo-notification", "example-private://wrong/activate?id=n&action=&data="},
            []string{"--goo-notification", "example-private://goo-notification/activate?id=n&id=n&action=&data="},
            []string{String('x', 65537)},
        }
        for invalid in invalidArguments {
            let rejected = ActivationArguments.Read(invalid, directory)
            if rejected.Status != ActivationReadStatus.Rejected || rejected.Activation != nil {
                return false
            }
        }
        return true
    }

    private func SendNative(kind SDLEventType, text string? = nil, windowId uint32 = 0u) {
        var data nint = nint(0)
        if let value = text {
            data = Marshal.StringToCoTaskMemUTF8(value)
        }
        try {
            let nativeEvent = SDLEvent{Drop: SDLDropEvent{Type: kind, WindowID: windowId, Data: *uint8(data)},}
            SdlRuntime.DispatchOne(nativeEvent)
        } finally {
            if data != nint(0) {
                Marshal.FreeCoTaskMem(data)
            }
        }
    }
}
