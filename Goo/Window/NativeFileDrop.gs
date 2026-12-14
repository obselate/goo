package Goo

import System
import System.Collections.Generic
import System.Threading

/// Receives owned native MIME data and file lists through mounted DropTarget elements.
public partial class Window {
  /// Gets the current native transfer capabilities; closed and embedded windows return None.
  internal prop NativeTransferCapabilities NativeTransferCapabilities {
    get {
      requireUiThread("Window.NativeTransferCapabilities")
      if !IsOpen { return Goo.NativeTransferCapabilities.None }
      if let native = host as SdlHost? { return native.TransferCapabilities() }
      return Goo.NativeTransferCapabilities.None
    }
  }

  /// Gets the most recent rejected native file-list explanation, cleared when the next offer begins.
  internal prop LastNativeFileDropError string? {
    get {
      requireUiThread("Window.LastNativeFileDropError")
      return family?.NativeDrop?.LastError
    }
  }

  /// Gets the latest native drop capture status.
  internal prop LastNativeTransferStatus DataTransferStatus {
    get {
      requireUiThread("Window.LastNativeTransferStatus")
      return family?.NativeDrop?.LastStatus ?? DataTransferStatus.Unsupported
    }
  }

  /// Gets the latest native drop explanation, bounded to 1024 characters.
  internal prop LastNativeTransferError string {
    get {
      requireUiThread("Window.LastNativeTransferError")
      return family?.NativeDrop?.LastTransferError ?? ""
    }
  }

  internal func SyncNativeDropTargets() {
    if !IsOpen || host?.IsClosing == true { return }
    guard let native = host as SdlHost? else { return }
    let capabilities = native.TransferCapabilities()
    if capabilities == Goo.NativeTransferCapabilities.None { return }
    var acceptFiles = false
    var formats List[string]? = nil
    var seen HashSet[string]? = nil
    if let root = node {
      collectNativeDropTargets(root, ref acceptFiles, ref formats, ref seen)
    }
    if !Object.ReferenceEquals(portalRoot, node) {
      collectNativeDropTargets(portalRoot, ref acceptFiles, ref formats, ref seen)
    }
    let hasDataDrop = (capabilities & Goo.NativeTransferCapabilities.DataDrop) != Goo.NativeTransferCapabilities.None
    let desiredFormats = if hasDataDrop && formats != nil { formats.ToArray() } else { Array.Empty[string]() }
    let desiredFiles = acceptFiles
    if !desiredFiles && desiredFormats.Length == 0 {
      if let existing = family?.NativeDrop {
        let _ = existing.RequestConfiguration(false, Array.Empty[string]())
        if !existing.HasActiveOffer && !existing.PendingConfigDirty {
          family!!.NativeDrop = nil
        }
      }
      return
    }
    let state = GetNativeDropState()
    if !state.HasActiveOffer {
      state.Bind(native)
    }
    let _ = state.RequestConfiguration(desiredFiles, desiredFormats)
  }

  private func collectNativeDropTargets(current Node, ref acceptFiles bool,
    ref formats List[string]?, ref seen HashSet[string]?) {
    if current.Retired { return }
    if let target = DragDropMetadata.Target(current) {
      if target.AcceptFiles { acceptFiles = true }
      let declared = target.Formats
      if declared.Count > 0 {
        for i in 0 ... declared.Count {
          let fmt = declared[i]
          if fmt == "text/uri-list" { acceptFiles = true }
          seen ??= HashSet[string](StringComparer.Ordinal)
          formats ??= List[string]()
          if formats!!.Count < 128 && seen!!.Add(fmt) {
            formats!!.Add(fmt)
          }
        }
      }
    }
    for i in 0 ... current.Children.Count {
      collectNativeDropTargets(current.Children[i], ref acceptFiles, ref formats, ref seen)
    }
  }

  internal func GetNativeDropState() NativeDropState {
    if let state = family?.NativeDrop { return state }
    let state = NativeDropState(() -> node, () -> CanReceiveNativeDrop(), () -> requestRender(), () -> float32(UiScale))
    family ??= WindowFamily()
    family!!.NativeDrop = state
    if let native = host as SdlHost? { state.Bind(native) }
    return state
  }

  private func CanReceiveNativeDrop() bool -> IsOpen && Root != nil && !IsInputBlocked
    && family?.NativeDrop != nil && family?.Closing != true && host?.IsClosing != true
    && Interlocked.CompareExchange(&closeRequested, 0, 0) == 0
}
