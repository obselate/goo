package Goo

import System
import System.Threading

internal class VulkanExternalProofCell : Cell {
    internal var Session GpuSurfaceSession?
    internal var Opacity float32 = 1.0F
    internal var Extent float64 = 64.0

    override func Build() Blob {
        if let session = Session {
            return Container{
                Width: Extent, Height: Extent, Overflow: Overflow.Hidden, BorderRadius: 8,
                Children: [1]Blob{
                    GpuSurface{ Session: session, Width: Extent, Height: Extent, Fit: ImageFit.Fill, Opacity: Opacity },
                },
            }
        }
        return Container{ Width: Extent, Height: Extent }
    }
}

internal class VulkanExternalSamplingCell : Cell {
    internal var Session GpuSurfaceSession?
    internal var Sampling GpuSurfaceSampling

    override func Build() Blob -> Row{
        Width: 64, Height: 64, AlignItems: AlignItems.FlexStart,
        Children: []Blob{
            GpuSurface{ Session: Session, Fit: ImageFit.None, PixelsPerUnit: 0.25, Sampling: Sampling },
            Container{ Width: 8, Height: 8, BackgroundColor: Color.Rgb(0, 0, 255) },
        },
    }
}

internal unsafe partial class VulkanExternalImageProof {
    shared {
        private const TimeoutMilliseconds int64 = 5000L
        private const SampleGrid uint32 = 8u
        private const PacedFrames int32 = 24

        private func Require(condition bool, detail string) {
            if !condition { throw InvalidOperationException("External image proof: " + detail) }
        }

        private func PumpUntil(window Window, condition (() -> bool)) {
            let deadline = Environment.TickCount64 + TimeoutMilliseconds
            while Environment.TickCount64 < deadline {
                if condition() { return }
                window.Pump(0.0)
                Thread.Yield()
            }
            Require(false, "operation did not complete")
        }

        private func WaitReady(window Window, session GpuSurfaceSession) {
            PumpUntil(window, () -> session.HasReadyFrame)
        }

        private func Capture(window Window) WindowCapture {
            WindowReadbackTestFixture.DrainWindowQueue(window, int32(TimeoutMilliseconds))
            Require(window.RequestCapture() == WindowCaptureRequestStatus.Accepted, "capture request was not accepted")
            var capture WindowCapture?
            PumpUntil(window, () -> {
                capture = window.PollCapture()
                return capture != nil
            })
            return capture!!
        }

        internal func Run(dma bool = false) {
            if !OperatingSystem.IsLinux() {
                Console.WriteLine("External image import: Unsupported (Linux FD producer proof)")
                return
            }
            let previous = Environment.GetEnvironmentVariable("GOO_VK_DIAGNOSTICS")
            let originalError = Console.Error
            using let capturedError = System.IO.StringWriter()
            Environment.SetEnvironmentVariable("GOO_VK_DIAGNOSTICS", "1")
            Console.SetError(capturedError)
            try {
                let supported = if dma { VerifyDmaLifecycle() } else { VerifyLifecycle() }
                if !supported { return }
            } catch (error Exception) {
                originalError.Write(capturedError.ToString())
                throw error
            } finally {
                Console.SetError(originalError)
                Environment.SetEnvironmentVariable("GOO_VK_DIAGNOSTICS", previous)
            }
            let diagnostics = capturedError.ToString()
            for line in diagnostics.Split('\n') {
                if !line.Contains("\"validationErrorCount\":") { continue }
                using let json = System.Text.Json.JsonDocument.Parse(line)
                Require(json.RootElement.GetProperty("validationErrorCount").GetUInt64() == 0uL,
                    "Vulkan validation rejected the lifecycle: " + diagnostics)
            }
            Console.WriteLine(if dma {
                "DMA-BUF import: passed (padded stride, sync-FD gate, pending replacement, capture, release, close dependency)"
            } else {
                "External image import: passed (two devices, two windows, crop, capture, redraw, release, device loss, close, FD ownership)"
            })
        }

        private func VerifyPremultipliedAlpha(window Window, target VulkanWindowTarget, session GpuSurfaceSession) {
            using let producer = target.CreateExternalProducerForProof(false, premultiplied: true)
            producer.Complete()
            using let offscreen = window.CreateOffscreenSession().Session!!
            for mode in []GpuSurfaceAlphaMode{GpuSurfaceAlphaMode.Premultiplied, GpuSurfaceAlphaMode.Opaque} {
                using let texture = session.ImportVulkan(producer.Description(session)).Texture!!
                var released = 0
                Require(session.Publish(texture, GpuSurfaceFrame{Width: 8, Height: 4, Orientation: 1,
                    AlphaMode: mode}, producer.Ready(),
                    (_ GpuSurfaceFrameRelease) -> { released++ }) == GpuSurfaceStatus.Success, "alpha frame publish failed")
                WaitReady(window, session)
                let pending = offscreen.RenderAsync(VulkanExternalProofCell{Session: session},
                    OffscreenRenderOptions(LayoutSize(64, 64), 64u, 64u, Color.White, 134217728L),
                    System.Threading.CancellationToken.None)
                PumpUntil(window, () -> {
                    offscreen.Service()
                    return pending.IsCompleted
                })
                let result = pending.GetAwaiter().GetResult()
                Require(result.Status == OffscreenRenderStatus.Success, "alpha render failed: " + result.Error)
                let capture = result.Capture!!
                let row = 32 * int32(capture.RowBytes)
                for x in []int32{8, 56} {
                    let index = row + x * 4
                    Console.WriteLine("External alpha ${mode} (${x},32): ${capture.Pixels[index]},"
                        + "${capture.Pixels[index + 1]},${capture.Pixels[index + 2]},${capture.Pixels[index + 3]}")
                }
                if let directory = Environment.GetEnvironmentVariable("GOO_EXTERNAL_ALPHA_OUTPUT") {
                    System.IO.Directory.CreateDirectory(directory)
                    using let pixels = ImageSource.Transfer(64, 64, capture.Pixels, () -> {})
                    System.IO.File.WriteAllBytes(
                        System.IO.Path.Combine(directory, mode.ToString() + ".png"), pixels.EncodePng())
                }
                let premultiplied = mode == GpuSurfaceAlphaMode.Premultiplied
                let high = if premultiplied { 255 } else { 128 }
                let low = if premultiplied { 127 } else { 0 }
                for x in []int32{8, 56} {
                    let index = row + x * 4
                    Require(Math.Abs(int32(capture.Pixels[index]) - (if x == 8 { high } else { low })) <= 1
                        && Math.Abs(int32(capture.Pixels[index + 1]) - (if x == 8 { low } else { high })) <= 1
                        && Math.Abs(int32(capture.Pixels[index + 2]) - low) <= 1
                        && capture.Pixels[index + 3] == uint8(255),
                        "external image alpha or sampling was incorrect at (${x},32)")
                }
                session.Clear()
                PumpUntil(window, () -> released == 1)
            }
        }

        private func VerifySrgbSamplingAndDensity(window Window, target VulkanWindowTarget, session GpuSurfaceSession) {
            Require(session.QueryFormat(GpuTextureHandleKind.OpaqueFd, VkConstants.VK_FORMAT_R16G16B16A16_SFLOAT).Status
                == GpuSurfaceStatus.UnsupportedFormat, "format query accepted a floating-point format")
            if session.QueryFormat(GpuTextureHandleKind.OpaqueFd, VkConstants.VK_FORMAT_R8G8B8A8_SRGB).Status
                != GpuSurfaceStatus.Success {
                Console.WriteLine("External sRGB import: Unsupported (driver cannot import a mutable sRGB image)")
                return
            }
            using let producer = target.CreateExternalProducerForProof(false, premultiplied: true, srgb: true)
            producer.Complete()
            let imported = session.ImportVulkan(producer.Description(session))
            Require(imported.Status == GpuSurfaceStatus.Success, "sRGB import failed: " + imported.Detail)
            using let texture = imported.Texture!!
            VerifySamplingAndDensity(window, session, texture, producer.Ready())
        }

        private func VerifySamplingAndDensity(window Window, session GpuSurfaceSession, texture GpuSurfaceTexture,
            ready GpuSurfaceSync) {
            var released = 0
            Require(session.Publish(texture, GpuSurfaceFrame{ AlphaMode: GpuSurfaceAlphaMode.Opaque }, ready,
                (_ GpuSurfaceFrameRelease) -> { released++ }) == GpuSurfaceStatus.Success, "sampling frame publish failed")
            WaitReady(window, session)
            using let offscreen = window.CreateOffscreenSession().Session!!
            for sampling in []GpuSurfaceSampling{GpuSurfaceSampling.Nearest, GpuSurfaceSampling.Linear} {
                let pending = offscreen.RenderAsync(VulkanExternalSamplingCell{ Session: session, Sampling: sampling },
                    OffscreenRenderOptions(LayoutSize(64, 64), 64u, 64u, Color.White, 134217728L),
                    System.Threading.CancellationToken.None)
                PumpUntil(window, () -> {
                    offscreen.Service()
                    return pending.IsCompleted
                })
                let result = pending.GetAwaiter().GetResult()
                Require(result.Status == OffscreenRenderStatus.Success, "sampling render failed: " + result.Error)
                let capture = result.Capture!!
                VerifyPixel(capture, 1u, 1u, 128, 0, 0)
                VerifyPixel(capture, 3u, 1u, 0, 128, 0)
                VerifyPixel(capture, 4u, 0u, 0, 0, 255)
                VerifyPixel(capture, 1u, 2u, 255, 255, 255)
                let edge = int32(capture.Pixels[8 * int32(capture.RowBytes) + 15 * 4])
                Require(if sampling == GpuSurfaceSampling.Nearest { edge >= 127 } else { edge > 40 && edge < 120 },
                    "${sampling} sampling gave red ${edge} beside the pixel edge")
            }
            session.Clear()
            PumpUntil(window, () -> released == 1)
        }

        private func VerifyCaptureWhileRetiring(window Window, root VulkanExternalProofCell, target VulkanWindowTarget,
            session GpuSurfaceSession) {
            using let producer = target.CreateExternalProducerForProof(false)
            producer.Complete()
            using let texture = session.ImportVulkan(producer.Description(session)).Texture!!
            VerifyCaptureWhileRetiring(window, root, session, texture, producer.Ready())
        }

        private func VerifyCaptureWhileRetiring(window Window, root VulkanExternalProofCell, session GpuSurfaceSession,
            texture GpuSurfaceTexture, ready GpuSurfaceSync) {
            var released = 0
            var sampled = 0
            let count Action = () -> { sampled++ }
            session.FrameSampled += count
            Require(session.Publish(texture, GpuSurfaceFrame{ AlphaMode: GpuSurfaceAlphaMode.Opaque }, ready,
                (_ GpuSurfaceFrameRelease) -> { released++ }) == GpuSurfaceStatus.Success, "frame publish failed")
            WaitReady(window, session)
            Capture(window)
            Require(sampled == 0, "FrameSampled was raised before a GpuSurface drew the frame")
            root.Session = session
            root.Rebuild()
            Capture(window)
            PumpUntil(window, () -> sampled == 1)
            Capture(window)
            WindowReadbackTestFixture.DrainWindowQueue(window, int32(TimeoutMilliseconds))
            Require(sampled == 1, "a redraw of the same frame raised FrameSampled again")
            session.FrameSampled -= count
            Require(window.RequestCapture() == WindowCaptureRequestStatus.Accepted, "capture request was not accepted")
            session.Clear()
            lock session.Gate { session.Runtime.Runtime.ImageResources.CollectCompletedExternal() }
            var capture WindowCapture?
            PumpUntil(window, () -> {
                capture = window.PollCapture()
                return capture != nil
            })
            VerifyPixel(capture!!, 1u, 1u, 255, 0, 0)
            VerifyPixel(capture!!, 7u, 7u, 255, 255, 0)
            PumpUntil(window, () -> released == 1)
        }

        private func VerifyPacedPublishing(window Window, target VulkanWindowTarget, session GpuSurfaceSession) {
            using let first = target.CreateExternalProducerForProof(false)
            using let second = target.CreateExternalProducerForProof(false)
            using let third = target.CreateExternalProducerForProof(false)
            let ring = [3]GpuSurfaceTexture?
            var slot = 0
            for producer in []VulkanExternalProducer{first, second, third} {
                producer.Complete()
                ring[slot] = session.ImportVulkan(producer.Description(session)).Texture!!
                slot++
            }
            let free = []bool{true, true, true}
            var published = 0
            var sampled = 0
            var dropped = 0
            var wanted = true
            let publish Action = () -> {
                let index = Array.IndexOf(free, true)
                if !wanted || published == PacedFrames || index < 0 { return }
                let status = session.Publish(ring[index]!!, GpuSurfaceFrame{ AlphaMode: GpuSurfaceAlphaMode.Opaque },
                    GpuSurfaceSync.AlreadyComplete(VkConstants.VK_IMAGE_LAYOUT_GENERAL),
                    (result GpuSurfaceFrameRelease) -> {
                        if result.Status != GpuSurfaceFrameStatus.Released { dropped++ }
                        free[index] = true
                    })
                Require(status == GpuSurfaceStatus.Success, "a released texture was refused")
                free[index] = false
                wanted = false
                published++
            }
            let paced Action = () -> {
                sampled++
                wanted = true
            }
            session.FrameSampled += paced
            PumpUntil(window, () -> {
                publish()
                return sampled == PacedFrames
            })
            session.FrameSampled -= paced
            session.Clear()
            PumpUntil(window, () -> Array.IndexOf(free, false) < 0)
            for texture in ring { texture!!.Dispose() }
            Require(dropped == 0, "paced producer lost ${dropped} of ${published} frames")
        }

        private func VerifyLifecycle() bool {
            let root = VulkanExternalProofCell{}
            let window = Window{ Title: "External image lifecycle proof", Size: LayoutSize(64, 64), VSync: false, Root: root }
            var session GpuSurfaceSession?
            var producer VulkanExternalProducer?
            var texture GpuSurfaceTexture?
            var secondWindow Window?
            try {
                window.Open()
                WindowReadbackTestFixture.ForceRender(window, 0.0)
                WindowReadbackTestFixture.DrainWindowQueue(window, int32(TimeoutMilliseconds))
                let opened = window.CreateGpuSurfaceSession()
                if opened.Status == GpuSurfaceStatus.Unsupported {
                    Console.WriteLine("External image import: Unsupported (external memory extension)")
                    return false
                }
                Require(opened.Status == GpuSurfaceStatus.Success, "session did not open")
                session = opened.Session!!
                guard let target = WindowReadbackTestFixture.CaptureTarget(window) else {
                    throw InvalidOperationException("External image proof target is unavailable")
                }
                if !ExportSupported(session.Runtime) {
                    Console.WriteLine("External image import: Unsupported (driver cannot export and import RGBA images)")
                    return false
                }
                VerifyPremultipliedAlpha(window, target, session)
                VerifySrgbSamplingAndDensity(window, target, session)
                VerifyCaptureWhileRetiring(window, root, target, session)
                VerifyPacedPublishing(window, target, session)
                let timeline = SemaphoreSupported(session.Runtime)
                Console.WriteLine("External image readiness: timeline=${timeline}")
                producer = target.CreateExternalProducerForProof(timeline)
                if !timeline { producer.Complete() }
                let imported = session.ImportVulkan(producer.Description(session))
                Require(imported.Status == GpuSurfaceStatus.Success, "import failed: " + imported.Detail)
                texture = imported.Texture!!
                Require(producer.OriginalHandleOpen, "import closed the producer memory handle")
                Require(session.ImportVulkan(producer.Description(session, VkConstants.VK_FORMAT_R8G8B8A8_SRGB)).Status
                    == GpuSurfaceStatus.UnsupportedFormat, "sRGB import without the mutable format flag was accepted")
                Require(session.ImportMetalTexture(nint(1)).Status == GpuSurfaceStatus.Unsupported, "foreign platform import did not report Unsupported")
                var callbacks int32 = 0
                var released GpuSurfaceFrameStatus = GpuSurfaceFrameStatus.Closed
                let owner = Environment.CurrentManagedThreadId
                let frame = GpuSurfaceFrame{ X: 2, Y: 1, Width: 4, Height: 2, Orientation: 6,
                    AlphaMode: GpuSurfaceAlphaMode.Opaque }
                let ready = producer.Ready()
                Require(session.Publish(texture, frame, GpuSurfaceSync{ Kind: GpuSurfaceSyncKind.OpaqueFdSemaphore,
                    ImageLayout: VkConstants.VK_IMAGE_LAYOUT_GENERAL, QueueFamily: 0xFFFFFFFEu }, (_ GpuSurfaceFrameRelease) -> { })
                    == GpuSurfaceStatus.UnsupportedSynchronization, "binary producer wait was accepted without a readiness queue")
                root.Session = session
                root.Rebuild()
                VerifyLatest(window, target, session, texture, frame, ready, timeline, (result GpuSurfaceFrameRelease) -> {
                    Require(Environment.CurrentManagedThreadId == owner, "release callback used a foreign thread")
                    callbacks++
                    released = result.Status
                })
                if timeline { producer.Complete() }
                Require(session.Publish(texture, frame, ready, (_ GpuSurfaceFrameRelease) -> { }) == GpuSurfaceStatus.Busy,
                    "an in-use ring slot was accepted for another write")
                WaitReady(window, session)
                let first = Capture(window)
                Require(first.Pixels.Length == int32(first.Width * first.Height * 4u), "capture extent is invalid")
                Require(Math.Abs(int32(first.Pixels[0]) - int32(first.Pixels[2])) < 4, "rounded clip did not mask the imported image")
                VerifyPixel(first, 1u, 1u, 0, 0, 255)
                VerifyPixel(first, 7u, 1u, 255, 0, 0)
                VerifyPixel(first, 1u, 7u, 255, 255, 0)
                VerifyPixel(first, 7u, 7u, 0, 255, 0)
                secondWindow = Window{ Title: "External image shared device proof", Size: LayoutSize(64, 64), VSync: false,
                    Root: VulkanExternalProofCell{ Session: session } }
                secondWindow.Open()
                let second = Capture(secondWindow)
                VerifyPixel(second, 1u, 1u, 0, 0, 255)
                VerifyPixel(second, 7u, 7u, 0, 255, 0)
                Require(callbacks == 0, "first draw released the retained frame")
                Capture(window)
                Require(callbacks == 0, "redraw released the retained frame")
                texture.Dispose()
                Require(callbacks == 0, "logical image disposal released a displayed frame")
                session.Clear()
                PumpUntil(window, () -> {
                    secondWindow!!.Pump(0.0)
                    return callbacks == 1
                })
                Require(released == GpuSurfaceFrameStatus.Released, "sampled frame did not retire after final GPU use")
                Require(producer.OriginalHandleOpen, "retirement closed the producer memory handle")
                session.Clear()
                session.Dispose()
                window.Pump(0.0)
                Require(callbacks == 1, "release callback ran more than once")
                Require(session.ImportVulkan(producer.Description(session)).Status == GpuSurfaceStatus.Closed,
                    "closed session accepted an import")
                secondWindow.RequestClose()
                WindowReadbackTestFixture.ForceRender(secondWindow, 0.0)
                VerifyRecoveryAndClose(window, root, producer, frame, owner)
            } finally {
                texture?.Dispose()
                session?.Dispose()
                if let other = secondWindow {
                    if other.IsOpen {
                        other.RequestClose()
                        WindowReadbackTestFixture.ForceRender(other, 0.0)
                    }
                }
                if window.IsOpen {
                    window.RequestClose()
                    WindowReadbackTestFixture.ForceRender(window, 0.0)
                }
                producer?.Dispose()
            }
            return true
        }

        private func VerifyRecoveryAndClose(window Window, root VulkanExternalProofCell,
            producer VulkanExternalProducer, frame GpuSurfaceFrame, owner int32) {
            let opened = window.CreateGpuSurfaceSession()
            Require(opened.Status == GpuSurfaceStatus.Success, "recovery session did not open")
            using let session = opened.Session!!
            let imported = session.ImportVulkan(producer.Description(session))
            Require(imported.Status == GpuSurfaceStatus.Success, "recovery image import failed")
            using let texture = imported.Texture!!
            var callbacks int32 = 0
            var status GpuSurfaceFrameStatus = GpuSurfaceFrameStatus.Closed
            Require(session.Publish(texture, frame, producer.Ready(), (result GpuSurfaceFrameRelease) -> {
                Require(Environment.CurrentManagedThreadId == owner, "device-loss callback used a foreign thread")
                callbacks++
                status = result.Status
            }) == GpuSurfaceStatus.Success, "recovery frame was not published")
            root.Session = session
            root.Rebuild()
            WaitReady(window, session)
            Capture(window)
            producer.Dispose()
            VulkanSharedRuntime.FailNextGraphicsSubmissionForTest()
            root.Opacity = 0.5F
            root.Rebuild()
            WindowReadbackTestFixture.ForceRender(window, 0.0)
            PumpUntil(window, () -> callbacks == 1)
            Require(callbacks == 1 && status == GpuSurfaceFrameStatus.DeviceLost, "device loss did not complete the frame once")
            Require(!session.HasReadyFrame, "a foreign frame survived device loss")
            let reopened = window.CreateGpuSurfaceSession()
            Require(reopened.Status == GpuSurfaceStatus.Success, "session did not reopen after device loss")
            using let next = reopened.Session!!
            Require(next.Generation != session.Generation, "device loss reused the old generation")
            VerifyClose(window, root, next, frame, owner)
        }

        private func VerifyClose(window Window, root VulkanExternalProofCell,
            session GpuSurfaceSession, frame GpuSurfaceFrame, owner int32) {
            guard let target = WindowReadbackTestFixture.CaptureTarget(window) else {
                throw InvalidOperationException("Recovered external image target is unavailable")
            }
            using let producer = target.CreateExternalProducerForProof(SemaphoreSupported(session.Runtime))
            producer.Complete()
            let imported = session.ImportVulkan(producer.Description(session))
            Require(imported.Status == GpuSurfaceStatus.Success, "close image import failed")
            using let texture = imported.Texture!!
            var callbacks int32 = 0
            var status GpuSurfaceFrameStatus = GpuSurfaceFrameStatus.Closed
            Require(session.Publish(texture, frame, producer.Ready(), (result GpuSurfaceFrameRelease) -> {
                Require(Environment.CurrentManagedThreadId == owner, "close callback used a foreign thread")
                status = result.Status
                callbacks++
            }) == GpuSurfaceStatus.Success, "close frame was not published")
            root.Session = session
            root.Rebuild()
            WaitReady(window, session)
            Capture(window)
            window.RequestClose()
            WindowReadbackTestFixture.ForceRender(window, 0.0)
            PumpUntil(window, () -> !window.IsOpen)
            Require(!window.IsOpen && callbacks == 1, "close did not complete the frame once")
            Require(status == GpuSurfaceFrameStatus.Released, "close did not return a sampled frame")
            Require(producer.OriginalHandleOpen, "close took ownership of the producer handle")
        }

        private func VerifyPixel(capture WindowCapture, sampleX uint32, sampleY uint32,
            red int32, green int32, blue int32) {
            let offset = int32((capture.Height * sampleY / SampleGrid * capture.Width + capture.Width * sampleX / SampleGrid) * 4u)
            Require(Math.Abs(int32(capture.Pixels[offset]) - red) < 4
                && Math.Abs(int32(capture.Pixels[offset + 1]) - green) < 4
                && Math.Abs(int32(capture.Pixels[offset + 2]) - blue) < 4
                && capture.Pixels[offset + 3] > 250,
                "crop/orientation at ${sampleX},${sampleY}: RGBA=${capture.Pixels[offset]},"
                + "${capture.Pixels[offset + 1]},${capture.Pixels[offset + 2]},${capture.Pixels[offset + 3]}")
        }

        private func VerifyLatest(window Window, target VulkanWindowTarget, session GpuSurfaceSession,
            texture GpuSurfaceTexture, frame GpuSurfaceFrame,
            ready GpuSurfaceSync, timeline bool, released Action[GpuSurfaceFrameRelease]) {
            using let pendingProducer = target.CreateExternalProducerForProof(timeline)
            if !timeline { pendingProducer.Complete() }
            let imported = session.ImportVulkan(pendingProducer.Description(session))
            Require(imported.Status == GpuSurfaceStatus.Success, "pending ring import failed")
            using let pendingTexture = imported.Texture!!
            var dropped int32 = 0
            let before = session.ContentVersion
            Require(session.Publish(pendingTexture, frame, pendingProducer.Ready(), (result GpuSurfaceFrameRelease) -> {
                Require(result.Status == GpuSurfaceFrameStatus.Dropped, "replaced pending frame was sampled")
                dropped++
            }) == GpuSurfaceStatus.Success, "pending publication failed")
            Require(session.Publish(texture, frame, ready, released) == GpuSurfaceStatus.Success, "latest publication failed")
            Require(session.ContentVersion > before, "publication did not advance the session version")
            if timeline { Require(dropped == 0, "unready pending frame was released") }
            Capture(window)
            if timeline {
                Require(dropped == 0, "capture released an unready frame")
                pendingProducer.Complete()
            }
            PumpUntil(window, () -> dropped == 1)
            Require(pendingProducer.OriginalHandleOpen, "dropped frame closed its producer memory handle")
        }

        private func SemaphoreSupported(runtime VulkanSharedLease, syncFd bool = false) bool {
            let handleType = if syncFd { 16u } else { 1u }
            if (runtime.Runtime.Dispatch.ExternalSemaphoreKinds & handleType) == 0u { return false }
            var timeline = VkSemaphoreTypeCreateInfo{ sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_TYPE_CREATE_INFO,
                semaphoreType: if syncFd { 0 } else { VkConstants.VK_SEMAPHORE_TYPE_TIMELINE } }
            var info = VkPhysicalDeviceExternalSemaphoreInfo{ sType: 1000076000, pNext: *void(&timeline), handleType: handleType }
            var properties = VkExternalSemaphoreProperties{ sType: 1000076001 }
            let query = runtime.Runtime.InstanceDispatch.vkGetPhysicalDeviceExternalSemaphoreProperties
            query(runtime.Runtime.PhysicalDevice, &info, &properties)
            return (properties.externalSemaphoreFeatures & 3u) == 3u
        }

        private func ExportSupported(runtime VulkanSharedLease, dma bool = false) bool {
            var external = VkPhysicalDeviceExternalImageFormatInfo{ sType: 1000071000, handleType: if dma { 0x200u } else { 1u } }
            var modifier = VkPhysicalDeviceImageDrmFormatModifierInfoEXT{ sType: 1000158002,
                sharingMode: VkConstants.VK_SHARING_MODE_EXCLUSIVE }
            if dma { external.pNext = *void(&modifier) }
            var info = VkPhysicalDeviceImageFormatInfo2{ sType: 1000059004, pNext: *void(&external),
                format: VkConstants.VK_FORMAT_R8G8B8A8_UNORM, imageType: VkConstants.VK_IMAGE_TYPE_2D,
                tiling: if dma { 1000158000 } else { VkConstants.VK_IMAGE_TILING_OPTIMAL },
                usage: uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT) | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT) }
            var externalProperties = VkExternalImageFormatProperties{ sType: 1000071001 }
            var properties = VkImageFormatProperties2{ sType: 1000059003, pNext: *void(&externalProperties) }
            let query = runtime.Runtime.InstanceDispatch.vkGetPhysicalDeviceImageFormatProperties2
            return query(runtime.Runtime.PhysicalDevice, &info, &properties) == VkConstants.VK_SUCCESS
                && (externalProperties.externalMemoryProperties.externalMemoryFeatures & 6u) == 6u
        }
    }
}
