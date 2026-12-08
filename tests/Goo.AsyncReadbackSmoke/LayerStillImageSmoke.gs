package GooAsyncReadbackSmoke

import Goo
import System
import System.Diagnostics
import System.IO
import System.Runtime.InteropServices
import System.Threading

internal class LayerStillImageSmoke {
  shared {
    @DllImport("libc", EntryPoint: "fcntl")
    private func DescriptorFlags(fd int32, command int32) int32;

    @DllImport("libc", EntryPoint: "mkfifo")
    private func MakeFifo(path string, mode uint32) int32;

    @DllImport("libc", EntryPoint: "open")
    private func OpenFifo(path string, flags int32) int32;

    internal func Run(expectedMode string? = nil) {
      let path = Path.Combine(AppContext.BaseDirectory, "local-rgba.png")
      VerifyFirstImage(path)
      let sharedImage = LayerWindowImage(path, ContentFit.Cover)
      let alternate = LayerWindowImage(path, ContentFit.Contain)
      let first = Open(sharedImage, 251, 143)
      let second = Open(sharedImage, 137, 253)
      try {
        Wait(first, second, () -> first.IsVisible && second.IsVisible
          && (sharedImage.NativeStorage != nil
          || !first.SdlHostForTest()!!.PresentsStillImage && !second.SdlHostForTest()!!.PresentsStillImage))
        let direct = first.SdlHostForTest()!!.PresentsStillImage
        Require(direct == second.SdlHostForTest()!!.PresentsStillImage, "Layer windows chose different presentation modes")
        let mode = if direct { "dmabuf" } else if first.IsSoftwareForTest() { "shm" } else { "swapchain" }
        Require(expectedMode == nil || expectedMode == mode, "Expected $expectedMode but got $mode")
        if direct {
          Require(first.CaptureTargetForTest() == nil && second.CaptureTargetForTest() == nil,
            "Direct layer windows created swapchain targets")
          Require(first.SetInputRegion([]ElementRect{}) == WindowOperationResult.Unsupported,
            "Direct layer windows accepted an input region")
          Wait(first, second, () -> sharedImage.NativeStorage != nil
            && !first.SdlHostForTest()!!.StillImagePending && !second.SdlHostForTest()!!.StillImagePending)
          guard let storage = sharedImage.NativeStorage else { throw InvalidOperationException("Shared image was not uploaded") }
          VerifyCloseOnExec(storage)
          let count = FdCount()
          let deferrals = VulkanSharedRuntime.QueueEnqueueDeferralCountForTest
          VulkanSharedRuntime.DeferNextQueueEnqueueForTest()
          first.LayerImage = alternate
          first.PumpScheduled(0.0)
          Require(Object.ReferenceEquals(sharedImage.NativeStorage, storage) && alternate.NativeStorage == nil,
            "The previous image was retired before the new upload completed")
          Wait(first, second, () -> alternate.NativeStorage != nil)
          Require(VulkanSharedRuntime.QueueEnqueueDeferralCountForTest > deferrals
            && first.SdlHostForTest()!!.PresentsStillImage, "A temporary queue refusal stopped direct presentation")
          Require(Object.ReferenceEquals(sharedImage.NativeStorage, storage), "Replacing one output retired the other output's image")
          second.RequestClose()
          Wait(first, second, () -> !second.IsOpen && !first.SdlHostForTest()!!.StillImagePending)
          Require(sharedImage.NativeStorage == nil, "Closing the last output did not retire the old image")
          for _ in 0 ... 3 {
            first.LayerImage = sharedImage
            Wait(first, second, () -> sharedImage.NativeStorage != nil && !first.SdlHostForTest()!!.StillImagePending)
            Require(!first.SdlHostForTest()!!.WaylandVulkanFrameReady(), "The new still image did not request a frame callback")
            first.LayerImage = alternate
            first.PumpScheduled(0.0)
            Wait(first, second, () -> alternate.NativeStorage != nil && !first.SdlHostForTest()!!.StillImagePending)
          }
          first.LayerImage = nil
          Wait(first, second, () -> alternate.NativeStorage == nil && !first.SdlHostForTest()!!.StillImagePending)
          Require(FdCount() <= count, "Still-image replacement leaked file descriptors")
        } else {
          if first.IsSoftwareForTest() {
            Require(second.IsSoftwareForTest() && sharedImage.NativeStorage == nil && alternate.NativeStorage == nil,
              "Software still-image windows allocated Vulkan storage")
          } else {
            Require(first.CaptureTargetForTest() != nil && second.CaptureTargetForTest() != nil,
              "Fallback layer windows did not create swapchain targets")
          }
          Wait(first, second, () -> first.PresentationAcceptedIndexForTest > 0uL && second.PresentationAcceptedIndexForTest > 0uL)
          let frame = first.PresentationAcceptedIndexForTest
          first.LayerImage = alternate
          Wait(first, second, () -> first.PresentationAcceptedIndexForTest > frame)
        }
        Require(first.Hide() == WindowOperationResult.Accepted, "Still-image layer window did not hide")
        Require(first.Show(activate: false) == WindowOperationResult.Accepted, "Still-image layer window did not show again")
        Wait(first, second, () -> first.IsVisible)
        Console.WriteLine("layer-still-image: $mode, image change and remap passed")
      } finally {
        first.RequestClose()
        if second.IsOpen { second.RequestClose() }
        Wait(first, second, () -> !first.IsOpen && !second.IsOpen)
      }
    }

    private func VerifyFirstImage(path string) {
      let directory = Directory.CreateDirectory(Path.Combine(Environment.GetEnvironmentVariable("XDG_RUNTIME_DIR")!!,
        "goo-still-image-" + Guid.NewGuid().ToString("N")))
      let fifo = Path.Combine(directory.FullName, "image")
      try {
        Require(MakeFifo(fifo, 0x180u) == 0, "Cannot create the image fixture stream")
        let image = LayerWindowImage(fifo)
        let window = Open(image, 251, 143)
        var writer FileStream?
        try {
          Wait(window, window, () -> {
            let fd = OpenFifo(fifo, 0x80801)
            if fd < 0 { return false }
            writer = FileStream(Microsoft.Win32.SafeHandles.SafeFileHandle(nint(fd), true), FileAccess.Write)
            return true
          })
          Wait(window, window, () -> window.IsVisible)
          let deadline = Environment.TickCount64 + 850L
          Wait(window, window, () -> {
            Require(!window.SdlHostForTest()!!.LayerPresentedForTest, "The window committed the canvas before the image")
            return Environment.TickCount64 >= deadline
          })
          writer!!.Write(File.ReadAllBytes(path))
          let ready = Path.Combine(directory.FullName, "ready")
          File.Copy(path, ready)
          File.Move(ready, fifo, overwrite: true)
          writer!!.Dispose()
          Wait(window, window, () -> if window.SdlHostForTest()!!.PresentsStillImage {
            window.SdlHostForTest()!!.LayerPresentedForTest
          } else { window.PresentationAcceptedIndexForTest != 0uL })
          if window.SdlHostForTest()!!.PresentsStillImage {
            Require(image.NativeStorage != nil, "The first DMA-BUF commit did not include the still image")
          } else if window.IsSoftwareForTest() {
            Require(window.PresentationAcceptedIndexForTest == 1uL && window.SoftwareImageCacheForTest()?.Count == 1,
              "The first shared-memory frame did not include the still image")
          } else {
            Require(window.PresentationAcceptedIndexForTest == 1uL && window.CaptureTargetForTest()?.SceneImageCountForTest() == 1,
              "The first swapchain frame did not include the still image")
          }
        } finally {
          writer?.Dispose()
          window.RequestClose()
          Wait(window, window, () -> !window.IsOpen)
        }
      } finally { directory.Delete(true) }
    }

    private func Open(image LayerWindowImage, width int32, height int32) Window -> Window{
      Background: Color.Rgb(17, 31, 47), LayerImage: image,
      LayerShell: LayerWindowOptions{Layer: WindowLayer.Background, Width: width, Height: height, StillImage: true},
    }.Open()

    private func Wait(first Window, second Window, condition Func[bool]) {
      let deadline = Environment.TickCount64 + 5000L
      while Environment.TickCount64 < deadline {
        SdlRuntime.PumpEvents(64)
        Pump(first)
        Pump(second)
        if condition.Invoke() { return }
        Thread.Sleep(1)
      }
      throw InvalidOperationException("Still-image layer window did not reach the expected state")
    }

    private func Pump(window Window) {
      if !window.IsOpen { return }
      window.RefreshSchedulerMetrics()
      let now = float64(Stopwatch.GetTimestamp())
      let frameDue = window.SchedulerFrameDue(now)
      if frameDue || window.SchedulerHasImmediateService() || window.SchedulerHasPendingQueueWork() {
        window.SchedulerPump(now, frameDue)
      }
    }

    private func FdCount() int32 -> Directory.GetFiles("/proc/self/fd").Length

    private func VerifyCloseOnExec(storage VulkanStillImage) {
      guard let exported = storage.Export() else { throw InvalidOperationException("No exported still-image descriptor") }
      using let fd = exported
      let descriptor = int32(fd.DangerousGetHandle())
      Require(DescriptorFlags(descriptor, 1) == 1, "The exported DMA-BUF does not have FD_CLOEXEC")
      let status = DescriptorFlags(descriptor, 3)
      Require(status >= 0 && (status & 3) == 0, "The exported DMA-BUF is not read-only")
      let name = descriptor.ToString()
      let infoPath = "/proc/self/fdinfo/" + name
      let inode = System.Text.RegularExpressions.Regex.Match(File.ReadAllText(infoPath), "(?m)^ino:\\s*(\\d+)$").Groups[1].Value
      Require(inode.Length > 0, "The exported DMA-BUF has no inode")
      let info = ProcessStartInfo("/bin/sh", []string{"-c",
        "! grep -Eq \"^ino:[[:space:]]*$2$\" \"$1\" 2>/dev/null", "sh", infoPath, inode})
      using let child = Process.Start(info) ?? throw InvalidOperationException("Cannot start descriptor probe")
      child.WaitForExit()
      Require(child.ExitCode == 0, "A child inherited the still-image DMA-BUF")
    }
  }
}
