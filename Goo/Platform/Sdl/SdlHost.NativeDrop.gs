package Goo

import System
import System.Collections.Generic
import System.Runtime.InteropServices
import System.Text

internal class NativeDropOffer {
  internal let Paths List[string] = List[string]()
  internal var Units int32
  internal var Started bool
  internal var Rejected bool
  internal var X float32
  internal var Y float32
  internal var Modifiers KeyModifiers
}

internal partial class NativeDropState {
  private let router NativeDropRouter
  private var native SdlHost?
  private var offer NativeDropOffer?
  internal var LastError string?
  private let getScale(() -> float32)?
  shared {
    private let utf8 UTF8Encoding = UTF8Encoding(false, true)
    private let fileOfferedFormats IReadOnlyList[string] = Array.AsReadOnly[string]([]string{"text/uri-list"})
    private let preview DragData = DragData(TransferData.Empty, DragEffect.Copy){ NativeData = TransferData.Empty, OfferedFormats = fileOfferedFormats }
    internal func Dispatch(host SdlHost, kind SDLEventType, data nint, x float32, y float32, modifiers KeyModifiers) {
      if let state = host.NativeDrop {
        if state.FileEnabled && !state.boundData { state.Receive(kind, data, x, y, modifiers) }
      }
    }
  }

  internal init(getRoot(() -> Node?), canReceive(() -> bool), invalidate Action, getScale(() -> float32)? = nil) {
    router = NativeDropRouter(getRoot, canReceive, invalidate)
    this.getScale = getScale
  }
  internal func Bind(host SdlHost) {
    if host.TransferCapabilities() == NativeTransferCapabilities.None {
      throw NotSupportedException("This SDL video driver does not support native file drops")
    }
    if native == host { return }
    Unbind()
    native = host
    host.NativeDrop = this
    if !ConfigureDataDrop() { Unbind()
      throw NotSupportedException("Native MIME drop registration failed") }
  }
  internal func Unbind() {
    UnbindDataDrop()
    if let host = native {
      if Object.ReferenceEquals(host.NativeDrop, this) { host.NativeDrop = nil }
    }
    native = nil
    offer = nil
    router.Cancel()
  }
  internal func Validate() -> router.Validate()
  internal func RetainsInteraction(root Node) bool -> router.RetainsInteraction(root)

  internal func Receive(kind SDLEventType, data nint, x float32, y float32, modifiers KeyModifiers) {
    if kind == SDLEventType.DropBegin {
      let next = NativeDropOffer()
      offer = next
      LastError = nil
      router.Cancel()
      return
    }
    guard let active = offer else { return }
    if kind == SDLEventType.DropComplete {
      offer = nil
      try {
        if active.Started && !active.Rejected && active.Paths.Count > 0 {
          let transfer = TransferData.FromFiles(active.Paths)
          let payload = DragData(transfer, DragEffect.Copy){ NativeData = transfer, OfferedFormats = fileOfferedFormats }
          router.Complete(payload, active.X, active.Y, active.Modifiers)
        } else { router.Cancel() }
      } finally { FlushPendingConfiguration() }
      return
    }
    if active.Rejected { return }
    if kind == SDLEventType.DropPosition {
      if !Single.IsFinite(x) || !Single.IsFinite(y) { Reject(active, "Native drop coordinates must be finite")
        return }
      let scale = getScale?.Invoke() ?? 1.0F
      active.X = x / scale
      active.Y = y / scale
      active.Modifiers = modifiers
      if !active.Started {
        active.Started = true
        router.Begin(preview, active.X, active.Y, modifiers)
      } else { router.Move(active.X, active.Y, modifiers) }
      return
    }
    if kind == SDLEventType.DropText {
      Reject(active, "Text offers are not supported by native file-drop ingress")
      return
    }
    if kind != SDLEventType.DropFile { return }
    try {
      let path = ReadPath(data)
      NativeFilePaths.Add(active.Paths, path, ref active.Units)
    } catch (error NativePathLimitException) {
      Reject(active, "Native file list exceeds the path-count or text budget")
    } catch (error System.IO.InvalidDataException) {
      Reject(active, "Native file paths must be absolute and contain no NUL")
    } catch (error DecoderFallbackException) {
      Reject(active, "Native file path is not valid UTF-8")
    } catch (error ArgumentException) {
      Reject(active, error.Message)
    }
  }
  private func Reject(active NativeDropOffer, error string) {
    active.Rejected = true
    active.Paths.Clear()
    LastError = error
    router.Cancel()
    FlushPendingConfiguration()
  }
  private func ReadPath(data nint) string {
    if data == nint(0) { throw System.IO.InvalidDataException("Missing native path") }
    var length = 0
    while length <= NativeFilePaths.MaxUtf8Bytes && Marshal.ReadByte(data, length) != 0 { length++ }
    if length > NativeFilePaths.MaxUtf8Bytes { throw NativePathLimitException("Native path exceeds its UTF-8 limit") }
    let bytes = [length]uint8
    Marshal.Copy(data, bytes, 0, length)
    return utf8.GetString(bytes)
  }
}

internal unsafe partial class SdlHost {
  internal func TransferCapabilities() NativeTransferCapabilities {
    ThrowIfDisposed()
    if OperatingSystem.IsWindows() { return WindowsTransferCapabilities() }
    try { return NativeTransferCapabilities(GetDataTransferCapabilities(windowHandle)) }
    catch (_ DllNotFoundException) { }
    catch (_ EntryPointNotFoundException) { }
    let driver = SdlRuntime.VideoDriver
    return if driver == "wayland" || driver == "windows" || driver == "cocoa" {
      NativeTransferCapabilities.FileDrop | NativeTransferCapabilities.DropPreview
    } else { NativeTransferCapabilities.None }
  }
}
