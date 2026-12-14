package Goo

import Goo.Embedding
import System

internal unsafe partial class VulkanExternalImageProof {
    shared {
        private func VerifyDmaLifecycle() bool {
            let root = VulkanExternalProofCell{}
            let window = Window{ Title: "DMA-BUF lifecycle proof", Size: LayoutSize(64, 64), VSync: false, Root: root }
            try {
                window.Open()
                WindowReadbackTestFixture.ForceRender(window, 0.0)
                let opened = GpuSurfaceSession.OpenResult(window)
                if opened.Status == GpuSurfaceStatus.Unsupported {
                    Console.WriteLine("DMA-BUF import: Unsupported (external memory extension)")
                    return false
                }
                Require(opened.Status == GpuSurfaceStatus.Success, "DMA-BUF session did not open")
                using let session = opened.Session!!
                if (session.Runtime.Runtime.Dispatch.ExternalMemoryKinds & 0x200u) == 0u
                    || !ExportSupported(session.Runtime, true) || !SemaphoreSupported(session.Runtime, true) {
                    Console.WriteLine("DMA-BUF import: Unsupported (modifier, memory or sync-FD support)")
                    return false
                }
                guard let target = WindowReadbackTestFixture.CaptureTarget(window) else {
                    throw InvalidOperationException("DMA-BUF target is unavailable")
                }
                using let producerA = target.CreateExternalProducerForProof(false, true, true)
                if !producerA.CanExportPendingSyncFd {
                    Console.WriteLine("DMA-BUF import: Unsupported (producer cannot export a pending sync FD)")
                    return false
                }
                using let producerB = target.CreateExternalProducerForProof(false, true, true, srgb: true)
                if !producerB.CanExportPendingSyncFd {
                    Console.WriteLine("DMA-BUF import: Unsupported (producer cannot export a pending sync FD)")
                    return false
                }
                let description = producerA.Description(session)
                Require(description.Planes.Span[0].RowPitch > int64(description.Width * 4), "DMA-BUF fixture has no stride padding")
                let importedA = session.ImportVulkanResult(description)
                if importedA.Status == GpuSurfaceStatus.UnsupportedFormat {
                    Console.WriteLine("DMA-BUF import: Unsupported (linear sampled modifier)")
                    return false
                }
                Require(importedA.Status == GpuSurfaceStatus.Success, "DMA-BUF import A failed: " + importedA.Detail)
                using let textureA = importedA.Texture!!
                let importedB = session.ImportVulkanResult(producerB.Description(session))
                Require(importedB.Status == GpuSurfaceStatus.Success, "DMA-BUF import B failed: " + importedB.Detail)
                using let textureB = importedB.Texture!!
                Require(session.QueryFormat(GpuTextureHandleKind.DmaBuf, VkConstants.VK_FORMAT_R8G8B8A8_SRGB).DrmModifiers.Span
                    .Contains(description.DrmModifier), "format query did not report the imported DRM modifier")
                Require(session.ImportVulkanResult(producerA.Description(session, VkConstants.VK_FORMAT_R16G16B16A16_SFLOAT)).Status
                    == GpuSurfaceStatus.UnsupportedFormat, "DMA-BUF failure path accepted an unsupported format")
                let frame = GpuSurfaceFrame{ X: 2, Y: 1, Width: 4, Height: 2, Orientation: 6,
                    AlphaMode: GpuSurfaceAlphaMode.Opaque }
                Require(session.PublishResult(textureA, frame, GpuSurfaceSync{}, (_ GpuSurfaceFrameRelease) -> { })
                    == GpuSurfaceStatus.UnsupportedSynchronization, "DMA-BUF accepted missing synchronization")
                var dropped int32 = 0
                var released int32 = 0
                Require(session.PublishResult(textureA, frame, producerA.Ready(), (result GpuSurfaceFrameRelease) -> {
                    dropped++
                    Require(result.Status == GpuSurfaceFrameStatus.Dropped, "replaced DMA-BUF frame was not dropped")
                }) == GpuSurfaceStatus.Success, "DMA-BUF frame A was not published")
                Require(session.PublishResult(textureB, frame, producerB.Ready(), (result GpuSurfaceFrameRelease) -> {
                    released++
                    Require(result.Status == GpuSurfaceFrameStatus.Released, "sampled DMA-BUF frame was not released")
                }) == GpuSurfaceStatus.Success, "DMA-BUF frame B was not published")
                root.Session = session
                root.RequestRebuild()
                Capture(window)
                Require(dropped == 0 && released == 0, "unreadied DMA-BUF frame was released")
                producerA.Complete()
                PumpUntil(window, () -> dropped == 1)
                producerB.Complete()
                WaitReady(window, session)
                let capture = Capture(window)
                VerifyPixel(capture, 1u, 1u, 0, 0, 255)
                VerifyPixel(capture, 7u, 1u, 255, 0, 0)
                VerifyPixel(capture, 1u, 7u, 255, 255, 0)
                VerifyPixel(capture, 7u, 7u, 0, 255, 0)
                Capture(window)
                Require(released == 0, "DMA-BUF redraw released the displayed frame")
                textureB.Dispose()
                Require(released == 0, "DMA-BUF logical disposal released the displayed frame")
                session.Clear()
                PumpUntil(window, () -> released == 1)
                Require(producerA.OriginalHandleOpen && producerA.OriginalSyncHandleOpen
                    && producerB.OriginalHandleOpen && producerB.OriginalSyncHandleOpen, "DMA-BUF import closed caller handles")
                VerifyMinimalNonVulkanDmaImport(window, session, target, frame)
                return VerifyDmaClose(window, session, target, frame)
            } finally {
                if window.IsOpen {
                    window.RequestClose()
                    WindowReadbackTestFixture.ForceRender(window, 0.0)
                }
            }
        }

        private func VerifyMinimalNonVulkanDmaImport(window Window, session GpuSurfaceSession,
            target VulkanWindowTarget, frame GpuSurfaceFrame) {
            using let producer = target.CreateExternalProducerForProof(false, true, true)
            producer.Complete()
            let full = producer.Description(session)
            let minimal = GpuVulkanTextureDescription{
                HandleKind: GpuTextureHandleKind.DmaBuf,
                Memory: full.Memory,
                Width: full.Width,
                Height: full.Height,
                Format: full.Format,
                DrmModifier: full.DrmModifier,
                Planes: full.Planes,
            }
            let imported = session.ImportVulkanResult(minimal)
            Require(imported.Status == GpuSurfaceStatus.Success, "minimal non-Vulkan DMA-BUF import failed: " + imported.Detail)
            using let texture = imported.Texture!!
            var released = 0
            Require(session.PublishResult(texture, frame, GpuSurfaceSync{
                Kind: GpuSurfaceSyncKind.AlreadyComplete,
                ImageLayout: VkConstants.VK_IMAGE_LAYOUT_GENERAL,
                QueueFamily: if session.Runtime.Runtime.Dispatch.ForeignQueueFamily {
                    unchecked(int32(VkExternalConstants.QueueFamilyForeign))
                } else { unchecked(int32(VkExternalConstants.QueueFamilyExternal)) },
            }, (result GpuSurfaceFrameRelease) -> {
                released++
                Require(result.Status == GpuSurfaceFrameStatus.Released, "minimal DMA-BUF frame was not released")
            }) == GpuSurfaceStatus.Success, "minimal DMA-BUF publish failed")
            let cell = VulkanExternalProofCell{ Session: session }
            using let offscreen = OffscreenRenderSession.Open(window)!!
            WaitReady(window, session)
            let pending = offscreen.RenderAsync(cell,
                OffscreenRenderOptions{ Size: LayoutSize(64, 64), PixelWidth: 64, PixelHeight: 64, Background: Color.Black, MaxBytes: 134217728L },
                System.Threading.CancellationToken.None)
            PumpUntil(window, () -> {
                offscreen.Service()
                return pending.IsCompleted
            })
            let rendered = pending.GetAwaiter().GetResult()
            Require(rendered != nil, "minimal DMA-BUF offscreen render failed")
            let capture = rendered!!
            VerifyPixel(capture, 1u, 1u, 0, 0, 255)
            VerifyPixel(capture, 7u, 1u, 255, 0, 0)
            VerifyPixel(capture, 1u, 7u, 255, 255, 0)
            VerifyPixel(capture, 7u, 7u, 0, 255, 0)
            session.Clear()
            PumpUntil(window, () -> released == 1)
            Require(producer.OriginalHandleOpen, "minimal DMA-BUF import closed caller handle")
        }

        private func VerifyDmaClose(window Window, session GpuSurfaceSession,
            target VulkanWindowTarget, frame GpuSurfaceFrame) bool {
            using let producer = target.CreateExternalProducerForProof(false, true, true)
            if !producer.CanExportPendingSyncFd {
                Console.WriteLine("DMA-BUF import: Unsupported (producer cannot export a pending sync FD)")
                return false
            }
            let imported = session.ImportVulkanResult(producer.Description(session))
            Require(imported.Status == GpuSurfaceStatus.Success, "pending close DMA-BUF import failed")
            using let texture = imported.Texture!!
            var closed GpuSurfaceFrameRelease?
            var callbacks int32 = 0
            let owner = Environment.CurrentManagedThreadId
            Require(session.PublishResult(texture, frame, producer.Ready(), (result GpuSurfaceFrameRelease) -> {
                Require(Environment.CurrentManagedThreadId == owner, "DMA-BUF close callback used a foreign thread")
                callbacks++
                closed = result
            }) == GpuSurfaceStatus.Success, "pending close DMA-BUF frame was not published")
            window.RequestClose()
            WindowReadbackTestFixture.ForceRender(window, 0.0)
            Require(!window.IsOpen && callbacks == 1 && closed?.Status == GpuSurfaceFrameStatus.Closed,
                "close did not return the unreadied DMA-BUF frame once")
            guard let dependency = closed?.ReleaseSync as ExternalNativeHandle else {
                throw InvalidOperationException("Close lost the DMA-BUF acquire dependency")
            }
            using let fence = dependency
            Require(ExternalNativeHandle.PollReady(fence) == VkConstants.VK_NOT_READY, "close returned a different acquire fence")
            producer.Complete()
            Require(ExternalNativeHandle.PollReady(fence) == VkConstants.VK_SUCCESS, "returned acquire fence did not complete")
            Require(callbacks == 1 && producer.OriginalHandleOpen && producer.OriginalSyncHandleOpen,
                "close changed DMA-BUF caller ownership")
            return true
        }
    }
}
